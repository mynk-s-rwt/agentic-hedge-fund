# Prima

## What This Is

Prima is a prime broker dashboard for autonomous AI trading agents. It lets a fund operator create, fund, activate, and supervise specialist AI agents that monitor markets, make verifiable trading decisions, execute swaps reliably, and produce a complete audit trail for every action. Internally, the architecture is the Helix multi-agent fund vision (see `Helix_PRD_v1.docx`); externally, the product is sold as Prima (see `Prima_PRD_v1.pdf`).

Submission for ETHGlobal OpenAgents 2026, integrating three sponsors as load-bearing infrastructure: 0G (verifiable inference + storage), KeeperHub (execution + Turnkey wallets), and Gensyn AXL (peer-to-peer learning bus).

## Core Value

Anyone can open a trade row and understand exactly what the agent saw, what it decided, why, whether it followed risk rules, what quote it received, how execution happened, where it settled, and how the result was broadcast — every link verifiable end-to-end.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] User can create a Prima account that controls one or more autonomous trading agents
- [ ] System runs two agents in parallel — `prima-cycle` (conservative, cycle/swing-based, larger positions, slower turnover) and `prima-scalper` (aggressive, rapid open/close on the same pair)
- [ ] Both agents trade USDC/WETH on Sepolia testnet only
- [ ] Each agent reads market state, gets a TEE-attested decision from 0G Compute (qwen3.6-plus), and stores the decision proof on 0G Storage
- [ ] Risk validator gates every AI decision before execution ("AI suggests, Prima validates, KeeperHub executes")
- [ ] Agent requests Uniswap quote and routes execution through a per-agent KeeperHub workflow with retries and gas optimization
- [ ] Trade settles on Sepolia and dashboard reflects updated positions and P&L
- [ ] Each trade produces a complete audit chain: market snapshot → AI decision + 0G proof → risk check → Uniswap quote → KeeperHub execution → tx hash → AXL broadcast event
- [ ] Each agent runs an hourly self-reflection that pulls trade history from 0G Storage, calls 0G Compute, and proposes a constrained strategy mutation written back to 0G KV
- [ ] Agents publish post-trade learnings (regime warnings, anti-patterns) over a `LearningBus` interface with two implementations: `InMemoryBus` (local dev) and `AXLBus` (real Gensyn AXL daemon)
- [ ] Receiving agents act on relevant peer learnings on their next decision cycle, with a simple per-peer trust score updated based on whether acted-on signals helped or hurt
- [ ] HOLD and failure flows are recorded with the same audit fidelity as successful trades
- [ ] Operator dashboard displays both agents' live status, activity feed, recent trades, and an audit modal that opens from any trade row showing the full provenance
- [ ] User can connect via email login (Privy or Dynamic) without seeing a seed phrase

### Out of Scope

- Mainnet — Sepolia only for hackathon, mainnet is post-hackathon
- Multiple trading pairs beyond USDC/WETH — keeps demo focused
- Multi-chain — single chain only
- Multi-strategy — Momentum + RSI only, parameterized differently per agent
- ERC-7857 iNFT minting — architecture-ready, not shipped in MVP
- LP deposit/withdraw/allocate flow with vault contract — operator-only, per-agent EOAs (KeeperHub Turnkey wallets)
- ENS subnames per agent — defer
- Real trading for non-crypto specialties (NFTs, stocks, commodities) — defer
- KYC/compliance/custody workflows — testnet only
- Strategy marketplace — single hardcoded strategy in MVP
- Backtesting dashboard — defer
- Mobile-native app — web responsive only
- Production-grade portfolio management — paper-quality is enough for hackathon
- Pi (terminal coding harness) — not the right tool for the agent runtime; use plain TS classes
- Synchronous peer debate / quorum / voting — AXL is for async post-trade learning sharing only, never on the trade path
- Performance fee accrual contract — defer

## Context

**Hackathon:** ETHGlobal OpenAgents 2026. Three sponsor tracks targeted: 0G (Compute + Storage), KeeperHub (execution layer, primary track requires FEEDBACK.md), Gensyn AXL (peer-to-peer agent comms). Uniswap is used as the DEX but is not a sponsor track.

**Source documents in repo:**
- `Helix_PRD_v1.docx` — original technical PRD describing the multi-agent autonomous fund architecture, self-evolution loop, AXL knowledge layer, agent matrix (specialty × style)
- `Prima_PRD_v1.pdf` — product wrapper repositioning the same internals as a "prime broker dashboard for autonomous trading agents"

