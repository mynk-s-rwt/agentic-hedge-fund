# Feature Research

**Domain:** Autonomous AI trading agent prime broker dashboard ("Prima")
**Researched:** 2026-04-30
**Confidence:** HIGH (PRD-driven, sponsor docs verified, comparable products surveyed)

## Research Frame

Prima is a hackathon MVP, NOT a generic product. Every feature in this document is judged against:

1. **5-day build budget** — only ~5 calendar days of dev time
2. **Two-agent constraint** (`prima-cycle` + `prima-scalper`)
3. **Single pair, single chain** (USDC/WETH on Sepolia)
4. **Three load-bearing sponsors** (0G, KeeperHub, Gensyn AXL) — pulling any one collapses the demo
5. **Hero feature is the audit modal** — every other feature must produce a referenceable artifact for it
6. **"AI suggests, Prima validates, KeeperHub executes"** — the AI is never on the trade path alone

Anything that doesn't serve the demo flow ("create account → fund → activate → AI decides → risk validates → KeeperHub executes → audit modal proves it → AXL broadcasts") is an anti-feature for MVP, regardless of how good it is.

---

## Feature Landscape

### Table Stakes (Demo Collapses Without These)

These are the load-bearing features. If any are missing, the demo no longer answers the four core questions ("who decided / why / how executed / can it be verified").

#### Category 1 — Account & Onboarding

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| User can create a Prima operator account via email login (Privy or Dynamic) | Demo audience is non-crypto-native judges; seed phrases break the narrative | MEDIUM | Privy has 120M+ accounts in production; both Privy and Dynamic offer email-only embedded wallet flow. Pick one; do not build dual support. |
| User can create a named agent account ("eth-momentum-cycle", "eth-momentum-scalper") | Identity per agent is the foundation of the data model; AXL events reference fund name | LOW | JSON in `config/agents.json` per PROJECT.md. Persist agent identity in SQLite on first run. |
| System provisions a per-agent KeeperHub Turnkey-secured wallet on agent creation | Wallet must exist before funding step; Turnkey hardware-backed keys removes custody risk | MEDIUM | KeeperHub orgs come with Turnkey wallet by default. Use the org wallet as the agent's trading wallet. |
| User sees agent wallet address and current Sepolia USDC + WETH balances | Operator must verify the agent has capital before activating | LOW | Read on-chain via viem/ethers `balanceOf`. Refresh on demand + after settlement. |
| User can fund the agent wallet by sending Sepolia USDC to the displayed address | Funding must be visible/observable in the demo | LOW | No Prima-side action needed; Prima just polls balance and shows "Ready" when threshold met. |
| User selects strategy (Momentum + RSI) and sets risk preferences during account creation | Strategy + risk are inputs to every AI decision and risk gate | LOW | Hardcoded strategy in MVP. Risk prefs = max position size %, min confidence threshold, asset allowlist. |
| User can connect via email login without seeing a seed phrase | Per PRD constraint and Privy/Dynamic standard; sets professional tone | MEDIUM | Use Privy or Dynamic SDK on the frontend; their embedded wallet handles signing. Operator wallet ≠ agent trading wallet. |

#### Category 2 — Agent Lifecycle

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Agent has explicit state: Idle → Monitoring → Signaling → RiskChecking → Quoting → Executing → Settled → Broadcasting → Monitoring | The PRD makes the state machine the spine of the dashboard; every state change is a UI event | MEDIUM | Implement as a TS finite state machine class. Persist current state to SQLite + emit WebSocket events on transition. |
| User can Activate / Pause an agent from the dashboard | Operator control is the primary affordance; pause must be respected before next trade cycle | LOW | Two API endpoints: `POST /agents/:id/activate` and `POST /agents/:id/pause`. State change persists across runtime restarts. |
| HOLD flow records the same audit fidelity as trades | "HOLD" proves the agent is actively evaluating, not stuck. PRD calls this out specifically | LOW | Same code path as trade flow up to risk-check; instead of quote, write a HOLD trade row with decision but null tx hash. |
| Failure flow records the failed stage and reason in the audit trail | Demo must survive partial failures; failures must not silently disappear | MEDIUM | Each stage wraps in try/catch, writes a `stage_failure` record with the stage name + error message before re-throwing. |
| Agent runs trade cycle on a schedule (e.g., every N seconds) when active | Without a heartbeat there's nothing to demo | LOW | Simple `setInterval` in the agent runtime; configurable per-agent. Cycle agent slower than scalper. |
| Both agents (`prima-cycle` + `prima-scalper`) run in parallel with divergent params | Two-agent setup is what makes AXL load-bearing | LOW | Same TS class instantiated twice from `config/agents.json` with different strategy params. |

