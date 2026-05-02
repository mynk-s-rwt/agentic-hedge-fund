import {
  AgentDecisionSchema,
  type AgentDecision,
  MarketSnapshotSchema,
  type MarketSnapshot,
  RiskCheckResultSchema,
  type RiskCheckResult,
} from '@prima/shared';

export interface RiskBalances {
  usdc: number;
  weth: number;
}

export interface RiskLimits {
  minConfidence: number;
  maxTradeUsd: number;
  allowedPair: 'USDC/WETH';
}

export interface RiskCheckInput {
  isActive: boolean;
  marketSnapshot: MarketSnapshot;
  decision: AgentDecision | unknown;
  balances: RiskBalances;
  limits: RiskLimits;
}

function fail(reason: Exclude<RiskCheckResult['reason'], null>, checks: string[]): RiskCheckResult {
  return RiskCheckResultSchema.parse({
    ok: false,
    reason,
    checks,
  });
}

function pass(): RiskCheckResult {
  return RiskCheckResultSchema.parse({
    ok: true,
    reason: null,
    checks: ['passed'],
  });
}

export function check(input: RiskCheckInput): RiskCheckResult {
  if (!input.isActive) {
    return fail('agent_paused', ['agent is paused']);
  }

  const marketResult = MarketSnapshotSchema.safeParse(input.marketSnapshot);
  const decisionResult = AgentDecisionSchema.safeParse(input.decision);

  if (!marketResult.success || !decisionResult.success) {
    return fail('malformed_signal', ['market snapshot or decision shape is invalid']);
  }

  const market = marketResult.data;
  const decision = decisionResult.data;

  if (decision.assetPair !== input.limits.allowedPair || market.pair !== input.limits.allowedPair) {
    return fail('disallowed_pair', ['pair is outside the Phase 1 USDC/WETH constraint']);
  }

  if (decision.confidence < input.limits.minConfidence) {
    return fail('confidence_too_low', ['confidence is below per-agent threshold']);
  }

  if (decision.signal === 'HOLD' && decision.sizeUsd !== 0) {
    return fail('malformed_signal', ['HOLD decisions must have zero trade size']);
  }

  if ((decision.signal === 'BUY' || decision.signal === 'SELL') && decision.sizeUsd <= 0) {
    return fail('malformed_signal', ['BUY and SELL decisions must have positive trade size']);
  }

  if (decision.sizeUsd > input.limits.maxTradeUsd) {
    return fail('trade_too_large', ['requested trade size exceeds per-agent limit']);
  }

  if (decision.signal === 'BUY' && input.balances.usdc < decision.sizeUsd) {
    return fail('insufficient_balance', ['insufficient USDC balance for requested BUY size']);
  }

  if (decision.signal === 'SELL') {
    const sellCapacityUsd = input.balances.weth * market.priceUsd;
    if (sellCapacityUsd < decision.sizeUsd) {
      return fail('insufficient_balance', ['insufficient WETH balance for requested SELL size']);
    }
  }

  return pass();
}
