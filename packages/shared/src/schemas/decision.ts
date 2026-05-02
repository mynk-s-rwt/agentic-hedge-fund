import { z } from 'zod';

export const AssetPairSchema = z.literal('USDC/WETH');

export const SignalSchema = z.enum(['BUY', 'SELL', 'HOLD']);

export const BalanceSnapshotSchema = z.object({
  usdc: z.number().nonnegative(),
  weth: z.number().nonnegative(),
});

export const StrategySnapshotSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1).default('v1'),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

export const PeerLearningSchema = z.object({
  topic: z.string().min(1),
  confidence: z.number().min(0).max(1),
  observation: z.string().min(1),
  evidenceHash: z.string().min(1).optional(),
});

export const MarketSnapshotSchema = z.object({
  pair: AssetPairSchema,
  ts: z.string().min(1),
  priceUsd: z.number().positive(),
  rsi: z.number().min(0).max(100),
  momentum: z.number(),
  balances: BalanceSnapshotSchema,
  strategy: StrategySnapshotSchema,
  peerLearnings: z.array(PeerLearningSchema).default([]),
});

export const AgentDecisionSchema = z.object({
  signal: SignalSchema,
  confidence: z.number().min(0).max(1),
  reasoning: z.string().min(1),
  assetPair: AssetPairSchema,
  sizeUsd: z.number().nonnegative(),
}).superRefine((value, ctx) => {
  if (value.signal === 'HOLD' && value.sizeUsd !== 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'HOLD decisions must have sizeUsd = 0',
      path: ['sizeUsd'],
    });
  }

  if ((value.signal === 'BUY' || value.signal === 'SELL') && value.sizeUsd <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'BUY and SELL decisions must have sizeUsd > 0',
      path: ['sizeUsd'],
    });
  }
});

export const RiskReasonSchema = z.enum([
  'malformed_signal',
  'confidence_too_low',
  'trade_too_large',
  'insufficient_balance',
  'agent_paused',
  'disallowed_pair',
]);

export const RiskCheckResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    reason: z.null(),
    checks: z.array(z.string()).default(['passed']),
  }),
  z.object({
    ok: z.literal(false),
    reason: RiskReasonSchema,
    checks: z.array(z.string()).min(1),
  }),
]);

export type AssetPair = z.infer<typeof AssetPairSchema>;
export type Signal = z.infer<typeof SignalSchema>;
export type BalanceSnapshot = z.infer<typeof BalanceSnapshotSchema>;
export type StrategySnapshot = z.infer<typeof StrategySnapshotSchema>;
export type PeerLearning = z.infer<typeof PeerLearningSchema>;
export type MarketSnapshot = z.infer<typeof MarketSnapshotSchema>;
export type AgentDecision = z.infer<typeof AgentDecisionSchema>;
export type RiskReason = z.infer<typeof RiskReasonSchema>;
export type RiskCheckResult = z.infer<typeof RiskCheckResultSchema>;
