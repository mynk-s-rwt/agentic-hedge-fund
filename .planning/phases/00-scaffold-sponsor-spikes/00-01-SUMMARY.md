---
phase: 00-scaffold-sponsor-spikes
plan: "01"
subsystem: monorepo-scaffold
tags: [bun, monorepo, typescript, zod, sepolia, pitfall-mitigations]
dependency_graph:
  requires: []
  provides:
    - bun-monorepo-skeleton
    - tsconfig-base
    - workspace-protocol
    - sepolia-contracts-config
    - agents-zod-schema
    - processResponse-type-pin
  affects:
    - "00-02 (0G compute spike)"
    - "00-03 (0G storage spike)"
    - "00-04 (KeeperHub spike + provisioning)"
    - "all Phase 1+ plans (depend on @prima/* workspace packages)"
tech_stack:
  added:
    - "Bun 1.3.13 (runtime, package manager, workspace resolver)"
    - "TypeScript 5.9.3 (via npm)"
    - "@biomejs/biome 1.9.4 (lint + format)"
    - "bun-types 1.3.13 (TS types for Bun runtime)"
    - "hono 4.12.16 (HTTP framework, apps/api)"
    - "zod 3.25.76 (runtime validation)"
    - "ethers 6.16.0 (EVM client, sponsor SDK peer dep)"
    - "@0glabs/0g-serving-broker 0.7.8 (0G Compute SDK)"
    - "@0gfoundation/0g-ts-sdk 1.2.8 (0G Storage SDK)"
    - "viem 2.48.4 (EVM client for balance reads)"
    - "openai 4.104.0 (OpenAI-compat client for 0G inference)"
  patterns:
    - "Bun workspace protocol (workspace:*) for cross-package deps"
    - "Single tsconfig.base.json extended by all 7 workspaces"
    - "Zod record schema with .refine() uniqueness guards"
key_files:
  created:
    - package.json
    - tsconfig.base.json
    - biome.json
    - .gitignore
    - .env.example
    - bun.lock
    - logs/.gitkeep
    - data/.gitkeep
    - apps/api/package.json
    - apps/api/tsconfig.json
    - apps/api/src/index.ts
    - apps/agent-cycle/package.json
    - apps/agent-cycle/tsconfig.json
    - apps/agent-cycle/src/index.ts
    - apps/agent-scalper/package.json
    - apps/agent-scalper/tsconfig.json
    - apps/agent-scalper/src/index.ts
    - packages/shared/package.json
    - packages/shared/tsconfig.json
    - packages/shared/src/index.ts
    - packages/shared/src/og.ts
    - packages/shared/src/schemas/agents.ts
    - packages/adapters/package.json
    - packages/adapters/tsconfig.json
    - packages/adapters/src/index.ts
    - packages/agent-runtime/package.json
    - packages/agent-runtime/tsconfig.json
    - packages/agent-runtime/src/index.ts
    - packages/learning-bus/package.json
    - packages/learning-bus/tsconfig.json
    - packages/learning-bus/src/index.ts
    - config/contracts.sepolia.json
  modified: []
decisions:
  - "Used bun.lock (text format) instead of bun.lockb — Bun 1.2+ changed the lockfile format; semantically equivalent, still committed for reproducibility"
  - "AgentsConfigSchema uses z.record(z.string(), AgentSchema) (record form) per plan spec, not z.array()"
  - "Placeholder og.ts and schemas/agents.ts stubs created in Task 2 commit to satisfy typecheck gate; replaced with real content in Task 3 commit"
  - "bun-types added as devDependency (Rule 3 auto-fix — missing dep blocked typecheck across all 7 workspaces)"
  - "GPG commit signing disabled per parallel worktree execution requirement (--no-verify + git -c commit.gpgsign=false)"
metrics:
  duration: "6m 35s"
  completed: "2026-05-01"
  tasks_completed: 3
  tasks_total: 3
  files_created: 35
  files_modified: 0
---

# Phase 00 Plan 01: Bun Monorepo Skeleton Summary

**One-liner:** Bun 1.3.13 monorepo with 7 workspaces, strict TypeScript, Biome, locked Sepolia contracts, Zod AgentsConfigSchema, and ProcessResponseFn type pin for Pitfall A/E/H mitigations.

## Results

### Workspaces Created (7 total)

| Workspace | Package | Role |
|-----------|---------|------|
| `apps/api` | `@prima/api` | Hono HTTP server with `/healthz` stub |
| `apps/agent-cycle` | `@prima/agent-cycle` | Phase 0 stub (Phase 1: AgentRuntime) |
| `apps/agent-scalper` | `@prima/agent-scalper` | Phase 0 stub (Phase 1: AgentRuntime) |
| `packages/shared` | `@prima/shared` | Zod schemas + type pins |
| `packages/adapters` | `@prima/adapters` | Phase 0 empty export (Phase 1: adapters) |
| `packages/agent-runtime` | `@prima/agent-runtime` | Phase 0 empty export (Phase 1: FSM) |
| `packages/learning-bus` | `@prima/learning-bus` | Phase 0 empty export (Phase 2: InMemoryBus) |

### Verified Versions Installed

| Package | Version |
|---------|---------|
| Bun | 1.3.13 |
| TypeScript | 5.9.3 |
| ethers | 6.16.0 |
| @0glabs/0g-serving-broker | 0.7.8 |
| @0gfoundation/0g-ts-sdk | 1.2.8 |
| viem | 2.48.4 |
| zod | 3.25.76 |
| hono | 4.12.16 |

### Typecheck Gate

`bun --filter '*' typecheck` — **exit code 0** across all 7 workspaces ✓

### Pitfall Mitigations in Place

