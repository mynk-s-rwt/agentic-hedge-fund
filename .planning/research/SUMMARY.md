# Project Research Summary

**Project:** Prima (autonomous AI trading agent prime broker dashboard) / Helix internals
**Domain:** Autonomous on-chain AI trading agents on Sepolia testnet using 0G + KeeperHub + Gensyn AXL
**Researched:** 2026-04-30
**Confidence:** HIGH

## Executive Summary

Prima is a prime-broker-style dashboard for autonomous AI trading agents that monitor markets, make TEE-attested decisions, execute reliably, and produce a complete audit trail for every action. Two PRDs sit in the repo: `Helix_PRD_v1.docx` (technical, multi-agent fund vision) and `Prima_PRD_v1.pdf` (product wrapper). Same internals, different framing — Prima is the way the product is sold; Helix is what's running underneath.

The recommended build is a Bun + Hono + TypeScript monorepo with five processes at demo time: one Hono API server (with SQLite + WebSocket fan-out), two agent runtimes (`prima-cycle`, `prima-scalper`), and two AXL daemons on distinct ports. The hero feature is the **audit modal** — it isn't a UI nicety, it's a join across six tables (market snapshots, AI decisions with 0G chatID, risk-check arrays, KeeperHub run IDs, Sepolia tx hashes, AXL event IDs). Every other component must produce referenceable, joinable evidence; if any link is missing, the demo collapses.

The biggest risks are concrete, not generic: 0G Compute's 30 req/min sustained / 5 burst rate limit (a real demo constraint that requires a token-bucket limiter), Sepolia USDC/WETH liquidity (use the 0.05% fee-tier pool — $747K TVL — and pin `fee: 500` in code; cap demo trades at ~$2 / 0.001 WETH), and a Bun-vs-0G-SDK compatibility unknown that requires a 30-minute Phase 0 spike (Node sidecar fallback is well-defined, so this does not block roadmap work). KeeperHub's `FEEDBACK.md` is bounty-only, not main-prize gating, but worth submitting both. The `LearningBus` interface with `InMemoryBus` + `AXLBus` implementations is the unlock that makes Phases 1–3 viable without the AXL daemon.

## Key Findings

### Recommended Stack

Bun 1.3.12 (April 2026) is the right runtime: native TS, built-in `bun:sqlite` (3-6× faster than `better-sqlite3`), built-in cron via `Bun.cron()`, and built-in WebSocket. Hono is a ~12KB framework with first-class Bun support. Vite + React + TypeScript + Tailwind v4 for the (deferred) frontend. `viem` over `ethers` for wallet/chain operations (lighter, better TS).

**Core technologies:**
- **Bun 1.3.12 + Hono** — backend runtime + framework; eliminates Node-vs-Edge ambiguity, removes build pipeline overhead
- **`bun:sqlite`** — file-based, zero-infra DB for read-engine cache + audit join table
- **`@0gfoundation/0g-ts-sdk@1.2.1`** — 0G Storage (file mode + KV mode); recommended over the older `@0glabs/0g-ts-sdk@0.3.1` because docs and starter kit point here
- **`@0glabs/0g-serving-broker`** — 0G Compute (only Compute SDK, unambiguous). OpenAI-compatible client; models discovered at runtime via `broker.inference.listService()` (never hardcoded — catalog changes frequently)
- **KeeperHub via REST** — no first-party TS SDK exists; write a thin TS wrapper around `https://app.keeperhub.com/api` authenticated by `KH_API_KEY`. Turnkey wallets per org are confirmed; Sepolia is supported. MCP/CLI exist but REST is the most reliable path for headless agent runtime.
- **Gensyn AXL** — Go daemon, no npm package. Build from source (Go 1.25.5+). Write our own ~80 LOC TypeScript HTTP wrapper for `/send`, `/recv`, `/topology`, `/mcp`, `/a2a` endpoints.
- **Uniswap v3 SDK + Sepolia 0.05% fee-tier pool** — pool `0x3289680dd4d6c10bb19b899729cda5eef58aeff1` ($747K TVL, ~$10K daily volume); SwapRouter02 at `0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E`
- **Vite + React + TS + Tailwind v4 + Privy + TanStack Query + Zustand** — frontend stack; UI is the last phase

