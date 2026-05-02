import { createZGComputeNetworkBroker } from '@0glabs/0g-serving-broker';
import { ethers } from 'ethers';
import OpenAI from 'openai';

import {
  AgentDecisionSchema,
  type AgentDecision,
  type MarketSnapshot,
  type OgComputeResponseMeta,
  type ProcessResponseFn,
} from '@prima/shared';

import {
  OG_COMPUTE_LIMITS,
  TokenBucketLimiter,
  type TokenBucketAcquireResult,
} from './token-bucket';

export interface OGComputeMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface OGComputeInferenceRequest {
  messages: OGComputeMessage[];
  model?: string;
  responseSchema?: object;
  marketSnapshot?: MarketSnapshot;
}

export interface OGComputeVerificationResult {
  status: 'verified' | 'failed';
  valid: boolean;
  providerAddress: string;
  chatId: string;
  error?: string;
}

export interface OGComputeDecisionResult {
  kind: 'decision';
  cached: false;
  decision: AgentDecision;
  rawContent: string;
  meta: OgComputeResponseMeta;
  teeStatus: 'pending';
  teeVerification: Promise<OGComputeVerificationResult>;
}

export interface OGComputeRateLimitedResult {
  kind: 'rate_limited';
  cached: true;
  reason: 'inference_rate_limited';
  decision: AgentDecision;
  limiterReason: 'rate_limited' | 'concurrency_limited' | 'provider_rate_limited';
  retryAfterMs: number;
  teeStatus: 'skipped';
}

export type OGComputeInferenceResult = OGComputeDecisionResult | OGComputeRateLimitedResult;

export interface OGComputeAdapter {
  init(): Promise<void>;
  infer(request: OGComputeInferenceRequest): Promise<OGComputeInferenceResult>;
}

export class OGComputeInitError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'OGComputeInitError';
  }
}

interface OGComputeAdapterOptions {
  rpcUrl?: string;
  providerAddress?: string;
  privateKey?: string;
  model?: string;
  fundingAmount?: bigint;
  limiter?: TokenBucketLimiter;
}

interface ResolvedComputeService {
  providerAddress: string;
  endpoint: string;
  model: string;
}

type Broker = Awaited<ReturnType<typeof createZGComputeNetworkBroker>>;

const sharedComputeLimiter = new TokenBucketLimiter(OG_COMPUTE_LIMITS);

export class RealOGComputeAdapter implements OGComputeAdapter {
  readonly #rpcUrl: string;
  readonly #providerAddress: string;
  readonly #privateKey: string;
  readonly #model?: string;
  readonly #fundingAmount: bigint;
  readonly #limiter: TokenBucketLimiter;

  #brokerPromise: Promise<Broker> | null = null;
  #service: ResolvedComputeService | null = null;
  #lastDecision: AgentDecision | null = null;

  constructor(options: OGComputeAdapterOptions = {}) {
    this.#rpcUrl = options.rpcUrl ?? process.env.OG_RPC_URL ?? 'https://evmrpc-testnet.0g.ai';
    this.#providerAddress =
      options.providerAddress ??
      process.env.OG_COMPUTE_PROVIDER_ADDRESS ??
      process.env.OG_PROVIDER_ADDRESS ??
      '';
    this.#privateKey =
      options.privateKey ??
      process.env.OG_COMPUTE_PRIVATE_KEY ??
      process.env.OG_BROKER_PRIVATE_KEY ??
      '';
    this.#model = options.model;
    this.#fundingAmount = options.fundingAmount ?? ethers.parseEther('1');
    this.#limiter = options.limiter ?? sharedComputeLimiter;
  }

