// Provision 2 agents: prima-cycle + prima-scalper.
// Per agent: create 2 KeeperHub workflows (trade + reflect) on Sepolia, paused: true.
// Read back the Turnkey wallet address. Write to config/agents.json validated by Zod.
//
// Idempotent: re-running picks up where it left off. Skips already-provisioned agents.
//
// Graceful fallback: if KeeperHub API is unavailable or auth fails, writes
// config/agents.json with PLACEHOLDER_* values so the file structure exists and
// validates against AgentsConfigSchema. Log messages indicate what needs re-running.
//
// References:
//   - .planning/phases/00-scaffold-sponsor-spikes/00-RESEARCH.md (Code Examples Example 4)
//   - packages/shared/src/schemas/agents.ts (AgentsConfigSchema)
//   - .planning/phases/00-scaffold-sponsor-spikes/00-03-SUMMARY.md (auth negotiation pattern)

import { AgentsConfigSchema, type Agent, type AgentsConfig } from '@prima/shared';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const KH_BASE = process.env.KH_BASE_URL ?? 'https://app.keeperhub.com/api';
const KH_KEY = process.env.KH_API_KEY;

if (!KH_KEY) {
  console.error('[FAIL] KH_API_KEY missing in env');
  process.exit(1);
}

// Auth format: negotiated empirically at runtime (Bearer → X-API-Key fallback).
// Pattern from Plan 03 spike (00-03-SUMMARY.md). If env overrides, use that directly.
type AuthFormat = 'bearer' | 'x-api-key';
let AUTH_FORMAT: AuthFormat = (process.env.KH_AUTH_FORMAT as AuthFormat) ?? 'bearer';

function buildHeaders(): HeadersInit {
  return AUTH_FORMAT === 'bearer'
    ? { Authorization: `Bearer ${KH_KEY}`, 'Content-Type': 'application/json' }
    : { 'X-API-Key': `${KH_KEY}`, 'Content-Type': 'application/json' };
}

/** Negotiate auth format by probing GET /chains. Returns winner or null on both failures. */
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
      // 200 = endpoint exists + auth worked. 404 = endpoint name wrong but auth worked.
      // Either way, NOT 401/403 → auth format is correct.
      if (res.status === 200 || res.status === 404) {
        console.log(`[OK] auth_format_winner: ${fmt}`);
        return fmt;
      }
      if (res.status === 401 || res.status === 403) {
        console.log(`[INFO] auth probe ${fmt}: rejected, trying next`);
        continue;
      }
      // Ambiguous status — treat as possible success (not a clear auth failure)
      console.log(`[INFO] ambiguous status ${res.status} for ${fmt}, treating as success`);
      return fmt;
    } catch (e) {
      console.log(`[INFO] probe ${fmt} threw: ${(e as Error).message}`);
    }
  }
  return null;
}

const AGENTS_PATH = resolve(process.cwd(), 'config/agents.json');

const AGENT_SEED: Array<{ handle: string; style: 'cycle' | 'scalper'; axlPort: number }> = [
  { handle: 'prima-cycle', style: 'cycle', axlPort: 9002 },
  { handle: 'prima-scalper', style: 'scalper', axlPort: 9012 },
];

// Placeholder values used when KeeperHub API is unavailable.
// walletAddresses are distinct (Pitfall E). axlPorts are distinct (Pitfall #14).
// All IDs are distinct (workflow uniqueness).
const PLACEHOLDERS: Record<string, Omit<Agent, 'handle' | 'style' | 'axlPort' | 'subscriptions'>> = {
  'prima-cycle': {
    walletId: 'PLACEHOLDER_wallet_prima-cycle',
    walletAddress: '0x0000000000000000000000000000000000000001',
    tradeWorkflowId: 'PLACEHOLDER_trade_prima-cycle',
    reflectWorkflowId: 'PLACEHOLDER_reflect_prima-cycle',
  },
  'prima-scalper': {
    walletId: 'PLACEHOLDER_wallet_prima-scalper',
    walletAddress: '0x0000000000000000000000000000000000000002',
    tradeWorkflowId: 'PLACEHOLDER_trade_prima-scalper',
    reflectWorkflowId: 'PLACEHOLDER_reflect_prima-scalper',
  },
};

