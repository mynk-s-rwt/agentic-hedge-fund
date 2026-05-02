# Project State: Prima

**Initialized:** 2026-04-30
**Mode:** yolo
**Granularity:** standard

## Project Reference

**Core Value:** Anyone can open a trade row and understand exactly what the agent saw, what it decided, why, whether it followed risk rules, what quote it received, how execution happened, where it settled, and how the result was broadcast — every link verifiable end-to-end.

**Current Focus:** Phase 1 execution — Wave 3 is complete after 01-06; Wave 4 begins with app wiring and Phase 1 verification in 01-07.

**Hackathon:** ETHGlobal OpenAgents 2026 — three load-bearing sponsors (0G Compute + Storage, KeeperHub, Gensyn AXL).

## Current Position

| Field | Value |
|-------|-------|
| Phase | Phase 1 (execution in progress) |
| Plan | `01-07` next; `01-01` through `01-06` complete |
| Status | Phase 0 complete; Phase 1 Wave 1, Wave 2, and Wave 3 complete; Wave 4 next |
| Progress | `[==                  ]` 1/7 phases complete (14%) |
| Last action | Completed 01-06: runtime settlement path, KV writes, trade-record upload, and API audit-row projection verified across the workspace; next active plan is 01-07. |

## Phase Overview

- [x] **Phase 0** — Scaffold + Sponsor Spikes ✓ (ACCT-03, EXEC-06)
- [ ] **Phase 1** — Single Agent End-to-End (26 reqs across ACCT/AGNT/DECN/RISK/EXEC/AUDT) — Wave 1 through Wave 3 complete, Wave 4 next
- [ ] **Phase 2** — Second Agent + Cross-Agent Learning (InMemoryBus) (9 reqs across AGNT/LEARN)
- [ ] **Phase 3** — Self-Reflection Loop (7 REFL reqs)
- [ ] **Phase 4** — AXL Integration (LearningBus Swap) (LEARN-03, LEARN-09)
- [ ] **Phase 5** — Audit API + Failure Flows (RISK-04, EXEC-07, 3 AUDT reqs)
- [ ] **Phase 6** — UI Dashboard (8 UI reqs) — LAST phase per explicit user requirement

## Performance Metrics

| Metric | Value |
|--------|-------|
| v1 requirements | 53 |
| Mapped to phases | 53 (100%) |
| Orphaned requirements | 0 |
| Phases | 7 |
| Hard constraints validated | 10/10 |
| Plans drafted | 15 |
| Plans approved | 8 |
| Plans complete | 14 |

## Accumulated Context

### Key Decisions (from PROJECT.md)

- Two agents (`prima-cycle` + `prima-scalper`) on USDC/WETH — minimum viable for AXL to be load-bearing
- Plain TS classes for agents (NOT Pi) — Pi is a developer tool, not a runtime
- `LearningBus` interface with `InMemoryBus` + `AXLBus` impls — unblocks Phases 1-3 without AXL daemon
- KeeperHub Turnkey wallets as agent trading wallets — no custom key management
- Bun + Hono + Vite stack — lightweight, fast cold start, native TS
- UI is the LAST phase, not concurrent — backend correctness is the harder problem
- Reflection cadence hourly (not daily) — demo timeline is minutes, not days
- AXL for async post-trade learning sharing only, NO peer voting/quorum — adds latency + groupthink
- Privy or Dynamic for email login (UI phase) — account abstraction is non-negotiable

### Open Research Flags (resolve during phase execution)

| Phase | Flag |
|-------|------|
| Phase 0 | Bun + 0G SDK compatibility (30-min spike — pre-resolved with Node sidecar fallback if needed) |
| Phase 0 | KeeperHub workflow REST endpoint shapes (`docs.keeperhub.com` returned 403 to research; verify on first SDK call) |
| Phase 1 | 0G `processResponse(chatID)` exact API surface (verified in shared type pin + compute adapter; keep validating against live provider behavior) |
| Phase 1 | KeeperHub execution endpoint drift vs docs/examples (live adapter now pinned with fallback; keep re-validating before demo) |
| Phase 4 | AXL daemon bootstrap — libp2p auto-discover vs manual peer key registration (first-install validation) |

