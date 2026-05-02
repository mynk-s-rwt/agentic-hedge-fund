import { z } from 'zod';

export const AgentStatusSchema = z.enum([
  'idle',
  'monitoring',
  'signaling',
  'risk_checking',
  'quoting',
  'executing',
  'settled',
  'broadcasting',
  'paused',
]);

export const InternalEventTypeSchema = z.enum([
  'monitor_tick',
  'signal_received',
  'tee_verified',
  'risk_passed',
  'risk_blocked',
  'quote_received',
  'execution_started',
  'execution_settled',
  'trade_recorded',
]);

export const InternalEventSchema = z.object({
  type: InternalEventTypeSchema,
  agentHandle: z.string().min(1),
  status: AgentStatusSchema.optional(),
  decisionId: z.string().min(1).optional(),
  tradeId: z.string().min(1).optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  ts: z.string().min(1),
});

export type AgentStatus = z.infer<typeof AgentStatusSchema>;
export type InternalEventType = z.infer<typeof InternalEventTypeSchema>;
export type InternalEvent = z.infer<typeof InternalEventSchema>;