**Do NOT use:**
- Pi (terminal coding harness, not a runtime to embed)
- Express (Hono is the choice)
- Next.js (no SSR/RSC needed; Vite is faster for hackathon dashboard)
- Hardcoded 0G model IDs (catalog changes)
- The 0.3% USDC/WETH pool on Sepolia ($21K TVL, $80 daily — too thin)

### Expected Features

Eight feature categories map to `REQUIREMENTS.md`:

**Must have (table stakes — demo collapses without):**
- Account creation + agent provisioning (Privy email login + KeeperHub Turnkey trading wallet — separate concerns)
- Agent state machine (Idle → Monitoring → Signaling → RiskChecking → Quoting → Executing → Settled → Broadcasting → Monitoring) with HOLD and Failure paths as first-class
- 0G inference call with TEE attestation verification + decision-proof storage
- Risk validator (signal validity, confidence threshold, position size cap, balance check, asset allowlist, agent-active check) — pure function, gated before execution
- Uniswap quote + KeeperHub workflow execution + settlement confirmation
- Complete audit trail per trade (the join across 6 tables — the hero feature)
- Two agents trading USDC/WETH on Sepolia, divergent styles producing visibly different decisions
- Activity feed + trade history + audit modal (UI phase)

**Should have (differentiators):**
- Hourly self-reflection loop with constrained strategy mutation (writes to 0G KV, history appended)
- Cross-agent learning over `LearningBus` (publish + subscribe + simple ±1 trust scoring)
- AXL bus visualization in operator dashboard (cinematic — animated message arcs between peer nodes)

**Defer (v2+ / out of scope for MVP):**
- Mainnet, multi-chain, multi-pair, multi-strategy beyond Momentum+RSI
- Vault contract for LP deposits (per-agent KeeperHub Turnkey wallets are sufficient)
- ENS subnames, ERC-7857 iNFT minting
- Synchronous peer voting/quorum on the trade path (explicitly anti-feature)
- Backtesting, mobile-native app, real-time chat with the agent
- Performance fee accrual contract, KYC/compliance/custody flows

### Architecture Approach

Five processes at demo time: 1 Hono API + 2 agent runtimes + 2 AXL daemons on distinct ports (`9002`, `9012`). One agent = one Bun process running seven cooperating loops sequentially with a `busy` mutex (no concurrency inside an agent): Monitor (10s) / Inbox / Signal (calls 0G) / Risk (pure gate) / Executor (fires KeeperHub) / Broadcaster (decoupled from trade path so AXL outages never block trades) / Reflector (1h cron). Process-per-agent buys crash isolation, parallel demo legibility, and a clean scale-out path.

**Three-tier state partitioning:**
1. **SQLite** — read engine + dashboard cache + audit join table (every trade row keys into the chain)
2. **0G KV (mutable)** — strategy params, positions snapshot, peer trust scores
3. **0G Storage files (immutable, AES-256 encrypted)** — decision proofs, trade records, reflection text. Merkle roots become citation tokens stored back into SQLite.

**Adapter-first build order:** `packages/shared` types → six adapter interfaces with Mock impls → pure `RiskEngine` → `AgentRuntime` FSM scaffold → `apps/api` Hono server → first agent end-to-end via mocks producing audit rows → real adapters one at a time → second agent with `InMemoryBus` (or `LocalBusBridge` HTTP shim through the API for cross-process) → swap to `AXLBus` via env flag → reflection loop → UI last. Adapters/Mocks must exist before the runtime is wired.

**Major components:**
1. **`packages/shared`** — types, schemas (trade, learning, strategy), event names
2. **Adapters** — `OGCompute`, `OGStorage`, `KeeperHub`, `Uniswap`, `LearningBus` (interface + InMemoryBus + AXLBus), all with Mock impls
3. **`RiskEngine`** — pure function, no side effects, gates every execution
4. **`AgentRuntime`** — FSM with the 7 loops, single-agent process
5. **`apps/api` (Hono)** — REST + WebSocket + `/internal/events` ingress from agents → fans out to dashboard via Bun-native pub/sub
6. **`apps/web` (Vite + React, last phase)** — connect → dashboard → audit modal; reads HTTP + WS from `apps/api`

