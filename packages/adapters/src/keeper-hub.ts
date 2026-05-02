type AuthFormat = 'bearer' | 'x-api-key';
type NormalizedKeeperHubStatus =
  | 'queued'
  | 'running'
  | 'success'
  | 'failed'
  | 'completed'
  | 'unknown';

export interface KeeperHubTriggerResult {
  runId: string;
  workflowId: string;
  status: NormalizedKeeperHubStatus;
  txHash: string | null;
  gasUsed: string | null;
  retryCount: number;
  logs: unknown[];
  raw: Record<string, unknown>;
}

export interface KeeperHubPollOptions {
  intervalMs?: number;
  timeoutMs?: number;
}

export interface KeeperHubAdapter {
  triggerWorkflow(workflowId: string, input: Record<string, unknown>): Promise<KeeperHubTriggerResult>;
  pollExecution(
    workflowId: string,
    runId: string,
    options?: KeeperHubPollOptions,
  ): Promise<KeeperHubTriggerResult>;
}

interface KeeperHubAdapterOptions {
  apiKey?: string;
  apiUrl?: string;
  authFormat?: AuthFormat;
}

const DEFAULT_KH_API_URL = 'https://app.keeperhub.com/api';
const TERMINAL_STATUSES = new Set<NormalizedKeeperHubStatus>(['success', 'failed', 'completed']);

export class KeeperHubAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KeeperHubAuthError';
  }
}

export class RealKeeperHubAdapter implements KeeperHubAdapter {
  readonly #apiKey: string;
  readonly #apiUrl: string;
  readonly #forcedAuthFormat?: AuthFormat;
  #authFormat: AuthFormat | null = null;

  constructor(options: KeeperHubAdapterOptions = {}) {
    this.#apiKey = options.apiKey ?? process.env.KH_API_KEY ?? '';
    this.#apiUrl = options.apiUrl ?? process.env.KH_API_URL ?? process.env.KH_BASE_URL ?? DEFAULT_KH_API_URL;
    this.#forcedAuthFormat = options.authFormat;

    if (!this.#apiKey) {
      throw new KeeperHubAuthError('KH_API_KEY is required');
    }
  }

  async triggerWorkflow(
    workflowId: string,
    input: Record<string, unknown>,
  ): Promise<KeeperHubTriggerResult> {
    const headers = await this.#getHeaders();
    let response = await this.#postExecute(workflowId, headers, { input });

    if ((response.status === 400 || response.status === 422) && Object.keys(input).length === 0) {
      response = await this.#postExecute(workflowId, headers, {});
    }

    const payload = await parseJsonResponse(response);
    return normalizeExecutionPayload(workflowId, payload);
  }

  async pollExecution(
    workflowId: string,
    runId: string,
    options: KeeperHubPollOptions = {},
  ): Promise<KeeperHubTriggerResult> {
    const headers = await this.#getHeaders();
    const timeoutMs = options.timeoutMs ?? 60_000;
    const intervalMs = options.intervalMs ?? 2_000;
    const deadline = Date.now() + timeoutMs;

    let last: KeeperHubTriggerResult | null = null;
    while (Date.now() < deadline) {
      const response = await this.#getExecutionStatus(runId, workflowId, headers);
      const payload = await parseJsonResponse(response);
      last = normalizeExecutionPayload(workflowId, payload, runId);
      if (TERMINAL_STATUSES.has(last.status)) {
        return last;
      }

      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }

    return last ?? {
      runId,
      workflowId,
      status: 'unknown',
      txHash: null,
      gasUsed: null,
      retryCount: 0,
      logs: [],
      raw: {},
    };
  }

  async #getHeaders() {
    const format = this.#forcedAuthFormat ?? this.#authFormat ?? (await this.#negotiateAuth());
    this.#authFormat = format;
    return buildHeaders(this.#apiKey, format);
  }

