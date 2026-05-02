// Provision 2 agents: prima-cycle + prima-scalper.
//
// Gap fixes (2026-05-02):
//   Gap 1: Removed walletId — KeeperHub GET /api/user/wallet returns only { address, balances }
//   Gap 2: Fixed endpoint POST /api/workflows → POST /api/workflows/create (405 fix)
//   Gap 3: One KeeperHub org wallet — generate distinct EOA wallets via viem for per-agent identity
//
// For each agent:
//   - walletAddress:          locally-generated EOA (identity + signing); private key saved to .env
//   - keeperHubWalletAddress: shared org wallet from GET /api/user/wallet
//   - tradeWorkflowId:        KeeperHub workflow ID from POST /api/workflows/create
//   - reflectWorkflowId:      KeeperHub workflow ID from POST /api/workflows/create
//
// Writes config/agents.json validated by AgentsConfigSchema (Zod).
// Idempotent: re-running reads existing .env EOA keys + existing agents.json workflow IDs.

import { AgentsConfigSchema, type Agent, type AgentsConfig } from '@prima/shared';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const KH_BASE = process.env.KH_BASE_URL ?? 'https://app.keeperhub.com/api';
const KH_KEY = process.env.KH_API_KEY;

if (!KH_KEY) {
  console.error('[FAIL] KH_API_KEY missing in env');
  process.exit(1);
}

type AuthFormat = 'bearer' | 'x-api-key';
let AUTH_FORMAT: AuthFormat = (process.env.KH_AUTH_FORMAT as AuthFormat) ?? 'bearer';

function buildHeaders(): Record<string, string> {
  return AUTH_FORMAT === 'bearer'
    ? { Authorization: `Bearer ${KH_KEY}`, 'Content-Type': 'application/json' }
    : { 'X-API-Key': `${KH_KEY}`, 'Content-Type': 'application/json' };
}

/** Probe /chains to confirm auth format. Returns winner or null. */
async function negotiateAuth(): Promise<AuthFormat | null> {
  const probeUrl = `${KH_BASE}/chains`;
  for (const fmt of ['bearer', 'x-api-key'] as const) {
    try {
      const headers: Record<string, string> =
        fmt === 'bearer'
          ? { Authorization: `Bearer ${KH_KEY!}`, 'Content-Type': 'application/json' }
          : { 'X-API-Key': `${KH_KEY!}`, 'Content-Type': 'application/json' };
      const res = await fetch(probeUrl, { headers });
      console.log(`[INFO] auth probe ${fmt}: ${res.status}`);
      if (res.status === 200 || res.status === 404) {
        console.log(`[OK] auth_format_winner: ${fmt}`);
        return fmt;
      }
      if (res.status === 401 || res.status === 403) {
        console.log(`[INFO] auth probe ${fmt}: rejected`);
        continue;
      }
      return fmt;
    } catch (e) {
      console.log(`[INFO] probe ${fmt} threw: ${(e as Error).message}`);
    }
  }
  return null;
}

const AGENTS_PATH = resolve(process.cwd(), 'config/agents.json');
const ENV_PATH = resolve(process.cwd(), '.env');

const AGENT_SEED: Array<{
  handle: string;
  style: 'cycle' | 'scalper';
  axlPort: number;
  envKey: string;
}> = [
  { handle: 'prima-cycle', style: 'cycle', axlPort: 9002, envKey: 'AGENT_CYCLE_PRIVATE_KEY' },
  { handle: 'prima-scalper', style: 'scalper', axlPort: 9012, envKey: 'AGENT_SCALPER_PRIVATE_KEY' },
];

/**
 * Read or generate an EOA private key for one agent.
 * Idempotent: if .env already has the key, derive the address from it (no new key generated).
 * If absent, generate a new key, append it to .env, and return the derived address.
 */
function getOrCreateEoaKey(handle: string, envKey: string): { address: `0x${string}` } {
  const envContent = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, 'utf8') : '';
  const match = envContent.match(new RegExp(`^${envKey}=(.+)$`, 'm'));
  if (match && match[1] && match[1].trim().startsWith('0x')) {
    const privateKey = match[1].trim() as `0x${string}`;
    const account = privateKeyToAccount(privateKey);
    console.log(`[OK] ${handle}: using existing EOA from .env (${envKey}): ${account.address}`);
    return { address: account.address };
  }
  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  const separator = envContent.length > 0 && !envContent.endsWith('\n') ? '\n' : '';
  appendFileSync(ENV_PATH, `${separator}${envKey}=${privateKey}\n`);
  console.log(`[OK] ${handle}: generated new EOA ${account.address}, saved to .env as ${envKey}`);
  return { address: account.address };
}