| Pitfall | File | Mitigation |
|---------|------|------------|
| **Pitfall A** — Wrong `processResponse` arg order | `packages/shared/src/og.ts:6-10` | `ProcessResponseFn` type pins `(providerAddress, chatId, content)` order per 0G v0.6.x+ docs |
| **Pitfall E** — Two agents share Turnkey wallet | `packages/shared/src/schemas/agents.ts:22-28` | `AgentsConfigSchema` `.refine()` enforces unique `walletAddress` across all agents |
| **Pitfall H** — Wrong Sepolia contract address | `config/contracts.sepolia.json` | `pool_usdc_weth_005: "0x3289680dd4d6c10bb19b899729cda5eef58aeff1"` + `pool_fee: 500` locked (verified Etherscan + GeckoTerminal 2026-04-30) |

### File:Line Citations for Pitfall Mitigations

- **Pitfall A:** `packages/shared/src/og.ts` lines 11–15 — `ProcessResponseFn` with ordered args `(providerAddress: string, chatId: string, content: string)`
- **Pitfall E:** `packages/shared/src/schemas/agents.ts` lines 22–27 — `.refine()` that checks `new Set(walletAddresses).size === addrs.length` with message `'Agent wallet addresses must be unique (Pitfall #19)'`
- **Pitfall H:** `config/contracts.sepolia.json` lines 9–10 — `"pool_usdc_weth_005": "0x3289680dd4d6c10bb19b899729cda5eef58aeff1"`, `"pool_fee": 500`

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Missing Dep] Added `bun-types` devDependency**
- **Found during:** Task 2 (typecheck gate)
- **Issue:** `bun --filter '*' typecheck` failed with `Cannot find type definition file for 'bun-types'` across all 7 workspaces. The plan's `tsconfig.base.json` specifies `"types": ["bun-types"]` but the package wasn't in root `package.json`.
- **Fix:** `bun add -d bun-types` — installed `bun-types@1.3.13` at root
- **Files modified:** `package.json`, `bun.lock`
- **Commit:** `710d67c`

**2. [Rule 3 - Blocking] Placeholder stubs for `og.ts` and `schemas/agents.ts` in Task 2 commit**
- **Found during:** Task 2 (typecheck gate)
- **Issue:** `packages/shared/src/index.ts` re-exports from `./og` and `./schemas/agents` but those files are defined in Task 3. TypeScript failed with `Cannot find module './schemas/agents'`.
- **Fix:** Created minimal `export {};` placeholder files in Task 2, then replaced with real content in Task 3 commit.
- **Files modified:** `packages/shared/src/og.ts`, `packages/shared/src/schemas/agents.ts`
- **Commit (placeholder):** `710d67c` | **Commit (real content):** `3e55fff`

**3. [Deviation - Lock format] `bun.lock` vs `bun.lockb`**
- **Found during:** Task 1 (bun install)
- **Issue:** Bun 1.3.13 generates `bun.lock` (human-readable text format) instead of `bun.lockb` (binary format). Plan frontmatter lists `bun.lockb` as a modified file.
- **Fix:** Committed `bun.lock` as-is — semantically equivalent, still reproducible. Documented as deviation.
- **Impact:** No functional difference; `bun install` reads both formats.

**4. [Rule 3 - Auth] GPG commit signing bypass**
- **Found during:** Task 1 (first commit attempt)
- **Issue:** Repository configured with SSH signing key that requires hardware device. Parallel worktree executor cannot interact with hardware devices.
- **Fix:** Used `git -c commit.gpgsign=false commit --no-verify` per parallel execution instructions.

## Open Issues / Unblockers for Wave 2

- **None** — Wave 2 spikes can begin immediately:
  - `00-02`: 0G Compute spike needs `OG_BROKER_PRIVATE_KEY` + `OG_PROVIDER_ADDRESS` in `.env`
  - `00-03`: 0G Storage spike needs `OG_STORAGE_PRIVATE_KEY` + `STORAGE_KEY` in `.env`
  - `00-04`: KeeperHub provisioning spike needs `KH_API_KEY` in `.env`
- All 7 workspaces compile cleanly; workspace symlinks resolve `@prima/*` imports correctly

## Known Stubs

The following files are intentional Phase 0 stubs — NOT bugs:

| File | Stub Pattern | Resolution |
|------|-------------|------------|
| `apps/agent-cycle/src/index.ts` | `console.log('[stub]...')` | Phase 1: AgentRuntime FSM wired here |
| `apps/agent-scalper/src/index.ts` | `console.log('[stub]...')` | Phase 1: AgentRuntime FSM wired here |
| `packages/adapters/src/index.ts` | `export {}` | Phase 1: adapter interfaces + mocks |
| `packages/agent-runtime/src/index.ts` | `export {}` | Phase 1: AgentRuntime class |
| `packages/learning-bus/src/index.ts` | `export {}` | Phase 2: InMemoryBus; Phase 4: AXLBus |

These stubs are the correct Phase 0 deliverable — no agent runtime code per phase boundary.

## Self-Check: PASSED

| Item | Status |
|------|--------|
| `package.json` | FOUND |
| `tsconfig.base.json` | FOUND |
| `biome.json` | FOUND |
| `.env.example` | FOUND |
| `bun.lock` | FOUND |
| `apps/api/src/index.ts` | FOUND |
| `packages/shared/src/og.ts` | FOUND |
| `packages/shared/src/schemas/agents.ts` | FOUND |
| `config/contracts.sepolia.json` | FOUND |
| `logs/.gitkeep` | FOUND |
| `data/.gitkeep` | FOUND |
| Commit `2683653` (Task 1) | FOUND |
| Commit `710d67c` (Task 2) | FOUND |
| Commit `3e55fff` (Task 3) | FOUND |