  async #postExecute(
    workflowId: string,
    headers: HeadersInit,
    body: Record<string, unknown>,
  ) {
    const primary = await fetch(`${this.#apiUrl}/workflow/${workflowId}/execute`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (primary.status !== 404) {
      return primary;
    }

    return fetch(`${this.#apiUrl}/workflows/${workflowId}/execute`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  }

  async #getExecutionStatus(runId: string, workflowId: string, headers: HeadersInit) {
    const primary = await fetch(`${this.#apiUrl}/workflows/executions/${runId}/status`, {
      headers,
    });
    if (primary.status !== 404) {
      return primary;
    }

    return fetch(`${this.#apiUrl}/workflows/${workflowId}/executions/${runId}`, {
      headers,
    });
  }

  async #negotiateAuth(): Promise<AuthFormat> {
    for (const candidate of ['bearer', 'x-api-key'] as const) {
      const response = await fetch(`${this.#apiUrl}/chains`, {
        headers: buildHeaders(this.#apiKey, candidate),
      }).catch(() => null);

      if (!response) {
        continue;
      }

      if (response.status === 200 || response.status === 404) {
        return candidate;
      }
    }

    throw new KeeperHubAuthError(
      'Neither Bearer nor X-API-Key authentication worked for KeeperHub',
    );
  }
}

type MockScenario = 'success' | 'failed';

interface MockKeeperHubAdapterOptions {
  scenario?: MockScenario;
}

export class MockKeeperHubAdapter implements KeeperHubAdapter {
  readonly #scenario: MockScenario;
  #counter = 0;

  constructor(options: MockKeeperHubAdapterOptions = {}) {
    this.#scenario = options.scenario ?? 'success';
  }

  async triggerWorkflow(
    workflowId: string,
    input: Record<string, unknown>,
  ): Promise<KeeperHubTriggerResult> {
    this.#counter += 1;
    return {
      runId: `mock-run-${this.#counter}`,
      workflowId,
      status: 'running',
      txHash: null,
      gasUsed: null,
      retryCount: 0,
      logs: [{ phase: 'trigger', input }],
      raw: { mock: true, phase: 'trigger', input },
    };
  }

  async pollExecution(
    workflowId: string,
    runId: string,
  ): Promise<KeeperHubTriggerResult> {
    const successful = this.#scenario === 'success';
    return {
      runId,
      workflowId,
      status: successful ? 'success' : 'failed',
      txHash: successful ? `0x${'cd'.repeat(32)}` : null,
      gasUsed: successful ? '175000' : null,
      retryCount: successful ? 0 : 2,
      logs: [{ phase: 'poll', result: this.#scenario }],
      raw: { mock: true, phase: 'poll', result: this.#scenario },
    };
  }
}

function buildHeaders(apiKey: string, format: AuthFormat): HeadersInit {
  return format === 'bearer'
    ? { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
    : { 'X-API-Key': apiKey, 'Content-Type': 'application/json' };
}

async function parseJsonResponse(response: Response) {
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`KeeperHub request failed (${response.status}): ${text}`);
  }

  if (!text.trim()) {
    return {};
  }

  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { rawText: text } as Record<string, unknown>;
  }
}

function normalizeExecutionPayload(
  workflowId: string,
  payload: Record<string, unknown>,
  fallbackRunId?: string,
): KeeperHubTriggerResult {
  const execution = asRecord(payload.execution);
  const gas = asRecord(payload.gas);
  const runId =
    asString(payload.runId) ??
    asString(payload.executionId) ??
    asString(payload.id) ??
    asString(execution?.id) ??
    fallbackRunId ??
    'unknown';
  const rawStatus =
    asString(payload.status) ??
    asString(payload.executionStatus) ??
    asString(execution?.status) ??
    'unknown';
  return {
    runId,
    workflowId,
    status: normalizeStatus(rawStatus),
    txHash:
      asString(payload.txHash) ??
      asString(payload.tx_hash) ??
      asString(payload.transactionHash) ??
      null,
    gasUsed:
      asString(payload.gasUsed) ??
      asString(payload.gas_used) ??
      asString(gas?.used) ??
      null,
    retryCount: asNumber(payload.retryCount) ?? asNumber(payload.retry_count) ?? 0,
    logs: Array.isArray(payload.logs) ? payload.logs : [],
    raw: payload,
  };
}

function normalizeStatus(status: string): NormalizedKeeperHubStatus {
  const value = status.toLowerCase();
  if (value === 'queued' || value === 'pending') {
    return 'queued';
  }
  if (value === 'running' || value === 'processing' || value === 'in_progress') {
    return 'running';
  }
  if (value === 'success' || value === 'settled') {
    return 'success';
  }
  if (value === 'failed' || value === 'error') {
    return 'failed';
  }
  if (value === 'completed' || value === 'complete') {
    return 'completed';
  }

  return 'unknown';
}

function asString(value: unknown) {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown) {
  return typeof value === 'number' ? value : null;
}

function asRecord(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
