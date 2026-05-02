import type { Hono } from 'hono';
import { ZodError } from 'zod';

import { InternalEventSchema, type InternalEvent } from '@prima/shared';

import { db, nowTs } from './db';

const insertEvent = db.prepare(
  `INSERT INTO events (agent_handle, type, payload, ts) VALUES (?, ?, ?, ?)`,
);

const updateAgentStatus = db.prepare(
  `UPDATE agents SET status = ? WHERE handle = ?`,
);

const selectAuditRow = db.prepare(
  `SELECT outcome, trade_id FROM audit_rows WHERE id = ?`,
);

const upsertDecision = db.prepare(`
  INSERT INTO decisions (id, agent_handle, ts, signal, confidence, reasoning, chat_id, tee_verified, storage_root)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    signal = excluded.signal,
    confidence = excluded.confidence,
    reasoning = excluded.reasoning,
    chat_id = COALESCE(excluded.chat_id, decisions.chat_id),
    tee_verified = excluded.tee_verified,
    storage_root = COALESCE(excluded.storage_root, decisions.storage_root)
`);

const updateDecisionTee = db.prepare(`
  UPDATE decisions
  SET tee_verified = ?, chat_id = COALESCE(chat_id, ?)
  WHERE id = ?
`);

const upsertQuote = db.prepare(`
  INSERT INTO quotes (id, decision_id, amount_in, amount_out, route, price_impact, calldata, ts)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    amount_in = excluded.amount_in,
    amount_out = excluded.amount_out,
    route = excluded.route,
    price_impact = excluded.price_impact,
    calldata = excluded.calldata
`);

const upsertExecution = db.prepare(`
  INSERT INTO executions (run_id, decision_id, workflow_id, status, tx_hash, gas_used, retry_count, logs, started_at, finished_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(run_id) DO UPDATE SET
    status = excluded.status,
    tx_hash = COALESCE(excluded.tx_hash, executions.tx_hash),
    gas_used = COALESCE(excluded.gas_used, executions.gas_used),
    retry_count = excluded.retry_count,
    logs = COALESCE(excluded.logs, executions.logs),
    finished_at = COALESCE(excluded.finished_at, executions.finished_at)
`);

const upsertTrade = db.prepare(`
  INSERT INTO trades (id, agent_handle, decision_id, execution_run_id, storage_root, fill_amount, pnl_delta, ts)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    execution_run_id = excluded.execution_run_id,
    storage_root = excluded.storage_root,
    fill_amount = excluded.fill_amount,
    pnl_delta = excluded.pnl_delta
`);

const upsertAuditRow = db.prepare(`
  INSERT INTO audit_rows (id, agent_handle, outcome, decision_id, quote_id, execution_run_id, trade_id, axl_broadcast_status, axl_broadcast_id, ts)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    outcome = excluded.outcome,
    decision_id = COALESCE(excluded.decision_id, audit_rows.decision_id),
    quote_id = COALESCE(excluded.quote_id, audit_rows.quote_id),
    execution_run_id = COALESCE(excluded.execution_run_id, audit_rows.execution_run_id),
    trade_id = COALESCE(excluded.trade_id, audit_rows.trade_id),
    ts = excluded.ts
`);

export function registerInternalEventRoutes(app: Hono) {
  app.post('/internal/events', async (c) => {
    let event;
    try {
      const raw = await c.req.json();
      event = InternalEventSchema.parse(raw);
    } catch (error) {
      if (error instanceof ZodError) {
        return c.json({ ok: false, error: 'invalid_internal_event' }, 400);
      }

      if (error instanceof SyntaxError) {
        return c.json({ ok: false, error: 'invalid_json' }, 400);
      }

      throw error;
    }

    insertEvent.run(
      event.agentHandle,
      event.type,
      JSON.stringify({
        status: event.status ?? null,
        decisionId: event.decisionId ?? null,
        tradeId: event.tradeId ?? null,
        payload: event.payload,
        ts: event.ts,
      }),
      nowTs(),
    );

    if (event.status) {
      updateAgentStatus.run(event.status, event.agentHandle);
    }

    persistEventProjection(event);

    return c.json({ ok: true, accepted: true }, 202);
  });
}

function persistEventProjection(event: InternalEvent) {
  const payload = asRecord(event.payload);
  switch (event.type) {
    case 'signal_received':
      handleSignalReceived(event, payload);
      break;
    case 'tee_verified':
      handleTeeVerified(event, payload);
      break;
    case 'risk_blocked':
      handleRiskBlocked(event);
      break;
    case 'quote_received':
      handleQuoteReceived(event, payload);
      break;
    case 'execution_started':
      handleExecutionStarted(event, payload);
      break;
    case 'execution_settled':
      handleExecutionSettled(event, payload);
      break;
    case 'trade_recorded':
      handleTradeRecorded(event, payload);
      break;
    default:
      break;
  }
}

