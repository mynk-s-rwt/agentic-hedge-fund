import {
  InternalEventSchema,
  type AgentStatus,
  type InternalEvent,
  type InternalEventType,
} from '@prima/shared';

import type { PersistedOutcomeMarker, Phase1RuntimeState } from './types';

export const PHASE1_STATES: Phase1RuntimeState[] = [
  'Idle',
  'Monitoring',
  'Signaling',
  'RiskChecking',
  'Quoting',
  'Executing',
  'Settled',
  'Broadcasting',
  'Paused',
];

const TRANSITIONS: Record<Phase1RuntimeState, Phase1RuntimeState[]> = {
  Idle: ['Monitoring', 'Paused'],
  Monitoring: ['Signaling', 'Paused'],
  Signaling: ['RiskChecking', 'Monitoring', 'Paused'],
  RiskChecking: ['Quoting', 'Monitoring', 'Paused'],
  Quoting: ['Executing', 'Monitoring', 'Paused'],
  Executing: ['Settled', 'Monitoring', 'Paused'],
  Settled: ['Broadcasting', 'Monitoring', 'Paused'],
  Broadcasting: ['Monitoring', 'Paused'],
  Paused: ['Monitoring', 'Idle'],
};

const STATUS_MAP: Record<Phase1RuntimeState, AgentStatus> = {
  Idle: 'idle',
  Monitoring: 'monitoring',
  Signaling: 'signaling',
  RiskChecking: 'risk_checking',
  Quoting: 'quoting',
  Executing: 'executing',
  Settled: 'settled',
  Broadcasting: 'broadcasting',
  Paused: 'paused',
};

export class IllegalTransitionError extends Error {
  constructor(from: Phase1RuntimeState, to: Phase1RuntimeState) {
    super(`Illegal Phase 1 state transition: ${from} -> ${to}`);
    this.name = 'IllegalTransitionError';
  }
}

export function transitionState(from: Phase1RuntimeState, to: Phase1RuntimeState) {
  if (!TRANSITIONS[from].includes(to)) {
    throw new IllegalTransitionError(from, to);
  }

  return to;
}

export function resetToMonitoring(from: Phase1RuntimeState) {
  if (from === 'Paused') {
    return from;
  }

  if (from === 'Monitoring') {
    return from;
  }

  return transitionState(from, 'Monitoring');
}

export function toAgentStatus(state: Phase1RuntimeState): AgentStatus {
  return STATUS_MAP[state];
}

export function buildInternalEvent(args: {
  type: InternalEventType;
  agentHandle: string;
  state: Phase1RuntimeState;
  payload?: Record<string, unknown>;
  decisionId?: string;
  tradeId?: string;
  ts?: string;
}): InternalEvent {
  return InternalEventSchema.parse({
    type: args.type,
    agentHandle: args.agentHandle,
    status: toAgentStatus(args.state),
    decisionId: args.decisionId,
    tradeId: args.tradeId,
    payload: args.payload ?? {},
    ts: args.ts ?? new Date().toISOString(),
  });
}

export function outcomeToEventPayload(
  outcome: PersistedOutcomeMarker,
  details: Record<string, unknown>,
) {
  return {
    outcome,
    ...details,
  };
}