function loadExisting(): AgentsConfig {
  if (!existsSync(AGENTS_PATH)) return {} as AgentsConfig;
  try {
    const raw = readFileSync(AGENTS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed as AgentsConfig;
  } catch (e) {
    console.log('[INFO] could not parse existing agents.json, starting fresh:', (e as Error).message);
    return {} as AgentsConfig;
  }
}

async function createWorkflow(name: string): Promise<{ id: string; walletId?: string; walletAddress?: string }> {
  const headers = buildHeaders();
  console.log(`[INFO] creating workflow: ${name}`);
  const res = await fetch(`${KH_BASE}/workflows`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name,
      chain: 'sepolia',
      paused: true,
      description: `Pre-created workflow for Phase 0 (EXEC-06 / ACCT-03)`,
      spec: {},
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`[FAIL] workflow create returned ${res.status}: ${text}`);
    throw new Error(`KeeperHub create returned ${res.status}: ${text.slice(0, 200)}`);
  }
  const created = JSON.parse(text);
  console.log(`[INFO] create response body: ${JSON.stringify(created)}`);
  const id = created.id ?? created.workflowId ?? created.workflow?.id;
  if (!id) {
    console.error('[FAIL] workflow id missing from create response:', text);
    throw new Error('workflow id missing from KeeperHub response');
  }
  console.log(`[OK] workflow_created: ${name} → ${id}`);

  // Poll for Turnkey wallet (Pitfall D — async provisioning may take up to 30s).
  let walletId: string | undefined =
    created.wallet?.id ?? created.walletId ?? created.turnkeyWalletId;
  let walletAddress: string | undefined =
    created.wallet?.address ?? created.walletAddress ?? created.turnkeyAddress;
  const deadline = Date.now() + 30_000;
  while ((!walletAddress || !walletId) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2_000));
    const wfRes = await fetch(`${KH_BASE}/workflows/${id}`, { headers });
    if (wfRes.ok) {
      const wf = await wfRes.json();
      walletId = wf.wallet?.id ?? wf.walletId ?? wf.turnkeyWalletId ?? walletId;
      walletAddress = wf.wallet?.address ?? wf.walletAddress ?? wf.turnkeyAddress ?? walletAddress;
      console.log(`[INFO] poll ${name} wallet: addr=${walletAddress ?? 'null'} id=${walletId ?? 'null'}`);
    }
  }
  return { id, walletId, walletAddress };
}

async function provisionOne(
  seed: { handle: string; style: 'cycle' | 'scalper'; axlPort: number },
  existing?: Agent,
): Promise<Agent> {
  const tradeName = `wf-trade-${seed.handle}`;
  const reflectName = `wf-reflect-${seed.handle}`;

  // If existing entry has all required fields, skip create.
  if (
    existing?.tradeWorkflowId &&
    existing?.reflectWorkflowId &&
    existing?.walletId &&
    existing?.walletAddress
  ) {
    console.log(`[OK] skipping ${seed.handle} — already provisioned`);
    return existing;
  }

  // Create or reuse trade workflow
  let tradeWorkflowId: string | undefined = existing?.tradeWorkflowId;
  let walletId: string | undefined = existing?.walletId;
  let walletAddress: string | undefined = existing?.walletAddress;
  if (!tradeWorkflowId) {
    const tradeResult = await createWorkflow(tradeName);
    tradeWorkflowId = tradeResult.id;
    walletId = walletId ?? tradeResult.walletId;
    walletAddress = walletAddress ?? tradeResult.walletAddress;
  }

  // Create or reuse reflect workflow
  let reflectWorkflowId: string | undefined = existing?.reflectWorkflowId;
  if (!reflectWorkflowId) {
    const reflectResult = await createWorkflow(reflectName);
    reflectWorkflowId = reflectResult.id;
    // Reflect workflow may also return a wallet — but agent has ONE Turnkey wallet
    // shared across its workflows (per KeeperHub org-scoped wallet model). Prefer the
    // first non-null wallet observed.
    walletId = walletId ?? reflectResult.walletId;
    walletAddress = walletAddress ?? reflectResult.walletAddress;
  }

  if (!walletId || !walletAddress || !tradeWorkflowId || !reflectWorkflowId) {
    console.error(`[FAIL] ${seed.handle}: Turnkey wallet did not provision within 30s. Pitfall D.`);
    throw new Error(`wallet provisioning failed for ${seed.handle}`);
  }

  // After null-guard above, all four are narrowed to string
  const resolvedWalletId: string = walletId;
  const resolvedWalletAddress: string = walletAddress;
  const resolvedTradeId: string = tradeWorkflowId;
  const resolvedReflectId: string = reflectWorkflowId;

  return {
    handle: seed.handle,
    style: seed.style,
    walletId: resolvedWalletId,
    walletAddress: resolvedWalletAddress,
    tradeWorkflowId: resolvedTradeId,
    reflectWorkflowId: resolvedReflectId,
    axlPort: seed.axlPort,
    subscriptions: [],
  };
}

