---
phase: 00-scaffold-sponsor-spikes
plan: "03"
subsystem: keeperhub-spike
tags: [keeperhub, rest-api, auth-negotiation, workflow, sepolia, pitfall-D, spike]
dependency_graph:
  requires:
    - "00-01 (monorepo skeleton, workspace deps)"
  provides:
    - spike-keeperhub-script
    - auth-header-negotiation-pattern
    - keeperhub-api-surface-finding
  affects:
    - "Phase 1 adapter (packages/adapters/keeperhub.ts)"
    - "Plan 04 (provisioning script: 4 workflows + 2 Turnkey wallets)"
tech_stack:
  added: []
  patterns:
    - "Auth negotiation: probe GET /chains with Bearer first, X-API-Key fallback; accept 200 or 404 as auth-success (not 401/403)"
    - "Pitfall D mitigation: poll GET /workflows/{id} up to 30s for wallet.address after workflow creation"
    - "dryRun fallback: POST /execute with {input:{dryRun:true}}, retry with {} on 422/400"
    - "Spike-script anatomy: env guard → auth probe → workflow create → wallet poll → trigger → status poll → [OK] markers"
key_files:
  created:
    - scripts/spikes/spike-keeperhub.ts
  modified: []
decisions:
  - "Auth header format: UNKNOWN at commit time — KH_API_KEY is empty placeholder; must be verified after key generation from KeeperHub dashboard"
  - "Workflow JSON spec shape: UNKNOWN at commit time — full response body will be captured in logs/spike-keeperhub.log after live run"
  - "dryRun support: UNKNOWN — spike tries it, falls back to no-arg on 422/400"
  - "Spike exits at credential guard (process.exit(1)) when KH_API_KEY is empty — same pattern as 00-02 0G spikes"
metrics:
  duration: "3m 40s"
  completed: "2026-05-01"
  tasks_completed: 1
  tasks_total: 1
  files_created: 1
  files_modified: 0
---

# Phase 00 Plan 03: KeeperHub REST Spike Summary

**One-liner:** KeeperHub REST spike with empirical auth-header negotiation (Bearer → X-API-Key fallback), Sepolia workflow create, Pitfall D wallet-provisioning poll, and dryRun-fallback execution trigger.

## Results

### Spike Script Created

| File | Lines | Status |
|------|-------|--------|
| `scripts/spikes/spike-keeperhub.ts` | 178 | Written; exits credential guard with empty `KH_API_KEY` |

### Spike Execution (with empty KH_API_KEY)

```
[FAIL] KH_API_KEY missing in env
```

Expected — same pattern as Plan 02 0G spikes. `KH_API_KEY=` is a placeholder in `.env`.

### Typecheck Gate

`bun --filter '*' typecheck` — **exit code 0** across all 8 workspaces ✓

## Auth Header Winner

**Status: UNKNOWN (pending live key)**

The spike implements negotiation logic:
1. Probe `GET ${KH_BASE}/chains` with `Authorization: Bearer ${KH_KEY}`
2. On 200 or 404 → winner is `bearer` (logged as `[OK] auth_format_winner: bearer`)
3. On 401/403 → try `X-API-Key: ${KH_KEY}`
4. On 200 or 404 → winner is `x-api-key` (logged as `[OK] auth_format_winner: x-api-key`)
5. Both fail → exit 1 with diagnostic message

**To pin for Plan 04:** Run `bun run spike:keeperhub 2>&1 | tee logs/spike-keeperhub.log` after populating `KH_API_KEY` and read the `[OK] auth_format_winner:` line.

## Workflow JSON Response Shape

**Status: UNKNOWN (pending live key)**

The spike captures the full `createRes.text()` response body and logs it as:
```
[INFO] create response body: <full JSON>
```

The workflow ID extraction tries:
- `created.id`
- `created.workflowId`
- `created.workflow?.id`

**When logs/spike-keeperhub.log is populated:** Paste the `[INFO] create response body:` line content into Plan 04's Zod schema for the provisioning script.

## dryRun Support

**Status: UNKNOWN (pending live key)**

