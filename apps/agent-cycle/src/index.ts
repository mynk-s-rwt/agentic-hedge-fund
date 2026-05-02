import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import agentsConfig from '../../../config/agents.json';

import {
  AgentRuntime,
  HttpRuntimeApiClient,
} from '@prima/agent-runtime';
import {
  RealKeeperHubAdapter,
  RealOGComputeAdapter,
  RealOGStorageAdapter,
  RealUniswapAdapter,
} from '@prima/adapters';
import { check } from '@prima/risk-engine';
import { AgentsConfigSchema } from '@prima/shared';

const HANDLE = process.env.AGENT_HANDLE ?? 'prima-cycle';
const PROMPT_LABEL = process.env.AGENT_PROMPT_PATH ?? promptPathForHandle(HANDLE);
const PROMPT_PATH = resolve(process.cwd(), PROMPT_LABEL);
const DB_PATH = resolve(process.env.PRIMA_DB_PATH ?? './data/prima.db');
const TICK_MS = Number(process.env.AGENT_TICK_MS ?? 10_000);

const config = resolveAgentConfig(HANDLE);
const prompt = await loadPrompt(PROMPT_PATH);
const db = openDatabase(DB_PATH);
const agentRow = readAgentActivationState(db, HANDLE);

const runtime = await bootRuntime();
let active = agentRow.active === 1;
if (!active) {
  runtime.pause();
}

console.log(`[agent-cycle] booted ${HANDLE} using ${PROMPT_LABEL}`);
console.log(`[agent-cycle] tick loop armed (${TICK_MS}ms); waiting for activation`);

setInterval(async () => {
  const row = db
    .query('SELECT active FROM agents WHERE handle = ?')
    .get(HANDLE) as { active: number } | null;
  if (!row) {
    throw new Error(`Agent row disappeared for ${HANDLE}`);
  }

  const nextActive = row.active === 1;
  if (nextActive !== active) {
    active = nextActive;
    if (active) {
      runtime.resume();
      console.log(`[agent-cycle] ${HANDLE} activated`);
    } else {
      runtime.pause();
      console.log(`[agent-cycle] ${HANDLE} paused`);
    }
  }

  if (!active) {
    return;
  }

  try {
    const result = await runtime.tick();
    console.log(`[agent-cycle] tick result: ${result.kind}`);
  } catch (error) {
    console.error('[agent-cycle] tick failed', error);
  }
}, TICK_MS);

async function bootRuntime() {
  const ogCompute = new RealOGComputeAdapter();
  await ogCompute.init();

  return new AgentRuntime({
    config,
    prompt,
    ogCompute,
    ogStorage: new RealOGStorageAdapter(),
    uniswap: new RealUniswapAdapter(),
    keeperHub: new RealKeeperHubAdapter(),
    riskEngine: { check },
    apiClient: new HttpRuntimeApiClient(),
  });
}

function resolveAgentConfig(handle: string) {
  const parsed = AgentsConfigSchema.parse(agentsConfig);
  const config = parsed[handle];
  if (!config) {
    throw new Error(`Missing agent config for ${handle}`);
  }

  return config;
}

function promptPathForHandle(handle: string) {
  switch (handle) {
    case 'prima-cycle':
      return 'prompts/cycle.md';
    case 'prima-scalper':
      return 'prompts/scalper.md';
    default:
      return `prompts/${handle.replace(/^prima-/, '')}.md`;
  }
}

async function loadPrompt(path: string) {
  const file = Bun.file(path);
  if (!(await file.exists())) {
    throw new Error(`Prompt file missing: ${path}`);
  }

  const text = (await file.text()).trim();
  if (!text) {
    throw new Error(`Prompt file empty: ${path}`);
  }

  return text;
}

function openDatabase(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  return new Database(path);
}

function readAgentActivationState(db: Database, handle: string) {
  const hasAgentsTable = db
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agents'")
    .get() as { name: string } | null;
  if (!hasAgentsTable) {
    throw new Error('Agents table missing. Run bun run apps/api/src/seed.ts first.');
  }

  const agentRow = db
    .query('SELECT active FROM agents WHERE handle = ?')
    .get(handle) as { active: number } | null;
  if (!agentRow) {
    throw new Error(`Seed row missing for ${handle}. Run bun run apps/api/src/seed.ts first.`);
  }

  return agentRow;
}