/**
 * Fetch the KeeperHub org-level shared execution wallet.
 * Gap 3: KeeperHub has ONE wallet per org — all agents share it for gas/tx submission.
 * Returns the address or null on failure.
 */
async function getOrgWallet(): Promise<string | null> {
  const headers = buildHeaders();
  try {
    const res = await fetch(`${KH_BASE}/user/wallet`, { headers });
    if (!res.ok) {
      console.error(`[FAIL] GET /user/wallet returned ${res.status}`);
      return null;
    }
    const data = (await res.json()) as Record<string, unknown>;
    const address =
      (data['address'] as string | undefined) ??
      (data['walletAddress'] as string | undefined) ??
      ((data['wallet'] as Record<string, unknown> | undefined)?.['address'] as string | undefined);
    if (!address) {
      console.error('[FAIL] /user/wallet response missing address field:', JSON.stringify(data));
      return null;
    }
    console.log(`[OK] org_wallet: ${address}`);
    return address;
  } catch (e) {
    console.error(`[FAIL] GET /user/wallet threw: ${(e as Error).message}`);
    return null;
  }
}

function loadExisting(): AgentsConfig {
  if (!existsSync(AGENTS_PATH)) return {} as AgentsConfig;
  try {
    const raw = readFileSync(AGENTS_PATH, 'utf8');
    return JSON.parse(raw) as AgentsConfig;
  } catch (e) {
    console.log('[INFO] could not parse existing agents.json, starting fresh:', (e as Error).message);
    return {} as AgentsConfig;
  }
}

/**
 * Gap 2 fix: correct endpoint is POST /api/workflows/create
 * (POST /api/workflows returned HTTP 405 — Next.js route only exposes GET there)
 *
 * Note: walletId removed from response parsing (Gap 1 — KeeperHub does not return it).
 */
async function createWorkflow(name: string): Promise<{ id: string }> {
  const headers = buildHeaders();
  console.log(`[INFO] creating workflow: ${name}`);
  const res = await fetch(`${KH_BASE}/workflows/create`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name,
      nodes: [],
      edges: [],
      chain: 'sepolia',
      paused: true,
      description: 'Prima Phase 0 workflow (EXEC-06 / ACCT-03)',
      spec: {},
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`[FAIL] workflow create returned ${res.status}: ${text}`);
    throw new Error(`KeeperHub create returned ${res.status}: ${text.slice(0, 200)}`);
  }
  const created = JSON.parse(text) as Record<string, unknown>;
  console.log(`[INFO] create response body: ${JSON.stringify(created)}`);
  const id =
    (created['id'] as string | undefined) ??
    (created['workflowId'] as string | undefined) ??
    ((created['workflow'] as Record<string, unknown> | undefined)?.['id'] as string | undefined);
  if (!id) {
    console.error('[FAIL] workflow id missing from create response:', text);
    throw new Error('workflow id missing from KeeperHub response');
  }
  console.log(`[OK] workflow_created: ${name} → ${id}`);
  return { id };
}

async function provisionOne(
  seed: { handle: string; style: 'cycle' | 'scalper'; axlPort: number; envKey: string },
  eoa: { address: `0x${string}` },
  keeperHubWalletAddress: string,
  existing?: Agent,
): Promise<Agent> {
  const tradeName = `wf-trade-${seed.handle}`;
  const reflectName = `wf-reflect-${seed.handle}`;

  // Skip workflow creation if already have real (non-placeholder) IDs.
  // Still update EOA address and org wallet in case they changed.
  const hasRealTrade =
    existing?.tradeWorkflowId && !existing.tradeWorkflowId.startsWith('PLACEHOLDER_');
  const hasRealReflect =
    existing?.reflectWorkflowId && !existing.reflectWorkflowId.startsWith('PLACEHOLDER_');

  if (hasRealTrade && hasRealReflect) {
    console.log(`[OK] skipping ${seed.handle} — already has real workflow IDs`);
    return {
      ...existing!,
      walletAddress: eoa.address,
      keeperHubWalletAddress,
    };
  }

  let tradeWorkflowId: string = (hasRealTrade ? existing!.tradeWorkflowId : undefined) ?? '';
  if (!tradeWorkflowId) {
    const result = await createWorkflow(tradeName);
    tradeWorkflowId = result.id;
  }

  let reflectWorkflowId: string = (hasRealReflect ? existing!.reflectWorkflowId : undefined) ?? '';
  if (!reflectWorkflowId) {
    const result = await createWorkflow(reflectName);
    reflectWorkflowId = result.id;
  }

  return {
    handle: seed.handle,
    style: seed.style,
    walletAddress: eoa.address,
    keeperHubWalletAddress,
    tradeWorkflowId,
    reflectWorkflowId,
    axlPort: seed.axlPort,
    subscriptions: existing?.subscriptions ?? [],
  };
}

