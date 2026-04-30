# Phase 0: Scaffold + Sponsor Spikes — Research

**Researched:** 2026-04-30
**Domain:** Bun monorepo bootstrap + 0G Compute / 0G Storage / KeeperHub spike scripts + Sepolia funding + KeeperHub workflow pre-creation
**Confidence:** HIGH for stack/Sepolia/0G; MEDIUM for KeeperHub REST surface (live-verify on first call); HIGH for AXL build (deferred to Phase 4 prep only)

## Summary

Phase 0 is **the de-risking phase**. No agent runtime, no FSM, no trade logic. Just: scaffold the Bun workspace, prove each load-bearing sponsor SDK runs under Bun (or commit the Node sidecar fallback), pre-create KeeperHub Turnkey wallets and workflows so demo "Activate" is unpause-only, and seed `FEEDBACK.md` for the KeeperHub bounty.

The single highest-leverage finding from upstream research that this phase must execute on: **the Bun + 0G SDK compatibility unknown is binary** — either the spike works under Bun and we ship single-runtime, or we commit a Node sidecar boundary at `apps/agent-cycle` / `apps/agent-scalper` and keep `apps/api` on Bun. Either outcome ships; what kills the project is going into Phase 1 without the answer. Time-box the spike to 30 minutes.

Three correction-level findings emerged during this research:

1. **`@0glabs/0g-serving-broker` current version is `0.7.8`, NOT `latest = 1.x`** as STACK.md hand-waved. This is the Compute SDK; it's a 0.x release. Pin exactly.
2. **`processResponse(providerAddress, chatId, content)`** — argument order is `(provider, chatId, content)`, NOT `(provider, content, chatId)` as the architecture research wrote. The 0G v0.6.x+ docs are explicit. **Wrong order silently TEE-fails every verification**.
3. **Go 1.25.5+ required for AXL** — the host machine has Go 1.21.8. AXL is a Phase 4 dependency, but pre-building binaries is a Phase 0 task per the upstream research. Either upgrade Go now or defer the AXL pre-build to Phase 4 day 0.

**Primary recommendation:** Run the four spikes in this order (each is independent, ~30 min budget): (1) Bun monorepo skeleton compiles and `bun --filter '*' typecheck` returns 0; (2) one 0G Compute call under Bun → `processResponse` returns `true`; (3) one 0G Storage file write+read+KV set+get round trip; (4) one KeeperHub workflow create + trigger + Sepolia tx. Pre-create both agents' workflows + Turnkey wallets, fund both with Sepolia ETH (0.05+) and Circle test USDC (50+), persist all four (cycle-trade, cycle-reflect, scalper-trade, scalper-reflect) workflow IDs in `config/agents.json`, write `FEEDBACK.md` skeleton with four headings, commit, advance.

<user_constraints>
## User Constraints (from PROJECT.md / STATE.md — no CONTEXT.md exists for this phase)

### Locked Decisions

These come from PROJECT.md "Key Decisions" + STATE.md "Key Decisions" + ROADMAP.md Phase 0 success criteria. Treat as locked.

