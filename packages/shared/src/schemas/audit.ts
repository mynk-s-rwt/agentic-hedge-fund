import { z } from 'zod';

import { AssetPairSchema, SignalSchema } from './decision';

export const QuoteRecordSchema = z.object({
  id: z.string().min(1),
  pair: AssetPairSchema,
  signal: SignalSchema,
  amountIn: z.string().min(1),
  amountOut: z.string().min(1),
  route: z.record(z.string(), z.unknown()),
  calldata: z.string().min(1),
  gasEstimate: z.string().min(1),
  priceImpactPct: z.number().min(0),
  ts: z.string().min(1),
});

export const AuditOutcomeSchema = z.enum([
  'settled',
  'hold',
  'risk_blocked',
  'execution_failed',
  'tee_failed',
]);

export const AuditRowSchema = z.object({
  id: z.string().min(1),
  agentHandle: z.string().min(1),
  outcome: AuditOutcomeSchema,
  decisionId: z.string().min(1).nullable(),
  quoteId: z.string().min(1).nullable(),
  executionRunId: z.string().min(1).nullable(),
  tradeId: z.string().min(1).nullable(),
  axlBroadcastStatus: z.enum(['pending', 'sent', 'failed']).nullable(),
  axlBroadcastId: z.string().min(1).nullable(),
  ts: z.string().min(1),
});

export type QuoteRecord = z.infer<typeof QuoteRecordSchema>;
export type AuditOutcome = z.infer<typeof AuditOutcomeSchema>;
export type AuditRow = z.infer<typeof AuditRowSchema>;
