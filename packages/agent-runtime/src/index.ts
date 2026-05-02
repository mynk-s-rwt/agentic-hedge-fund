import { createHash } from 'node:crypto';

import contracts from '../../../config/contracts.sepolia.json';

import {
  type AssetPair,
  type MarketSnapshot,
  type RiskCheckResult,
  type StrategySnapshot,
} from '@prima/shared';
import { erc20Abi, createPublicClient, formatUnits, http } from 'viem';

import { buildInternalEvent, outcomeToEventPayload, resetToMonitoring, transitionState } from './fsm';
import type {
  AgentRuntimeDeps,
  AgentRuntimeTickResult,
  PersistedOutcomeMarker,
  Phase1RuntimeState,
  RuntimeRiskBlockedResult,
  RuntimeSignalContext,
  RuntimeSettledResult,
} from './types';

const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL ?? contracts.rpcUrl;
const OG_KV_STREAM_ID = process.env.OG_KV_STREAM_ID ?? '';
const MONITOR_WETH_SAMPLE = 10n ** 15n;
const WETH_DECIMALS = 18;
const USDC_DECIMALS = 6;
const publicClient = createPublicClient({
  transport: http(SEPOLIA_RPC_URL),
});

export * from './api-client';
export * from './fsm';
export * from './types';

export class AgentRuntime {
  readonly #deps: AgentRuntimeDeps;
  #busy = false;
  #state: Phase1RuntimeState = 'Idle';
  #active = true;
  #priceHistory: number[] = [];
  #lastOutcome: PersistedOutcomeMarker | null = null;

  constructor(deps: AgentRuntimeDeps) {
    this.#deps = deps;
  }

  get busy() {
    return this.#busy;
  }

  get state() {
    return this.#state;
  }

  get lastOutcome() {
    return this.#lastOutcome;
  }

  pause() {
    this.#active = false;
    this.#state = transitionState(this.#state, 'Paused');
  }

  resume() {
    this.#active = true;
    this.#state = transitionState(this.#state, 'Monitoring');
  }

  async tick(): Promise<AgentRuntimeTickResult> {
    if (this.#busy) {
      return {
        kind: 'busy_skip',
        state: this.#state,
      };
    }

    this.#busy = true;
    try {
      const snapshot = await this.monitor();
      const signal = await this.signal(snapshot);
      const persistedDecision = await this.persistDecisionProof(signal);

      if (persistedDecision.decision.signal === 'HOLD') {
        return await this.recordHold(persistedDecision);
      }

      const risk = await this.riskCheck(snapshot, persistedDecision);
      if (!risk.ok) {
        return await this.recordRiskBlocked(persistedDecision, risk);
      }

      this.#transition('Quoting');
      await this.#emit('risk_passed', {
        decisionId: persistedDecision.decisionId,
        payload: {
          signal: persistedDecision.decision.signal,
          confidence: persistedDecision.decision.confidence,
          snapshotHash: persistedDecision.snapshotHash,
        },
      });

      const quoted = await this.quote(persistedDecision);
      const execution = await this.execute(persistedDecision, quoted);
      const settledExecution = await this.pollExecution(persistedDecision, execution);
      const settlement = await this.settle(persistedDecision, quoted, settledExecution);
      this.#transition('Broadcasting');
      const tradeRecord = await this.persistTradeRecord(
        persistedDecision,
        quoted,
        settledExecution,
        settlement,
      );