**Event fan-out pattern:** HTTP POST `/internal/events` from agents → Hono → Bun pub/sub WS broadcast. Stateless agent → API path; persistent connections only on the browser side. Confirmed superior to a shared upstream WS for ~10 events/min cadence.

### Critical Pitfalls

30 stack-specific pitfalls documented in `PITFALLS.md`. Top 8:

1. **0G Compute rate limit (30/min sustained, 5 burst, 5 concurrent)** — Two agents on tight cadence + reflections + retries will breach burst inside the demo window. **Mitigation:** global token-bucket limiter shared across agents; cache last decision context; budget ≤5 inference calls per demo flow.
2. **Sepolia USDC/WETH liquidity is thin** — Use the 0.05% pool (not 0.3%); cap demo trades at ~$2; pre-test the swap path within the hour of demo. Optionally seed liquidity yourself if pool depletes.
3. **Bun + 0G SDK compatibility is unverified** — Both 0G SDKs use ethers v6 (works on Bun) but native bindings + `fs`/`crypto` import-time loads are a known unknown. **Mitigation:** Phase 0 spike (30 min); Node sidecar fallback for `agent-runtime` if Bun fails (Hono stays on Bun regardless).
4. **TEE attestation in trade path adds latency** — Move `processResponse(chatID)` to the audit-write path (fire-and-forget after trade settles), not the trade path. Cuts demo dead-time dramatically.
5. **AXL multi-machine fragility on hackathon networks** — ETHGlobal venue Wi-Fi + NAT + Yggdrasil mesh = high failure rate. **Mitigation:** single-machine same-localhost peering for demo (both peers on `127.0.0.1` with different ports); pre-record clean run as ultimate fallback.
6. **Audit chain integrity on partial failures** — 0G Storage writes are async; tx hash arrives before storage write completes; HOLD and failure flows must produce audit rows too. **Mitigation:** SQLite mirror of every audit step; trade record sealed in `try { ... } finally`; failure flow produces same modal with explicit failure stage marked.
7. **Self-mutation produces degenerate strategy mid-demo** — Constrained `mutable_fields` whitelist + range bounds per field + magnitude cap per mutation + cooldown period. **For demo:** freeze auto-mutation; show pre-recorded mutations from prior 24h.
8. **Two agents with same trading wallet (collision)** — Each agent gets its own KeeperHub Turnkey wallet (different org or distinct wallet IDs). Verified at agent-provisioning time.

**Demo-day failure modes** (separately tracked): pre-recorded fallback video, synthetic vol-event trigger button (no live market dependency), pre-warmed gas, pre-funded wallets, pre-tested swap route within the hour, demo-mode toggle (frozen mutations, locked model, beefier gas).

**Scope-creep traps**: Adding ENS subnames, building chatbox early, multi-pair temptation, vault contract before needed, mainnet for credibility — all explicitly anti-features.

## Implications for Roadmap

Suggested 7-phase structure (UI is last per user requirement):

### Phase 0: Scaffold + Sponsor Spikes
**Rationale:** Verify Bun + 0G SDK compatibility before committing to runtime; prove each sponsor adapter works in isolation before building the runtime that depends on them. De-risks the unknowns.
**Delivers:** Bun monorepo skeleton, Hono + SQLite skeleton, throwaway smoke scripts proving (a) one 0G inference call with TEE verify under Bun, (b) one KeeperHub workflow created + triggered + Sepolia tx, (c) one 0G Storage file write + KV set/get round trip. `FEEDBACK.md` template at repo root. Pre-built AXL binaries per OS.
**Addresses:** Foundational scaffolding for every subsequent phase.
**Avoids:** Pitfalls #3 (Bun/SDK compat), #1 (rate limits — sets up the limiter shape early), #6 (audit-chain seam established before runtime).

### Phase 1: Single Agent End-to-End (Mock Bus)
**Rationale:** Get one agent's full trade loop working with real sponsors before adding multi-agent complexity. Adapters must exist with Mocks before the runtime is wired.
**Delivers:** `prima-cycle` runs the full loop on Sepolia: monitor → 0G signal (real, TEE-verified) → risk → KeeperHub execute → 0G Storage trade record → SQLite audit row. `LearningBus` interface defined with `InMemoryBus` impl. Agent definition format locked: `config/agents.json` + `prompts/cycle.md`.
**Uses:** All four adapters (OGCompute, OGStorage, KeeperHub, Uniswap), pure RiskEngine, AgentRuntime FSM scaffold, Hono `/internal/events` ingress, SQLite schema.
**Implements:** Components 1–5 from architecture (shared types, adapters, RiskEngine, AgentRuntime, apps/api).

