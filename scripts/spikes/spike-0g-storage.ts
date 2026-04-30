// 0G Storage spike — proves @0gfoundation/0g-ts-sdk@1.2.8 runs under Bun.
// Four operations:
//   1. Upload an encrypted file via the indexer (capture Merkle root)
//   2. Download the file by Merkle root + decrypt + verify
//   3. Set one KV value
//   4. Get one KV value
//
// Pitfall B: this uses @0gfoundation/0g-ts-sdk (foundation scope, current).
// The older @0glabs/0g-ts-sdk@0.3.x is deprecated — different method names.
//
// Pitfall #6: Bun + native bindings. If this script throws with .node / fs / segfault,
// the Bun-vs-Node decision tilts toward sidecar; see Task 3.
//
// Source: https://github.com/0gfoundation/0g-storage-ts-starter-kit + 0G docs (verified 2026-04-30)

import { ZgFile, Indexer, Batcher, KvClient } from '@0gfoundation/0g-ts-sdk';
import { ethers } from 'ethers';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const RPC_URL = process.env.OG_RPC_URL ?? 'https://evmrpc-testnet.0g.ai';
const INDEXER_URL = process.env.OG_INDEXER_URL ?? 'https://indexer-storage-testnet-turbo.0g.ai';
const KV_URL = process.env.OG_KV_URL ?? 'http://3.101.147.150:6789';
const STORAGE_PK = process.env.OG_STORAGE_PRIVATE_KEY ?? process.env.OG_BROKER_PRIVATE_KEY;
const STREAM_ID = process.env.OG_KV_STREAM_ID;
const STORAGE_KEY = process.env.STORAGE_KEY;

function fail(msg: string): never {
  console.error('[FAIL]', msg);
  process.exit(1);
}

if (!STORAGE_PK) fail('OG_STORAGE_PRIVATE_KEY (or OG_BROKER_PRIVATE_KEY) missing');
if (!STREAM_ID) fail('OG_KV_STREAM_ID missing — create one in advance or via 0G CLI');
if (!STORAGE_KEY) fail('STORAGE_KEY missing — set 32-byte hex AES-256 key');

async function main() {
  console.log('[INFO] Bun version:', Bun.version);
  console.log('[INFO] indexer:', INDEXER_URL);
  console.log('[INFO] kv url:', KV_URL);

  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(STORAGE_PK!, provider);
  const indexer = new Indexer(INDEXER_URL);

  // Ensure fixtures dir exists with sample.json
  const fixturePath = resolve(process.cwd(), 'scripts/spikes/fixtures/sample.json');
  if (!existsSync(fixturePath)) fail(`fixture missing: ${fixturePath}`);

  // 1. File upload (AES-256 encrypted)
  const file = await ZgFile.fromFilePath(fixturePath);
  const [tx, uploadErr] = await indexer.upload(file, RPC_URL, wallet, {
    encryption: { type: 'aes256', key: STORAGE_KEY! },
  });
  if (uploadErr) fail(`upload error: ${uploadErr}`);
  const rootHash = (tx as { rootHash: string }).rootHash;
  console.log('[OK] file uploaded, rootHash:', rootHash);

  // 2. File download by Merkle root + decrypt
  const blob = await indexer.downloadToBlob(rootHash, {
    proof: true,
    decryption: { symmetricKey: STORAGE_KEY! },
  });
  console.log('[OK] file downloaded, size:', blob.size);

  // 3. KV set
  const nodes = await indexer.selectNodes();
  const batcher = new Batcher(1, nodes, RPC_URL, wallet);
  batcher.streamDataBuilder.set(
    STREAM_ID!,
    ethers.toUtf8Bytes('agent:spike:strategy'),
    ethers.toUtf8Bytes(JSON.stringify({ rsi_threshold: 30, version: 1 })),
  );
  const [kvTx, kvErr] = await batcher.exec();
  if (kvErr) fail(`KV set error: ${kvErr}`);
  console.log('[OK] KV set, tx:', kvTx);

  // 4. KV get
  const kvClient = new KvClient(KV_URL);
  const value = await kvClient.getValue(
    STREAM_ID!,
    ethers.encodeBase64(ethers.toUtf8Bytes('agent:spike:strategy')),
  );
  console.log('[OK] KV get:', value);

  console.log('[OK] spike-0g-storage completed successfully');
}

main().catch((e) => {
  console.error('[FAIL]', e);
  process.exit(1);
});