#### Category 3 — Decision-Making (0G Compute)

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Agent builds a market snapshot (price, RSI, momentum, balances, strategy params, risk limits) before each decision | Snapshot is the input that the AI decision references; without it, "why did it decide" is unanswerable | LOW | Pure function `buildSnapshot(): Snapshot`. Persist snapshot JSON keyed by trade ID. |
| Agent calls 0G Compute (qwen3.6-plus or similar) with snapshot + system prompt | Required by PRD; "verifiable AI" is the central narrative | MEDIUM | 0G TypeScript SDK; pre-stake provider. System prompt comes from `prompts/cycle.md` or `prompts/scalper.md`. |
| 0G returns signal (BUY/SELL/HOLD) + confidence (0-1) + reasoning (text) | Three fields the audit modal renders verbatim | LOW | Use structured output / JSON mode in the prompt. Parse + validate shape before continuing. |
| Agent retrieves and stores the TEE attestation / proof reference (chatID or signature) | "Verifiable" claim must be backed by an actual proof artifact | MEDIUM | Per 0G Sealed Inference, every response is signed inside the TEE. Store the chatID and any signature; expose `processResponse(chatID)` for verification. |
| Agent stores the decision record (snapshot + raw response + proof) on 0G Storage (file mode) | Persistence is what makes the proof retrievable later from the audit modal | MEDIUM | Encrypted, Merkle-rooted file mode per Helix architecture. Store the returned root hash in SQLite. |
| Confidence and reasoning are surfaced in the dashboard (overview + audit modal) | Operators need to see "BUY 82% — RSI oversold and momentum recovering" | LOW | Render in the audit modal AI Decision section verbatim. Truncate reasoning to ~200 chars in feed. |

#### Category 4 — Risk Validation

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Risk validator checks signal validity (BUY/SELL/HOLD only, schema match) | Malformed AI output must not flow downstream | LOW | Zod schema validation on the parsed AI response. |
| Risk validator checks confidence ≥ configured threshold | Low-confidence signals must be filtered | LOW | Simple comparison; threshold per agent. |
| Risk validator checks proposed position size ≤ max position cap (% of NAV) | Prevents AI from blowing up the wallet | LOW | AI returns a size; clamp it before forwarding. Or AI returns intent only; validator computes size. Prefer the latter. |
| Risk validator checks agent wallet balance is sufficient for the trade | Insufficient balance = guaranteed failure; better to catch early | LOW | Read balance + compare. |
| Risk validator checks asset pair is on the allowlist (USDC/WETH only in MVP) | Belt-and-suspenders; AI cannot stray to other pairs | LOW | Single-pair check. |
| Risk validator checks agent is currently active (not paused mid-cycle) | Pause must be respected even if a cycle is in flight | LOW | Re-read agent state from DB before continuing. |
| Every risk check produces a structured pass/fail record stored with the trade | Audit modal Risk Checks section must show specific checks, not "passed" | LOW | Array of `{check, passed, reason}` objects persisted alongside the decision. |

#### Category 5 — Execution (KeeperHub + Uniswap)

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Agent requests Uniswap quote for the validated trade (route, output, gas estimate, price impact, calldata) | Without a quote, there's no transaction to execute | MEDIUM | Use Uniswap v3 Quoter on Sepolia. Pre-test the USDC/WETH pool — Sepolia liquidity is thin (PRD Risk #2). |
| Agent triggers a per-agent KeeperHub workflow with the prepared swap | KeeperHub is the load-bearing execution layer; trade must NOT be submitted directly via viem | MEDIUM | KeeperHub provides workflow engine with managed gas, nonce, retry. Each agent has its own workflow ID configured at agent creation. |
| KeeperHub run ID is captured and persisted before the workflow starts | Run ID is the audit handle into KeeperHub's logs | LOW | Returned synchronously from the trigger call; store on the trade row. |
| Retry logic with exponential backoff is handled inside KeeperHub (not Prima) | Don't reinvent reliability; KeeperHub provides SLA-backed retries | LOW | Configure max retries and backoff in the workflow definition. Prima just polls status. |
| Gas optimization is delegated to KeeperHub | Same reason | LOW | KeeperHub provides smart gas management out of the box. |
| Prima polls (or subscribes via webhook) KeeperHub for execution status until terminal | UI must reflect Quoting → Executing → Settled progression | MEDIUM | Polling is fine for MVP. WebSocket-broadcast each status change to the dashboard. |
| Settlement confirmation captures: tx hash, gas used, retry count, execution logs, status | All of these go into the audit modal Execution + Settlement sections | LOW | Returned by KeeperHub run-status endpoint. |
| Position and P&L update after settlement by re-reading wallet balances | Operator must see balance change — that's the proof the trade actually happened | LOW | Read USDC + WETH balances; compute NAV in USD using current price; diff from previous trade's NAV for trade-level P&L. |