### Phase 2: Second Agent + Cross-Agent Learning (InMemoryBus)
**Rationale:** Stand up `prima-scalper` to validate divergent decisions on the same pair. Cross-agent learning works over `InMemoryBus` (or `LocalBusBridge` over HTTP for the cross-process variant) before AXL is added — keeps Phases 1–3 viable without the daemon.
**Delivers:** Two agents running in parallel (separate Bun processes). One vol-spike learning from `prima-cycle` observably modifies `prima-scalper`'s next decision. Subscription map hardcoded. Trust score is a single integer per peer (±1).
**Avoids:** Pitfall #5 (AXL fragility deferred), pitfall #8 (distinct Turnkey wallets verified).

### Phase 3: Self-Reflection Loop
**Rationale:** Self-evolution is the differentiator beyond a "signal bot." Reflection is the closed loop that mutates strategy params constrained by schema.
**Delivers:** Hourly Reflector job per agent: pulls last N trades from 0G Storage, calls 0G with reflection prompt, validates strategy mutation against schema (mutable_fields whitelist, range bounds, magnitude cap), writes to 0G KV, appends to history log on 0G Storage. Strategy params demonstrably change between reflection runs.
**Avoids:** Pitfall #7 (degenerate mutation) via schema-validated mutation surface.

### Phase 4: AXL Integration (LearningBus Swap)
**Rationale:** Swap `InMemoryBus` for real `AXLBus` with zero agent-runtime code changes — that's the whole point of the interface. Validates the load-bearing sponsor integration.
**Delivers:** AXL daemons running per agent on distinct ports (`9002`, `9012`). `AXLBus` HTTP client to daemon endpoints. Same Phase 2 cross-agent learning demo now flows over real AXL. `topology()` resolves both peers.
**Research flag:** AXL daemon bootstrap (libp2p auto-discover vs manual peer registration) — verify on first install.

### Phase 5: Audit API + Failure Flows
**Rationale:** The audit modal is the hero feature. It requires every component above to produce identifiable, joinable refs; this phase makes the join queryable. Failure flows ensure HOLD / quote-failed / KH-failed / tx-failed all produce same-quality audit rows.
**Delivers:** `GET /trades/:id/audit` returns the 8-section provenance JSON. HOLD flow + 5+ failure flows (AI failed, 0G storage failed, quote failed, risk failed, KeeperHub failed, tx failed, AXL broadcast failed) all recorded with same audit fidelity. Demo-mode toggle (synthetic vol-event button, frozen mutations, locked model). FEEDBACK.md populated with KeeperHub SDK pain points incrementally.
**Implements:** Audit-as-join across 6 tables.