  async init() {
    if (!this.#providerAddress) {
      throw new OGComputeInitError('OG_COMPUTE_PROVIDER_ADDRESS is required');
    }

    if (!this.#privateKey) {
      throw new OGComputeInitError('OG_COMPUTE_PRIVATE_KEY is required');
    }

    const broker = await this.#getBroker();

    try {
      await broker.ledger.addLedger(3);
    } catch {
      // addLedger is idempotent in practice; the existing-ledger case is expected.
    }

    try {
      await broker.inference.acknowledgeProviderSigner(this.#providerAddress);
    } catch {
      // The provider may already be acknowledged for this ledger.
    }

    try {
      await broker.ledger.transferFund(this.#providerAddress, 'inference', this.#fundingAmount);
    } catch {
      // Existing provider funding is acceptable for the Phase 1 bootstrap path.
    }

    try {
      const service = await broker.inference.getServiceMetadata(this.#providerAddress);
      this.#service = {
        providerAddress: this.#providerAddress,
        endpoint: service.endpoint,
        model: this.#model ?? service.model,
      };
    } catch (error) {
      throw new OGComputeInitError(
        '0G compute bootstrap failed: provider metadata unavailable after ledger/provider setup',
        { cause: error },
      );
    }
  }

  async infer(request: OGComputeInferenceRequest): Promise<OGComputeInferenceResult> {
    const service = this.#service;
    if (!service) {
      throw new OGComputeInitError('OG compute adapter must be initialized before infer()');
    }

    const acquire = this.#limiter.tryAcquire();
    if (!acquire.ok) {
      return this.#rateLimitedFallback(acquire);
    }

    try {
      const broker = await this.#getBroker();
      const authQuery = serializeMessagesForAuth(request.messages);
      const headers = await broker.inference.getRequestHeaders(service.providerAddress, authQuery);
      const requestHeaders = { ...(headers as unknown as Record<string, string>) };
      const client = new OpenAI({ baseURL: service.endpoint, apiKey: '' });

      const completion = await client.chat.completions.create(
        {
          model: request.model ?? service.model,
          messages: request.messages,
          ...(request.responseSchema ? { response_format: { type: 'json_object' } } : {}),
        } as never,
        { headers: requestHeaders },
      );

      const rawContent = extractTextContent(completion.choices[0]?.message?.content);
      const chatId = completion.id;
      const decision = parseDecision(rawContent);
      this.#lastDecision = decision;

      const meta: OgComputeResponseMeta = {
        providerAddress: service.providerAddress,
        chatId,
        model: completion.model ?? request.model ?? service.model,
        endpoint: service.endpoint,
      };
      const teeVerification = this.#verifyDecision(
        broker.inference.processResponse.bind(broker.inference) as ProcessResponseFn,
        meta,
        rawContent,
      );
      teeVerification.catch(() => undefined);

      return {
        kind: 'decision',
        cached: false,
        decision,
        rawContent,
        meta,
        teeStatus: 'pending',
        teeVerification,
      };
    } catch (error) {
      if (isRateLimitedError(error)) {
        return this.#buildRateLimitedResult('provider_rate_limited', 2_000);
      }

      throw error;
    } finally {
      acquire.release();
    }
  }

  async #getBroker() {
    if (!this.#brokerPromise) {
      const provider = new ethers.JsonRpcProvider(this.#rpcUrl);
      const wallet = new ethers.Wallet(this.#privateKey, provider);
      this.#brokerPromise = createZGComputeNetworkBroker(wallet);
    }

    return this.#brokerPromise;
  }

  async #verifyDecision(
    processResponse: ProcessResponseFn,
    meta: OgComputeResponseMeta,
    content: string,
  ): Promise<OGComputeVerificationResult> {
    try {
      const valid = await processResponse(meta.providerAddress, meta.chatId, content);
      return {
        status: valid ? 'verified' : 'failed',
        valid,
        providerAddress: meta.providerAddress,
        chatId: meta.chatId,
      };
    } catch (error) {
      return {
        status: 'failed',
        valid: false,
        providerAddress: meta.providerAddress,
        chatId: meta.chatId,
        error: error instanceof Error ? error.message : 'unknown_tee_error',
      };
    }
  }

  #rateLimitedFallback(acquire: Extract<TokenBucketAcquireResult, { ok: false }>): OGComputeRateLimitedResult {
    return this.#buildRateLimitedResult(acquire.reason, acquire.retryAfterMs);
  }

  #buildRateLimitedResult(
    limiterReason: OGComputeRateLimitedResult['limiterReason'],
    retryAfterMs: number,
  ): OGComputeRateLimitedResult {
    return {
      kind: 'rate_limited',
      cached: true,
      reason: 'inference_rate_limited',
      limiterReason,
      decision: this.#lastDecision ?? buildHoldDecision('inference_rate_limited'),
      retryAfterMs,
      teeStatus: 'skipped',
    };
  }
}