**Architectural mental model — three sponsors as three layers per agent:**
- **Brain:** 0G Compute — TEE-attested inference for trade decisions and reflections; verifiability via `processResponse(chatID)`
- **Memory:** 0G Storage — file mode (encrypted, Merkle-rooted) for trade records and reflection text; KV mode (mutable) for live strategy params, positions, peer trust scores
- **Hands:** KeeperHub — workflow engine for swap execution, scheduled rebalances, reflections; provides Turnkey-secured wallets per org
- **Nervous system (cross-agent only):** Gensyn AXL — encrypted P2P bus on `localhost:9002` for broadcasting learnings between agents, NOT for synchronous trade decisions

**Agent definition format chosen:**
- Identity + config: JSON entries in `config/agents.json`
- Strategy params: JSON in 0G KV, mutable by the reflection loop
- Personality / system prompt: markdown templates per style (`prompts/cycle.md`, `prompts/scalper.md`)
- Runtime: plain TS class instantiated N times from JSON config

**LearningBus pattern:** A single TypeScript interface for cross-agent comms with two implementations:
- `InMemoryBus` — local EventEmitter, used for development through Phase 3 so the multi-agent flow can be debugged without running an AXL daemon
- `AXLBus` — HTTP client against the AXL daemon on `localhost:9002`, swapped in at Phase 4

The agent runtime never knows which transport it's using. This unblocks fast iteration before AXL is integrated.

**Wallets:** KeeperHub's Turnkey-secured org wallet is the agent's trading wallet — one per agent. No custom keystore.

**Why two agents specifically:** AXL is only load-bearing if there are at least two peers exchanging learnings. Same trading pair with divergent styles (cycle vs scalper) is the simplest setup that produces meaningfully different decisions and creates real cross-agent learning opportunities.

**UI deferred to last phase.** Backend + agent runtime + adapters validated end-to-end before any UI work begins.

## Constraints

- **Stack:** Bun runtime, Hono backend framework, Vite + React + TypeScript frontend, Tailwind CSS, SQLite via `bun:sqlite` — chosen for hackathon speed and minimal infra
- **Sponsors required:** All three (0G, KeeperHub, AXL) must be load-bearing — pulling any one collapses the demo
- **Network:** Sepolia testnet only — no mainnet exposure during hackathon
- **Pair:** USDC/WETH only — single pair keeps demo focused
- **Wallet UX:** Email login via Privy or Dynamic — no seed phrase exposure to the user (UI phase)
- **Trading wallets:** KeeperHub Turnkey-secured — no custom key management
- **Agent comms:** AXL for post-trade learning sharing only — never synchronous decision-making
- **Multi-agent ready:** Data model and runtime support N agents from day 1, even though MVP demos 2
- **No tests:** Per user preference, no automated test suites — manual verification via demo flow
- **No dev server runs by Claude:** User runs all dev servers
- **No commits without explicit approval:** Claude does not commit unless explicitly asked

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Two agents (`prima-cycle` + `prima-scalper`) on USDC/WETH | Minimum for AXL to be load-bearing; same pair + divergent styles produces meaningful learnings | — Pending |
| 3 sponsors only (0G + KeeperHub + AXL), drop ENS + Uniswap as primary tracks | Keeps scope tight; Uniswap still used as DEX, ENS is cosmetic for MVP | — Pending |
| Plain TS classes for agents, NOT Pi | Pi is a terminal coding harness for developers, not a runtime to embed | — Pending |
| `LearningBus` interface with `InMemoryBus` + `AXLBus` impls | Unblocks Phases 1–3 dev without AXL daemon; Phase 4 swaps in real AXL with zero agent code changes | — Pending |
| KeeperHub Turnkey wallets as agent trading wallets | Removes custom key management; built-in audit trail | — Pending |
| Bun + Hono + Vite (no Next.js, no Express) | Lightweight, fast cold start, native TS, built-in WS via Bun | — Pending |
| UI is the last phase, not concurrent | Backend correctness is the harder problem; UI is straightforward once API is stable | — Pending |
| Reflection cadence hourly (not daily) for demo | Demo timeline is minutes, not days; hourly makes self-evolution observable | — Pending |
| AXL for async learning sharing only, no peer voting/quorum | Quorum adds latency on the trade path and creates groupthink failure mode | — Pending |
| Privy or Dynamic for email login (UI phase) | Account abstraction is non-negotiable for consumer-grade demo | — Pending |

---
*Last updated: 2026-04-30 after initialization*
