// 0G Compute spike — proves @0glabs/0g-serving-broker@0.7.8 runs under Bun
// and TEE attestation works via processResponse(provider, chatId, content).
//
// CRITICAL: argument order is (provider, chatId, content) per 0G v0.6.x+ docs.
// Wrong order silently returns false. See .planning/phases/00-scaffold-sponsor-spikes/00-RESEARCH.md "Pitfall A".
//
// Source code shape: https://github.com/0gfoundation/0g-compute-ts-starter-kit (verified 2026-04-30)
// This is disposable Phase 0 code. Phase 1 builds packages/adapters/og-compute.ts as the real adapter.

import { ethers } from 'ethers';
import { createZGComputeNetworkBroker } from '@0glabs/0g-serving-broker';
import OpenAI from 'openai';

const RPC_URL = process.env.OG_RPC_URL ?? 'https://evmrpc-testnet.0g.ai';
const PK = process.env.OG_BROKER_PRIVATE_KEY;
const PROVIDER = process.env.OG_PROVIDER_ADDRESS ?? '0x69Eb5a0BD7d0f4bF39eD5CE9Bd3376c61863aE08';

if (!PK) {
  console.error('[FAIL] OG_BROKER_PRIVATE_KEY missing in env');
  process.exit(1);
}

async function main() {
  console.log('[INFO] Bun version:', Bun.version);
  console.log('[INFO] RPC:', RPC_URL);
  console.log('[INFO] PROVIDER:', PROVIDER);

  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(PK!, provider);
  console.log('[INFO] wallet:', await wallet.getAddress());

  const broker = await createZGComputeNetworkBroker(wallet);
  console.log('[OK] broker initialized');

  // 1. Ledger setup (idempotent — addLedger throws if exists; catch + ignore)
  try {
    await broker.ledger.addLedger(3);
    console.log('[OK] ledger added (3 OG)');
  } catch (e) {
    console.log('[INFO] ledger exists (or addLedger threw):', (e as Error).message);
  }

  // 2. Acknowledge provider (once per provider per ledger)
  try {
    await broker.inference.acknowledgeProviderSigner(PROVIDER);
    console.log('[OK] provider acknowledged');
  } catch (e) {
    console.log('[INFO] provider already acknowledged:', (e as Error).message);
  }

  // 3. Transfer minimum 1 OG to provider's inference account
  try {
    await broker.ledger.transferFund(PROVIDER, 'inference', ethers.parseEther('1'));
    console.log('[OK] funds transferred to provider');
  } catch (e) {
    console.log('[INFO] transferFund skipped (likely already funded):', (e as Error).message);
  }

  // 4. Get service metadata
  const { endpoint, model } = await broker.inference.getServiceMetadata(PROVIDER);
  console.log('[INFO] endpoint:', endpoint, 'model:', model);

  // 5. Get auth headers for the chat completion
  const query = 'Reply with the single word OK.';
  const headers = await broker.inference.getRequestHeaders(PROVIDER, query);
  console.log('[OK] request headers obtained');

  // 6. Run inference via OpenAI-compat client
  const openai = new OpenAI({ baseURL: endpoint, apiKey: '' });
  const completion = await openai.chat.completions.create(
    { messages: [{ role: 'user', content: query }], model },
    { headers },
  );
  const content = completion.choices[0]?.message?.content ?? '';
  const chatId = completion.id;
  console.log('[OK] response:', JSON.stringify(content));
  console.log('[OK] chatId:', chatId);

  // 7. Verify TEE attestation — CORRECT ARG ORDER: (provider, chatId, content)
  // See .planning/phases/00-scaffold-sponsor-spikes/00-RESEARCH.md "Pitfall A"
  const isValid = await broker.inference.processResponse(PROVIDER, chatId, content);

  console.log('[OK] tee_verified:', isValid);
  if (!isValid) {
    console.error('[FAIL] processResponse returned false. Possible causes: wrong arg order, expired attestation, network issue.');
    process.exit(1);
  }

  console.log('[OK] spike-0g-compute completed successfully');
}

main().catch((e) => {
  console.error('[FAIL]', e);
  process.exit(1);
});