type MockScenario = 'auto' | 'buy' | 'sell' | 'hold' | 'rate_limited';

interface MockOGComputeAdapterOptions {
  scenario?: MockScenario;
}

export class MockOGComputeAdapter implements OGComputeAdapter {
  readonly #scenario: MockScenario;
  #lastDecision: AgentDecision | null = null;
  #counter = 0;

  constructor(options: MockOGComputeAdapterOptions = {}) {
    this.#scenario = options.scenario ?? 'auto';
  }

  async init() {}

  async infer(request: OGComputeInferenceRequest): Promise<OGComputeInferenceResult> {
    const scenario = this.#resolveScenario(request.marketSnapshot);
    if (scenario === 'rate_limited') {
      return {
        kind: 'rate_limited',
        cached: true,
        reason: 'inference_rate_limited',
        limiterReason: 'provider_rate_limited',
        decision: this.#lastDecision ?? buildHoldDecision('inference_rate_limited'),
        retryAfterMs: 2_000,
        teeStatus: 'skipped',
      };
    }

    const decision =
      scenario === 'buy'
        ? buildTradeDecision('BUY', 'mock_buy_signal', 25)
        : scenario === 'sell'
          ? buildTradeDecision('SELL', 'mock_sell_signal', 25)
          : buildHoldDecision('mock_hold_signal');

    this.#lastDecision = decision;
    this.#counter += 1;

    return {
      kind: 'decision',
      cached: false,
      decision,
      rawContent: JSON.stringify(decision),
      meta: {
        providerAddress: 'mock-provider',
        chatId: `mock-chat-${this.#counter}`,
        model: 'mock-qwen3.6-plus',
        endpoint: 'mock://0g-compute',
      },
      teeStatus: 'pending',
      teeVerification: Promise.resolve({
        status: 'verified',
        valid: true,
        providerAddress: 'mock-provider',
        chatId: `mock-chat-${this.#counter}`,
      }),
    };
  }

  #resolveScenario(snapshot?: MarketSnapshot): MockScenario {
    if (this.#scenario !== 'auto') {
      return this.#scenario;
    }

    if (!snapshot) {
      return 'hold';
    }

    if (snapshot.rsi <= 30) {
      return 'buy';
    }

    if (snapshot.rsi >= 70) {
      return 'sell';
    }

    return 'hold';
  }
}

function serializeMessagesForAuth(messages: OGComputeMessage[]) {
  return messages.map((message) => `${message.role}: ${message.content}`).join('\n\n');
}

function extractTextContent(content: string | OpenAI.Chat.Completions.ChatCompletionMessageParam['content']) {
  if (typeof content === 'string') {
    return content;
  }

  if (!content) {
    return '';
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : 'text' in part ? part.text : ''))
      .join('');
  }

  return '';
}

function parseDecision(content: string) {
  const parsed = tryParseDecision(content);
  if (parsed) {
    return parsed;
  }

  throw new Error('0G inference response did not match AgentDecision schema');
}

function tryParseDecision(content: string) {
  const candidates = [content, extractJsonCodeBlock(content)].filter(Boolean) as string[];
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      const parsed = AgentDecisionSchema.safeParse(value);
      if (parsed.success) {
        return parsed.data;
      }
    } catch {
      // Ignore malformed candidates and continue to the next parse strategy.
    }
  }

  return null;
}

function extractJsonCodeBlock(content: string) {
  const match = content.match(/```json\s*([\s\S]*?)```/i) ?? content.match(/```\s*([\s\S]*?)```/i);
  return match?.[1]?.trim() ?? null;
}

function buildTradeDecision(signal: 'BUY' | 'SELL', reasoning: string, sizeUsd: number): AgentDecision {
  return {
    signal,
    confidence: 0.7,
    reasoning,
    assetPair: 'USDC/WETH',
    sizeUsd,
  };
}

function buildHoldDecision(reasoning: string): AgentDecision {
  return {
    signal: 'HOLD',
    confidence: 0,
    reasoning,
    assetPair: 'USDC/WETH',
    sizeUsd: 0,
  };
}

function isRateLimitedError(error: unknown) {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const status = 'status' in error ? error.status : undefined;
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
  return status === 429 || message.includes('429');
}
