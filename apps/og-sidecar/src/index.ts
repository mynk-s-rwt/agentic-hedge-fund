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
import { Batcher, Indexer, KvClient, MemData, getFlowContract } from '@0gfoundation/0g-ts-sdk';
import { ethers } from 'ethers';

const app = new Hono();
const PORT = Number(process.env.OG_SIDECAR_PORT ?? 9101);
const OG_RPC_URL = process.env.OG_RPC_URL ?? 'https://evmrpc-testnet.0g.ai';
const OG_INDEXER_URL =
  process.env.OG_INDEXER_URL ?? 'https://indexer-storage-testnet-turbo.0g.ai';
const OG_KV_URL = process.env.OG_KV_URL ?? 'http://3.101.147.150:6789';
const OG_FLOW_ADDRESS = process.env.OG_FLOW_ADDRESS ?? '';
const OG_STORAGE_PRIVATE_KEY =
  process.env.OG_STORAGE_PRIVATE_KEY ?? process.env.OG_BROKER_PRIVATE_KEY ?? '';

const provider = new ethers.JsonRpcProvider(OG_RPC_URL);
const wallet = OG_STORAGE_PRIVATE_KEY
  ? new ethers.Wallet(OG_STORAGE_PRIVATE_KEY, provider)
  : null;
const indexer = new Indexer(OG_INDEXER_URL);
const kvClient = new KvClient(OG_KV_URL);
const flowContract = wallet && OG_FLOW_ADDRESS ? getFlowContract(OG_FLOW_ADDRESS, wallet) : null;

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
  const body = (await c.req.json()) as {
    keyPath?: string;
    base64Content?: string;
    encryptionKey?: string;
  };
  const keyPath = body.keyPath?.trim();
  const base64Content = body.base64Content?.trim();
  if (!wallet || !keyPath || !base64Content) {
    return c.json({ error: 'invalid_storage_upload_request' }, 400);
  }

  try {
    const encryptionKey = normalizeStorageEncryptionKey(body.encryptionKey);
    const file = new MemData(decodeBase64(base64Content));
    const [tx, error] = await indexer.upload(file, OG_RPC_URL, wallet, {
      encryption: { type: 'aes256', key: ethers.getBytes(encryptionKey) },
    });
    if (error) {
      throw error;
    }
    const singleUpload = toSingleUploadResult(tx);

    return c.json({
      keyPath,
      rootHash: singleUpload.rootHash,
      txHash: singleUpload.txHash,
    });
  } catch (error) {
    return c.json({ error: getErrorMessage(error) }, 500);
  }
});

app.post('/storage/file/download', async (c) => {
  const body = (await c.req.json()) as {
    keyPath?: string;
    rootHash?: string;
    encryptionKey?: string;
  };
  const keyPath = body.keyPath?.trim();
  const rootHash = body.rootHash?.trim();
  if (!keyPath || !rootHash) {
    return c.json({ error: 'invalid_storage_download_request' }, 400);
  }

  try {
    const encryptionKey = normalizeStorageEncryptionKey(body.encryptionKey);
    const [blob, error] = await indexer.downloadToBlob(rootHash, {
      proof: true,
      decryption: { symmetricKey: encryptionKey },
    });
    if (error) {
      throw error;
    }

    return c.json({
      keyPath,
      base64Content: Buffer.from(await blob.arrayBuffer()).toString('base64'),
    });
  } catch (error) {
    return c.json({ error: getErrorMessage(error) }, 500);
  }
});

app.post('/storage/kv/set', async (c) => {
  const body = (await c.req.json()) as {
    streamId?: string;
    key?: string;
    value?: string;
  };
  if (!flowContract || !wallet || !body.streamId || !body.key || body.value === undefined) {
    return c.json({ error: 'invalid_kv_set_request' }, 400);
  }

  try {
    const [nodes, nodeError] = await indexer.selectNodes(1);
    if (nodeError) {
      throw nodeError;
    }

    const batcher = new Batcher(1, nodes, flowContract, OG_RPC_URL);
    batcher.streamDataBuilder.set(
      body.streamId,
      ethers.toUtf8Bytes(body.key),
      ethers.toUtf8Bytes(body.value),
    );
    const [tx, execError] = await batcher.exec();
    if (execError) {
      throw execError;
    }

    return c.json({
      txHash: tx.txHash,
      key: body.key,
    });
  } catch (error) {
    return c.json({ error: getErrorMessage(error) }, 500);
  }
});

app.post('/storage/kv/get', async (c) => {
  const body = (await c.req.json()) as {
    streamId?: string;
    key?: string;
  };
  if (!body.streamId || !body.key) {
    return c.json({ error: 'invalid_kv_get_request' }, 400);
  }

  try {
    const value = await kvClient.getValue(
      body.streamId,
      ethers.encodeBase64(ethers.toUtf8Bytes(body.key)),
    );

    return c.json({
      value: value ? new TextDecoder().decode(Buffer.from(value.data, 'base64')) : null,
    });
  } catch (error) {
    return c.json({ error: getErrorMessage(error) }, 500);
  }
});

console.log(`[og-sidecar] scaffold on :${PORT} — Phase 0 inert, Phase 1 fills bodies if needed`);

export default {
  port: PORT,
  fetch: app.fetch,
};

function normalizeStorageEncryptionKey(raw: string | undefined) {
  const normalized = raw?.trim().replace(/^0x/i, '') ?? '';
  if (!/^[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new Error(
      'OG_STORAGE_ENCRYPTION_KEY must be exactly 64 hex chars (32 bytes) after optional 0x normalization',
    );
  }

  return `0x${normalized.toLowerCase()}`;
}

function decodeBase64(value: string) {
  return new Uint8Array(Buffer.from(value, 'base64'));
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'unknown_sidecar_error';
}

function toSingleUploadResult(tx: { txHash: string; rootHash: string; txSeq: number } | { txHashes: string[]; rootHashes: string[]; txSeqs: number[] }) {
  if ('rootHash' in tx && 'txHash' in tx) {
    return tx;
  }

  throw new Error('Expected single-file 0G upload result');
}