### Critical Pitfalls (top 8 — full set in research/PITFALLS.md)

1. **0G Compute rate limit** (30/min sustained, 5 burst, 5 concurrent) — token-bucket limiter from Phase 1 day 1
2. **Sepolia USDC/WETH liquidity is thin** — pin 0.05% fee tier pool (`0x3289680dd4d6c10bb19b899729cda5eef58aeff1`); cap demo trades at ~$2 / 0.001 WETH
3. **Bun + 0G SDK compat unverified** — Phase 0 spike; Node sidecar fallback well-defined
4. **TEE attestation in trade path** — move `processResponse(chatID)` to audit-write path, fire-and-forget after settlement
5. **AXL multi-machine fragility** — single-machine localhost peering (`9002` + `9012`); pre-recorded fallback video
6. **Audit chain integrity on partial failures** — SQLite mirror of every audit step; `try { ... } finally` seal; failure stage marked
7. **Self-mutation degenerate strategy** — `mutable_fields` whitelist + range bounds + magnitude cap + cooldown
8. **Two agents same wallet collision** — distinct Turnkey wallets verified at provisioning (Phase 0)

### Stack Anchors (from research/STACK.md)

- Bun 1.3.12, Hono 4.12.x, TypeScript 5.7.x
- Vite 7, React 19.2.x, Tailwind v4 (with `@tailwindcss/vite`)
- viem 2.48.x (primary), ethers 6.13.x (only inside `src/sdk/0g/*` for SDK peer dep)
- `@0glabs/0g-serving-broker` (Compute) + `@0gfoundation/0g-ts-sdk@1.2.1` (Storage — recommended over `@0glabs/0g-ts-sdk@0.3.1`)
- KeeperHub via REST (`https://app.keeperhub.com/api`) — no first-party TS SDK
- Gensyn AXL Go daemon — build from source, ~80 LOC TS HTTP wrapper
- Uniswap v3 SDK + Sepolia 0.05% USDC/WETH pool ($747K TVL)
- `bun:sqlite` (zero-infra DB), Bun.cron (in-process scheduler)
- Privy email login + KeeperHub Turnkey trading wallets — distinct concerns

### Architecture Anchors (from research/ARCHITECTURE.md)

- Five processes at demo time: 1 Hono API + 2 Bun agents + 2 AXL daemons (`9002` + `9012`)
- Process-per-agent (NOT workers/threads) — crash isolation, parallel demo legibility, AXL identity model
- Per-agent runtime: 7 cooperating loops sequentially with `busy` mutex (Monitor / Inbox / Signal / Risk / Executor / Broadcaster / Reflector)
- Three-tier state: SQLite (read engine + audit join), 0G KV (mutable strategy/positions/trust), 0G Storage (immutable evidence — Merkle roots stored back to SQLite)
- Adapter-first build: shared types → six adapter interfaces with Mocks → pure RiskEngine → AgentRuntime FSM → apps/api → first agent end-to-end via mocks → real adapters one at a time → second agent + InMemoryBus → AXLBus swap → reflection → UI last

### TODOs

- Execute `01-07` under native GSD flow, then run the full Phase 1 validation and review
- Confirm the runtime env surface now includes `OG_FLOW_ADDRESS` for direct 0G KV writes before 01-06/01-07 integration
- Reach `01-07` checkpoint with a real Phase 1 verification surface and then review the entire phase

### Blockers

None.

## Session Continuity

| Field | Value |
|-------|-------|
| Last command | Completed native GSD execution for 01-06 and verified the full workspace typecheck (2026-05-02) |
| Last context window | 01-06 closed with runtime settlement, 0G KV writes, trade-record uploads, and SQLite audit-row projection; next plan is app wiring and manual verification |
| Next command | Execute 01-07 (app wiring + seed + Phase 1 verification contract) in Wave 4 |
| Files in active context | PROJECT.md, REQUIREMENTS.md, ROADMAP.md, STATE.md, `phases/01-single-agent-end-to-end/`, config.json, packages/adapters, packages/agent-runtime, apps/api |

