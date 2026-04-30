// 0G SDK Node sidecar — Pitfall C mitigation per .planning/phases/00-scaffold-sponsor-spikes/00-RESEARCH.md.
//
// This service exists for the case where @0glabs/0g-serving-broker or
// @0gfoundation/0g-ts-sdk fail under Bun (typically: native .node binding
// loads, fs/crypto edge cases, or Merkle tree segfaults).
//
// Phase 0 deliverable: scaffold + healthz route. The actual SDK-bridging
// route bodies are flagged TODO and will only be filled in Phase 1 IF the
// Bun-direct spike path failed. Otherwise this file stays inert.
//
// Default port: 9101 (separate from apps/api on 3000 and AXL daemons on 9002/9012).

import { Hono } from 'hono';

const app = new Hono();
const PORT = Number(process.env.OG_SIDECAR_PORT ?? 9101);

app.get('/healthz', (c) =>
  c.json({
    ok: true,
    service: 'prima-og-sidecar',
    port: PORT,
    bun: typeof Bun !== 'undefined' ? Bun.version : 'node',
  }),
);

// === Compute endpoints (filled in Phase 1 only if Bun-direct path failed) ===

app.post('/compute/inference', async (c) => {
  // TODO Phase 1: bridge to broker.inference.* if Bun spike failed under Bun.
  // Body shape: { provider, prompt, model? }
  // Returns: { chatId, content, model, endpoint }
  return c.json({ error: 'not_implemented_phase_0' }, 501);
});

app.post('/compute/verify', async (c) => {
  // TODO Phase 1: bridge to broker.inference.processResponse(provider, chatId, content).
  // Body shape: { provider, chatId, content }
  // Returns: { teeVerified: boolean }
  return c.json({ error: 'not_implemented_phase_0' }, 501);
});

// === Storage endpoints (filled in Phase 1 only if Bun-direct path failed) ===

app.post('/storage/file/upload', async (c) => {
  // TODO Phase 1: bridge to indexer.upload(...) with AES-256 encryption.
  // Body shape: { filePath, encryptionKey }
  // Returns: { rootHash }
  return c.json({ error: 'not_implemented_phase_0' }, 501);
});

app.post('/storage/file/download', async (c) => {
  // TODO Phase 1: bridge to indexer.downloadToBlob(rootHash, { decryption }).
  // Body shape: { rootHash, encryptionKey }
  // Returns: { sizeBytes, base64Content }
  return c.json({ error: 'not_implemented_phase_0' }, 501);
});

app.post('/storage/kv/set', async (c) => {
  // TODO Phase 1: bridge to Batcher.streamDataBuilder.set + .exec().
  // Body shape: { streamId, key, value }
  // Returns: { tx }
  return c.json({ error: 'not_implemented_phase_0' }, 501);
});

app.post('/storage/kv/get', async (c) => {
  // TODO Phase 1: bridge to KvClient.getValue.
  // Body shape: { streamId, key }
  // Returns: { value }
  return c.json({ error: 'not_implemented_phase_0' }, 501);
});

console.log(`[og-sidecar] scaffold on :${PORT} — Phase 0 inert, Phase 1 fills bodies if needed`);

export default {
  port: PORT,
  fetch: app.fetch,
};
