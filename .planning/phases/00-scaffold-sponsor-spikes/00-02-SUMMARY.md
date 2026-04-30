---
phase: 00-scaffold-sponsor-spikes
plan: "02"
subsystem: og-sdk-spikes
tags: [0g-compute, 0g-storage, bun, spikes, sidecar, pitfall-A, pitfall-B, pitfall-C]
dependency_graph:
  requires:
    - "00-01 (monorepo skeleton, workspace deps, type pins)"
  provides:
    - spike-0g-compute-script
    - spike-0g-storage-script
    - og-sidecar-scaffold
    - bun-vs-node-compatibility-finding
  affects:
    - "Phase 1 adapters (packages/adapters/og-compute.ts, og-storage.ts)"
    - "Phase 1 sidecar activation (OG_USE_SIDECAR=true if Bun-direct failed)"
tech_stack:
  added: []
  patterns:
    - "Spike-script anatomy: env guard → SDK init → happy-path call → [OK] markers → exit 1 on failure"
    - "Pitfall A: processResponse(providerAddress, chatId, content) arg order pinned in code + comment"
    - "Pitfall B: @0gfoundation/0g-ts-sdk (not deprecated @0glabs labs scope)"
    - "Pitfall C mitigation: apps/og-sidecar/ scaffold committed preemptively"
key_files:
  created:
    - scripts/spikes/spike-0g-compute.ts
    - scripts/spikes/spike-0g-storage.ts
    - scripts/spikes/fixtures/sample.json
    - scripts/spikes/README.md
    - apps/og-sidecar/package.json
    - apps/og-sidecar/tsconfig.json
    - apps/og-sidecar/src/index.ts
  modified:
    - FEEDBACK.md
decisions:
  - "Bun-vs-Node compatibility decision DEFERRED: both spikes exited at credential guards before SDK calls; no native-binding errors on module load; re-run after .env populated"
  - "apps/og-sidecar/ scaffold committed regardless of spike outcome (Pitfall C mitigation)"
  - "processResponse(PROVIDER, chatId, content) arg order pinned in spike code — wrong order silently returns false (Pitfall A)"
  - "@0gfoundation/0g-ts-sdk used for storage spike — NOT the deprecated @0glabs labs scope (Pitfall B)"
metrics:
  duration: "4m 12s"
  completed: "2026-05-01"
  tasks_completed: 3
  tasks_total: 3
  files_created: 7
  files_modified: 1
---

# Phase 00 Plan 02: 0G SDK Spikes + og-sidecar Scaffold Summary

**One-liner:** 0G Compute + Storage spike scripts under Bun with Pitfall A/B mitigations, og-sidecar Node fallback scaffold, and Bun-vs-Node compatibility decision documented as deferred pending funded .env.

## Results

### Spike Scripts Created

| Script | SDK | Status | Exit Reason |
|--------|-----|--------|-------------|
| `scripts/spikes/spike-0g-compute.ts` | `@0glabs/0g-serving-broker@0.7.8` | [FAIL] credential guard | `OG_BROKER_PRIVATE_KEY` empty in .env |
| `scripts/spikes/spike-0g-storage.ts` | `@0gfoundation/0g-ts-sdk@1.2.8` | [FAIL] credential guard | `OG_STORAGE_PRIVATE_KEY` empty in .env |

Both scripts loaded and parsed successfully under Bun (no native-binding errors). Exit was at the explicit `process.exit(1)` credential guard — the expected failure mode for an unpopulated `.env`.

### Spike Output Logs

**Compute spike (logs/spike-compute.log):**
```
[FAIL] OG_BROKER_PRIVATE_KEY missing in env
```
Expected — env placeholder. No Bun runtime error, no native binding failure.

**Storage spike (logs/spike-storage.log):**
```
[FAIL] OG_STORAGE_PRIVATE_KEY (or OG_BROKER_PRIVATE_KEY) missing
```
Expected — env placeholder. No Bun runtime error, no native binding failure.

### og-sidecar Scaffold

`apps/og-sidecar/` committed and typechecks across all 8 workspaces:

| File | Contents |
|------|---------|
| `package.json` | `@prima/og-sidecar`, hono@^4.12.16, port 9101 |
| `tsconfig.json` | extends `../../tsconfig.base.json` |
| `src/index.ts` | `/healthz` + 6 × 501 stubs: `/compute/inference`, `/compute/verify`, `/storage/file/upload`, `/storage/file/download`, `/storage/kv/set`, `/storage/kv/get` |