#### Category 6 — Audit Trail (THE HERO FEATURE)

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Every trade row in the database is the root of an audit chain with foreign-key references to: market snapshot, AI decision, 0G proof root, risk-check array, Uniswap quote, KeeperHub run, tx hash, AXL broadcast event | This is THE differentiator; PRD calls the audit modal "the most important product view" | MEDIUM | Schema design must allow joining all of these in a single query. SQLite with a `trades` table referencing `decisions`, `risk_checks`, `quotes`, `executions`, `broadcasts`. |
| Trade history view lists every trade (including HOLDs and failures) with timestamp, signal, confidence, status, tx hash, P&L | Each row is the entry point to the audit modal | LOW | Standard table component with click-to-open-modal. |
| Audit modal opens from any trade row and displays the 8 sections from PRD §9.4: Question, Market Context, AI Decision, Risk Checks, Quote, Execution, Settlement, Broadcast | This is exactly what the PRD specifies; deviation breaks the demo narrative | MEDIUM | Single modal component, 8 collapsible sections. Each section pulls from the corresponding table via the trade ID. |
| Each audit section includes a verifiable artifact link/identifier (0G chatID or storage root, KeeperHub run ID, Sepolia tx hash on a block explorer) | "Verifiable" claim requires actual external links a judge can click | LOW | Etherscan link for tx hash; KeeperHub dashboard link for run ID; 0G storage explorer link or chatID display. |
| Failed and HOLD trades open the same audit modal, showing what failed at which stage | Failure flow audit fidelity is explicit in the PRD | LOW | Modal handles missing-stage gracefully (e.g., empty Execution section if risk-check failed). |
| Activity feed shows real-time stage transitions ("0G signal received", "Risk checks passed", "KeeperHub execution started") | Cinematic value during demo; gives non-technical viewers something to watch | LOW | WebSocket events; rolling list capped at 50 entries. |