### Phase 6: UI Dashboard (LAST PHASE)
**Rationale:** UI is straightforward once API is stable. Backend correctness is the harder problem. User explicitly requested UI as final phase.
**Delivers:** Vite + React + Tailwind app. Privy email login. Three core screens: Connect/Create-Account, Dashboard (both agents' status + activity feed + recent trades), Audit Modal (8-section provenance with verify links to 0G Storage / Etherscan / KeeperHub). WebSocket subscription to `apps/api` event stream. Operator console mode toggle. AXL bus visualization (cinematic, optional — defer if running tight).
**Uses:** TanStack Query, Zustand, native WebSocket, Tailwind v4.

### Phase Ordering Rationale

- **Adapter interfaces before runtime** — runtime depends on every adapter; Mocks let runtime ship without sponsor SDKs ready
- **Single agent before multi-agent** — debugging two agents at once is significantly harder
- **InMemoryBus before AXLBus** — Phases 1–3 must be viable on a laptop without AXL daemon; Phase 4 swap proves the interface
- **Reflection after multi-agent** — reflection consumes peer learnings; needs the Bus working
- **Audit API before UI** — UI is a thin client over the API; specifying the API first prevents UI rewrites
- **Failure flows before UI** — UI must render every failure mode the API produces

### Research Flags

Phases needing deeper research during planning:
- **Phase 1:** Exact KeeperHub workflow REST/MCP endpoint shapes — `docs.keeperhub.com` returned 403 to research WebFetch; verify on first SDK call
- **Phase 1:** 0G `processResponse(chatID)` API surface — referenced in PROJECT.md but not surfaced clearly in 0G public docs; verify endpoint signature and what judges can independently verify
- **Phase 4:** AXL daemon bootstrap (libp2p auto-discover vs manual peer key registration) — first-install validation needed

Phases with standard patterns (skip deep research):
- **Phase 0:** Standard Bun monorepo scaffolding — `bhvr` template is the reference
- **Phase 6:** Vite + React + Privy + Tailwind — well-trodden path

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Versions verified via npm registry, official docs, release blogs as of April 2026 |
| Features | HIGH | Directly mapped from Prima PRD §4 and §6, Helix PRD §4 and §7, plus PROJECT.md Active reqs |
| Architecture | HIGH | Process topology and three-tier state partitioning confirmed via official docs (AXL multi-daemon, Bun WS, 0G SDK signatures) |
| Pitfalls | HIGH | 30 pitfalls all stack-specific (0G rate limits, Sepolia liquidity, Bun crypto, AXL Yggdrasil) — verified via primary sources |

**Overall confidence:** HIGH

### Gaps to Address

- **Bun + 0G SDK compatibility** — handle in Phase 0 spike (30 min); Node sidecar fallback predefined
- **KeeperHub workflow JSON shape** — verify on first SDK call in Phase 1; thin TS wrapper isolates the unknown
- **0G `processResponse(chatID)` exact verification API** — verify in Phase 1; if processing changes, the audit chain still works (Merkle roots are independent)
- **0G Storage upload latency under hackathon load** — if exceeds ~3s the architecture's "promise-based async upload, Merkle root via callback" pattern becomes load-bearing; design assumes this from the start
- **Sepolia USDC/WETH pool depth on demo day** — pre-test within the hour; optionally seed liquidity from the team's ETH

## Sources

### Primary (HIGH confidence)
- [0G Inference SDK docs](https://docs.0g.ai/developer-hub/building-on-0g/compute-network/inference) — TEE attestation, models, OpenAI-compat
- [0G Storage SDK docs](https://docs.0g.ai/developer-hub/building-on-0g/storage/sdk) — file mode, KV mode, encryption
- [0G Galileo Testnet overview](https://docs.0g.ai/developer-hub/testnet/testnet-overview) — rate limits, faucet
- [Gensyn AXL technical docs](https://docs.gensyn.ai/tech/agent-exchange-layer) — daemon endpoints, Yggdrasil
- [gensyn-ai/axl GitHub](https://github.com/gensyn-ai/axl) — source build instructions
- [Bun v1.3.12 release blog](https://bun.com/blog/bun-v1.3.12) — cron, WebSocket, sqlite
- [Hono on npm](https://www.npmjs.com/package/hono) — version, Bun adapter
- [@0gfoundation/0g-ts-sdk on npm](https://www.npmjs.com/package/@0gfoundation/0g-ts-sdk) — recommended Storage SDK
- [Sepolia USDC/WETH 0.05% pool — GeckoTerminal](https://www.geckoterminal.com/sepolia-testnet/pools/0x3289680dd4d6c10bb19b899729cda5eef58aeff1) — TVL, liquidity
- [Sepolia SwapRouter02 — Etherscan](https://sepolia.etherscan.io/address/0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E)
- [ETHGlobal KeeperHub prize page](https://ethglobal.com/events/openagents/prizes/keeperhub) — FEEDBACK.md is bounty-only
- [Privy React quickstart](https://docs.privy.io/basics/react/quickstart) — email login

### Secondary (MEDIUM confidence)
- [KeeperHub Documentation](https://docs.keeperhub.com/) — returned 403 to research WebFetch; REST endpoints inferred from public README and CLI repo
- [KeeperHub blog: first hackathon](https://keeperhub.com/blog/008-first-hackathon-openagents) — feedback bounty structure

### Tertiary (LOW confidence)
- 0G model catalog stability — official docs say it changes frequently; resolve at runtime
- KeeperHub Turnkey provisioning latency — no public timing data; mitigate by pre-creating in Phase 0

---
*Research completed: 2026-04-30*
*Ready for roadmap: yes*