- **Stack:** Bun 1.3.x runtime, Hono backend, Vite/React/Tailwind v4 frontend (frontend NOT in scope for Phase 0), TypeScript 5.7.x, `bun:sqlite`, `Bun.cron()`. **Bun is the runtime; spike-test it under all sponsor SDKs.**
- **Sponsor SDKs:** `@0glabs/0g-serving-broker` for Compute (NOT alternative), `@0gfoundation/0g-ts-sdk` for Storage (NOT the older `@0glabs/0g-ts-sdk@0.3.1`), KeeperHub via REST (`https://app.keeperhub.com/api`) authenticated by `KH_API_KEY` (NOT MCP, NOT CLI for the runtime).
- **Wallets:** KeeperHub Turnkey-secured wallets — one per agent, distinct wallet IDs, no custom keystore. (Pitfall #19 mitigation built-in.)
- **Network:** Sepolia testnet only — no mainnet exposure.
- **Pair:** USDC/WETH only, **0.05% fee tier pool** (`0x3289680dd4d6c10bb19b899729cda5eef58aeff1`), pin `fee: 500` in code (not in Phase 0 scope but addresses must be locked into `config/contracts.sepolia.json`).
- **Pre-creation:** Both agents' KeeperHub workflows (`wf-trade-prima-cycle`, `wf-trade-prima-scalper`, `wf-reflect-prima-cycle`, `wf-reflect-prima-scalper`) created in Phase 0 — "Activate Agent" at runtime is unpause-only (per ROADMAP success criterion 3 + Pitfall #8).
- **Both wallets pre-funded** with Sepolia ETH (gas) + Circle test USDC (capital) before Phase 1 starts.
- **`FEEDBACK.md` at repo root** with KeeperHub bounty template, populated incrementally throughout the build.
- **Monorepo layout:** `apps/api`, `apps/agent-cycle`, `apps/agent-scalper`, `packages/{shared,adapters,agent-runtime,learning-bus}` — exact directory names per architecture research. (UI app deferred to Phase 6.)
- **No automated tests** (per global CLAUDE.md). Verification is manual smoke + `bun run typecheck` + on-chain reads.
- **No commits without explicit approval** (per global CLAUDE.md). Phase 0 plans should propose commit points; Claude waits for instruction.
- **No dev server runs by Claude** (per global CLAUDE.md). User runs servers; Claude scaffolds.

### Claude's Discretion

- Choice of `@biomejs/biome` vs `prettier+eslint` — recommend Biome (saves 5 min, single tool).
- Exact tsconfig extends graph (one `tsconfig.base.json` + per-package extends, OR per-package standalone) — recommend the former.
- Whether to use `bun init` or scaffold `package.json` files manually — recommend manual (template ships with single-package config; we want workspaces from line 1).
- Whether the four spike scripts live under `apps/api/scripts/` (single home) or are split into `scripts/spikes/` at repo root — recommend repo-root `scripts/spikes/` so they don't clutter the API workspace and remain disposable.
- Whether to install `@uniswap/v3-sdk` in Phase 0 (no — it's Phase 1).
- Whether to install `viem` in Phase 0 (yes — needed by KeeperHub spike to read on-chain balances and verify the funded wallets).

### Deferred Ideas (OUT OF SCOPE for Phase 0)

- AgentRuntime, FSM, loops — Phase 1.
- LearningBus interface implementation — Phase 1 (interface) + Phase 2 (InMemoryBus) + Phase 4 (AXLBus). **Just create empty `packages/learning-bus/` directory in Phase 0; don't write code.**
- RiskEngine — Phase 1.
- 0G inference provider model resolver via `listService()` — Phase 1.
- Defensive JSON parser — Phase 1.
- Rate limiter (token bucket) — Phase 1.
- Audit modal / `GET /trades/:id/audit` — Phase 5.
- AXL daemon binaries pre-built — *should* be Phase 0 per Pitfall #13, but **Go 1.21.8 on host blocks `make build`** (AXL needs 1.25.5+). Either bump Go now or defer to Phase 4 day 0; do not block Phase 0 on this.
- Reflection loop — Phase 3.
- Privy/Dynamic UI auth — Phase 6.
- UI dashboard — Phase 6.
- Strategy schema, mutable_fields whitelist — Phase 3.
- AXL `/send` `/recv` `/topology` HTTP shapes — Phase 4.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| **ACCT-03** | Each agent gets a dedicated KeeperHub Turnkey-secured wallet on Sepolia | KeeperHub REST `POST /api/workflows` provisions a Turnkey-secured wallet per workflow scope (per repo README + docs.keeperhub.com inferred shape). One workflow per agent → one Turnkey wallet per agent → distinct addresses readable via `GET /api/workflows/{id}` (Pitfall #19 — distinct wallets verified at provisioning). Wallet address is the agent's trading wallet on Sepolia. Phase 0 deliverable: write the workflow ID + wallet address into `config/agents.json` for each of `prima-cycle` and `prima-scalper`. Plus fund both with Sepolia ETH (Alchemy/QuickNode faucet) + Circle test USDC (faucet.circle.com). |
| **EXEC-06** | Per-agent KeeperHub workflows are pre-created in Phase 0 (`wf-trade-{handle}`, `wf-reflect-{handle}`); Activate is unpause-only at runtime | Two workflow types per agent: `wf-trade-prima-cycle`, `wf-trade-prima-scalper`, `wf-reflect-prima-cycle`, `wf-reflect-prima-scalper` (4 total). Created via `POST /api/workflows` with body `{ name, chain: "sepolia", paused: true, ... }`. Workflow IDs persisted to `config/agents.json`. Phase 1 "Activate" toggles `paused: false` via `POST /api/workflows/{id}/unpause` (or equivalent — verify on first call). **Direct counter to Pitfall #8** (provisioning latency on demo day). |

The two phase requirements together imply five concrete artifacts at end of Phase 0:

1. `config/agents.json` containing 2 agent entries × 4 fields (`tradeWorkflowId`, `reflectWorkflowId`, `walletId`, `walletAddress`) + handle/style/axlPort.
2. Both Turnkey wallet addresses funded on Sepolia (ETH ≥ 0.05 each, USDC ≥ 50 each).
3. `FEEDBACK.md` at repo root with KeeperHub bounty template.
4. Monorepo skeleton compiling under Bun.
5. Spike artifacts (logs / output files) demonstrating the three sponsor SDKs work under Bun (or the sidecar fallback decision committed).
</phase_requirements>

## Standard Stack

### Core (verified `npm view` 2026-04-30 on host)

| Library | Version (verified) | Purpose | Why Standard |
|---------|--------------------|---------|--------------|
| **Bun** | `1.3.x` (host has 1.3.6; latest is 1.3.12) | Runtime, package manager, native TS, workspaces, `bun:sqlite`, `Bun.cron()` | Per project decision. **Action:** consider upgrading to 1.3.12 for the latest `Bun.cron` polish; 1.3.6 is acceptable. Pin `engines.bun` to `>=1.3.6`. |
| **TypeScript** | `5.7.x` | Type system | Stack research locked this. `"moduleResolution": "bundler"`, `"target": "ES2022"`. |
| **Hono** | `4.12.16` (npm latest, `npm view hono`) | HTTP framework — used by `apps/api` skeleton in Phase 0 | Bun-native via `hono/bun`. Phase 0 only needs the empty `Hono` app + a `/healthz` endpoint to prove it boots. |
| **viem** | `2.48.4` (npm latest, `npm view viem`) | EVM client for Sepolia balance reads + Etherscan-style verification | Pure TS, no native bindings, Bun-compatible. Used by KeeperHub spike to verify Turnkey wallet funding. |
| **ethers** | `6.16.0` (npm latest, `npm view ethers`) | Required peer dep of `@0glabs/0g-serving-broker` | Scoped to `packages/adapters/og-compute.ts` and `og-storage.ts` only (Phase 1+). In Phase 0, used directly in spike scripts. |
| **`@0glabs/0g-serving-broker`** | **`0.7.8`** (npm latest, `npm view`) | 0G Compute inference broker | **STACK.md said "latest, verify with `npm view`" — current latest is `0.7.8`, not `1.x`.** Pin `^0.7.8`. |
| **`@0gfoundation/0g-ts-sdk`** | **`1.2.8`** (npm latest, `npm view`) | 0G Storage file + KV | **STACK.md said `1.2.1` — current latest is `1.2.8`.** Use `^1.2.8`. NOT the older `@0glabs/0g-ts-sdk@0.3.1` (different scope, deprecated). |
| **OpenAI SDK** | `^4.x` | OpenAI-compat client used with 0G Compute broker per starter kit | Required for `openai.chat.completions.create()` against the 0G inference endpoint (broker provides headers via `getRequestHeaders`). |
| **`zod`** | `3.23+` | Runtime validation of `config/agents.json` schema, KeeperHub responses | Phase 0 only needs minimal Zod usage (validate agents.json on load). Phase 1+ pervasive. |

### Dev Tools

| Tool | Version | Purpose | Notes |
|------|---------|---------|-------|
| `@biomejs/biome` | `1.9.x` | Lint + format in one tool | Saves 5 minutes of config vs ESLint+Prettier. `bunx biome init`. |
| `@types/node` | `22.x` | Node-compat types under Bun | Bun's TS types are bundled but adapters need Node std typings for `crypto`, `fs`, etc. |

### Things Phase 0 Does NOT Install

| Skip | Reason |
|------|--------|
| `@uniswap/v3-sdk`, `@uniswap/sdk-core` | Phase 1 (no Uniswap call in Phase 0; KeeperHub spike triggers a workflow that itself does the swap). |
| `@privy-io/react-auth`, `wagmi`, React, Vite, Tailwind | Phase 6 (UI). Phase 0 has no `apps/web` directory. |
| `@tanstack/react-query`, Zustand | Phase 6. |
| `@uniswap/smart-order-router` | Never (per stack research). |
| `tsx`, `ts-node`, `nodemon` | Bun runs `.ts` natively; `bun --hot` replaces nodemon. |
| AXL Go binaries | Defer to Phase 4 day 0 unless Go 1.25.5+ is installed first. |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `bun init` | Manual scaffold | `bun init` produces a single-package layout; manual is faster for monorepo. |
| `tsx` for spike scripts | Bun direct | Bun executes TS natively (`bun run scripts/spike-0g-compute.ts`). No `tsx` needed. |
| `concurrently` | `bun --filter '*' dev` | Bun's filter runs scripts across workspaces in parallel. |
| `npm` workspaces | Bun workspaces | Project decision is Bun. Bun's workspace protocol (`workspace:*`) is npm-compatible but the lockfile (`bun.lockb`) is Bun-specific — commit it. |
| MCP for KeeperHub | REST | Per Pitfall #9: MCP is for Claude/Codex; REST is right for headless agents. Phase 0 spike uses REST. |

### Installation (root + per-workspace)

```bash
# At repo root — initialize workspace
mkdir -p apps/api apps/agent-cycle apps/agent-scalper packages/shared packages/adapters packages/agent-runtime packages/learning-bus config scripts/spikes data

# Root package.json (manual — see "Project Structure" below)
# Edit package.json: { "private": true, "workspaces": ["apps/*", "packages/*"], ... }

# Root dev tools
bun add -d @biomejs/biome @types/node typescript
bunx biome init

# Spike script deps (root, used by scripts/spikes/*)
bun add ethers@^6 @0glabs/0g-serving-broker@^0.7.8 @0gfoundation/0g-ts-sdk@^1.2.8 viem@^2.48 openai@^4 zod@^3.23

# apps/api — minimal Hono skeleton (no real routes in Phase 0)
cd apps/api && bun init -y && bun add hono && cd ../..

# apps/agent-cycle and apps/agent-scalper — empty workspaces with package.json + src/index.ts placeholder
cd apps/agent-cycle && bun init -y && cd ../..
cd apps/agent-scalper && bun init -y && cd ../..

# packages/* — empty workspaces with package.json
for p in shared adapters agent-runtime learning-bus; do
  cd packages/$p && bun init -y && cd ../..
done
```

**Version verification step (mandatory before Phase 0 commit):**

```bash
# Run from repo root after install
bun run -e "console.log({
  bun: Bun.version,
  ethers: require('ethers').version,
  serving_broker: require('@0glabs/0g-serving-broker/package.json').version,
  storage_sdk: require('@0gfoundation/0g-ts-sdk/package.json').version,
  viem: require('viem/package.json').version,
})"
```

Document the exact versions in `STACK_VERSIONS.md` or in the spike output logs so any Phase 1 churn has a baseline.

## Architecture Patterns

### Recommended Project Structure

```
agentic-hedge-fund/
├── package.json                      # root workspaces config
├── bun.lockb                          # commit this
├── tsconfig.base.json                 # shared TS config — extended by every package
├── biome.json                         # Biome config
├── .gitignore
├── .env.example                       # all env vars documented (no real values)
├── README.md                          # repo overview
├── FEEDBACK.md                        # KeeperHub bounty (Phase 0 deliverable)
├── apps/
│   ├── api/                           # Hono server skeleton (no real routes Phase 0)
│   │   ├── src/
│   │   │   └── index.ts               # Hono app with one /healthz route
│   │   ├── tsconfig.json              # extends tsconfig.base.json
│   │   └── package.json
│   ├── agent-cycle/                   # placeholder Phase 0 — full impl Phase 1
│   │   ├── src/index.ts               # console.log("agent-cycle stub")
│   │   ├── tsconfig.json
│   │   └── package.json
│   └── agent-scalper/                 # same shape, different handle
│       ├── src/index.ts
│       ├── tsconfig.json
│       └── package.json
├── packages/
│   ├── shared/                        # types + Zod schemas — Phase 0 has agents.json schema only
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   └── schemas/
│   │   │       └── agents.ts          # Zod schema for config/agents.json
│   │   ├── tsconfig.json
│   │   └── package.json
│   ├── adapters/                      # empty Phase 0 — Phase 1 fills in
│   │   ├── src/index.ts               # empty export
│   │   ├── tsconfig.json
│   │   └── package.json
│   ├── agent-runtime/                 # empty Phase 0
│   │   ├── src/index.ts
│   │   ├── tsconfig.json
│   │   └── package.json
│   └── learning-bus/                  # empty Phase 0
│       ├── src/index.ts
│       ├── tsconfig.json
│       └── package.json
├── config/
│   ├── agents.json                    # 2 agents — Phase 0 deliverable
│   └── contracts.sepolia.json         # USDC + WETH + Uniswap addresses (Pitfall #18 mitigation)
├── scripts/
│   └── spikes/                        # disposable Phase 0 smoke scripts
│       ├── spike-0g-compute.ts        # 0G Compute + processResponse
│       ├── spike-0g-storage.ts        # 0G Storage file + KV
│       ├── spike-keeperhub.ts         # KeeperHub workflow create + trigger
│       └── README.md                  # how to run + expected output
├── data/                              # gitignored — SQLite later
└── tools/
    └── axl/                           # AXL binaries (Phase 4) — Phase 0 placeholder dir
        └── README.md                  # build instructions for Phase 4 prep
```

### Pattern 1: Bun Workspace Layout

**What:** Single `package.json` at root with `"workspaces": ["apps/*", "packages/*"]`. Each subdirectory has its own `package.json` referencing siblings via `"workspace:*"` protocol.

**When to use:** Multi-process / multi-package monorepo where dependencies are shared across processes.

**Example (root `package.json`):**
```json
// Source: https://bun.com/docs/pm/workspaces
{
  "name": "prima",
  "private": true,
  "workspaces": ["apps/*", "packages/*"],
  "scripts": {
    "typecheck": "bun --filter '*' typecheck",
    "lint": "biome check .",
    "format": "biome format --write .",
    "spike:compute": "bun run scripts/spikes/spike-0g-compute.ts",
    "spike:storage": "bun run scripts/spikes/spike-0g-storage.ts",
    "spike:keeperhub": "bun run scripts/spikes/spike-keeperhub.ts",
    "spike:all": "bun run spike:compute && bun run spike:storage && bun run spike:keeperhub"
  },
  "devDependencies": {
    "@biomejs/biome": "^1.9",
    "@types/node": "^22",
    "typescript": "^5.7"
  },
  "engines": {
    "bun": ">=1.3.6"
  }
}
```

**Per-workspace `package.json` (e.g., `apps/api/package.json`):**
```json
{
  "name": "@prima/api",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "src/index.ts",
  "scripts": {
    "dev": "bun --hot src/index.ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@prima/shared": "workspace:*",
    "hono": "^4.12.16"
  }
}
```

**Running scripts across workspaces:**
- `bun --filter '*' typecheck` — typecheck every workspace (recommended Phase 0 verification command)
- `bun --filter '@prima/api' dev` — start just the API
- `bun install` at root — installs all workspace deps in one go, hoisted to root `node_modules`

### Pattern 2: TypeScript Project References (lightweight)

**What:** One `tsconfig.base.json` at root, every package's `tsconfig.json` extends it. We do NOT use full `composite: true` project references for Phase 0 — too much config overhead for empty packages. Bun resolves cross-workspace types at runtime through the workspace symlinks.

**When to use:** Hackathon — keep it simple. Add full project references in Phase 1 if Phase 0 churn proves IDE intellisense breaks.

**Example `tsconfig.base.json`:**
```json
// Source: TS docs + bun.com/docs/runtime/typescript
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "resolveJsonModule": true,
    "verbatimModuleSyntax": false,
    "isolatedModules": true,
    "types": ["bun-types"]
  }
}
```

**Per-workspace `tsconfig.json` (e.g., `apps/api/tsconfig.json`):**
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist",
    "noEmit": true
  },
  "include": ["src/**/*.ts"]
}
```

### Pattern 3: Spike-Script Anatomy

**What:** Each spike is a standalone `.ts` file under `scripts/spikes/` that:
- Loads `.env`
- Imports the SDK
- Performs ONE happy-path call
- Logs the result with a clear `[OK]` / `[FAIL]` marker
- Exits with code 0 on success, 1 on any failure

**Why:** Verifier (Nyquist Validation) can grep for `[OK]` markers; success is binary; logs are demo-friendly.

**Example shape (`scripts/spikes/spike-0g-compute.ts`):**
```typescript
// Source: https://github.com/0gfoundation/0g-compute-ts-starter-kit (verified 2026-04-30)
import { ethers } from 'ethers';
import { createZGComputeNetworkBroker } from '@0glabs/0g-serving-broker';
import OpenAI from 'openai';

const RPC_URL = process.env.OG_RPC_URL ?? 'https://evmrpc-testnet.0g.ai';
const PK = process.env.OG_BROKER_PRIVATE_KEY!;
const PROVIDER = process.env.OG_PROVIDER_ADDRESS!;
// fallback if no provider configured: list providers, pick first
// Phase 1 will introduce dynamic listService(); Phase 0 hardcodes for spike speed.

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(PK, provider);
  const broker = await createZGComputeNetworkBroker(wallet);

  // 1. Ledger account (idempotent — addLedger fails if exists; catch + ignore)
  try {
    await broker.ledger.addLedger(3);
  } catch (e) {
    console.log('[INFO] ledger exists');
  }

  // 2. Acknowledge provider (once per provider per ledger)
  await broker.inference.acknowledgeProviderSigner(PROVIDER);

  // 3. Transfer minimum 1 OG to provider's inference account
  await broker.ledger.transferFund(PROVIDER, 'inference', ethers.parseEther('1'));

  // 4. Get service metadata
  const { endpoint, model } = await broker.inference.getServiceMetadata(PROVIDER);
  console.log('[INFO] endpoint:', endpoint, 'model:', model);

  // 5. Get auth headers for the chat completion
  const query = 'Reply with the single word OK.';
  const headers = await broker.inference.getRequestHeaders(PROVIDER, query);

  // 6. Run inference via OpenAI-compat client
  const openai = new OpenAI({ baseURL: endpoint, apiKey: '' });
  const completion = await openai.chat.completions.create(
    { messages: [{ role: 'user', content: query }], model },
    { headers },
  );
  const content = completion.choices[0].message.content ?? '';
  const chatId = completion.id;

  // 7. Verify TEE attestation — CORRECT ARG ORDER: (provider, chatId, content)
  const isValid = await broker.inference.processResponse(PROVIDER, chatId, content);

  console.log('[OK] response:', content);
  console.log('[OK] chatId:', chatId);
  console.log('[OK] tee_verified:', isValid);
  if (!isValid) {
    console.error('[FAIL] processResponse returned false');
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('[FAIL]', e);
  process.exit(1);
});
```

**Disposable, not production code.** These spikes get deleted (or moved to `docs/spikes-archive/`) at the end of Phase 1 when real adapters land.

### Anti-Patterns to Avoid in Phase 0

- **`bun init` then editing to monorepo:** Faster to write `package.json` files manually. `bun init` creates a single-package layout that fights you.
- **Ambitious folder structure with empty placeholder code in `packages/adapters/`:** Phase 0 makes the *directory* exist with a stub `src/index.ts`; it does NOT define interfaces yet. That's Phase 1.
- **Hardcoding the 0G provider address inside `packages/adapters/`:** Phase 0 spike *can* hardcode a provider for speed. Phase 1 must `listService()` dynamically. Don't promote spike code to a real adapter.
- **Running `bun --hot` for spikes:** Spikes are one-shot; use `bun run`, not hot-reload.
- **Trying to AXL-build with Go 1.21:** Will fail. Bump Go or defer to Phase 4 day 0.
- **Forgetting `bun.lockb` commit:** The lockfile is Bun-specific and must be committed for reproducibility.
- **Using a single `.env` file at repo root for everything:** OK for Phase 0 (small surface area), but document each var in `.env.example` AS YOU ADD IT.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Workspace dependency resolution | Custom symlink scripts | Bun's native `workspaces` + `workspace:*` | Bun handles hoisting + dedup. |
| Cross-workspace type imports | Path-mapping tsconfig hacks | Bun workspace symlinks + `tsconfig.base.json` extends | Bun automatically symlinks `node_modules/@prima/shared` → `packages/shared`. |
| TS execution under Bun | Compile-step or `tsc --build` | Bun runs `.ts` directly | No build step needed for development. |
| Hot-reload server | `nodemon`, `tsx watch` | `bun --hot src/index.ts` | Built-in, faster, zero deps. |
| Cron in-process | `node-cron`, `cron` package | `Bun.cron()` (Phase 3) | Built into Bun 1.3+. Phase 0 doesn't need it. |
| SQLite client | `better-sqlite3` | `bun:sqlite` (Phase 1) | Built-in, faster, no native build step. |
| HTTP fetch with retry | `axios`, `got` | Native `fetch` + small retry helper | Bun's `fetch` is global, retries trivially. |
| Wallet for spikes | Self-built ethers wrapper | `ethers.Wallet` directly in spike | Spike is disposable; ethers is the SDK's required peer dep anyway. |
| Lint + format | ESLint + Prettier | `@biomejs/biome` | One Rust binary, faster, single config. |
| `.env` parser | `dotenv` | Bun reads `.env` automatically | Bun's runtime auto-loads `.env`, `.env.local`, `.env.<NODE_ENV>`. |
| Deterministic per-agent encryption key (Phase 1, mention here) | UUID/random | HKDF from `MASTER_KEY` + agent handle | Per Pitfall #7 — key rotation breaks audit decryption. |

**Key insight:** Phase 0 is a structural phase. The build IS using stock libraries. The only things to write yourself are: workspace config, `agents.json` schema, `FEEDBACK.md` template, and the four spike scripts. Resist any urge to abstract or generalize.

## Common Pitfalls

### Pitfall A: Wrong `processResponse` argument order

**What goes wrong:** Calling `processResponse(provider, content, chatId)` (the order you'd guess from "verify a response by content + chatId") returns `false` for every valid response. Looks like TEE is broken; actually you swapped args.

**Why it happens:** Architecture research (`ARCHITECTURE.md` line 1098) wrote the wrong order. The 0G v0.6.x+ docs are explicit: **`processResponse(providerAddress, chatId, content)`**.

**How to avoid:** Pin the signature in `packages/shared/src/types.ts` as `processResponse(provider: string, chatId: string, content: string): Promise<boolean>` — when Phase 1 writes the adapter, the type system enforces order.

**Warning signs:** Every spike call returns `tee_verified: false` even though the model reply is sensible.

### Pitfall B: Wrong 0G SDK package scope

**What goes wrong:** `npm install @0glabs/0g-ts-sdk` (older labs scope at 0.3.1) when you need `@0gfoundation/0g-ts-sdk` (current foundation scope at 1.2.8). Storage spike fails with method-not-found errors.

**Why it happens:** Both packages exist on npm. The labs one is the legacy scope; foundation is current. Easy to copy-paste the wrong one from old tutorials.

**How to avoid:** Pin `^1.2.8` (NOT `^0.3.1`); never `npm install` without scope. Document in spike script's first comment.

### Pitfall C: Bun + native bindings

**What goes wrong:** A sponsor SDK transitively depends on a `.node` binary (node-gyp). Bun cannot load it; spike crashes with `Cannot find module` or segfaults.

**Why it happens:** Per Pitfall #29 in research/PITFALLS.md — Bun is 99.7% Node-compatible, but native bindings are the gap.

**How to avoid:** **Run all three sponsor spikes under Bun in Phase 0**. If any fails on a `.node` import, decide *immediately* between (a) replacing with a pure-JS alternative, (b) committing a Node sidecar boundary, or (c) escalating. **Don't proceed to Phase 1 with the question unresolved.**

**Warning signs:** `find node_modules -name '*.node'` returns hits in any sponsor SDK directory; spike output mentions `node-gyp`, `native module`, `.so`, `.dylib`, or `.dll`.

**Mitigation playbook (per Pitfall #6):** If `@0gfoundation/0g-ts-sdk` fails under Bun, build a 50-line Node sidecar at `apps/og-sidecar/` exposing `POST /storage/file/upload`, `POST /storage/file/download`, `POST /storage/kv/set`, `POST /storage/kv/get` over `localhost:9101`. Phase 1 adapter calls the sidecar via fetch instead of the SDK directly. **Document the decision in the Phase 0 commit message.**

### Pitfall D: KeeperHub workflow created but Turnkey wallet not yet provisioned

**What goes wrong:** `POST /api/workflows` returns 200 with a workflow ID, but `GET /api/workflows/{id}` for the wallet address returns `null` for several seconds (Turnkey enclave provisioning is real cryptography, not a DB insert — Pitfall #8).

**Why it happens:** Async wallet provisioning. The first response confirms the workflow's existence; the wallet is a downstream resource.

**How to avoid:** After `POST /api/workflows`, poll `GET /api/workflows/{id}` (or whatever the wallet-read endpoint is — verify on first call) until `wallet.address` is non-null, max 30s, 2s interval. Persist BOTH workflow ID and wallet address to `config/agents.json`. **Don't commit `agents.json` until both fields are populated.**

**Warning signs:** `agents.json` has `walletAddress: null` after provisioning; demo-time "Activate Agent" tries to read the wallet for balance check and fails.

### Pitfall E: Two agents share a Turnkey wallet

**What goes wrong:** Per Pitfall #19 — copy-paste `agents.json` entry from `prima-cycle` to `prima-scalper` and forget to update `walletId`. Both agents trade from one wallet → nonce collisions.

**How to avoid:** Phase 0 writes a load-time validator in `packages/shared/src/schemas/agents.ts`:
```typescript
// Pseudocode
const schema = z.array(AgentSchema).refine(
  (agents) => new Set(agents.map(a => a.walletAddress)).size === agents.length,
  'Agent wallet addresses must be unique',
);
```
Validator runs in `apps/api/src/index.ts` startup and in each agent's startup. Refuses to start on collision.

### Pitfall F: Sepolia ETH faucet drained / rate-limited at funding time

**What goes wrong:** Funding two Turnkey wallets requires Sepolia ETH (gas) + Circle test USDC (capital). Faucets rate-limit aggressively; doing this at demo time is fatal (Pitfall #30).

**How to avoid:** Fund in Phase 0 with **100x demo trade volume** (per Pitfall #30). Verify with `viem.publicClient.getBalance()` before committing `agents.json`. Document funding source URLs in `FUNDING_LOG.md` (or as comment in `agents.json` next to each address).

**Specific faucets:**
- **Sepolia ETH:** Alchemy Sepolia faucet (`https://www.alchemy.com/faucets/ethereum-sepolia`) — 0.05 ETH per request, daily limit. Or QuickNode (`https://faucet.quicknode.com/ethereum/sepolia`).
- **Circle USDC on Sepolia:** `https://faucet.circle.com/` — 20 USDC per 2 hours per address. Run twice for 40 USDC × 2 wallets = 80 USDC total cycle.
- **0G Compute (separate broker funding, not the trading wallet):** `https://faucet.0g.ai` — 0.1 0G per day per wallet. Pre-fund 2x expected burn.

