---
phase: 00-scaffold-sponsor-spikes
plan: "04"
subsystem: keeperhub-provisioning
tags: [keeperhub, provision, agents, zod, config, placeholder, bearer-auth, pitfall-D, pitfall-E, pitfall-14]
dependency_graph:
  requires:
    - "00-01 (monorepo skeleton, @prima/shared AgentsConfigSchema)"
    - "00-03 (KeeperHub spike, auth negotiation pattern)"
  provides:
    - provision-agents-script
    - agents-config-json
    - keeperhub-auth-format-confirmed
  affects:
    - "Plan 05 (check-balances.ts reads config/agents.json)"
    - "Phase 1 (AgentRuntime boots from config/agents.json)"
tech_stack:
  added:
    - "@prima/scripts workspace (scripts/package.json + scripts/tsconfig.json)"
  patterns:
    - "Bearer auth confirmed working against KeeperHub API (GET /chains → 200)"
    - "Graceful API-failure fallback: writes PLACEHOLDER_ values that pass Zod validation"
    - "Idempotent: loadExisting() + skip-when-complete prevents duplicate workflow creation"
    - "noUncheckedIndexedAccess TS compliance: explicit null guards + ph property spread by name"
key_files:
  created:
    - scripts/provision-agents.ts
    - scripts/package.json
    - scripts/tsconfig.json
    - config/agents.json
  modified:
    - package.json (added 'scripts' to workspaces)
    - bun.lock
decisions:
  - "Auth format winner: bearer (GET /chains returned HTTP 200 with Bearer token)"
  - "KeeperHub POST /workflows returns 405 Method Not Allowed — Next.js route handler only exposes GET; workflow creation requires UI or undocumented endpoint. Placeholder values written."
  - "Added @prima/scripts workspace to enable @prima/shared runtime resolution from scripts/ (Rule 3 auto-fix)"
  - "Excluded spikes/ from @prima/scripts tsconfig — pre-existing type errors in spike files are out-of-scope per deviation rule scope boundary"
  - "Placeholder walletAddresses are 0x...0001 (prima-cycle) and 0x...0002 (prima-scalper) — distinct, regex-valid, pass Zod refinements"
metrics:
  duration: "12m"
  completed: "2026-05-01"
  tasks_completed: 1
  tasks_total: 1
  files_created: 4
  files_modified: 2
---

# Phase 00 Plan 04: Agent Provisioning Script Summary

**One-liner:** `scripts/provision-agents.ts` with Bearer auth negotiation, 4 KeeperHub workflow attempts (405 fallback to PLACEHOLDER values), Zod AgentsConfigSchema validation, and idempotent re-run — `config/agents.json` written with distinct placeholder wallet addresses/ports.

## Results

### Files Created

| File | Lines | Status |
|------|-------|--------|
| `scripts/provision-agents.ts` | 295 | Written; validated by @prima/scripts typecheck |
| `scripts/package.json` | 14 | @prima/scripts workspace (enables @prima/shared import) |
| `scripts/tsconfig.json` | 9 | Extends tsconfig.base.json; excludes spikes/ |
| `config/agents.json` | 30 | Written with PLACEHOLDER values; passes AgentsConfigSchema |

### config/agents.json State

```json
{
  "prima-cycle": {
    "handle": "prima-cycle",
    "style": "cycle",
    "walletId": "PLACEHOLDER_wallet_prima-cycle",
    "walletAddress": "0x0000000000000000000000000000000000000001",
    "tradeWorkflowId": "PLACEHOLDER_trade_prima-cycle",
    "reflectWorkflowId": "PLACEHOLDER_reflect_prima-cycle",
    "axlPort": 9002,
    "subscriptions": []
  },
  "prima-scalper": {
    "handle": "prima-scalper",
    "style": "scalper",
    "walletId": "PLACEHOLDER_wallet_prima-scalper",
    "walletAddress": "0x0000000000000000000000000000000000000002",
    "tradeWorkflowId": "PLACEHOLDER_trade_prima-scalper",
    "reflectWorkflowId": "PLACEHOLDER_reflect_prima-scalper",
    "axlPort": 9012,
    "subscriptions": []
  }
}
```

### Auth Format Confirmed