Spike tries `POST /execute` with `{ input: { dryRun: true } }`. On 422 or 400, retries with `{}`. The log will show which path succeeded.

## Pitfall D Mitigation

| File | Lines | Mitigation |
|------|-------|-----------|
| `scripts/spikes/spike-keeperhub.ts` | 83–97 | Poll `GET /workflows/{id}` every 2s up to 30s for `wallet.address` to become non-null |

**Status: UNKNOWN (pending live key)**

Log lines to look for:
```
[INFO] poll wallet: still null        ← provisioning in progress
[INFO] poll wallet: 0x...             ← address resolved
[OK] turnkey_wallet: 0x...            ← success within 30s
[WARN] wallet still null after 30s    ← Pitfall D triggered; check dashboard
```

## Open Issues / Unblockers for Plan 04

1. **KH_API_KEY needed:** Generate from KeeperHub dashboard and populate `.env`. Re-run spike; read `[OK] auth_format_winner:` line → pin that header in Plan 04 provisioning script and Phase 1 adapter.

2. **Workflow JSON shape needed:** After live run, paste `[INFO] create response body:` content to Plan 04 for Zod schema. The four field probes (`created.id`, `created.workflowId`, `created.workflow?.id`, wallet fields) cover common REST patterns; confirm which one maps.

3. **Execution endpoint path:** Plan 04 uses `/workflows/{id}/execute`. After live run, verify this is correct or note the actual path from 404 responses.

4. **Unpause endpoint:** Plan 04 will call `/workflows/{id}/unpause` for "Activate Agent". The spike doesn't test this — Phase 1 verifies. If KeeperHub uses a different verb (e.g., `PATCH /workflows/{id}` with `{ paused: false }`), Phase 1 must adapt.

## Recommended FEEDBACK.md Bullets

*(For Plan 06 owner — KeeperHub bounty submission)*

1. **Auth header docs were not publicly accessible at research time** — `docs.keeperhub.com` returned 403 to automated research tools. The spike had to negotiate empirically (Bearer first, X-API-Key fallback) rather than following documentation. Consider publishing auth format in the API landing page or README.

2. **Turnkey wallet provisioning is asynchronous after workflow creation** — the workflow record is created immediately but `wallet.address` may be null for several seconds (potentially up to 30s). Polling is required. Add a `status` field or webhook to the `POST /workflows` response that signals when the wallet is ready.

3. **dryRun parameter support on /execute is undocumented** — couldn't verify if `{ input: { dryRun: true } }` is accepted. Spike falls back to `{}` on 422/400. Explicit dryRun support would help pre-demo testing without consuming Sepolia gas.

## Deviations from Plan

### Auto-detected: KH_API_KEY is empty placeholder

- **Found during:** Task 1 (spike run)
- **Issue:** `.env` has `KH_API_KEY=` (empty), causing spike to exit at credential guard before any API calls
- **Action:** Spike committed as-is (per objective: "capture whatever response it gets, log the outcome clearly, and commit regardless")
- **Impact:** Auth format winner, workflow JSON shape, and dryRun support are all UNKNOWN — all three are documented as open issues for Plan 04

### logs/.gitkeep already tracked or gitignored

- `.gitignore` excludes `logs/*.log` (runtime output). `logs/.gitkeep` was handled by git's existing ignore/track rules.

### None — plan executed exactly as written for file creation

## Self-Check: PASSED

| Item | Status |
|------|--------|
| `scripts/spikes/spike-keeperhub.ts` | FOUND (178 lines) |
| `grep KH_API_KEY` | FOUND |
| `grep negotiateAuth` | FOUND |
| `grep "Authorization.*Bearer"` | FOUND |
| `grep "X-API-Key"` | FOUND |
| `grep workflow_created` | FOUND |
| `grep workflow_triggered` | FOUND |
| `grep tx_hash` | FOUND |
| `grep "Pitfall D"` | FOUND |
| `grep "paused: true"` | FOUND |
| `grep "chain: 'sepolia'"` | FOUND |
| `bun --filter '*' typecheck` | PASSED (8 workspaces) |
| Commit `a548a22` (Task 1) | FOUND |