### Pitfall G: `FEEDBACK.md` written generically

**What goes wrong:** Per Pitfall #12 — bounty requires "specific and actionable" feedback. Generic praise ("docs were great!") disqualifies. Day-5 panic write-up is filler.

**How to avoid:** Phase 0 creates `FEEDBACK.md` with **structural headings**, not content. Add bullets WITH reproducer + suggestion every time pain hits during Phases 1-7. Aim for 8-15 specific items by demo day.

**Template (Phase 0 deliverable):**
```markdown
# KeeperHub Integration Feedback

Submitted as part of ETHGlobal OpenAgents 2026 ($500 separate bounty pool, up to 2 teams × $250).
Repo: <url>
Team: Prima
Built: April 30 – May 5, 2026

## Summary

Prima integrates KeeperHub as the execution layer for two autonomous trading agents
(`prima-cycle`, `prima-scalper`) on Sepolia USDC/WETH. Each agent has a dedicated
KeeperHub Turnkey-secured workflow that triggers Uniswap v3 swaps. We hit and
documented integration friction across the build; specific items below.

## Documentation Gaps

(Add bullets as you encounter them. Each must cite a specific URL or section, what
was missing, and what would have unblocked you.)

- (placeholder — fill incrementally)

## UX / UI Friction

(Specific friction points in the KeeperHub web app or API surface. Include screenshots
or step-by-step reproduction.)

- (placeholder — fill incrementally)

## Reproducible Bugs

(Each must include: 1) what you did, 2) what you expected, 3) what happened, 4) minimal
code to reproduce.)

- (placeholder — fill incrementally)

## Feature Requests

(What would have made the integration faster? Specific API or workflow primitive
suggestions.)

- (placeholder — fill incrementally)

## What Worked Well

(Brief — bounty rewards problem identification, but balance is fair.)

- (placeholder — fill incrementally)
```