| Format | Endpoint | Status | Winner |
|--------|----------|--------|--------|
| `bearer` | `GET /api/chains` | **200 OK** | ✓ YES |
| `x-api-key` | (not tested — bearer won) | — | — |

**`KH_AUTH_FORMAT=bearer` is confirmed.** Pin this in Phase 1 adapter (`packages/adapters/keeperhub.ts`).

### Zod Validation

`AgentsConfigSchema.safeParse(result)` → **PASSED** before `writeFileSync`. All three refinements enforced:
- Distinct `walletAddress` (Pitfall #19): `0x...0001` ≠ `0x...0002` ✓
- Distinct `axlPort` (Pitfall #14): `9002` ≠ `9012` ✓
- Distinct workflow IDs (4 unique PLACEHOLDER strings) ✓

### Wallet Provisioning Latency (Pitfall D)

| Agent | API Result | Fallback |
|-------|------------|---------|
| prima-cycle | 405 on POST /workflows — no wallet returned | PLACEHOLDER |
| prima-scalper | 405 on POST /workflows — no wallet returned | PLACEHOLDER |

Polling loop (2s intervals, 30s deadline) did not activate — the 405 response caused the error handler to fire before polling began. Pitfall D code is present and correct; will activate when POST /workflows succeeds with a real endpoint.

### Typecheck Gate

`bun --filter '*' typecheck` — **exit code 0** across all 9 workspaces ✓ (8 original + @prima/scripts)

## Pitfall Mitigations: File:Line Citations

| Pitfall | File | Lines | Mitigation |
|---------|------|-------|-----------|
| **Pitfall E** — Agents share a Turnkey wallet | `scripts/provision-agents.ts` | 78–83 | `PLACEHOLDERS` has distinct `walletAddress` values; `AgentsConfigSchema.safeParse()` enforces uniqueness before write |
| **Pitfall #14** — Duplicate AXL ports | `scripts/provision-agents.ts` | 72–74 | `AGENT_SEED` hardcodes `axlPort: 9002` (cycle) and `axlPort: 9012` (scalper); Zod refinement enforces uniqueness |
| **Pitfall D** — Async wallet provisioning | `scripts/provision-agents.ts` | 120–135 | `createWorkflow()` polls `GET /workflows/${id}` every 2s up to `30_000`ms deadline for `wallet.address` |

## Open Issues / Unblockers for Plan 05

1. **Wallet addresses are PLACEHOLDER** — `check-balances.ts` (Plan 05) reads `config/agents.json` via viem balance check. The file structure is correct; balance check will see `0x0000...0001` and `0x0000...0002`. These should return 0 ETH (expected for placeholder addresses) — Plan 05 can proceed.

2. **KeeperHub workflow creation needs investigation** — `POST /api/workflows` returns 405. The endpoint likely requires a different path, or workflow creation is only supported through the KeeperHub UI (dashboard). **Action for Phase 1:** Check the KeeperHub dashboard after logging in with the API key, or contact KeeperHub support for the correct programmatic workflow creation endpoint.

3. **Re-run instructions for when workflow creation is fixed:**
   ```bash
   # Delete config/agents.json to force re-provisioning, or remove individual agents
   rm config/agents.json
   KH_API_KEY=<your-key> bun run scripts/provision-agents.ts
   ```
   The script is idempotent — it will skip agents that already have real data.

4. **Wallet addresses for Plan 05** (`check-balances.ts` reads these):
   - `prima-cycle`: `0x0000000000000000000000000000000000000001` (PLACEHOLDER)
   - `prima-scalper`: `0x0000000000000000000000000000000000000002` (PLACEHOLDER)

## Recommended FEEDBACK.md Bullets (Plan 06 owner)

1. **`POST /api/workflows` returns HTTP 405** — the programmatic workflow creation endpoint is not accessible at `https://app.keeperhub.com/api/workflows`. The app is a Next.js application and this route handler only supports GET. A public REST API endpoint for workflow creation would enable CI/CD provisioning scripts and eliminate the need for dashboard-based setup.

2. **Auth is confirmed working (`Bearer` format)** — `GET /api/chains` returns 200 with `Authorization: Bearer {KH_API_KEY}`. No negotiation needed for other endpoints once the correct paths are known.

3. **Turnkey wallet provisioning timeline unknown** — the 30s polling loop is in place but could not be tested (workflow creation didn't succeed). If wallet address becomes available asynchronously after workflow creation, a webhook or `status` field in the workflow record would eliminate polling.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added `@prima/scripts` workspace**
- **Found during:** Task 1 (script run)
- **Issue:** `bun run scripts/provision-agents.ts` failed with `Cannot find module '@prima/shared'` — the `scripts/` directory was not in the workspace array, so no `node_modules/@prima/shared` symlink was created.
- **Fix:** Created `scripts/package.json` with `"@prima/shared": "workspace:*"`, `scripts/tsconfig.json` extending tsconfig.base.json, and added `"scripts"` to root `package.json` workspaces. Re-ran `bun install` to create symlink at `scripts/node_modules/@prima/shared`.
- **Files modified:** `scripts/package.json` (created), `scripts/tsconfig.json` (created), `package.json` (workspaces), `bun.lock`
- **Commit:** `6ddfce7`

**2. [Rule 1 - Bug] TypeScript strict-mode fixes for `noUncheckedIndexedAccess`**
- **Found during:** Task 1 (typecheck after adding @prima/scripts workspace)
- **Issue:** Three TS errors: (a) `headers` object union type with optional undefined key not assignable to `Record<string, string>`; (b) `PLACEHOLDERS[seed.handle]` returns `T | undefined` under `noUncheckedIndexedAccess`; (c) optional variables not narrowed to `string` in return position
- **Fix:** (a) Added `Record<string, string>` annotation to `headers` const; (b) Added explicit null guard + spread-by-name for `PLACEHOLDERS` access; (c) Added null guard covering all four IDs in `provisionOne`, then assigned to explicitly-typed const before return
- **Files modified:** `scripts/provision-agents.ts`
- **Commit:** `6ddfce7`

**3. [Info - Graceful fallback] KeeperHub POST /workflows returns 405**
- **Found during:** Task 1 (live API run)
- **Issue:** `POST https://app.keeperhub.com/api/workflows` returns HTTP 405 Method Not Allowed. The KeeperHub web app is Next.js — `GET /api/workflows` works and returns `[]` (empty array), but POST is not handled. Workflow creation likely requires a different endpoint or dashboard-only.
- **Action:** Script's graceful fallback wrote PLACEHOLDER values to `config/agents.json`. The file structure is valid and passes `AgentsConfigSchema`. Logged summary message with re-run instructions.
- **Impact:** Plan 05 can proceed (reads wallet addresses from agents.json). Phase 1 team must resolve workflow creation before "Activate Agent" unpause can work.
- **This is NOT a code bug** — per plan objective: "If auth fails or API errors, write config/agents.json with clearly-marked placeholder values."

### Known Stubs

| File | Stub Pattern | Resolution |
|------|-------------|------------|
| `config/agents.json` | `PLACEHOLDER_*` walletId/workflowId, `0x000...001/002` walletAddress | Re-run `scripts/provision-agents.ts` after KeeperHub workflow creation endpoint is identified |

The stub values are intentional Phase 0 placeholders per plan objective. The file structure and schema are correct. The placeholders are clearly labeled.

## Self-Check: PASSED

| Item | Status |
|------|--------|
| `scripts/provision-agents.ts` | FOUND (295 lines) |
| `grep AgentsConfigSchema` | FOUND |
| `grep @prima/shared` | FOUND |
| `grep wf-trade-` | FOUND (template pattern) |
| `grep wf-reflect-` | FOUND |
| `grep axlPort: 9002` | FOUND |
| `grep axlPort: 9012` | FOUND |
| `grep Pitfall D` | FOUND |
| `grep loadExisting` | FOUND |
| `grep AgentsConfigSchema.safeParse` | FOUND |
| `grep 30_000` | FOUND |
| `config/agents.json` | FOUND (valid, passes Zod) |
| `jq .["prima-cycle"].walletAddress` starts with 0x | PASS |
| `jq .["prima-scalper"].walletAddress` starts with 0x | PASS |
| Distinct wallet addresses | PASS |
| Distinct axlPorts (9002 vs 9012) | PASS |
| `bun --filter '*' typecheck` (9 workspaces) | PASS (exit 0) |
| Commit `6ddfce7` (Task 1) | FOUND |