function handleSignalReceived(event: InternalEvent, payload: Record<string, unknown>) {
  if (!event.decisionId) {
    return;
  }

  upsertDecision.run(
    event.decisionId,
    event.agentHandle,
    toEventTs(event.ts),
    asString(payload.signal) ?? 'HOLD',
    asNumber(payload.confidence) ?? 0,
    asString(payload.reasoning) ?? '',
    asString(payload.chatId),
    asString(payload.teeStatus) === 'verified' ? 1 : 0,
    asString(payload.storageRoot),
  );

  upsertAuditRow.run(
    event.decisionId,
    event.agentHandle,
    asString(payload.outcome) === 'hold' ? 'hold' : 'pending',
    event.decisionId,
    null,
    null,
    null,
    'pending',
    null,
    toEventTs(event.ts),
  );
}

function handleTeeVerified(event: InternalEvent, payload: Record<string, unknown>) {
  if (!event.decisionId) {
    return;
  }

  const valid = asBoolean(payload.valid);
  updateDecisionTee.run(valid ? 1 : 0, asString(payload.chatId), event.decisionId);

  if (valid !== false) {
    return;
  }

  const existing = selectAuditRow.get(event.decisionId) as { outcome: string; trade_id: string | null } | null;
  if (!existing || existing.outcome === 'settled' || existing.outcome === 'hold' || existing.outcome === 'risk_blocked') {
    return;
  }

  upsertAuditRow.run(
    event.decisionId,
    event.agentHandle,
    'tee_failed',
    event.decisionId,
    null,
    null,
    existing.trade_id,
    'pending',
    null,
    toEventTs(event.ts),
  );
}

function handleRiskBlocked(event: InternalEvent) {
  if (!event.decisionId) {
    return;
  }

  upsertAuditRow.run(
    event.decisionId,
    event.agentHandle,
    'risk_blocked',
    event.decisionId,
    null,
    null,
    null,
    'pending',
    null,
    toEventTs(event.ts),
  );
}

function handleQuoteReceived(event: InternalEvent, payload: Record<string, unknown>) {
  if (!event.decisionId) {
    return;
  }

  const quoteId = asString(payload.quoteId) ?? `${event.decisionId}:quote`;
  upsertQuote.run(
    quoteId,
    event.decisionId,
    asString(payload.amountIn) ?? '0',
    asString(payload.amountOut) ?? '0',
    JSON.stringify(asRecord(payload.route) ?? {}),
    asNumber(payload.priceImpact),
    asString(payload.calldata) ?? '0x',
    toEventTs(event.ts),
  );

  upsertAuditRow.run(
    event.decisionId,
    event.agentHandle,
    'pending',
    event.decisionId,
    quoteId,
    null,
    null,
    'pending',
    null,
    toEventTs(event.ts),
  );
}

function handleExecutionStarted(event: InternalEvent, payload: Record<string, unknown>) {
  if (!event.decisionId) {
    return;
  }

  const runId = asString(payload.runId);
  if (!runId) {
    return;
  }

  upsertExecution.run(
    runId,
    event.decisionId,
    asString(payload.workflowId) ?? '',
    asString(payload.status) ?? 'running',
    asString(payload.txHash),
    asString(payload.gasUsed),
    asNumber(payload.retryCount) ?? 0,
    JSON.stringify(asArray(payload.logs)),
    toEventTs(event.ts),
    null,
  );

  upsertAuditRow.run(
    event.decisionId,
    event.agentHandle,
    'pending_settlement',
    event.decisionId,
    asString(payload.quoteId),
    runId,
    null,
    'pending',
    null,
    toEventTs(event.ts),
  );
}

function handleExecutionSettled(event: InternalEvent, payload: Record<string, unknown>) {
  if (!event.decisionId) {
    return;
  }

  const runId = asString(payload.runId);
  if (!runId) {
    return;
  }

  upsertExecution.run(
    runId,
    event.decisionId,
    asString(payload.workflowId) ?? '',
    asString(payload.status) ?? 'completed',
    asString(payload.txHash),
    asString(payload.gasUsed),
    asNumber(payload.retryCount) ?? 0,
    JSON.stringify(asArray(payload.logs)),
    toEventTs(event.ts),
    toEventTs(event.ts),
  );

  upsertAuditRow.run(
    event.decisionId,
    event.agentHandle,
    'pending_settlement',
    event.decisionId,
    null,
    runId,
    null,
    'pending',
    null,
    toEventTs(event.ts),
  );
}

function handleTradeRecorded(event: InternalEvent, payload: Record<string, unknown>) {
  if (!event.decisionId || !event.tradeId) {
    return;
  }

  upsertTrade.run(
    event.tradeId,
    event.agentHandle,
    event.decisionId,
    asString(payload.executionRunId) ?? '',
    asString(payload.storageRoot) ?? '',
    asString(payload.fillAmount) ?? '0',
    asString(payload.pnlDelta),
    toEventTs(event.ts),
  );

  upsertAuditRow.run(
    event.decisionId,
    event.agentHandle,
    'settled',
    event.decisionId,
    null,
    asString(payload.executionRunId),
    event.tradeId,
    'pending',
    null,
    toEventTs(event.ts),
  );
}

function toEventTs(ts: string) {
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : nowTs();
}

function asRecord(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown) {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown) {
  return typeof value === 'number' ? value : null;
}

function asBoolean(value: unknown) {
  return typeof value === 'boolean' ? value : null;
}

function asArray(value: unknown) {
  return Array.isArray(value) ? value : [];
}
