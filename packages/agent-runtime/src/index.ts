import { createHash } from 'node:crypto';

import contracts from '../../../config/contracts.sepolia.json';

import {
  type AssetPair,
  type MarketSnapshot,
  type RiskCheckResult,
  type StrategySnapshot,
} from '@prima/shared';
import { erc20Abi, createPublicClient, formatEther, formatUnits, http, parseAbi } from 'viem';

import { buildInternalEvent, outcomeToEventPayload, resetToMonitoring, transitionState } from './fsm';
import type {
  AgentRuntimeDeps,
  AgentRuntimeTickResult,
  PersistedOutcomeMarker,
  Phase1RuntimeState,
  RuntimeReadyForExecutionResult,
  RuntimeRiskBlockedResult,
  RuntimeSignalContext,
} from './types';

const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL ?? contracts.rpcUrl;
const MONITOR_WETH_SAMPLE = 10n ** 15n;
const WETH_DECIMALS = 18;
const USDC_DECIMALS = 6;
const POOL_ABI = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96,int24 tick,uint16 observationIndex,uint16 observationCardinality,uint16 observationCardinalityNext,uint8 feeProtocol,bool unlocked)',
]);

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

      if (signal.decision.signal === 'HOLD') {
        return await this.recordHold(signal);
      }

      const risk = await this.riskCheck(snapshot, signal);
      if (!risk.ok) {
        return await this.recordRiskBlocked(signal, risk);
      }

      this.#transition('Quoting');
      await this.#emit('risk_passed', {
        decisionId: signal.decisionId,
        payload: {
          signal: signal.decision.signal,
          confidence: signal.decision.confidence,
          snapshotHash: signal.snapshotHash,
        },
      });

      return {
        kind: 'ready_for_execution',
        state: this.#state,
        decisionId: signal.decisionId,
        snapshotHash: signal.snapshotHash,
        risk,
      } satisfies RuntimeReadyForExecutionResult;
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

    const [quote, ethBalance, usdcBalance] = await Promise.all([
      this.#deps.uniswap.quote({
        pair: 'USDC/WETH',
        signal: 'SELL',
        amountIn: MONITOR_WETH_SAMPLE,
        recipient: this.#deps.config.walletAddress as `0x${string}`,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
      }),
      publicClient.getBalance({
        address: this.#deps.config.walletAddress as `0x${string}`,
      }),
      publicClient.readContract({
        address: contracts.usdc as `0x${string}`,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [this.#deps.config.walletAddress as `0x${string}`],
      }),
    ]);

    const priceUsd = Number(formatUnits(quote.amountOut, USDC_DECIMALS)) / Number(formatUnits(MONITOR_WETH_SAMPLE, WETH_DECIMALS));
    const { rsi, momentum } = this.#updateIndicators(priceUsd);
    const snapshot = {
      pair: 'USDC/WETH' as AssetPair,
      ts: new Date().toISOString(),
      priceUsd,
      rsi,
      momentum,
      balances: {
        usdc: Number(formatUnits(usdcBalance, USDC_DECIMALS)),
        weth: Number(formatEther(ethBalance)),
      },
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
    const decision = inference.decision;

    if (inference.kind === 'decision') {
      inference.teeVerification
        .then(async (result) => {
          if (result.valid) {
            await this.#emit('tee_verified', {
              state: 'Signaling',
              decisionId,
              payload: {
                chatId: result.chatId,
                providerAddress: result.providerAddress,
              },
            });
          }
        })
        .catch(() => undefined);
    }

    await this.#emit('signal_received', {
      decisionId,
      payload: {
        signal: decision.signal,
        confidence: decision.confidence,
        snapshotHash,
        cached: inference.cached,
      },
    });

    return {
      decisionId,
      snapshot,
      snapshotHash,
      decision,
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
    await this.#emit('signal_received', {
      state: 'Signaling',
      decisionId: signal.decisionId,
      payload: outcomeToEventPayload('hold', {
        signal: signal.decision.signal,
        snapshotHash: signal.snapshotHash,
      }),
    });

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
