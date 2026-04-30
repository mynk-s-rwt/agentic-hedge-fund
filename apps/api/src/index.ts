import { Hono } from 'hono';

const app = new Hono();

app.get('/healthz', (c) => c.json({ ok: true, service: 'prima-api' }));

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
};
