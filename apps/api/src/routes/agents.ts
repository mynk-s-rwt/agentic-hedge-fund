import type { Hono } from 'hono';

import { db, nowTs } from '../db';

const getAgent = db.prepare(`SELECT handle FROM agents WHERE handle = ?`);
const updateAgent = db.prepare(
  `UPDATE agents SET active = ?, status = ? WHERE handle = ?`,
);
const insertEvent = db.prepare(
  `INSERT INTO events (agent_handle, type, payload, ts) VALUES (?, ?, ?, ?)`,
);

function setAgentState(handle: string, active: number, status: 'monitoring' | 'paused') {
  const existing = getAgent.get(handle) as { handle: string } | null;
  if (!existing) {
    return false;
  }

  updateAgent.run(active, status, handle);
  insertEvent.run(
    handle,
    active ? 'agent_activated' : 'agent_paused',
    JSON.stringify({ handle, status }),
    nowTs(),
  );
  return true;
}

export function registerAgentRoutes(app: Hono) {
  app.post('/api/agents/:handle/activate', (c) => {
    const handle = c.req.param('handle');
    if (!setAgentState(handle, 1, 'monitoring')) {
      return c.json({ ok: false, error: 'agent_not_found' }, 404);
    }

    return c.json({ ok: true, handle, active: true, status: 'monitoring' });
  });

  app.post('/api/agents/:handle/pause', (c) => {
    const handle = c.req.param('handle');
    if (!setAgentState(handle, 0, 'paused')) {
      return c.json({ ok: false, error: 'agent_not_found' }, 404);
    }

    return c.json({ ok: true, handle, active: false, status: 'paused' });
  });
}
