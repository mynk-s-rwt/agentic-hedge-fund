import { Hono } from 'hono';

import { registerInternalEventRoutes } from './internal-events';
import { runMigrations } from './migrate';
import { registerAgentRoutes } from './routes/agents';
import { registerTradeRoutes } from './routes/trades';

const app = new Hono();

runMigrations();

app.get('/healthz', (c) => c.json({ ok: true, service: 'prima-api' }));
registerInternalEventRoutes(app);
registerAgentRoutes(app);
registerTradeRoutes(app);

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
};
