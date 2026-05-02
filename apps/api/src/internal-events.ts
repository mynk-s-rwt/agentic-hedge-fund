import type { Hono } from 'hono';
import { ZodError } from 'zod';

import { InternalEventSchema } from '@prima/shared';

import { db, nowTs } from './db';

const insertEvent = db.prepare(
  `INSERT INTO events (agent_handle, type, payload, ts) VALUES (?, ?, ?, ?)`,
);

const updateAgentStatus = db.prepare(
  `UPDATE agents SET status = ? WHERE handle = ?`,
);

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

    return c.json({ ok: true, accepted: true }, 202);
  });
}