### Pitfall H: Wrong contract address in `config/contracts.sepolia.json`

**What goes wrong:** Per Pitfall #18 — multiple "USDC" tokens exist on Sepolia. The pool you target uses ONE specific USDC address. Funding from the wrong faucet means `balanceOf` returns 0 even though the wallet shows tokens on Etherscan.

**How to avoid:** Lock these (verified 2026-04-30):

```json
// config/contracts.sepolia.json
{
  "chainId": 11155111,
  "rpcUrl": "https://sepolia.drpc.org",
  "explorer": "https://sepolia.etherscan.io",
  "usdc": "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  "weth": "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14",
  "uniswap_v3": {
    "swap_router_02": "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E",
    "quoter_v2": "0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3",
    "pool_usdc_weth_005": "0x3289680dd4d6c10bb19b899729cda5eef58aeff1",
    "pool_fee": 500
  }
}
```

The USDC + WETH addresses are **verified via Etherscan** (Circle's USDC; Uniswap-deployed WETH9). The pool is the deepest USDC/WETH pair on Sepolia ($747K TVL — verified GeckoTerminal 2026-04-30). The QuoterV2 address is the canonical Uniswap V3 Sepolia deployment.

## Code Examples

### Example 1: 0G Compute Spike (verified arg order)

See **Pattern 3** above for the full spike. Key lines (verified 2026-04-30 against `https://github.com/0gfoundation/0g-compute-ts-starter-kit`):

```typescript
// Source: 0G Compute starter kit README, verified 2026-04-30
const broker = await createZGComputeNetworkBroker(wallet);
await broker.ledger.addLedger(3);                           // 3 OG minimum
await broker.inference.acknowledgeProviderSigner(provider); // once per provider
await broker.ledger.transferFund(provider, 'inference', ethers.parseEther('1'));
const { endpoint, model } = await broker.inference.getServiceMetadata(provider);
const headers = await broker.inference.getRequestHeaders(provider, query);
// completion via OpenAI client with headers
const isValid = await broker.inference.processResponse(provider, completion.id, content);
//                                                     ^^^^^^^^  ^^^^^^^^^^^^^  ^^^^^^^
//                                                     1st arg   2nd arg        3rd arg
//                                                     CORRECT ORDER for v0.6.x+
```

### Example 2: 0G Storage Spike (file mode)

```typescript
// Source: https://github.com/0gfoundation/0g-storage-ts-starter-kit + 0G docs (verified 2026-04-30)
import { ZgFile, Indexer, Batcher, KvClient } from '@0gfoundation/0g-ts-sdk';
import { ethers } from 'ethers';

const RPC_URL = 'https://evmrpc-testnet.0g.ai';
const INDEXER_URL = 'https://indexer-storage-testnet-turbo.0g.ai';
const KV_URL = 'http://3.101.147.150:6789'; // verified per 0G docs; check at runtime

const provider = new ethers.JsonRpcProvider(RPC_URL);
const wallet = new ethers.Wallet(process.env.OG_STORAGE_PRIVATE_KEY!, provider);
const indexer = new Indexer(INDEXER_URL);

// 1. File upload
const file = await ZgFile.fromFilePath('./scripts/spikes/fixtures/sample.json');
const [tx, err] = await indexer.upload(file, RPC_URL, wallet, {
  encryption: { type: 'aes256', key: process.env.STORAGE_KEY! },  // 32-byte hex
});
if (err) throw err;
const rootHash = (tx as { rootHash: string }).rootHash;
console.log('[OK] file uploaded, rootHash:', rootHash);

// 2. File download
const blob = await indexer.downloadToBlob(rootHash, {
  proof: true,
  decryption: { symmetricKey: process.env.STORAGE_KEY! },
});
console.log('[OK] file downloaded, size:', blob.size);

// 3. KV set
const streamId = process.env.OG_KV_STREAM_ID!;
const nodes = await indexer.selectNodes();
const batcher = new Batcher(1, nodes, RPC_URL, wallet);
batcher.streamDataBuilder.set(
  streamId,
  ethers.toUtf8Bytes('agent:prima-cycle:strategy'),
  ethers.toUtf8Bytes(JSON.stringify({ rsi_threshold: 30, version: 1 })),
);
const [kvTx, kvErr] = await batcher.exec();
if (kvErr) throw kvErr;
console.log('[OK] KV set, tx:', kvTx);

// 4. KV get
const kvClient = new KvClient(KV_URL);
const value = await kvClient.getValue(
  streamId,
  ethers.encodeBase64(ethers.toUtf8Bytes('agent:prima-cycle:strategy')),
);
console.log('[OK] KV get:', value);
```

**Note:** The `STORAGE_KEY` env var is the AES-256 key (32 bytes hex). Per Pitfall #7, in Phase 1 derive this deterministically from `HKDF(MASTER_KEY, "agent:" + handle + ":storage")`. Phase 0 spike can use a hardcoded throwaway key — but document this and rotate before Phase 1.

### Example 3: KeeperHub Spike (REST surface, verified shapes)

```typescript
// Source: github.com/KeeperHub/keeperhub README + docs.keeperhub.com (inferred — verify shapes on first call)
const KH_BASE = 'https://app.keeperhub.com/api';
const KH_KEY = process.env.KH_API_KEY!;

const headers = {
  'Authorization': `Bearer ${KH_KEY}`,    // exact header format MUST be verified on first call
  'Content-Type': 'application/json',
};

// 1. Create workflow (paused on creation per EXEC-06)
const create = await fetch(`${KH_BASE}/workflows`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    name: 'wf-trade-prima-cycle',
    chain: 'sepolia',
    paused: true,
    description: 'Trade workflow for prima-cycle agent',
    // The "spec" (steps / actions) shape is the unknown; KH's API docs returned 403
    // on direct fetch. **First spike call resolves this** — log full response shape.
    spec: {
      // placeholder — verify what KH expects (likely a YAML or JSON workflow def)
    },
  }),
});
const created = await create.json();
console.log('[OK] workflow created:', created.id);
const workflowId = created.id;
const walletAddress = created.wallet?.address;  // verify field path on first call

// 2. Trigger workflow (Phase 0 spike just confirms the trigger path; doesn't actually swap)
const exec = await fetch(`${KH_BASE}/workflows/${workflowId}/execute`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    input: { dryRun: true },                // verify if KH supports dryRun; likely will skip in spike
  }),
});
const execution = await exec.json();
console.log('[OK] workflow triggered, runId:', execution.id);

// 3. Poll execution status
let status = execution.status;
const startedAt = Date.now();
while (status === 'running' && Date.now() - startedAt < 60_000) {
  await new Promise(r => setTimeout(r, 2_000));
  const poll = await fetch(`${KH_BASE}/workflows/${workflowId}/executions/${execution.id}`, { headers });
  const polled = await poll.json();
  status = polled.status;
  console.log('[INFO] status:', status, 'txHash:', polled.txHash);
}
console.log('[OK] final status:', status);

// 4. Verify Turnkey wallet address (SAVE TO config/agents.json)
console.log('[OK] turnkey wallet for cycle:', walletAddress);
```

**Calibration: REST shapes are MEDIUM confidence** (per stack research's note that `docs.keeperhub.com` returned 403 to direct fetch). Phase 0 plan should explicitly include a "live-verify the response shapes and update spike + adapter types" task. **Do not proceed past first 200 response without saving the actual JSON shape to a file** — Phase 1 adapter will need it.

### Example 4: `config/agents.json` schema and seed

```typescript
// Source: PROJECT.md "Key Decisions" + ARCHITECTURE.md SQLite schema
// packages/shared/src/schemas/agents.ts

import { z } from 'zod';

export const AgentSchema = z.object({
  handle: z.string().min(1),                                  // 'prima-cycle', 'prima-scalper'
  style: z.enum(['cycle', 'scalper']),
  specialty: z.literal('crypto-majors'),
  walletId: z.string().min(1),                                // KeeperHub Turnkey wallet ID
  walletAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/),     // Sepolia EVM address
  tradeWorkflowId: z.string().min(1),                         // KeeperHub wf-trade-{handle}
  reflectWorkflowId: z.string().min(1),                       // KeeperHub wf-reflect-{handle}
  axlPort: z.number().int().min(9000).max(9100),              // 9002 / 9012
  subscriptions: z.array(z.string()).default([]),             // populated Phase 2
});

export const AgentsConfigSchema = z.array(AgentSchema)
  .length(2, { message: 'Must have exactly 2 agents (cycle + scalper)' })
  .refine(
    (agents) => new Set(agents.map(a => a.walletAddress)).size === agents.length,
    'Agent wallet addresses must be unique (Pitfall #19)',
  )
  .refine(
    (agents) => new Set(agents.map(a => a.tradeWorkflowId)).size === agents.length,
    'Agent trade workflow IDs must be unique',
  )
  .refine(
    (agents) => new Set(agents.map(a => a.axlPort)).size === agents.length,
    'Agent AXL ports must be unique (Pitfall #14)',
  );

export type Agent = z.infer<typeof AgentSchema>;
export type AgentsConfig = z.infer<typeof AgentsConfigSchema>;
```

**Phase 0 deliverable `config/agents.json`** (filled by KeeperHub spike output):

```json
[
  {
    "handle": "prima-cycle",
    "style": "cycle",
    "specialty": "crypto-majors",
    "walletId": "<turnkey-wallet-id-from-keeperhub>",
    "walletAddress": "<0x... from keeperhub>",
    "tradeWorkflowId": "<kh-workflow-id-cycle-trade>",
    "reflectWorkflowId": "<kh-workflow-id-cycle-reflect>",
    "axlPort": 9002,
    "subscriptions": []
  },
  {
    "handle": "prima-scalper",
    "style": "scalper",
    "specialty": "crypto-majors",
    "walletId": "<turnkey-wallet-id-from-keeperhub>",
    "walletAddress": "<0x... from keeperhub>",
    "tradeWorkflowId": "<kh-workflow-id-scalper-trade>",
    "reflectWorkflowId": "<kh-workflow-id-scalper-reflect>",
    "axlPort": 9012,
    "subscriptions": []
  }
]
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `tsx` + `nodemon` for TS dev | Bun direct + `bun --hot` | Bun 1.x stable | Phase 0 has no `tsx` / `nodemon` dependency. |
| `npm` workspaces with `lerna` | Bun workspaces native | Bun 1.0+ | No third-party workspace tool. |
| `@0glabs/0g-ts-sdk@0.3.x` (labs scope) | `@0gfoundation/0g-ts-sdk@^1.2.8` (foundation scope) | Foundation refactor 2026 | Wrong scope = method-not-found errors. |
| `processResponse(provider, content, chatId)` | `processResponse(provider, chatId, content)` | 0G v0.6.x explicit doc | Wrong order = silent TEE failures. |
| KeeperHub MCP for backend agents | KeeperHub REST | Per Pitfall #9 | MCP is for Claude/Codex; REST for headless. |
| `prettier + eslint` | `@biomejs/biome` | Biome 1.0+ stable | One tool, faster, simpler config. |
| `dotenv` for env loading | Bun auto-loads `.env` | Bun built-in | No `import 'dotenv/config'` line. |

**Deprecated/outdated:**
- `0g-ts-sdk@0.3.1` from `@0glabs` scope — superseded.
- Hardcoded 0G model IDs (e.g., `model: "qwen3.6-plus"`) — Phase 1 must `listService()`. Phase 0 spike *can* hardcode for speed but flag as Phase 1 TODO.
- `@uniswap/smart-order-router` — heavy, fragile on Sepolia, never use (per stack research).

## Open Questions

1. **What is the exact KeeperHub auth header format?**
   - What we know: `KH_API_KEY` is the env var name (per stack research). REST base is `https://app.keeperhub.com/api`.
   - What's unclear: `Authorization: Bearer <key>` vs `X-API-Key: <key>` vs `KH_API_KEY: <key>`.
   - Recommendation: First spike call tries `Authorization: Bearer`; on 401, try alternatives. **Save the working format as a comment in `spike-keeperhub.ts` and in Phase 1 adapter.**

2. **What is the exact KeeperHub workflow `spec` JSON shape?**
   - What we know: `POST /api/workflows` accepts a body that includes a workflow definition. Multiple Sepolia chains supported.
   - What's unclear: Is the `spec` a full step-list inline, or a reference to a workflow template? Does it support a "swap on Uniswap v3" template, or do we hand-roll the contract call?
   - Recommendation: Phase 0 creates a **minimal no-op workflow** (just the metadata + paused state) to satisfy EXEC-06 pre-creation. Phase 1 fills in the actual swap step when we know the schema.

3. **Does KeeperHub support a `dryRun` option on `execute`, or only real on-chain submissions?**
   - What we know: Workflows can be paused at creation (Phase 0 sets `paused: true`).
   - What's unclear: Is there a "simulate" mode that returns the would-be tx without submitting?
   - Recommendation: First spike triggers a real (paused-then-unpaused) workflow with a 0-value transaction (no swap, just a state read). If KH won't run a paused workflow, defer the trigger spike to Phase 1.

4. **Bun + `@0glabs/0g-serving-broker@0.7.8` compatibility — does it have any native bindings?**
   - What we know: The package uses ethers v6 (pure JS) and `crypto.subtle` (Web Crypto, supported in Bun). Stack research said "Likely works but verify."
   - What's unclear: Whether any transitive dep (e.g., crypto helpers) pulls a `.node` file.
   - Recommendation: First action of Phase 0 spike — `find node_modules -name '*.node'` after install. If empty, low risk. If hits, decide sidecar vs swap.

5. **Bun + `@0gfoundation/0g-ts-sdk@1.2.8` Merkle tree code under Bun?**
   - What we know: The SDK does file system + crypto operations. Bun supports both APIs.
   - What's unclear: Has anyone benchmarked the upload path under Bun?
   - Recommendation: Spike's `[OK] file uploaded, rootHash:` output is the gate. If it doesn't print within 30s, switch to Node sidecar.

6. **Should we install AXL Go binaries in Phase 0 (per Pitfall #13) when host has Go 1.21.8 and AXL needs Go 1.25.5+?**
   - What we know: AXL is Phase 4 only. Pre-build in Phase 0 is a nice-to-have, not a phase-0 success criterion.
   - What's unclear: Whether bumping Go to 1.25.5+ now is worth the bandwidth.
   - Recommendation: **Defer AXL pre-build to Phase 4 day 0**. Add `tools/axl/README.md` with build instructions and a Go upgrade check (`go version` must be `>= go1.25.5`). This is honest and unblocks Phase 0.

7. **What environment variables does Phase 0 need documented in `.env.example`?**
   - List (confirmed scope):
     - `OG_RPC_URL=https://evmrpc-testnet.0g.ai`
     - `OG_BROKER_PRIVATE_KEY=` — funded with 0G via faucet
     - `OG_PROVIDER_ADDRESS=` — initially `0x69Eb5a0BD7d0f4bF39eD5CE9Bd3376c61863aE08` (per starter kit) but resolve at startup in Phase 1
     - `OG_STORAGE_PRIVATE_KEY=` — can be same as broker key
     - `OG_INDEXER_URL=https://indexer-storage-testnet-turbo.0g.ai`
     - `OG_KV_URL=http://3.101.147.150:6789`
     - `OG_KV_STREAM_ID=` — created via 0G CLI separately; if not, spike creates one
     - `STORAGE_KEY=` — 32-byte hex AES-256 key (Phase 0 throwaway; Phase 1 derives from MASTER_KEY)
     - `KH_API_KEY=` — KeeperHub API key, generated from KH dashboard
     - `SEPOLIA_RPC_URL=https://sepolia.drpc.org` (or Alchemy)

## Validation Architecture

### Test Framework

Per global CLAUDE.md "Don't write automated test cases", **we do NOT use a unit test framework**. Validation is via:
- TypeScript compilation (`bun --filter '*' typecheck`)
- Manual smoke via spike scripts
- On-chain reads via `viem`
- File existence checks
- JSON schema validation via Zod at runtime

| Property | Value |
|----------|-------|
| Framework | None (no automated tests) — manual smoke + typecheck + on-chain reads |
| Config file | `tsconfig.base.json` + `biome.json` |
| Quick run command | `bun --filter '*' typecheck && bun run spike:all` |
| Full suite command | (same) |

### Phase Requirements → Verification Map

| Req ID | Behavior | Type | Automated Command | File / Outcome Check |
|--------|----------|------|-------------------|----------------------|
| **ACCT-03** | Each agent gets a dedicated KeeperHub Turnkey-secured wallet on Sepolia | manual + on-chain | `bun run scripts/spikes/spike-keeperhub.ts` then `cat config/agents.json \| jq '[.[] \| .walletAddress] \| unique \| length'` returns `2` | `config/agents.json` has 2 distinct `walletAddress` fields, both `0x` regex-valid. |
| **EXEC-06** | Per-agent KeeperHub workflows pre-created (`wf-trade-{handle}`, `wf-reflect-{handle}`); Activate is unpause-only at runtime | manual + REST GET | `cat config/agents.json \| jq '[.[] \| .tradeWorkflowId, .reflectWorkflowId] \| unique \| length'` returns `4`; `curl -H "Authorization: Bearer $KH_API_KEY" https://app.keeperhub.com/api/workflows/<id>` returns `paused: true` for each | All 4 workflow IDs non-null in `agents.json`; KH dashboard shows 4 workflows in `paused` state. |

### Sampling Rate

- **Per task commit:** `bun --filter '*' typecheck` (typecheck only, ~5s)
- **Per wave merge:** `bun run spike:all` (typecheck + 4 spike scripts, ~3 min)
- **Phase gate (`/gsd:verify-work`):** Full sequence below executed manually:

### Phase 0 Success Criteria → Concrete Verification Commands

Maps to ROADMAP.md Phase 0 success criteria 1-5:

| # | Success Criterion | Verification Command | Pass Condition |
|---|--------------------|----------------------|----------------|
| **1** | Bun monorepo skeleton compiles and runs under Bun 1.3.x | `cd $REPO && bun install && bun --filter '*' typecheck` | Exit code 0; no errors. |
| 1a | Workspace structure correct | `test -d apps/api && test -d apps/agent-cycle && test -d apps/agent-scalper && test -d packages/shared && test -d packages/adapters && test -d packages/agent-runtime && test -d packages/learning-bus` | All directories present (exit 0). |
| 1b | Bun version sufficient | `bun --version \| awk -F. '{ exit ($1 > 1) || ($1 == 1 && $2 >= 3) ? 0 : 1 }'` | Exit 0 (Bun ≥ 1.3.x). |
| 1c | Hono boots | `cd apps/api && timeout 5 bun run src/index.ts &` then `curl -sf http://localhost:3000/healthz` | Returns 200 with `{"ok":true}` shape (or whatever was wired). User must run; Claude only scaffolds. |
| **2a** | 0G Compute spike works under Bun (or sidecar fallback committed) | `bun run scripts/spikes/spike-0g-compute.ts \| tee logs/spike-compute.log; grep -q '\[OK\] tee_verified: true' logs/spike-compute.log` | Exit 0 AND log contains `tee_verified: true`. |
| **2b** | 0G Storage file write+read+KV round-trip works under Bun (or sidecar) | `bun run scripts/spikes/spike-0g-storage.ts \| tee logs/spike-storage.log; grep -q '\[OK\] file uploaded' logs/spike-storage.log && grep -q '\[OK\] file downloaded' logs/spike-storage.log && grep -q '\[OK\] KV set' logs/spike-storage.log && grep -q '\[OK\] KV get' logs/spike-storage.log` | Exit 0 AND all 4 OK markers in log. |
| **2-fallback** | If 2a or 2b fails under Bun: Node sidecar boundary committed | `test -d apps/og-sidecar && test -f apps/og-sidecar/src/index.ts && grep -q 'localhost:9101' apps/og-sidecar/src/index.ts` | Sidecar exists with documented port; Phase 0 commit message includes "Node sidecar fallback for 0G under Bun". |
| **2c** | KeeperHub workflow create + trigger + Sepolia tx | `bun run scripts/spikes/spike-keeperhub.ts \| tee logs/spike-keeperhub.log; grep -q '\[OK\] workflow created' logs/spike-keeperhub.log && grep -q '\[OK\] workflow triggered' logs/spike-keeperhub.log` | Exit 0; log shows workflow ID and runId. |
| **3a** | Two trade workflows pre-created | `cat config/agents.json \| jq -e '[.[] \| .tradeWorkflowId] \| all(. != null and . != "")'` | Returns `true`. |
| **3b** | Two reflect workflows pre-created | `cat config/agents.json \| jq -e '[.[] \| .reflectWorkflowId] \| all(. != null and . != "")'` | Returns `true`. |
| **3c** | All 4 workflow IDs unique | `cat config/agents.json \| jq -e '([.[].tradeWorkflowId] + [.[].reflectWorkflowId]) \| unique \| length == 4'` | Returns `true`. |
| **3d** | Both Turnkey wallet addresses captured | `cat config/agents.json \| jq -e 'all(.[]; .walletAddress \| test("^0x[a-fA-F0-9]{40}$"))'` | Returns `true`. |
| **3e** | Wallet addresses distinct (Pitfall #19) | `cat config/agents.json \| jq -e '[.[].walletAddress] \| unique \| length == 2'` | Returns `true`. |
| **4a** | Both wallets funded with Sepolia ETH (≥ 0.05) | `bun run scripts/check-balances.ts \| grep -q 'all_eth_funded: true'` | Helper script reads balances via viem; ≥ 50 finney each. (See helper below.) |
| **4b** | Both wallets funded with USDC (≥ 50) | `bun run scripts/check-balances.ts \| grep -q 'all_usdc_funded: true'` | ≥ 50e6 (USDC has 6 decimals) per wallet. |
| **5** | `FEEDBACK.md` exists with KeeperHub bounty template | `test -f FEEDBACK.md && grep -q 'Documentation Gaps' FEEDBACK.md && grep -q 'UX / UI Friction' FEEDBACK.md && grep -q 'Reproducible Bugs' FEEDBACK.md && grep -q 'Feature Requests' FEEDBACK.md` | All 4 required sections present. |

**Helper script: `scripts/check-balances.ts`** (Phase 0 deliverable — used by both 4a and 4b checks):
```typescript
// Source: viem docs (verified 2026-04-30)
import { createPublicClient, http, formatEther, formatUnits, erc20Abi, parseAbi } from 'viem';
import { sepolia } from 'viem/chains';
import agents from '../config/agents.json' with { type: 'json' };
import contracts from '../config/contracts.sepolia.json' with { type: 'json' };

const client = createPublicClient({
  chain: sepolia,
  transport: http(process.env.SEPOLIA_RPC_URL ?? 'https://sepolia.drpc.org'),
});

const MIN_ETH = 50_000_000_000_000_000n;  // 0.05 ETH in wei
const MIN_USDC = 50_000_000n;             // 50 USDC (6 decimals)

async function main() {
  let allEth = true, allUsdc = true;
  for (const a of agents) {
    const eth = await client.getBalance({ address: a.walletAddress as `0x${string}` });
    const usdc = await client.readContract({
      address: contracts.usdc as `0x${string}`,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [a.walletAddress as `0x${string}`],
    });
    console.log(`${a.handle}: ETH=${formatEther(eth)} USDC=${formatUnits(usdc, 6)}`);
    if (eth < MIN_ETH) allEth = false;
    if (usdc < MIN_USDC) allUsdc = false;
  }
  console.log(`all_eth_funded: ${allEth}`);
  console.log(`all_usdc_funded: ${allUsdc}`);
  if (!allEth || !allUsdc) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
```

### Wave 0 Gaps

Phase 0 has **no test infrastructure to install** (per CLAUDE.md no-tests rule). The verification gaps are the spike scripts themselves and the balance-check helper:

- [ ] `scripts/spikes/spike-0g-compute.ts` — covers spike (2a) + provides log artifact for verification
- [ ] `scripts/spikes/spike-0g-storage.ts` — covers spike (2b)
- [ ] `scripts/spikes/spike-keeperhub.ts` — covers spikes (2c) + (3a-d), seeds `config/agents.json`
- [ ] `scripts/check-balances.ts` — covers (4a) + (4b)
- [ ] `scripts/spikes/README.md` — documents env var prereqs, run order, expected output
- [ ] `apps/api/src/index.ts` — minimal Hono app with `/healthz` for criterion (1c)
- [ ] `packages/shared/src/schemas/agents.ts` — Zod schema enforcing Pitfalls #14 + #19
- [ ] `config/contracts.sepolia.json` — locked addresses (Pitfall #18 mitigation)
- [ ] `config/agents.json` — populated by spike (3a-3e source of truth)
- [ ] `FEEDBACK.md` — covers criterion (5)
- [ ] `tsconfig.base.json` + per-workspace `tsconfig.json` extends — covers (1) typecheck path
- [ ] `tools/axl/README.md` — Phase 4 prep instructions (Go ≥ 1.25.5 required)

## Sources

### Primary (HIGH confidence)

- [Bun workspaces docs](https://bun.com/docs/pm/workspaces) — `workspaces` array in package.json, `--filter` flag for cross-workspace scripts, `workspace:*` protocol.
- [Bun TypeScript docs](https://bun.com/docs/runtime/typescript) — native TS execution, no transpile step.
- [0G Compute TS Starter Kit](https://github.com/0gfoundation/0g-compute-ts-starter-kit) — verified 2026-04-30: `processResponse(providerAddress, chatId, content)` argument order, ledger setup, OpenAI-compat client.
- [0G Inference docs](https://docs.0g.ai/developer-hub/building-on-0g/compute-network/inference) — provider model, rate limits.
- [0G Storage SDK docs](https://docs.0g.ai/developer-hub/building-on-0g/storage/sdk) — `ZgFile.fromFilePath`, `indexer.upload(file, RPC, signer, { encryption })`, `Batcher` + `KvClient.getValue`.
- [0G Storage TS Starter Kit](https://github.com/0gfoundation/0g-storage-ts-starter-kit) — file mode, KV mode, AES-256 encryption.
- [0G Galileo Testnet ChainList](https://chainlist.org/chain/16602) — Chain ID `16602`, RPC `https://evmrpc-testnet.0g.ai`, currency `0G`, explorer `https://chainscan-galileo.0g.ai`.
- [npm view @0glabs/0g-serving-broker](https://www.npmjs.com/package/@0glabs/0g-serving-broker) — current version `0.7.8` (verified 2026-04-30 via `npm view`).
- [npm view @0gfoundation/0g-ts-sdk](https://www.npmjs.com/package/@0gfoundation/0g-ts-sdk) — current version `1.2.8` (verified 2026-04-30 via `npm view`).
- [npm view hono](https://www.npmjs.com/package/hono) — current `4.12.16`.
- [npm view viem](https://www.npmjs.com/package/viem) — current `2.48.4`.
- [npm view ethers](https://www.npmjs.com/package/ethers) — current `6.16.0`.
- [Etherscan Sepolia: USDC](https://sepolia.etherscan.io/address/0x1c7d4b196cb0c7b01d743fbc6116a902379c7238) — Circle USDC token address verified.
- [Etherscan Sepolia: WETH](https://sepolia.etherscan.io/address/0xfff9976782d46cc05630d1f6ebab18b2324d6b14) — Uniswap WETH9 verified.
- [GeckoTerminal: USDC/WETH 0.05% pool](https://www.geckoterminal.com/sepolia-testnet/pools/0x3289680dd4d6c10bb19b899729cda5eef58aeff1) — pool depth $747K, 0.05% fee, address verified.
- [Etherscan Sepolia: SwapRouter02](https://sepolia.etherscan.io/address/0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E) — Uniswap V3 router address verified.
- [Circle Testnet Faucet](https://faucet.circle.com/) — 20 USDC per 2h per address; supports Sepolia.
- [Alchemy Sepolia faucet](https://www.alchemy.com/faucets/ethereum-sepolia) — 0.05 ETH per request.
- [QuickNode Sepolia faucet](https://faucet.quicknode.com/ethereum/sepolia) — alternative ETH faucet.
- [ETHGlobal OpenAgents 2026 KeeperHub prize page](https://ethglobal.com/events/openagents/prizes/keeperhub) — verified 2026-04-30: `$4500` main prize pool + `$500` separate feedback bounty (up to 2 teams × $250). Submission requires demo + GitHub repo + README + brief writeup. Feedback bounty requires "specific and actionable" content in UX, bugs, docs, or features.
- [KeeperHub repo (KeeperHub/keeperhub)](https://github.com/KeeperHub/keeperhub) — REST endpoints documented at high level: `/api/workflows`, `/api/workflows/{id}/execute`, `/api/workflows/{id}/executions`, `/api/integrations`, `/api/chains`. Sepolia listed in supported chains. Auth via `KH_API_KEY` referenced.
- [Gensyn AXL repo](https://github.com/gensyn-ai/axl) — verified 2026-04-30: `make build`, Go 1.25.5+, `openssl genpkey -algorithm ed25519`, `node-config.json` shape, default port 9001/9002, HTTP API on `localhost`.
- [Gensyn AXL docs](https://docs.gensyn.ai/tech/agent-exchange-layer) — endpoints, multi-daemon model.
- [Existing project research](file://./.planning/research/STACK.md, ARCHITECTURE.md, PITFALLS.md, SUMMARY.md) — verified 2026-04-30; cross-referenced for stack decisions.

### Secondary (MEDIUM confidence — verified across multiple sources but no canonical doc)

- KeeperHub `Authorization: Bearer <KH_API_KEY>` header format — inferred from the env var name and standard REST patterns. **First spike call must verify**; if it 401s, try `X-API-Key`.
- KeeperHub workflow `spec` JSON shape — not publicly schema'd; resolve on first call. Phase 0 spike creates a minimal "name + chain + paused" workflow to side-step until Phase 1.
- KeeperHub Turnkey wallet field path in `GET /api/workflows/{id}` response — inferred from repo READMEs (Para vs Turnkey ambiguity in marketing). Resolve on first call; document in `agents.json` schema.
- 0G Storage AES-256 encryption key handling under Bun — Bun supports Web Crypto natively; the SDK should work, but Pitfall #6 (Bun crypto edge cases) means Phase 0 must spike-verify.

### Tertiary (LOW confidence — flagged for Phase 1 follow-up)

- Whether `@0glabs/0g-serving-broker@0.7.8` has any transitive `.node` native bindings under Bun — `find node_modules -name '*.node'` after install will resolve.
- Whether KeeperHub supports `dryRun` mode on `/execute` — guess no; verify on first call.
- 0G Compute provider address volatility — the starter kit references `0x69Eb5a0BD7d0f4bF39eD5CE9Bd3376c61863aE08` but providers and models change. Phase 0 hardcodes the starter-kit provider for spike speed; Phase 1 calls `listService()` per Pitfall #3.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — npm versions verified live, addresses cross-referenced via Etherscan + GeckoTerminal.
- Architecture (Bun monorepo + spike-script pattern): HIGH — Bun docs explicit on `workspaces` and `--filter`.
- 0G Compute API: HIGH — starter kit code verified 2026-04-30; **`processResponse` arg order corrected from architecture research's swap**.
- 0G Storage API: HIGH — starter kit + docs cross-checked; AES-256 + Merkle tree shapes confirmed.
- KeeperHub REST: MEDIUM — endpoints confirmed at coarse grain; auth header format and workflow `spec` shape need first-call verification.
- AXL: HIGH for Phase 4 prep instructions; deferred from Phase 0 due to Go version gap on host.
- Sepolia infra: HIGH — all addresses verified on Etherscan.
- FEEDBACK.md format: HIGH — verified 2026-04-30 via ETHGlobal prize page.

**Research date:** 2026-04-30
**Valid until:** 2026-05-30 (30 days for stable stack; KeeperHub REST surface might churn — re-verify monthly).

---

*Research complete. Planner can now create PLAN.md files for Phase 0 with concrete, verifiable success criteria mapped to commands, locked stack versions, exact spike scripts, and committed mitigation paths for the Bun-vs-0G-SDK unknown.*
