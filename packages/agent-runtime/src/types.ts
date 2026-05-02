import type { check } from '@prima/risk-engine';
import type { AgentDecision, Agent, InternalEvent, MarketSnapshot, RiskCheckResult } from '@prima/shared';
import type {
  KeeperHubAdapter,
  OGComputeAdapter,
  OGComputeInferenceResult,
  OGStorageAdapter,
  UniswapAdapter,
} from '@prima/adapters';

export type Phase1RuntimeState =
  | 'Idle'
  | 'Monitoring'
  | 'Signaling'
  | 'RiskChecking'
  | 'Quoting'
  | 'Executing'
  | 'Settled'
  | 'Broadcasting'
  | 'Paused';

export type PersistedOutcomeMarker = 'hold' | 'risk_blocked';

export interface AgentRuntimeDeps {
  config: Agent;
  prompt: string;
  ogCompute: OGComputeAdapter;
  ogStorage: OGStorageAdapter;
  uniswap: UniswapAdapter;
  keeperHub: KeeperHubAdapter;
  riskEngine: { check: typeof check };
  apiClient: { postInternalEvent(event: InternalEvent): Promise<void> };
}

export interface RuntimeSignalContext {
  decisionId: string;
  snapshot: MarketSnapshot;
  snapshotHash: string;
  decision: AgentDecision;
  inference: OGComputeInferenceResult;
}

export interface RuntimeHoldResult {
  kind: 'hold';
  outcome: 'hold';
  state: Phase1RuntimeState;
  decisionId: string;
  snapshotHash: string;
}

export interface RuntimeRiskBlockedResult {
  kind: 'risk_blocked';
  outcome: 'risk_blocked';
  state: Phase1RuntimeState;
  decisionId: string;
  snapshotHash: string;
  risk: RiskCheckResult & { ok: false };
}

export interface RuntimeReadyForExecutionResult {
  kind: 'ready_for_execution';
  state: Phase1RuntimeState;
  decisionId: string;
  snapshotHash: string;
  risk: RiskCheckResult & { ok: true };
}

export interface RuntimeSettledResult {
  kind: 'settled';
  state: Phase1RuntimeState;
  decisionId: string;
  executionRunId: string;
  tradeId: string;
  tradeStorageRoot: string;
}

export interface RuntimeBusyResult {
  kind: 'busy_skip';
  state: Phase1RuntimeState;
}

export type AgentRuntimeTickResult =
  | RuntimeBusyResult
  | RuntimeHoldResult
  | RuntimeRiskBlockedResult
  | RuntimeReadyForExecutionResult
  | RuntimeSettledResult;