function writeConfig(result: Record<string, Agent>, errors: string[]): void {
  const parsed = AgentsConfigSchema.safeParse(result);
  if (!parsed.success) {
    console.error('[FAIL] AgentsConfigSchema validation failed:');
    console.error(JSON.stringify(parsed.error.issues, null, 2));
    process.exit(1);
  }
  mkdirSync(dirname(AGENTS_PATH), { recursive: true });
  writeFileSync(AGENTS_PATH, JSON.stringify(parsed.data, null, 2) + '\n');
  console.log(`[OK] wrote ${AGENTS_PATH}`);
  if (errors.length > 0) {
    console.log('[SUMMARY] Agents with PLACEHOLDER workflow IDs (re-run to fix):');
    for (const err of errors) console.log(`  - ${err}`);
    console.log('[SUMMARY] EOA walletAddresses are real. Only workflow IDs are placeholder.');
  } else {
    console.log('[OK] provision-agents complete — all agents have real workflow IDs and real EOA addresses');
  }
}

async function main() {
  console.log('[INFO] Bun version:', Bun.version);
  console.log('[INFO] KH_BASE:', KH_BASE);

  // Step 1: Generate or load per-agent EOA keys (local — always succeeds, no API needed).
  const eoas = new Map<string, { address: `0x${string}` }>();
  for (const seed of AGENT_SEED) {
    const eoa = getOrCreateEoaKey(seed.handle, seed.envKey);
    eoas.set(seed.handle, eoa);
  }

  // Step 2: Auth negotiation
  if (!process.env.KH_AUTH_FORMAT) {
    const winner = await negotiateAuth();
    if (!winner) {
      console.error('[WARN] Auth negotiation failed — writing PLACEHOLDER workflow IDs.');
      console.error('[WARN] EOA walletAddresses are real. Re-run with valid KH_API_KEY for workflow IDs.');
      const fallback: Record<string, Agent> = {};
      for (const seed of AGENT_SEED) {
        const eoa = eoas.get(seed.handle)!;
        fallback[seed.handle] = {
          handle: seed.handle,
          style: seed.style,
          walletAddress: eoa.address,
          keeperHubWalletAddress: '0x0000000000000000000000000000000000000000',
          tradeWorkflowId: `PLACEHOLDER_trade_${seed.handle}`,
          reflectWorkflowId: `PLACEHOLDER_reflect_${seed.handle}`,
          axlPort: seed.axlPort,
          subscriptions: [],
        };
      }
      writeConfig(fallback, ['auth negotiation failed']);
      return;
    }
    AUTH_FORMAT = winner;
  }

  console.log('[INFO] AUTH_FORMAT:', AUTH_FORMAT);

  // Step 3: Fetch KeeperHub org wallet (Gap 3 — one shared wallet per org).
  const orgWallet = await getOrgWallet();
  if (!orgWallet) {
    console.error('[WARN] Could not fetch org wallet from GET /user/wallet.');
    console.error('[WARN] Continuing with placeholder keeperHubWalletAddress.');
  }
  const keeperHubWalletAddress = orgWallet ?? '0x0000000000000000000000000000000000000000';

  // Step 4: Provision or reuse KeeperHub workflows.
  const existing = loadExisting();
  const result: Record<string, Agent> = { ...existing };
  const errors: string[] = [];

  for (const seed of AGENT_SEED) {
    const eoa = eoas.get(seed.handle)!;
    try {
      const agent = await provisionOne(seed, eoa, keeperHubWalletAddress, existing[seed.handle]);
      result[seed.handle] = agent;
      console.log(
        `[OK] ${seed.handle}: eoa=${agent.walletAddress} khWallet=${agent.keeperHubWalletAddress} trade=${agent.tradeWorkflowId} reflect=${agent.reflectWorkflowId}`,
      );
    } catch (e) {
      const msg = (e as Error).message;
      console.error(`[FAIL] ${seed.handle}: ${msg}`);
      errors.push(`${seed.handle}: ${msg}`);
      // Fallback: write real EOA but placeholder workflow IDs for this agent.
      result[seed.handle] = {
        handle: seed.handle,
        style: seed.style,
        walletAddress: eoa.address,
        keeperHubWalletAddress,
        tradeWorkflowId: `PLACEHOLDER_trade_${seed.handle}`,
        reflectWorkflowId: `PLACEHOLDER_reflect_${seed.handle}`,
        axlPort: seed.axlPort,
        subscriptions: existing[seed.handle]?.subscriptions ?? [],
      };
    }
  }

  writeConfig(result, errors);
}

main().catch((e) => {
  console.error('[FAIL]', e);
  process.exit(1);
});