## Files

### Active

- `.planning/PROJECT.md` — vision, requirements, key decisions
- `.planning/REQUIREMENTS.md` — 53 v1 requirements with phase mappings
- `.planning/ROADMAP.md` — 7-phase structure (this is the spine)
- `.planning/STATE.md` — this file
- `.planning/research/SUMMARY.md`
- `.planning/research/STACK.md`
- `.planning/research/ARCHITECTURE.md`
- `.planning/research/PITFALLS.md`
- `.planning/research/FEATURES.md`
- `.planning/config.json`

### Phase 0 Plans (completed)

- `.planning/phases/00-scaffold-sponsor-spikes/00-01-PLAN.md` — Wave 1: Bun monorepo skeleton
- `.planning/phases/00-scaffold-sponsor-spikes/00-02-PLAN.md` — Wave 2: 0G Compute + Storage spikes
- `.planning/phases/00-scaffold-sponsor-spikes/00-03-PLAN.md` — Wave 2: KeeperHub REST spike
- `.planning/phases/00-scaffold-sponsor-spikes/00-04-PLAN.md` — Wave 3: KeeperHub workflow + Turnkey wallet provisioning
- `.planning/phases/00-scaffold-sponsor-spikes/00-05-PLAN.md` — Wave 4: viem balance reader + verify script (autonomous: false — requires manual wallet funding)
- `.planning/phases/00-scaffold-sponsor-spikes/00-06-PLAN.md` — Wave 1: FEEDBACK.md + AXL README placeholder
- `.planning/phases/00-scaffold-sponsor-spikes/00-RESEARCH.md`
- `.planning/phases/00-scaffold-sponsor-spikes/00-VALIDATION.md`

### Phase 1 Plans

- `.planning/phases/01-single-agent-end-to-end/01-01-PLAN.md` — Wave 1: shared schemas + RiskEngine + cycle prompt ✓
- `.planning/phases/01-single-agent-end-to-end/01-01-SUMMARY.md` — completed summary for 01-01
- `.planning/phases/01-single-agent-end-to-end/01-02-PLAN.md` — Wave 1: API SQLite schema + internal events + activate/pause routes ✓
- `.planning/phases/01-single-agent-end-to-end/01-02-SUMMARY.md` — completed summary for 01-02
- `.planning/phases/01-single-agent-end-to-end/01-03-PLAN.md` — Wave 2: 0G adapters + token-bucket limiter ✓
- `.planning/phases/01-single-agent-end-to-end/01-03-SUMMARY.md` — completed summary for 01-03
- `.planning/phases/01-single-agent-end-to-end/01-04-PLAN.md` — Wave 2: Uniswap + KeeperHub adapters ✓
- `.planning/phases/01-single-agent-end-to-end/01-04-SUMMARY.md` — completed summary for 01-04
- `.planning/phases/01-single-agent-end-to-end/01-05-PLAN.md` — Wave 3: AgentRuntime FSM + HOLD/risk-block flows ✓
- `.planning/phases/01-single-agent-end-to-end/01-05-SUMMARY.md` — completed summary for 01-05
- `.planning/phases/01-single-agent-end-to-end/01-06-PLAN.md` — Wave 3: settlement + trade-record + audit-row persistence ✓
- `.planning/phases/01-single-agent-end-to-end/01-06-SUMMARY.md` — completed summary for 01-06
- `.planning/phases/01-single-agent-end-to-end/01-07-PLAN.md` — Wave 4: app wiring + seed + Phase 1 verification
- `.planning/phases/01-single-agent-end-to-end/01-VALIDATION.md`

---
*State initialized: 2026-04-30*
*Last updated: 2026-05-02 — Phase 1 Wave 3 completed through 01-06*