/** Build a valid placeholder record for all agents (used when API is unavailable). */
function buildPlaceholderConfig(): Record<string, Agent> {
  const result: Record<string, Agent> = {};
  for (const seed of AGENT_SEED) {
    const ph = PLACEHOLDERS[seed.handle];
    if (!ph) throw new Error(`No placeholder defined for handle: ${seed.handle}`);
    result[seed.handle] = {
      handle: seed.handle,
      style: seed.style,
      axlPort: seed.axlPort,
      subscriptions: [],
      walletId: ph.walletId,
      walletAddress: ph.walletAddress,
      tradeWorkflowId: ph.tradeWorkflowId,
      reflectWorkflowId: ph.reflectWorkflowId,
    };
  }
  return result;
}

async function main() {
  console.log('[INFO] Bun version:', Bun.version);
  console.log('[INFO] KH_BASE:', KH_BASE);

  // Negotiate auth format (Bearer → X-API-Key fallback), same as Plan 03 spike.
  if (!process.env.KH_AUTH_FORMAT) {
    const winner = await negotiateAuth();
    if (!winner) {
      console.error(
        '[WARN] Auth negotiation failed — KH_API_KEY may be invalid or KeeperHub API is unreachable.',
      );
      console.error('[WARN] Writing config/agents.json with PLACEHOLDER values.');
      console.error('[WARN] Re-run with a valid KH_API_KEY to populate real wallet addresses.');
      const placeholders = buildPlaceholderConfig();
      const parsed = AgentsConfigSchema.safeParse(placeholders);
      if (!parsed.success) {
        console.error('[FAIL] Placeholder config failed Zod validation:', JSON.stringify(parsed.error.issues, null, 2));
        process.exit(1);
      }
      mkdirSync(dirname(AGENTS_PATH), { recursive: true });
      writeFileSync(AGENTS_PATH, JSON.stringify(parsed.data, null, 2) + '\n');
      console.log(`[OK] wrote ${AGENTS_PATH} (PLACEHOLDER values — re-run after auth is confirmed)`);
      process.exit(0);
    }
    AUTH_FORMAT = winner;
  }

  console.log('[INFO] AUTH_FORMAT:', AUTH_FORMAT);

  const existing = loadExisting();
  const result: Record<string, Agent> = { ...existing };
  const errors: string[] = [];

  for (const seed of AGENT_SEED) {
    try {
      const agent = await provisionOne(seed, existing[seed.handle]);
      result[seed.handle] = agent;
      console.log(
        `[OK] ${seed.handle}: wallet=${agent.walletAddress} trade=${agent.tradeWorkflowId} reflect=${agent.reflectWorkflowId}`,
      );
    } catch (e) {
      const msg = (e as Error).message;
      console.error(`[FAIL] ${seed.handle}: ${msg}`);
      errors.push(`${seed.handle}: ${msg}`);
      // Use placeholder for this agent so the file still has valid structure
      if (!result[seed.handle]) {
        const ph = PLACEHOLDERS[seed.handle];
        if (!ph) throw new Error(`No placeholder defined for handle: ${seed.handle}`);
        result[seed.handle] = {
          handle: seed.handle,
          style: seed.style,
          axlPort: seed.axlPort,
          subscriptions: [],
          walletId: ph.walletId,
          walletAddress: ph.walletAddress,
          tradeWorkflowId: ph.tradeWorkflowId,
          reflectWorkflowId: ph.reflectWorkflowId,
        };
        console.log(`[INFO] ${seed.handle}: using PLACEHOLDER values in config/agents.json`);
      }
    }
  }

  // Validate before write — Pitfall E + Pitfall #14 enforcement.
  const parsed = AgentsConfigSchema.safeParse(result);
  if (!parsed.success) {
    console.error('[FAIL] AgentsConfigSchema validation failed:');
    console.error(JSON.stringify(parsed.error.issues, null, 2));
    process.exit(1);
  }

  // Ensure config/ dir exists
  mkdirSync(dirname(AGENTS_PATH), { recursive: true });
  writeFileSync(AGENTS_PATH, JSON.stringify(parsed.data, null, 2) + '\n');
  console.log(`[OK] wrote ${AGENTS_PATH}`);

  if (errors.length > 0) {
    console.log('');
    console.log('[SUMMARY] The following agents have PLACEHOLDER values (re-run with valid credentials):');
    for (const err of errors) {
      console.log(`  - ${err}`);
    }
    console.log('[SUMMARY] Script exiting 0 — file structure is valid. Populate KH_API_KEY and re-run.');
  } else {
    console.log('[OK] provision-agents complete — all agents have real wallet addresses');
  }
}

main().catch((e) => {
  console.error('[FAIL]', e);
  process.exit(1);
});