      return {
        kind: 'settled',
        state: this.#state,
        decisionId: persistedDecision.decisionId,
        executionRunId: settledExecution.runId,
        tradeId: tradeRecord.tradeId,
        tradeStorageRoot: tradeRecord.storageRoot,
      } satisfies RuntimeSettledResult;
    } finally {
      this.#busy = false;
      this.#state = resetToMonitoring(this.#state);
    }
  }

  async monitor(): Promise<MarketSnapshot> {
    if (this.#state === 'Idle') {
      this.#transition('Monitoring');
    } else if (this.#state !== 'Monitoring') {
      this.#state = resetToMonitoring(this.#state);
    }

    const { priceUsd, balances } = await this.#readBalancesAndPrice();
    const { rsi, momentum } = this.#updateIndicators(priceUsd);
    const snapshot = {
      pair: 'USDC/WETH' as AssetPair,
      ts: new Date().toISOString(),
      priceUsd,
      rsi,
      momentum,
      balances,
      strategy: this.#strategy(),
      peerLearnings: [],
    } satisfies MarketSnapshot;

    await this.#emit('monitor_tick', {
      payload: {
        snapshot,
      },
    });

    return snapshot;
  }

  async signal(snapshot: MarketSnapshot): Promise<RuntimeSignalContext> {
    this.#transition('Signaling');
    const snapshotHash = sha256(snapshot);
    const decisionId = `${this.#deps.config.handle}:${snapshotHash.slice(0, 16)}`;
    const inference = await this.#deps.ogCompute.infer({
      messages: [
        { role: 'system', content: this.#deps.prompt },
        {
          role: 'user',
          content: JSON.stringify(
            {
              agent: this.#deps.config.handle,
              snapshot,
              snapshotHash,
              peerLearnings: [],
            },
            null,
            2,
          ),
        },
      ],
      marketSnapshot: snapshot,
    });

    return {
      decisionId,
      snapshot,
      snapshotHash,
      decision: inference.decision,
      inference,
    };
  }

  async riskCheck(snapshot: MarketSnapshot, signal: RuntimeSignalContext): Promise<RiskCheckResult> {
    this.#transition('RiskChecking');

    return this.#deps.riskEngine.check({
      isActive: this.#active,
      marketSnapshot: snapshot,
      decision: signal.decision,
      balances: snapshot.balances,
      limits: {
        minConfidence: this.#deps.config.style === 'cycle' ? 0.6 : 0.7,
        maxTradeUsd: this.#deps.config.style === 'cycle' ? 50 : 25,
        allowedPair: 'USDC/WETH',
      },
    });
  }

  async recordHold(signal: RuntimeSignalContext) {
    this.#lastOutcome = 'hold';

    return {
      kind: 'hold',
      outcome: 'hold',
      state: this.#state,
      decisionId: signal.decisionId,
      snapshotHash: signal.snapshotHash,
    } as const;
  }

  async recordRiskBlocked(
    signal: RuntimeSignalContext,
    risk: Extract<RiskCheckResult, { ok: false }>,
  ): Promise<RuntimeRiskBlockedResult> {
    this.#lastOutcome = 'risk_blocked';
    await this.#emit('risk_blocked', {
      decisionId: signal.decisionId,
      payload: outcomeToEventPayload('risk_blocked', {
        reason: risk.reason,
        checks: risk.checks,
        snapshotHash: signal.snapshotHash,
      }),
    });

    return {
      kind: 'risk_blocked',
      outcome: 'risk_blocked',
      state: this.#state,
      decisionId: signal.decisionId,
      snapshotHash: signal.snapshotHash,
      risk,
    };
  }

  async persistDecisionProof(signal: RuntimeSignalContext) {
    const fileName = `${signal.decisionId}.json`;
    const teeStatus: 'pending' | 'skipped' =
      signal.inference.kind === 'decision' ? 'pending' : 'skipped';
    const upload = await this.#deps.ogStorage.uploadDecisionFile(
      this.#deps.config.handle,
      fileName,
      JSON.stringify(
        {
          decisionId: signal.decisionId,
          snapshotHash: signal.snapshotHash,
          snapshot: signal.snapshot,
          decision: signal.decision,
          teeStatus,
          inference: summarizeInference(signal.inference),
        },
        null,
        2,
      ),
    );

    await this.#emit('signal_received', {
      decisionId: signal.decisionId,
      payload: {
        signal: signal.decision.signal,
        confidence: signal.decision.confidence,
        reasoning: signal.decision.reasoning,
        assetPair: signal.decision.assetPair,
        sizeUsd: signal.decision.sizeUsd,
        snapshotHash: signal.snapshotHash,
        storageRoot: upload.rootHash,
        chatId: signal.inference.kind === 'decision' ? signal.inference.meta.chatId : null,
        teeStatus,
        outcome: signal.decision.signal === 'HOLD' ? 'hold' : null,
      },
    });

    if (signal.inference.kind === 'decision') {
      signal.inference.teeVerification
        .then(async (result) => {
          await this.#emit('tee_verified', {
            state: 'Signaling',
            decisionId: signal.decisionId,
            payload: {
              valid: result.valid,
              chatId: result.chatId,
              providerAddress: result.providerAddress,
              error: result.error ?? null,
            },
          });
        })
        .catch(() => undefined);
    }

    return {
      ...signal,
      decisionStorageRoot: upload.rootHash,
      decisionKeyPath: upload.keyPath,
      teeStatus,
    };
  }

  async quote(
    signal: RuntimeSignalContext & { decisionStorageRoot: string },
  ) {
    const quoteId = `${signal.decisionId}:quote`;
    const quote = await this.#deps.uniswap.quote({
      pair: signal.decision.assetPair,
      signal: signal.decision.signal as Extract<typeof signal.decision.signal, 'BUY' | 'SELL'>,
      amountIn: toTradeAmount(signal.decision.signal, signal.decision.sizeUsd, signal.snapshot.priceUsd),
      recipient: this.#deps.config.walletAddress as `0x${string}`,
      deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
    });

    await this.#emit('quote_received', {
      decisionId: signal.decisionId,
      payload: {
        quoteId,
        amountIn: quote.amountIn.toString(),
        amountOut: quote.amountOut.toString(),
        route: quote.route,
        priceImpact: quote.priceImpactPct,
        calldata: quote.calldata,
        gasEstimate: quote.gasEstimate.toString(),
      },
    });

    return { quoteId, quote };
  }

  async execute(
    signal: RuntimeSignalContext & { decisionStorageRoot: string },
    quoted: { quoteId: string; quote: Awaited<ReturnType<AgentRuntime['quote']>>['quote'] },
  ) {
    this.#transition('Executing');
    const execution = await this.#deps.keeperHub.triggerWorkflow(
      this.#deps.config.tradeWorkflowId,
      {
        pair: signal.decision.assetPair,
        signal: signal.decision.signal,
        amountIn: quoted.quote.amountIn.toString(),
        amountOut: quoted.quote.amountOut.toString(),
        calldata: quoted.quote.calldata,
        router: quoted.quote.route.router,
        value: quoted.quote.value.toString(),
      },
    );

    await this.#emit('execution_started', {
      decisionId: signal.decisionId,
      payload: {
        quoteId: quoted.quoteId,
        runId: execution.runId,
        workflowId: execution.workflowId,
        status: execution.status,
        txHash: execution.txHash,
        gasUsed: execution.gasUsed,
        retryCount: execution.retryCount,
        logs: execution.logs,
      },
    });

    return execution;
  }

  async pollExecution(
    signal: RuntimeSignalContext & { decisionStorageRoot: string },
    execution: Awaited<ReturnType<AgentRuntime['execute']>>,
  ) {
    const settled = await this.#deps.keeperHub.pollExecution(
      execution.workflowId,
      execution.runId,
    );
    await this.#emit('execution_settled', {
      state: 'Settled',
      decisionId: signal.decisionId,
      payload: {
        runId: settled.runId,
        workflowId: settled.workflowId,
        status: settled.status,
        txHash: settled.txHash,
        gasUsed: settled.gasUsed,
        retryCount: settled.retryCount,
        logs: settled.logs,
      },
    });

    return settled;
  }

  async settle(
    signal: RuntimeSignalContext & { decisionStorageRoot: string },
    quoted: { quoteId: string; quote: Awaited<ReturnType<AgentRuntime['quote']>>['quote'] },
    execution: Awaited<ReturnType<AgentRuntime['pollExecution']>>,
  ) {
    this.#transition('Settled');

    const { priceUsd, balances } = await this.#readBalancesAndPrice();
    const preNav = signal.snapshot.balances.usdc + signal.snapshot.balances.weth * signal.snapshot.priceUsd;
    const navUsd = balances.usdc + balances.weth * priceUsd;
    const pnlDelta = Number((navUsd - preNav).toFixed(6));
    const fillAmount =
      signal.decision.signal === 'BUY'
        ? Number((balances.weth - signal.snapshot.balances.weth).toFixed(8))
        : Number((balances.usdc - signal.snapshot.balances.usdc).toFixed(6));

    const positions = {
      pair: signal.decision.assetPair,
      usdc: balances.usdc,
      weth: balances.weth,
      navUsd,
      lastRunId: execution.runId,
      lastTxHash: execution.txHash,
      updatedAt: new Date().toISOString(),
    };
    const navPoint = {
      ts: new Date().toISOString(),
      navUsd,
      pnlDelta,
    };

    const kvStreamId = this.#kvStreamId();
    const existingNav = await this.#deps.ogStorage.kvGet(
      this.#deps.config.handle,
      kvStreamId,
      'nav',
    );
    const navHistory = parseNavHistory(existingNav);
    navHistory.push(navPoint);

    await this.#deps.ogStorage.kvSet(
      this.#deps.config.handle,
      kvStreamId,
      'positions',
      JSON.stringify(positions),
    );
    await this.#deps.ogStorage.kvSet(
      this.#deps.config.handle,
      kvStreamId,
      'nav',
      JSON.stringify(navHistory),
    );

    return {
      quoted,
      execution,
      positions,
      navUsd,
      pnlDelta,
      fillAmount,
      postBalances: balances,
      priceUsd,
    };
  }

  async persistTradeRecord(
    signal: RuntimeSignalContext & { decisionStorageRoot: string; teeStatus: 'pending' | 'skipped' },
    quoted: { quoteId: string; quote: Awaited<ReturnType<AgentRuntime['quote']>>['quote'] },
    execution: Awaited<ReturnType<AgentRuntime['pollExecution']>>,
    settlement: Awaited<ReturnType<AgentRuntime['settle']>>,
  ) {
    const tradeId = `${signal.decisionId}:trade`;
    const upload = await this.#deps.ogStorage.uploadTradeFile(
      this.#deps.config.handle,
      `${tradeId}.json`,
      JSON.stringify(
        {
          tradeId,
          decisionId: signal.decisionId,
          decisionStorageRoot: signal.decisionStorageRoot,
          quote: quoted.quote,
          execution,
          settlement,
          teeStatus: signal.teeStatus,
        },
        null,
        2,
      ),
    );

    await this.#emit('trade_recorded', {
      state: 'Broadcasting',
      decisionId: signal.decisionId,
      tradeId,
      payload: {
        executionRunId: execution.runId,
        storageRoot: upload.rootHash,
        fillAmount: settlement.fillAmount.toString(),
        pnlDelta: settlement.pnlDelta.toString(),
        navUsd: settlement.navUsd.toString(),
        positions: settlement.positions,
        txHash: execution.txHash,
        teeStatus: signal.teeStatus,
      },
    });

    return {
      tradeId,
      storageRoot: upload.rootHash,
    };
  }

  #transition(next: Parameters<typeof transitionState>[1]) {
    this.#state = transitionState(this.#state, next);
  }

  async #emit(
    type: Parameters<typeof buildInternalEvent>[0]['type'],
    args: {
      state?: Parameters<typeof buildInternalEvent>[0]['state'];
      payload?: Record<string, unknown>;
      decisionId?: string;
      tradeId?: string;
    },
  ) {
    await this.#deps.apiClient.postInternalEvent(
      buildInternalEvent({
        type,
        agentHandle: this.#deps.config.handle,
        state: args.state ?? this.#state,
        payload: args.payload,
        decisionId: args.decisionId,
        tradeId: args.tradeId,
      }),
    );
  }

  #strategy(): StrategySnapshot {
    return {
      name: `${this.#deps.config.style}-phase-1`,
      version: 'v1',
      params: {
        cadenceSec: 10,
        pair: 'USDC/WETH',
        minConfidence: this.#deps.config.style === 'cycle' ? 0.6 : 0.7,
        maxTradeUsd: this.#deps.config.style === 'cycle' ? 50 : 25,
        monitorSource: 'uniswap_quote_sell_0.001_weth',
      },
    };
  }

  #updateIndicators(priceUsd: number) {
    this.#priceHistory.push(priceUsd);
    if (this.#priceHistory.length > 15) {
      this.#priceHistory.shift();
    }

    const previous = this.#priceHistory.at(-2) ?? priceUsd;
    const momentum = previous === 0 ? 0 : Number((((priceUsd - previous) / previous) * 100).toFixed(4));
    const rsi = computeRsi(this.#priceHistory);

    return { rsi, momentum };
  }

  async #readBalancesAndPrice() {
    const [quote, wethBalance, usdcBalance] = await Promise.all([
      this.#deps.uniswap.quote({
        pair: 'USDC/WETH',
        signal: 'SELL',
        amountIn: MONITOR_WETH_SAMPLE,
        recipient: this.#deps.config.walletAddress as `0x${string}`,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
      }),
      publicClient.readContract({
        address: contracts.weth as `0x${string}`,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [this.#deps.config.walletAddress as `0x${string}`],
      }),
      publicClient.readContract({
        address: contracts.usdc as `0x${string}`,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [this.#deps.config.walletAddress as `0x${string}`],
      }),
    ]);

    return {
      priceUsd:
        Number(formatUnits(quote.amountOut, USDC_DECIMALS)) /
        Number(formatUnits(MONITOR_WETH_SAMPLE, WETH_DECIMALS)),
      balances: {
        usdc: Number(formatUnits(usdcBalance, USDC_DECIMALS)),
        weth: Number(formatUnits(wethBalance, WETH_DECIMALS)),
      },
    };
  }

  #kvStreamId() {
    if (!OG_KV_STREAM_ID) {
      throw new Error('OG_KV_STREAM_ID is required for position and NAV writes');
    }

    return OG_KV_STREAM_ID;
  }
}

