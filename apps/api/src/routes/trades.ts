import type { Hono } from 'hono';

import { db } from '../db';

const listTrades = db.prepare(`
  SELECT
    audit_rows.id,
    audit_rows.agent_handle,
    audit_rows.outcome,
    audit_rows.ts,
    decisions.signal,
    decisions.confidence,
    decisions.chat_id,
    decisions.tee_verified,
    decisions.storage_root AS decision_storage_root,
    quotes.id AS quote_id,
    quotes.amount_in,
    quotes.amount_out,
    quotes.price_impact,
    executions.run_id,
    executions.status AS execution_status,
    executions.tx_hash,
    executions.gas_used,
    trades.id AS trade_id,
    trades.storage_root AS trade_storage_root,
    trades.fill_amount,
    trades.pnl_delta
  FROM audit_rows
  LEFT JOIN decisions ON decisions.id = audit_rows.decision_id
  LEFT JOIN quotes ON quotes.id = audit_rows.quote_id
  LEFT JOIN executions ON executions.run_id = audit_rows.execution_run_id
  LEFT JOIN trades ON trades.id = audit_rows.trade_id
  ORDER BY audit_rows.ts DESC
  LIMIT ?
`);

export function registerTradeRoutes(app: Hono) {
  app.get('/api/trades', (c) => {
    const limit = Math.min(Number(c.req.query('limit') ?? '50'), 100);
    const rows = listTrades.all(Number.isFinite(limit) && limit > 0 ? limit : 50) as Array<
      Record<string, unknown>
    >;

    return c.json({
      ok: true,
      trades: rows,
    });
  });
}