#### Category 7 — Cross-Agent Learning (AXL)

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Single `LearningBus` TypeScript interface with two implementations (`InMemoryBus`, `AXLBus`) | Per PROJECT.md key decision — unblocks Phases 1-3 dev without AXL daemon | LOW | Interface: `publish(event)`, `subscribe(topic, handler)`. Swap implementations via env flag. |
| Post-trade event publish includes: fund name, agent wallet, signal, confidence, 0G proof reference, KeeperHub run ID, tx hash, timestamp | This is the canonical broadcast payload from PRD §7 Step 15 | LOW | Single function called after settlement; failure to publish does NOT block the trade (per PRD Risk #5). |
| AXLBus connects to local AXL daemon at `localhost:9002` and publishes via Yggdrasil mesh | Required for sponsor track; must be load-bearing | MEDIUM | HTTP bridge per AXL docs; GossipSub for pub/sub propagation. End-to-end encrypted by default. |
| Receiving agent can subscribe to peer learnings and surface them in next decision cycle | Required for AXL to be load-bearing (not just broadcast-and-forget) | MEDIUM | Subscribe at agent startup; collect peer events into a "recent peer learnings" buffer; pass top-N relevant ones into the next AI snapshot as context. |
| Per-peer trust score updated based on whether acted-on peer signals helped or hurt | Required by PROJECT.md active requirement; gives AXL learnings semantic weight | MEDIUM | Simple ±1 update on each peer event whose advice was followed: +1 if next trade's P&L was positive, -1 if negative. Persist trust scores to 0G KV. |
| Broadcast failure does NOT block the trade or settlement | Per PRD Risk #5 explicit mitigation | LOW | AXL publish wrapped in try/catch; failure recorded in audit trail Broadcast section only. |

#### Category 8 — Dashboard Views

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Overview view: account name, agent status, agent wallet, current capital, strategy, risk limits, current position, P&L, last decision, last execution | Per PRD §9.1; this is the operator's home base | MEDIUM | One screen per agent (or both side-by-side for two-agent demo). Polling or WebSocket-driven updates. |
| Agent activity feed showing real-time stage transitions and events | Per PRD §9.2; cinematic value | LOW | Same WebSocket stream as state machine. |
| Trade history table with row-click → audit modal | Per PRD §9.3 | LOW | Standard table. |
| Audit modal (8 sections) | Per PRD §9.4; the hero feature | MEDIUM | See Category 6. |
| Both agents visible simultaneously (split view or tab) | Two-agent demo is core to AXL story | LOW | Tab or 2-column layout; sidebar with agent selector. |

---

### Differentiators (Where Prima Stands Out Among Hackathon Entries)

These are the features that make Prima memorable. Most hackathon AI-trading entries stop at "agent gave a signal" — these features prove an actual desk.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| **Audit modal as the hero feature** with verifiable links to every layer (0G chatID, KeeperHub run ID, Sepolia tx hash) | Most demos show "agent decided → trade happened"; Prima shows the full provable chain. This is the "why we win" feature. | MEDIUM | Already in table stakes — but pour polish budget here, it's the demo's main beat. |
| **Hourly self-reflection loop** — agent pulls trade history from 0G Storage, calls 0G Compute for critique, mutates strategy params (constrained schema), writes back to 0G KV | Self-evolution is rare in hackathon AI trading demos; observable within demo timeline if cadence is hourly not daily | HIGH | Constrained mutation schema (e.g., RSI thresholds within bounded ranges) prevents runaway drift. KeeperHub-scheduled workflow can trigger it. Append-only history log for "before/after" demo moment. |
| **Constrained strategy mutation schema** (params can only change within bounded ranges) | Prevents the AI from producing nonsensical params; turns "AI evolves itself" into a credible claim | MEDIUM | Zod schema with `.min()/.max()` per param. Reject mutations outside the schema with reason logged. |
| **Two divergent agents on the same pair** — `prima-cycle` (slow, large positions) and `prima-scalper` (fast, small positions) — visibly making different decisions on the same market data | Makes AXL load-bearing AND visually demonstrates that different strategies produce different actions. Most demos have one agent. | LOW | Same TS class; different params. The two agents naturally diverge on the dashboard. |
| **AXL bus visualization** — live cinematic view showing peer learnings flowing between agents (publish → mesh → subscribe → influence next decision) | Turns AXL from a backend integration into a visible product feature; impresses Gensyn judges | MEDIUM | Optional last-mile polish. SVG/canvas animation showing arrow from agent A → mesh → agent B with payload preview. |
| **Cross-agent trust scoring made visible** (per-peer trust score displayed on each agent card; updates after each acted-on peer signal) | Demonstrates AXL learnings have semantic consequence, not just transport | LOW | Already in Cross-Agent Learning category. UI just needs to render the scores. |
| **"AI suggests, Prima validates, KeeperHub executes" as a UI affordance** — risk validator decisions shown as a checklist with green/red icons in the audit modal | Most demos hand-wave risk; Prima makes the human-in-the-rules pattern explicit | LOW | Risk Checks section of audit modal. Each check rendered with icon + reason. |
| **Decision proof signature surfaced in audit modal** — TEE attestation chatID and signature visible and copy-able | Hard proof beyond "trust us"; credibility for verifiability claim | LOW | Just display the chatID and signature with a copy button. 0G provides verification endpoint. |
| **HOLD trades treated as first-class** (not hidden) | Differentiator vs naive trading bots that only show "buys/sells"; reinforces "the agent is always thinking" | LOW | Already in table stakes; the differentiator is rendering them prominently in trade history (not filtered out). |
| **Failure flow shown with same audit fidelity as success** | Builds judge trust; shows the system is honest about its failures | LOW | Already in table stakes; differentiator is making failed trades visible and clickable, not silently dropped. |
| **Per-agent wallet visibility on Sepolia** with live balance + Etherscan link | Operator's mental model is "I gave the agent X USDC, what is it worth now?"; explorer link is the proof anchor | LOW | Display address + live balance + Etherscan link on the overview. |
| **End-to-end recorded backup demo run** in case of live failure | PRD Risk #3 mitigation; standard hackathon practice | LOW | Pre-record one successful trade with all artifacts; have a switch to play it back if live demo fails. |

---

### Anti-Features (DO NOT Build for MVP)

These are explicitly OUT of scope. The PRD is opinionated and PROJECT.md doubles down — defending these boundaries is what makes the demo land.

| Anti-Feature | Why Requested / Why Tempting | Why Problematic for MVP | Alternative |
|--------------|------------------------------|-------------------------|-------------|
| **Synchronous peer voting / quorum / multi-agent debate on the trade path** | "Multiple agents agreeing makes the decision more reliable" | Adds latency on the trade path; creates groupthink failure mode; AXL is for async post-trade learning, not synchronous decisions (per PROJECT.md key decision) | AXL for async learning sharing only; trade path stays per-agent |
| **Mainnet trading** | "Real money makes it real" | Hackathon = testnet only; PRD constraint; key compromise = catastrophic | Sepolia only; mainnet is post-hackathon |
| **Multiple trading pairs beyond USDC/WETH** | "More pairs = more impressive" | Each pair adds: liquidity check, route finding, indicator tuning. Burns 1-2 days for zero demo value. | One pair, perfectly polished |
| **Multi-chain support** | "Cross-chain agents are cool" | Quote routing across chains, multi-chain wallet management, L2 bridging — ~10x scope increase | Single chain (Sepolia) |
| **More than one strategy** (just Momentum + RSI) | "Strategy choice = product flexibility" | Each strategy = different prompt, different params, different validation. Better to have one polished strategy with two agent personalities | Same strategy, different params per agent |
| **ENS subnames per agent** (e.g., `prima-cycle.eth`) | "Cosmetic identity polish" | ENS Sepolia setup is fragile; not core to the audit story | Defer per PROJECT.md; use plain agent names |
| **ERC-7857 iNFT minting per agent** | "Agent identity as NFT is novel" | Smart contract deploy + verify cycle eats a day; not load-bearing for any sponsor track | Architecture-ready, defer per PROJECT.md |
| **Complex vault contract** (LP deposits, withdraw, share-token accrual) | "Prima looks like a real fund" | ERC-4626-style vault + share accounting + withdrawal queue = 2+ days of solidity. Operator-only EOA model is sufficient for demo | Per-agent EOAs (KeeperHub Turnkey wallets); operator owns balances directly |
| **Performance fee accrual contract** | "Real funds charge fees" | Same reason as vault | Defer; not in any sponsor track |
| **KYC / compliance / custody workflows** | "Looks like a real prime broker" | Testnet-only, no real funds = no need; EU AI Act audit-trail story is already covered by the audit modal | Use audit modal as the "compliance story"; no KYC step |
| **Backtesting dashboard** | "Validates the strategy before going live" | Backtesting = data pipeline + historical price feed + simulator. ~2 days for a feature that doesn't appear in the demo flow | Defer; one polished live trade beats backtested simulations |
| **Mobile-native app** | "Operator on the go" | React Native rewrite or PWA polish — neither is needed for a desktop demo | Web responsive only |
| **Real-time chat with the agent** ("ask the agent why it traded") | "Conversational AI is fashionable" | Chat = streaming responses + chat history + prompt injection risk; the audit modal answers "why" deterministically | Audit modal is the canonical "why" surface |
| **Strategy marketplace** (other users publish strategies) | "Network effect" | Marketplace = registry + versioning + ratings + sandboxing. Single hardcoded strategy is enough for MVP | Defer per PROJECT.md |
| **User-created strategies** (custom code/DSL) | "Power users want flexibility" | Code execution sandbox is a security nightmare; out of scope | Defer; demo uses one curated strategy |
| **Real trading specialties beyond crypto** (NFTs, stocks, commodities) | "Multi-asset is impressive" | None of the sponsors support these; would require entirely different data feeds | Defer per PROJECT.md |
| **Production-grade portfolio management** (Sharpe, drawdown, attribution) | "Real funds need analytics" | Each metric = data + UI + edge cases; demo doesn't have enough trade history to make them meaningful | Show simple P&L; defer analytics |
| **Pi (terminal coding harness) as the agent runtime** | "Pi looks AI-native" | Pi is a developer tool, not a runtime; PROJECT.md explicitly rules this out | Plain TS classes |
| **Custom keystore / seed-phrase wallet management** | "Self-custody narrative" | Privy/Dynamic + KeeperHub Turnkey already handle keys; rolling our own is risk for zero benefit | Privy/Dynamic for operator; Turnkey via KeeperHub for agents |
| **Smart account / 4337 / paymaster** for the operator | "Modern Web3 UX" | Privy embedded wallet covers the gasless-onboarding need; 4337 adds bundler/paymaster infra | Privy embedded wallet |
| **Automated test suites** | "Production discipline" | Per user's CLAUDE.md ("Don't write automated test cases") + hackathon time budget | Manual verification via demo flow; per CLAUDE.md preference |
| **i18n / multi-language UI** | "Global users" | Demo is English-only; one judge audience | English only |
| **Dark mode toggle** | "Polish" | Fine if it falls out of Tailwind for free; not worth dedicated time | Pick one theme (probably dark) and ship |
| **Push notifications / email alerts on trades** | "Operator monitoring" | Demo is in front of judges live; alerts are noise | None — dashboard is real-time |
| **Multi-tenant / org-level permissions** | "Enterprise feature" | One operator, two agents = one tenant. Per PROJECT.md scope | Single user model |
| **Onchain ENS / handles for operator identity** | "Decentralized identity" | Privy email login is the identity layer; ENS would be cosmetic | Privy/Dynamic |

---

## Feature Dependencies

```
EMAIL LOGIN (Privy/Dynamic)
    └──enables──> OPERATOR ACCOUNT
                       └──enables──> AGENT ACCOUNT CREATION
                                          └──requires──> KEEPERHUB TURNKEY WALLET PROVISION
                                                              └──enables──> WALLET FUNDING
                                                                                  └──enables──> AGENT ACTIVATION

AGENT ACTIVATION
    └──triggers──> STATE MACHINE (Idle → Monitoring)

STATE MACHINE
    ├──Monitoring──> MARKET SNAPSHOT BUILDER
    ├──Signaling──> 0G COMPUTE CALL
    │                   └──produces──> DECISION + PROOF
    │                                       └──stored in──> 0G STORAGE (file mode)
    ├──RiskChecking──> RISK VALIDATOR
    │                       └──produces──> RISK CHECK ARRAY
    ├──Quoting──> UNISWAP QUOTER
    │                └──produces──> QUOTE
    ├──Executing──> KEEPERHUB WORKFLOW TRIGGER
    │                   └──produces──> RUN ID + TX HASH
    ├──Settled──> POSITION/P&L UPDATE (on-chain balance read)
    └──Broadcasting──> AXL PUBLISH (LearningBus)

AUDIT MODAL ──requires──> EVERY STAGE produces a referenceable record
                              └──which means──> Database schema must define foreign keys
                                                     from trades → decisions, risk_checks, quotes, executions, broadcasts

CROSS-AGENT LEARNING ──requires──> AXL PUBLISH WORKING
                                           └──requires──> AXL DAEMON RUNNING ON localhost:9002
                                           └──blocked-by──> NOTHING (InMemoryBus implementation unblocks Phase 1-3)

REFLECTION LOOP ──requires──> 0G STORAGE READ (trade history retrieval)
                                  └──requires──> 0G COMPUTE (critique inference)
                                  └──requires──> 0G KV WRITE (mutated params)
                                  └──can-be-triggered-by──> KEEPERHUB SCHEDULED WORKFLOW

DASHBOARD VIEWS ──require──> WEBSOCKET STREAM from agent runtime
                                  └──which-requires──> EVENT EMISSION on every state transition

AXL BUS VISUALIZATION (differentiator) ──requires──> AXLBus (real, not InMemory)
                                                          └──defer until Phase 4
```

### Dependency Notes

- **Audit modal requires every layer producing identifiable refs FIRST.** This is the single most important dependency: every stage (snapshot, decision, proof, risk checks, quote, execution, broadcast) must persist with a stable identifier the modal can join on. Schema design comes before UI.

- **InMemoryBus unblocks AXL-dependent features without the AXL daemon.** Per PROJECT.md: Phases 1-3 develop against `InMemoryBus`; Phase 4 swaps in `AXLBus`. Agent code never knows the difference. This is critical because AXL daemon setup is a known-fragile step.

- **Reflection loop requires the trade flow to work first.** A reflection loop with no trade history is meaningless. Reflection is Phase 3+ feature.

- **Cross-agent trust scoring requires reflection loop OR at least P&L attribution per peer signal.** Without a feedback signal, trust scores can't update. Simplest version: trust score updates after each trade where the agent acted on a peer signal, based on the trade's P&L sign.

- **Email login (Privy) is independent of the trading flow.** Operator identity layer is decoupled from agent trading wallets — the operator's Privy wallet does NOT trade; it just authenticates dashboard access. The trading wallet is the KeeperHub Turnkey agent wallet.

- **HOLD flow shares ~80% of the trade flow code path.** Implementing the trade flow first gets HOLD almost for free; HOLD just diverges at the "decision is HOLD → skip quote/execute, write trade row, broadcast HOLD".

- **Failure flow has a hard dependency on every stage being wrapped in try/catch.** This must be designed in from the start, not retrofitted.

- **AXL bus visualization (differentiator) requires AXLBus working AND multiple agents publishing.** Defer to last phase — it's icing, not load-bearing.

---

## MVP Definition

### Launch With (v1) — The 5-Day Build

These are the must-haves to demo successfully. Cut anything else.

**Foundation (Day 1)**
- [ ] Bun + Hono backend skeleton, SQLite schema for `agents`, `trades`, `decisions`, `risk_checks`, `quotes`, `executions`, `broadcasts`
- [ ] Two agents loaded from `config/agents.json`
- [ ] Plain TS agent runtime class with state machine
- [ ] WebSocket event emitter for state transitions
- [ ] Vite + React + Tailwind dashboard skeleton

**Trading Core (Days 2-3)**
- [ ] Market snapshot builder (price + RSI + momentum + balances)
- [ ] 0G Compute integration (decision call) with proof storage on 0G Storage
- [ ] Risk validator with 6 checks, each producing a record
- [ ] Uniswap v3 Quoter integration on Sepolia
- [ ] KeeperHub workflow trigger + status polling
- [ ] Position/P&L update by reading on-chain balances after settlement
- [ ] HOLD flow + failure flow with same audit fidelity
- [ ] Activate / Pause endpoints

**Audit + Learning (Day 4)**
- [ ] Audit modal with 8 PRD-spec sections, joining all stage records by trade ID
- [ ] Trade history table with row-click → modal
- [ ] Activity feed (WebSocket-driven)
- [ ] Overview screen per agent
- [ ] `LearningBus` interface; `InMemoryBus` first
- [ ] `AXLBus` swap-in with publish on settlement
- [ ] Per-peer trust score (simple ±1 update)
- [ ] Email login via Privy (or Dynamic) for operator account
- [ ] Hourly reflection loop (constrained mutation schema, 0G KV write)

**Polish + Demo (Day 5)**
- [ ] Polish audit modal (the hero) — make every link clickable, every section visually distinct
- [ ] Two-agent split view on overview screen
- [ ] AXL bus visualization (cinematic, optional)
- [ ] Pre-recorded backup demo run
- [ ] Demo script rehearsal

### Add After Validation (v1.x — Post-Hackathon Polish)

Features to add if Prima continues past the hackathon as a real product.

- [ ] Strategy choice UI (currently hardcoded to Momentum + RSI) — add second strategy
- [ ] Multi-pair support (start with WBTC/USDC)
- [ ] More sophisticated P&L analytics (Sharpe, drawdown)
- [ ] Push notifications on trades / failures
- [ ] Mobile-responsive polish (currently desktop-only)
- [ ] Configurable risk limits via UI (currently set at agent creation only)
- [ ] Reflection cadence configurable per agent
- [ ] Onchain audit anchoring (post Merkle root to a Sepolia contract)

### Future Consideration (v2+ — Real Product)

Defer until product-market fit.

- [ ] Mainnet support with real funds
- [ ] Multi-chain (Base, Arbitrum, Optimism)
- [ ] ERC-4626 vault contract for LP deposits
- [ ] ERC-7857 iNFT for agent identity
- [ ] ENS subnames per agent
- [ ] Strategy marketplace (curated, then user-published)
- [ ] Performance fee contract
- [ ] KYC/compliance flow for accredited investors
- [ ] Multi-asset (stocks, commodities) once data feeds and adapters exist
- [ ] Backtesting dashboard
- [ ] Production-grade portfolio analytics
- [ ] Multi-tenant / team accounts

---

## Feature Prioritization Matrix

Priority key: P1 = must have for demo, P2 = should have if time permits, P3 = nice to have / cinematic polish.

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Audit modal (8 sections, all artifacts linked) | HIGH | MEDIUM | **P1** |
| 0G Compute decision + proof storage | HIGH | MEDIUM | **P1** |
| KeeperHub workflow trigger + status | HIGH | MEDIUM | **P1** |
| Risk validator with 6 checks | HIGH | LOW | **P1** |
| Uniswap quote on Sepolia | HIGH | MEDIUM | **P1** |
| State machine (9 states) | HIGH | MEDIUM | **P1** |
| Trade history table | HIGH | LOW | **P1** |
| HOLD flow with audit | HIGH | LOW | **P1** |
| Failure flow with audit | HIGH | MEDIUM | **P1** |
| Two-agent parallel runtime | HIGH | LOW | **P1** |
| AXL publish on settlement | HIGH | MEDIUM | **P1** |
| InMemoryBus / AXLBus interface | HIGH | LOW | **P1** |
| Activate / Pause endpoints | HIGH | LOW | **P1** |
| Activity feed (WebSocket) | MEDIUM | LOW | **P1** |
| Overview screen per agent | HIGH | LOW | **P1** |
| Position/P&L update | HIGH | LOW | **P1** |
| Per-peer trust scoring (simple ±1) | MEDIUM | MEDIUM | **P1** |
| AXLBus subscribe + use peer learnings in next decision | MEDIUM | MEDIUM | **P1** |
| Hourly reflection loop | HIGH | HIGH | **P2** |
| Constrained mutation schema | MEDIUM | MEDIUM | **P2** |
| Email login via Privy/Dynamic | MEDIUM | MEDIUM | **P2** |
| AXL bus visualization (cinematic) | MEDIUM | MEDIUM | **P3** |
| Backup pre-recorded demo run | MEDIUM | LOW | **P2** |
| ENS subnames | LOW | MEDIUM | **P3 (defer)** |
| ERC-7857 iNFT minting | LOW | HIGH | **P3 (defer)** |
| Vault contract / LP flow | LOW | HIGH | **P3 (defer)** |
| Multi-pair support | LOW | HIGH | **P3 (defer)** |
| Strategy marketplace | LOW | HIGH | **P3 (defer)** |

**P1 count: 18.** All achievable in 4 days if execution is disciplined; Day 5 = polish + demo prep.
**P2 count: 4.** Reflection loop is the most ambitious P2 — keep it scoped (constrained schema, hourly cadence, simple critique prompt).
**P3 count: many.** Default answer to "should we build X?" is "no, unless P1 + P2 are done".

---

## Competitor / Comparable Product Analysis

| Feature | Numerai | Yearn / Sommelier (vault platforms) | Enzyme | **Prima Approach** |
|---------|---------|-------------------------------------|--------|-------------------|
| Decision provenance | Crowdsourced ML predictions; no per-decision proof | Strategy curator publishes; no per-trade reasoning surface | On-chain config + policy guards; no AI reasoning | **TEE-attested decision per trade with proof in audit modal** |
| Execution layer | Numerai trades centrally (off-chain) | Cosmos validator set executes (Sommelier); or strategist multisig (Yearn) | On-chain via vault policy | **KeeperHub workflow per agent with managed retry/gas** |
| Audit per trade | "Tournament leaderboard" — aggregate, not per-trade | Block explorer link on tx; no per-trade reasoning | On-chain logs; no AI reasoning | **Single modal joining 8 layers: market → AI → risk → quote → exec → settle → broadcast** |
| Operator UX | Submit predictions; passive observer | Deposit/withdraw vault; APY display | Vault config + investor reporting | **Activate/pause agent + audit modal as primary interaction** |
| Self-evolution | Tournament selects best models periodically | Strategist updates strategy by governance | Manager updates policy | **Hourly reflection loop with constrained mutation, AI critique, on-chain KV write** |
| Cross-agent comms | None (siloed model submissions) | None (siloed vaults) | None | **AXL post-trade learning bus with trust scoring** |
| Account abstraction | None (centralized account) | Wallet connect (MetaMask etc.) | Wallet connect | **Privy email login + Turnkey-secured agent wallet** |
| Risk gating | Centralized | Strategy hardcoded | Policy guards on the vault | **Risk validator as middleware: AI suggests, validator gates, KeeperHub executes** |
| Demo narrative | "Crowd intelligence beats markets" | "Curated yield strategies" | "On-chain hedge fund infra" | **"Verifiable autonomous trading desk — every trade fully provable"** |

**Key takeaway:** Prima's differentiation is the audit modal + verifiable AI decision + reliable execution + cross-agent learning, all in a single dashboard. No comparable hackathon-class product combines all four.

---

## Sources

**PRD documents (authoritative):**
- `/Users/development/Desktop/hackathon/eth-open-agents/agentic-hedge-fund/.planning/PROJECT.md` — active requirements, key decisions, scope boundaries
- `/Users/development/Desktop/hackathon/eth-open-agents/agentic-hedge-fund/Prima_PRD_v1.pdf` — product wrapper, end-to-end user journey, agent state flow, dashboard views, demo scenes
- `/Users/development/Desktop/hackathon/eth-open-agents/agentic-hedge-fund/Helix_PRD_v1.docx` — internal multi-agent fund architecture (referenced)

**Sponsor docs:**
- [KeeperHub Docs](https://docs.keeperhub.com/) — workflow engine, retry, gas, Turnkey wallet
- [KeeperHub OpenAgents prize](https://ethglobal.com/events/openagents/prizes/keeperhub) — sponsor track requirements
- [0G Documentation](https://docs.0g.ai/) — Storage SDK, Compute Network, Inference Provider
- [0G Sealed Inference (Mar 2026)](https://itbusinessnet.com/2026/03/0g-introduces-sealed-inference-cryptographically-private-ai-where-every-response-is-verified-inside-a-hardware-enclave/) — TEE attestation, signed responses
- [Gensyn AXL — Agent Exchange Layer](https://docs.gensyn.ai/tech/agent-exchange-layer) — daemon on localhost:9002, Yggdrasil mesh, GossipSub pub/sub, end-to-end encrypted

**Comparable products / market context:**
- [Numerai](https://numer.ai/) — crowdsourced ML hedge fund (centralized execution)
- [Enzyme Finance](https://enzyme.finance/) — on-chain asset management with vault policies
- [Sommelier](https://www.cork.tech/blog/onchain-vault-ecosystem) — Cosmos-validator-executed ERC-4626 vault strategies
- [Privy](https://www.privy.io/) — embedded wallet + email login (120M+ accounts)
- [Top Embedded Wallets 2026](https://www.openfort.io/blog/top-10-embedded-wallets) — Privy/Dynamic comparison

**Audit trail / explainability standards (post-EU AI Act 2026):**
- [Decision Traces vs. Logs (Elixirdata)](https://www.elixirdata.co/blog/ai-agent-decision-traces-vs-logs-audit-trail-compliance) — why per-decision provenance matters for AI agents in 2026
- [VeritasChain VCP v1.1](https://natlawreview.com/press-releases/veritaschain-releases-open-source-cryptographic-audit-trail-tradingview) — cryptographic audit trail standard for algorithmic trading
- [FINOS AI Governance — Decision Audit](https://air-governance-framework.finos.org/mitigations/mi-21_agent-decision-audit-and-explainability.html)

---

*Feature research for: autonomous AI trading agent prime broker dashboard (Prima)*
*Researched: 2026-04-30*
*Confidence: HIGH — based on detailed PRD, verified sponsor capabilities, comparable product analysis*