function sha256(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function computeRsi(prices: number[]) {
  if (prices.length < 2) {
    return 50;
  }

  let gains = 0;
  let losses = 0;
  for (let index = 1; index < prices.length; index += 1) {
    const current = prices[index];
    const previous = prices[index - 1];
    if (current === undefined || previous === undefined) {
      continue;
    }

    const delta = current - previous;
    if (delta > 0) {
      gains += delta;
    } else {
      losses += Math.abs(delta);
    }
  }

  if (losses === 0) {
    return gains === 0 ? 50 : 100;
  }

  const rs = gains / losses;
  return Number((100 - 100 / (1 + rs)).toFixed(2));
}

function summarizeInference(inference: RuntimeSignalContext['inference']) {
  if (inference.kind === 'rate_limited') {
    return {
      kind: inference.kind,
      cached: inference.cached,
      reason: inference.reason,
      limiterReason: inference.limiterReason,
      retryAfterMs: inference.retryAfterMs,
    };
  }

  return {
    kind: inference.kind,
    cached: inference.cached,
    meta: inference.meta,
    teeStatus: inference.teeStatus,
  };
}

function toTradeAmount(
  signal: RuntimeSignalContext['decision']['signal'],
  sizeUsd: number,
  priceUsd: number,
) {
  if (signal === 'BUY') {
    return BigInt(Math.max(1, Math.round(sizeUsd * 10 ** USDC_DECIMALS)));
  }

  const wethAmount = priceUsd <= 0 ? 0 : sizeUsd / priceUsd;
  return BigInt(Math.max(1, Math.round(wethAmount * 10 ** WETH_DECIMALS)));
}

function parseNavHistory(raw: string | null) {
  if (!raw) {
    return [] as Array<{ ts: string; navUsd: number; pnlDelta: number }>;
  }

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