### Typecheck Gate

`bun --filter '*' typecheck` — **exit code 0** across all 8 workspaces ✓

## Bun-vs-Node Decision

**Status: DEFERRED**

Both spikes exited at the credential guard before any SDK calls were made. The module load passed without native-binding errors, which is a positive signal for Bun compatibility — but runtime behavior of `createZGComputeNetworkBroker`, `ZgFile.fromFilePath`, `Indexer.upload`, `Batcher.exec`, and `KvClient.getValue` could not be verified without funded testnet keys.

**When to re-run:** After populating `.env` with funded 0G testnet keys:
```bash
mkdir -p logs
bun run spike:compute 2>&1 | tee logs/spike-compute.log
bun run spike:storage 2>&1 | tee logs/spike-storage.log
```

**Decision paths:**
- Both pass → Bun-direct path confirmed; `apps/og-sidecar/` stays inert; Phase 1 builds direct adapters
- Either fails with native-binding error → Activate sidecar path (`OG_USE_SIDECAR=true`); Phase 1 fills `apps/og-sidecar/src/index.ts` endpoints

## Pitfall Mitigations

### Pitfall A — processResponse arg order (compute spike)

| File | Line | Mitigation |
|------|------|-----------|
| `scripts/spikes/spike-0g-compute.ts` | 82 | `processResponse(PROVIDER, chatId, content)` — exact arg order in code |
| `scripts/spikes/spike-0g-compute.ts` | 10–11 | Comment block with Pitfall A citation |
| `scripts/spikes/README.md` | — | Pitfall A reminder under "Pitfall reminders" section |

The spike also exits 1 if `processResponse` returns `false`, catching wrong-arg-order silent failures on every call.

### Pitfall B — @0gfoundation scope (storage spike)

| File | Line | Mitigation |
|------|------|-----------|
| `scripts/spikes/spike-0g-storage.ts` | 17 | `import { ZgFile, Indexer, Batcher, KvClient } from '@0gfoundation/0g-ts-sdk'` |
| `scripts/spikes/spike-0g-storage.ts` | 9–10 | Comment: "Pitfall B: this uses @0gfoundation/0g-ts-sdk (foundation scope, current)" |

### Pitfall C — Bun + native bindings (sidecar scaffold)

`apps/og-sidecar/src/index.ts` line 2–9 explicitly cites Pitfall C and the mitigation playbook. The scaffold is inert until Phase 1 decides to activate it.

## Deviations from Plan

### Auto-detected: .env credentials were empty placeholders

- **Found during:** Task 1 (spike run)
- **Issue:** `.env` has `OG_BROKER_PRIVATE_KEY=` (empty), causing both spikes to exit at credential guard before SDK calls
- **Action:** Spikes committed as-is (per objective: "capture whatever response they get, log the outcome clearly, and commit regardless")
- **FEEDBACK.md updated:** Bun-vs-Node decision documented as DEFERRED with re-run instructions
- **No further action needed:** The `apps/og-sidecar/` scaffold is already committed as the Pitfall C fallback

### None — plan executed exactly as written for file creation

All 7 required files created, typecheck passes, FEEDBACK.md updated.

## Open Issues / Unblockers for Plan 03

- **None** — Plan 03 (KeeperHub spike) is independent of 0G spike outcomes
- Plan 03 needs `KH_API_KEY` in `.env` (currently empty)
- The Bun-vs-Node decision for 0G SDKs does not block KeeperHub spike work

## Self-Check: PASSED

| Item | Status |
|------|--------|
| `scripts/spikes/spike-0g-compute.ts` | FOUND |
| `scripts/spikes/spike-0g-storage.ts` | FOUND |
| `scripts/spikes/fixtures/sample.json` | FOUND |
| `scripts/spikes/README.md` | FOUND |
| `apps/og-sidecar/package.json` | FOUND |
| `apps/og-sidecar/tsconfig.json` | FOUND |
| `apps/og-sidecar/src/index.ts` | FOUND |
| Commit `5f27dc9` (Task 1) | FOUND |
| Commit `ab1406d` (Task 2) | FOUND |
| Commit `01a5136` (Task 3) | FOUND |
| Commit `e8a3bbe` (FEEDBACK.md) | FOUND |
| `bun --filter '*' typecheck` | PASSED (8 workspaces) |
