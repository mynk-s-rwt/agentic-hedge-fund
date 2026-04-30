# Stack Research

**Domain:** Autonomous on-chain AI trading agents (Sepolia testnet) integrating 0G Compute + 0G Storage + KeeperHub + Gensyn AXL + Uniswap v3.
**Researched:** 2026-04-30
**Confidence:** HIGH for runtime/web stack and 0G Compute SDK; MEDIUM for KeeperHub HTTP REST surface, AXL protocol-level details, and 0G Storage `@0gfoundation/...` vs `@0glabs/...` package decision; LOW only on Sepolia USDC/WETH liquidity (it is real but very thin — flagged below).

> **Bun spike required in Phase 0.** None of the sponsor SDKs publicly advertise Bun support. ethers v6 and viem are pure JS and known to work; the unknowns are `@0glabs/0g-serving-broker` (uses ethers + crypto subtle) and `@0gfoundation/0g-ts-sdk` (uses Merkle/file-system code paths). Plan a 30-minute spike: import each in a Bun script, do one inference call and one file upload. If anything explodes, the fallback is to run the agent runtime under `node` while keeping Hono on Bun for the API server. We do NOT block roadmap work on this — start the spike on day 0.

> **KeeperHub FEEDBACK.md is mandatory for the primary track.** The KeeperHub track at ETHGlobal OpenAgents 2026 has two paths: (a) main prize pool (any meaningful KeeperHub integration) and (b) a separate FEEDBACK bounty for honest, actionable integration feedback. We submit both. A `FEEDBACK.md` at repo root tracks pain points, surprises, and SDK improvements as we encounter them — written incrementally during build, not at the end. ([KeeperHub blog: first hackathon](https://keeperhub.com/blog/008-first-hackathon-openagents))

---

## Recommended Stack

### Core Technologies

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| **Bun** | `1.3.12` (April 20, 2026) | Runtime, package manager, test runner, native TS, built-in WS, built-in SQLite, built-in cron | One binary handles runtime + bundler + pkg-mgr. `bun:sqlite` is 3-6× faster than better-sqlite3. `Bun.cron()` lands in 1.3.x — no external scheduler library needed. Cold start ~10× faster than Node, which matters for hourly reflection workers. PRD already mandates Bun. |
| **Hono** | `4.12.x` (latest 4.12.15) | HTTP backend + WebSocket | Web-standards based, zero deps, runs natively on Bun via `hono/bun` adapter. Has a first-class `createBunWebSocket` helper for upgrades. Tiny (<12 kB) so cold starts stay fast. |
| **TypeScript** | `5.7.x` | Type system | TS 6.0 is stable but ecosystem libraries (esp. wagmi, viem, ethers types) are conservative. TS 5.7 is the safe target. Set `"moduleResolution": "bundler"`, `"target": "ES2022"`. Avoid TS 7 beta — too risky for a 5-day hackathon. |
| **Vite** | `7.x` (latest 8.0.x exists but stick with 7) | Frontend dev server + bundler | Vite 7 is the last release that's universally supported by Tailwind v4, Privy/Dynamic, and Vitest. Vite 8 just shipped — don't be the first hackathon team to find an integration bug. |
| **React** | `19.2.x` | UI library | React 19 is stable, has actions API and `use()` hook for promises. TanStack Query v5 supports it. Privy v3.14 supports it. |
| **viem** | `2.48.x` | EVM client | Strongly typed, tree-shakable (35 kB), works under Bun. Use this not ethers for new code — but the 0G SDKs require ethers, so we'll have **both**. See "Wallet libs" below. |
| **ethers** | `6.13.x` | EVM client (legacy bridge for 0G SDKs) | Required as a peer dep by `@0glabs/0g-serving-broker` and `@0gfoundation/0g-ts-sdk`. The 0G SDK API is `createZGComputeNetworkBroker(wallet: ethers.Wallet)`, so ethers is non-optional. We DO NOT use it for non-0G code. |
| **`bun:sqlite`** | built-in to Bun 1.3.x | App database | Fastest SQLite in JS-land. Native API. Keep an `src/db/migrate.ts` that creates tables on boot; no migrations framework needed for hackathon. Use a single `.db` file — backed up by checking it into a `.demo/` snapshot folder before demo. |

### Sponsor SDKs (load-bearing)

| Package | Version | Purpose | Notes |
|---------|---------|---------|-------|
| **`@0glabs/0g-serving-broker`** | `latest` (verify with `npm view @0glabs/0g-serving-broker version`) | 0G Compute inference broker | OpenAI-compatible chat. Init with `createZGComputeNetworkBroker(wallet)`. Discover models with `broker.inference.listService()`, get endpoint+model with `getServiceMetadata(providerAddr)`, get auth headers with `getRequestHeaders(providerAddr)`, verify TEE with `broker.inference.processResponse(providerAddr, content, chatID)`. Models include qwen, deepseek, gpt-oss families — fetched dynamically, never hardcode IDs. Galileo testnet RPC: `https://evmrpc-testnet.0g.ai`. Fund the ledger with `broker.ledger.depositFund(amount)` then `transferFund(providerAddr, 'inference', BigInt(1e18))` per provider. ([0G Inference SDK docs](https://docs.0g.ai/developer-hub/building-on-0g/compute-network/inference); [0G Compute starter kit](https://github.com/0gfoundation/0g-compute-ts-starter-kit)) |
| **`@0gfoundation/0g-ts-sdk`** | `1.2.1` (April 2026) | 0G Storage — file mode + KV mode | Newer org-scope (`@0gfoundation`). The older `@0glabs/0g-ts-sdk@0.3.1` exists but the docs and starter kit now point to the foundation-scoped package. **Use `@0gfoundation/0g-ts-sdk@1.2.1`.** API: `ZgFile.fromFilePath()` → `merkleTree()` → `indexer.upload(file, RPC, signer, { encryption: { type: 'aes256', key } })`. KV: `Batcher` + `streamDataBuilder.set(streamId, keyBytes, valueBytes)` + `batcher.exec()`; reads via `KvClient.getValue()`. Galileo turbo indexer: `https://indexer-storage-testnet-turbo.0g.ai`. ([Storage SDK docs](https://docs.0g.ai/developer-hub/building-on-0g/storage/sdk); [npm @0gfoundation/0g-ts-sdk](https://www.npmjs.com/package/@0gfoundation/0g-ts-sdk)) |
| **`@keeperhub/wallet`** | `latest` (npm) | Agentic wallet for x402-paid API calls (optional in MVP) | Server-side Turnkey custody. Auto-pays HTTP 402 responses with USDC. Three-tier safety hooks (auto / manual-approve / block). NOT required for our trade execution path — KeeperHub workflows do that — but useful if we want the agent to consume any x402 services (e.g., a paid market-data API). **Ship MVP without it; add only if a 402 endpoint shows up in Phase 1.** ([@keeperhub/wallet repo](https://github.com/KeeperHub/agentic-wallet)) |
| **KeeperHub MCP / REST** | n/a (HTTP) | Workflow execution layer | **There is no first-party KeeperHub TypeScript SDK as of April 2026.** Agents use one of three paths: (1) MCP server at `https://app.keeperhub.com/mcp` — primarily for Claude/Codex assistants, not for headless production agents; (2) REST API at `https://app.keeperhub.com/api` (`/api/workflows`, `/api/workflows/{id}/execute`, `/api/workflows/{id}/executions`, `/api/integrations`, `/api/chains`) authenticated via `KH_API_KEY` env var; (3) Go CLI `kh` from `github.com/keeperhub/cli`. **For our agent runtime: use the REST API directly with a thin TS wrapper.** Workflows are JSON; create per-agent at provisioning time, then `POST /api/workflows/{id}/execute` from the agent on each trade. Sepolia is supported. Each org gets a Turnkey-secured wallet — keys never touch KeeperHub infra. ([KeeperHub repo](https://github.com/KeeperHub/keeperhub)) |
| **Gensyn AXL daemon** | `main` branch (no semver releases yet) | P2P encrypted comms layer | Go daemon, **not an npm package**. Build from source: `git clone https://github.com/gensyn-ai/axl && cd axl && make build && openssl genpkey -algorithm ed25519 -out private.pem && ./node -config node-config.json`. Listens on `localhost:9002`. Endpoints: `POST /send` (with destination peer ID), `GET /recv`, `GET /topology`, `POST /mcp/{peer_id}/{service}`, `POST /a2a/{peer_id}`. Peer ID derived from ed25519 public key — stable identity. Identity exchange via `node-config.json` listing peer addresses (`tls://ip:port`). **No TypeScript client exists; we build one (`AXLBus.ts` thin HTTP wrapper, ~80 LOC).** Requires Go 1.25.5+ on dev machines. ([AXL repo](https://github.com/gensyn-ai/axl); [AXL docs](https://docs.gensyn.ai/tech/agent-exchange-layer)) |

### Uniswap (DEX, not a sponsor track)

| Package | Version | Purpose | Notes |
|---------|---------|---------|-------|
| **`@uniswap/v3-sdk`** | `latest` | Pool / Route / SwapQuoter primitives | Standard. Pair with `@uniswap/sdk-core`. Use `SwapQuoter` for off-chain calldata generation, but execute the quote through the on-chain **QuoterV2** contract for real numbers. |
| **`@uniswap/sdk-core`** | `latest` | Token, CurrencyAmount, TradeType primitives | Required peer of v3-sdk. |
| Uniswap v3 SwapRouter02 (Sepolia) | `0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E` | On-chain swap router | Hardcode this address. |
| Sepolia USDC | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` | Quote token | |
| Sepolia WETH | `0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14` | Base token | |
| **Pool: USDC/WETH 0.05% fee** | `0x3289680dd4d6c10bb19b899729cda5eef58aeff1` | Recommended pool | **$747K liquidity, ~$10K daily volume.** This is the only Sepolia pool with non-trivial liquidity; the 0.3% pool has $21K and the 1% pool has $0 daily volume. **Pin the 0.05% fee tier in code.** ([GeckoTerminal: 0.05% pool](https://www.geckoterminal.com/sepolia-testnet/pools/0x3289680dd4d6c10bb19b899729cda5eef58aeff1)) |

> **DO NOT use `@uniswap/smart-order-router`** for the hackathon. It pulls in a heavy dep tree (graphql, lodash, axios), needs a populated subgraph that may not exist on Sepolia, and adds ~5 minutes of debug time per failure. With one pair on one fee tier on testnet, we don't need routing — call QuoterV2 directly with `{tokenIn, tokenOut, fee: 500, amountIn}`. Swap goes through SwapRouter02's `exactInputSingle`.

### Wallet & Auth Libraries

| Package | Version | Purpose | Notes |
|---------|---------|---------|-------|
| **viem** | `2.48.x` | Primary EVM client (UI + backend non-0G code) | Use viem everywhere except where the 0G SDK forces us to ethers. ABI-typed contracts. Better DX than ethers v6 for new code. Bun-compatible since v0.6.5. |
| **wagmi** | `2.x` (latest matching viem 2.48) | React hooks for wallet/chain state | Standard. Used only in the frontend. |
| **ethers** | `6.13.x` | Required by 0G SDKs | Scoped strictly to `src/sdk/0g/*`. Do not leak `ethers.Wallet` outside that boundary; convert to viem types at the seam. |
| **`@privy-io/react-auth`** | `3.14.1` (March 2026 latest verified) | Email login + embedded wallet | **Recommended.** Embedded wallet creation on email signup. SIWE happens transparently. Free tier: <500 MAU. Acquired by Stripe in 2025 — well-funded, won't disappear. React 19 compatible. |
| `@dynamic-labs/sdk-react-core` | `4.52.5` | Alternative to Privy | TSS-MPC keys never reconstruct, broader external-wallet support. Fireblocks owns it. **Choose Dynamic only if Privy hits a paywall during the demo OR if we need stronger MPC story.** For one-screen email login, Privy is faster to integrate. ([Top 10 embedded wallets 2026](https://www.openfort.io/blog/top-10-embedded-wallets)) |
| **KeeperHub Turnkey wallets** | n/a (HTTP) | Per-agent trading wallets | Each KeeperHub org gets a Turnkey-secured wallet. Keys are in Turnkey's enclaves; we never see them. Agent reads its own wallet address from the org via REST, signs nothing — KeeperHub workflows submit txs. **The Privy/Dynamic wallet is the operator's identity; the KeeperHub Turnkey wallet is the agent's trading hand. Don't conflate them.** |

### Frontend Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| **Tailwind CSS** | `4.x` (4.0+) | Styling | v4 ships with Vite-native plugin (`@tailwindcss/vite`), no `tailwind.config.js` needed for most cases (CSS-first config via `@theme`). Just `@import "tailwindcss"` in your root CSS. 5× faster builds than v3. |
| **`@tailwindcss/vite`** | matching Tailwind v4 | Vite plugin (mandatory in v4) | Tailwind v4 silently fails without this plugin in Vite projects. |
| **`@tanstack/react-query`** | `5.99+` | Server state (REST polls, WebSocket-backed cache) | Use for: positions, P&L, trade history, audit data, agent status. Pair with `useQuery`/`useMutation`. Stable Suspense in v5. |
| **Zustand** | `5.x` | Client state | Use only for UI-only state that doesn't belong on the server: modal open/close, audit drawer state, filter selections. Keep server data out of Zustand stores — TanStack Query owns that. |
| **react-router-dom** | `7.x` (data router mode) | Routing | If we end up needing more than one screen. (For hackathon, may even skip routing — single-page dashboard with conditional view rendering. Decide in Phase 5.) |
| **Native `WebSocket`** + Hono `createBunWebSocket` | n/a | Live activity feed, trade state pushes | Hono's Bun WebSocket adapter is production-grade. Backend pushes events on every state transition (`MARKET_SNAPSHOT`, `0G_DECISION`, `RISK_PASSED`, `KEEPERHUB_EXECUTING`, `SETTLED`, `AXL_BROADCAST`). Frontend reconnects with exponential backoff. No socket.io. |
| **`recharts`** | `2.x` | NAV chart, P&L sparkline | Lightweight, good defaults, plays well with Tailwind. Skip d3 for hackathon timeline. |
| **`zod`** | `3.23+` | Runtime validation of LLM JSON output, KeeperHub webhook payloads, AXL message bodies | Critical for trust boundary: every byte that comes from 0G inference, KeeperHub, or AXL gets parsed through a Zod schema. If parsing fails, the trade aborts with a recorded reason. This is the bridge between "AI suggests" and "Prima validates." |
| **`lucide-react`** | `0.4xx` | Icons | Tree-shaken, ~1 kB per icon, matches Tailwind aesthetic. |

### Development Tools

| Tool | Purpose | Notes |
|------|---------|-------|
| **`bun --hot`** | Backend hot reload | Replaces `nodemon` + `ts-node-dev`. Built into runtime. |
| **Vite dev server** | Frontend hot reload | Standard. `bun run dev` for both works because Vite has a Bun adapter. |
| **`bun run`** scripts | Task runner | Replaces `npm scripts` and `concurrently`. Use a top-level `package.json` with workspaces (`bun init -w`) — backend at `apps/backend`, frontend at `apps/frontend`, shared types at `packages/types`. |
| **TypeScript project references** | Cross-package types | Set `"composite": true` in `packages/types/tsconfig.json`, reference from backend and frontend. Means a type change in shared zod schemas is one edit. |
| **`@biomejs/biome`** OR **`prettier` + `eslint`** | Lint/format | Biome is faster (Rust-based) and one tool instead of two. ESLint flat config + Prettier is more familiar. **Pick Biome** — saves 5 minutes of config in a 5-day hackathon. |

## Installation

```bash
# Project init (workspace root)
bun init -y
# Edit package.json to add: "workspaces": ["apps/*", "packages/*"]

# Backend (apps/backend)
cd apps/backend
bun add hono
bun add @0glabs/0g-serving-broker
bun add @0gfoundation/0g-ts-sdk@1.2.1
bun add ethers@6.13                    # required peer of 0G SDKs
bun add viem@2.48                      # primary EVM client elsewhere
bun add @uniswap/v3-sdk @uniswap/sdk-core
bun add zod
bun add -d @types/node typescript

# Frontend (apps/frontend)
cd ../frontend
bun create vite . --template react-ts   # creates Vite 7 + React 19 + TS scaffold
bun add @privy-io/react-auth
bun add wagmi viem
bun add @tanstack/react-query
bun add zustand
bun add react-router-dom
bun add recharts lucide-react zod
bun add tailwindcss@^4 @tailwindcss/vite
# Edit vite.config.ts to add tailwindcss() to plugins
# Edit src/index.css to: @import "tailwindcss";

# Workspace dev tools (root)
cd ../..
bun add -d @biomejs/biome
bunx biome init

# AXL daemon — separate, NOT npm
cd ~/dev
git clone https://github.com/gensyn-ai/axl
cd axl
make build        # requires Go 1.25.5+
openssl genpkey -algorithm ed25519 -out private.pem
# Two daemons for two agents — different ports, different keys, peer each other
./node -config configs/cycle.json &
./node -config configs/scalper.json &
```

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| Bun | Node 22 + tsx | If `@0glabs/0g-serving-broker` or `@0gfoundation/0g-ts-sdk` blow up under Bun in Phase 0 spike. Fall back to Node for the agent runtime only; keep Hono on Bun. |
| Hono | Express / Fastify | Never for greenfield 2026 — Express has no native TS, Fastify is bigger and slower than Hono on Bun. |
| viem | ethers v6 | When the 0G SDK forces us into ethers (it does). Otherwise viem. |
| Privy | Dynamic | If Privy paywall hits before the demo (>500 MAU is impossible in 5 days, so this is theoretical) OR if we want stronger TSS-MPC story for judges. |
| `bun:sqlite` | Postgres via Drizzle | Only if we expect cross-machine state sync, multi-writer concurrency, or row counts >1M. None of those apply here. |
| Bun.cron (in-process) | KeeperHub cron triggers | **For reflection: use both.** KeeperHub schedules an HTTP webhook to our backend hourly (visible in their dashboard, demo-friendly), and our backend handler is the same code path Bun.cron would call. If KeeperHub is down, Bun.cron fires the local fallback. Belt + suspenders. |
| Tailwind v4 | Tailwind v3 | v3 only if we want to use `tailwind.config.ts` for complex theming. v4's CSS-first config is enough for hackathon. |
| `@uniswap/v3-sdk` direct | `@uniswap/smart-order-router` | Smart order router only if we needed multi-hop or multi-fee-tier routing. We don't — single pair, single pool. Direct SDK is faster to debug. |
| Zustand | Redux Toolkit | Redux is fine but overkill for ~10 pieces of UI state. Zustand is 1 KB and one hook per store. |
| TanStack Query | SWR | TanStack Query has better mutation/invalidation primitives and a debug devtool. Both work; TanStack is more powerful. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| **Pi (terminal coding harness)** | Pi is for developers writing code in a terminal, NOT a runtime to embed. Trying to use Pi to run agents is a category error. | Plain TypeScript classes instantiated from JSON config. Each agent is `new Agent(config)`. |
| **Express** | No native TS, slower than Hono on Bun, larger surface area for hackathon bugs. | Hono. |
| **Next.js** | Too much framework for a backend that's mostly REST + WebSocket + cron. SSR irrelevant for an internal dashboard. | Vite + React for frontend, Hono for backend. |
| **Express + better-sqlite3** | Re-implementation of what Bun gives natively. | Bun + `bun:sqlite` + Hono. |
| **socket.io** | Adds ~50 KB client + a custom protocol over WebSocket. We have one bidirectional stream of typed events. | Native `WebSocket` + Hono `createBunWebSocket`. |
| **`@uniswap/smart-order-router`** | Heavy deps, wants a populated subgraph, fragile on Sepolia, 5+ min per debug cycle. | `@uniswap/v3-sdk` + on-chain QuoterV2 contract directly. |
| **Hardcoded 0G model IDs** | Models change, providers change, hardcoding invites silent breakage. | Always `broker.inference.listService()` then filter to chatbots, pick a configured `providerAddress` from `.env`. |
| **`@0glabs/0g-ts-sdk@0.3.1`** | This is the older labs-org-scoped storage SDK. The docs and starter kit now point to the foundation-org-scoped one (`@0gfoundation/0g-ts-sdk@1.2.1`). | `@0gfoundation/0g-ts-sdk@1.2.1`. **DO NOT confuse with `@0glabs/0g-serving-broker`, which IS canonical and is the only Compute SDK.** |
| **Custom keystore / private key files** | Defeats the entire point of KeeperHub Turnkey. | KeeperHub-managed Turnkey wallet per agent. Agent's only Web3 capability is calling KeeperHub workflows. |
| **Synchronous AXL calls on the trade path** | Quorum/voting adds latency and creates groupthink. PRD explicitly forbids this. | AXL only for post-trade learning broadcasts. Fire-and-forget after settlement. |
| **`@uniswap/universal-router`** | Newer, but Sepolia deployment is patchy and SDK examples are thinner than for SwapRouter02. | SwapRouter02 at `0x3bFA...Ae48E` on Sepolia. |
| **Drizzle / Prisma / TypeORM** | Schema-first ORMs add migration complexity for an MVP with <10 tables. | Raw SQL via `bun:sqlite` with a single `migrate.ts` that runs CREATE TABLE IF NOT EXISTS. Type results manually with Zod. |

## Stack Patterns by Variant

**If 0G Compute fails or is rate-limited (30 req/min on Galileo):**
- Implement a `DecisionEngine` interface with two implementations: `ZGComputeEngine` (real) and `MockEngine` (deterministic, returns BUY/HOLD/SELL based on a simple RSI threshold).
- Same pattern as `LearningBus` in PRD. The agent never knows which is plugged in.
- Demo always runs `ZGComputeEngine`; tests/local dev can switch to `MockEngine`.

**If KeeperHub workflow execution is slow during demo:**
- Per PRD risk mitigation: shorten cron cadences in demo mode, pre-warm gas oracle, build a "synthetic-fast-path" toggle that simulates KeeperHub locally for the demo while keeping the real wiring for non-demo runs.
- The KeeperHub REST API supports execution polling at `GET /api/workflows/{id}/executions` — the agent polls until status === `settled`. Set `pollIntervalMs: 2000`, `timeoutMs: 60_000`, fall back to "execution pending" UI state.

**If AXL daemon is unstable on a single dev machine:**
- Two AXL daemons on `localhost:9001` and `localhost:9002` (or any two distinct ports), each with their own ed25519 key, peered via `node-config.json`. PRD specifies `localhost:9002` but the architecture supports any port.
- Keep `InMemoryBus` as a fallback. Phases 1-3 use `InMemoryBus`, Phase 4 swaps to `AXLBus`. Same `LearningBus` interface, zero code changes upstream.

**If Sepolia USDC/WETH liquidity makes a real quote unsafe:**
- Use a **trade size of 0.001 WETH (~$2) maximum**. The 0.05% pool has $747K liquidity which is fine for sub-$10 trades.
- If even that fails, the demo can run in "paper trade" mode for the metals agent (per Helix PRD) — record a synthetic fill in the audit trail, mark it `mode: "paper"`, KeeperHub workflow still runs but executes a no-op.
- **Critical:** Pre-test the actual swap path against the 0.05% pool the morning of the demo. Don't discover a price-impact failure on stage.

**If Privy embedded wallet doesn't sign Sepolia tx:**
- Privy + Sepolia is well-trodden. Default Sepolia is supported via `defaultChain: sepolia` in PrivyProvider config.
- The operator's Privy wallet is for SIWE-style identity only — they don't sign trade txs. Trade txs go through the agent's KeeperHub Turnkey wallet. So even if Privy signing has a bug, only the operator-login flow breaks, never the trade flow.

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| `@0glabs/0g-serving-broker` | `ethers@^6` | Hard requirement. Pass `new ethers.Wallet(pk, provider)` to `createZGComputeNetworkBroker`. |
| `@0gfoundation/0g-ts-sdk@1.2.1` | `ethers@^6` | Same; `indexer.upload(file, RPC, signer)` takes an ethers Signer. |
| `viem@2.48` | `wagmi@2.x` | wagmi v2 requires viem 2.x peer dep. |
| `@privy-io/react-auth@3.14.1` | `react@19`, `viem@2.x`, `wagmi@2.x` | Matches our stack. |
| Bun 1.3.x | `bun:sqlite` (built-in), `Bun.cron()` (built-in), Hono 4.12 | Native. `Bun.cron()` requires 1.3.11+. We're on 1.3.12. |
| Hono 4.12 | Bun 1.3.x via `hono/bun`, native WebSocket | `import { createBunWebSocket } from 'hono/bun'`. |
| Tailwind 4 | Vite 7, `@tailwindcss/vite` plugin REQUIRED | Without the plugin, styles silently fail. |
| `@uniswap/v3-sdk` | `@uniswap/sdk-core` (peer), JSBI (transitive) | Standard install. |

## Bun Compatibility Risks (Phase 0 Spike Items)

| Concern | Likelihood | Plan |
|---------|------------|------|
| `@0glabs/0g-serving-broker` may use Node-only `crypto` paths | Medium | Spike: import + `createZGComputeNetworkBroker(wallet)` + one chat completion. If it works, ship. If it fails on a missing Node API, run agent runtime under Node. |
| `@0gfoundation/0g-ts-sdk` Merkle tree code may rely on Node `Buffer` quirks | Medium | Spike: `ZgFile.fromFilePath` then `merkleTree`. Bun supports Buffer — should work, but verify. |
| ethers v6 under Bun | Low | Pure TS, well-tested. Bun has supported ethers for two years. |
| viem under Bun | None | Native support since Bun 0.6.5. |
| Hono WebSocket under Bun | None | Native, documented, production-grade. |
| `bun:sqlite` transactions | None | Built into Bun, faster than alternatives. |

> If the spike fails on any 0G SDK, the fix is a single-line entry in `package.json`: change the agent runtime's start script to `node --import tsx src/agent/main.ts` and keep Bun for everything else. The dual-runtime cost is low because Bun and Node share `node_modules`.

## Sources

### High-confidence (HIGH)
- [Bun v1.3.12 release blog](https://bun.com/blog/bun-v1.3.12) — verified Bun.cron, latest version, in-process scheduler.
- [Bun cron docs](https://bun.com/docs/runtime/cron) — verified `Bun.cron()` API and cron expression support.
- [Hono on npm](https://www.npmjs.com/package/hono) — verified version 4.12.x.
- [Hono Bun deployment docs](https://hono.dev/docs/deployment/bun) and [Hono WebSocket helper](https://hono.dev/docs/helpers/websocket) — verified `createBunWebSocket` Bun production support.
- [Vite releases](https://vite.dev/releases) — verified Vite 7 / 8 status.
- [TanStack Query v5 docs](https://tanstack.com/query/v5) — verified version 5.99+ React 19 compatibility.
- [Tailwind v4 announcement](https://tailwindcss.com/blog/tailwindcss-v4) — verified Vite plugin requirement.
- [bun:sqlite docs](https://bun.com/docs/runtime/sqlite) — verified built-in module, performance claims.
- [viem on npm](https://www.npmjs.com/package/viem) — verified 2.48.4 latest.
- [Privy React quickstart](https://docs.privy.io/basics/react/quickstart) — verified email login + embedded wallet.
- [@privy-io/react-auth changelog](https://docs.privy.io/reference/sdk/react-auth/changelog) — verified 3.14.1 (March 2026).
- [0G Compute Inference SDK guide](https://docs.0g.ai/developer-hub/building-on-0g/compute-network/inference) — verified `createZGComputeNetworkBroker`, `processResponse`, OpenAI-compat endpoint pattern, fund/transfer flow.
- [0G Compute TS starter kit](https://github.com/0gfoundation/0g-compute-ts-starter-kit) — verified Galileo testnet RPC `https://evmrpc-testnet.0g.ai`, dynamic model discovery.
- [0G Storage SDK docs](https://docs.0g.ai/developer-hub/building-on-0g/storage/sdk) — verified file API (`ZgFile.fromFilePath`, `merkleTree`, `indexer.upload`), KV API (`Batcher`, `KvClient`), AES-256/ECIES encryption modes, turbo indexer URL.
- [0G Galileo testnet overview](https://docs.0g.ai/developer-hub/testnet/testnet-overview) — verified Chain ID 16602, faucet at `https://faucet.0g.ai`, explorers.
- [@0gfoundation/0g-ts-sdk on npm](https://www.npmjs.com/package/@0gfoundation/0g-ts-sdk) — verified 1.2.1 latest.
- [@0glabs/0g-ts-sdk on npm](https://www.npmjs.com/package/@0glabs/0g-ts-sdk) — verified 0.3.1 (older labs-scope; superseded by foundation-scope).
- [Uniswap v3-sdk docs](https://docs.uniswap.org/sdk/v3/overview) and [v3-sdk on npm](https://www.npmjs.com/package/@uniswap/v3-sdk) — verified Quoter/SwapQuoter API.
- [Sepolia SwapRouter02 on Etherscan](https://sepolia.etherscan.io/address/0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E) — verified address.
- [Sepolia USDC/WETH 0.05% pool on GeckoTerminal](https://www.geckoterminal.com/sepolia-testnet/pools/0x3289680dd4d6c10bb19b899729cda5eef58aeff1) — verified $747K liquidity, the highest of the three Sepolia USDC/WETH pools.
- [AXL repo](https://github.com/gensyn-ai/axl) and [AXL announcement blog](https://blog.gensyn.ai/introducing-axl/) — verified Go daemon, ed25519 keys, endpoints `/send /recv /topology /mcp /a2a`, Yggdrasil + gVisor architecture.
- [KeeperHub blog: first hackathon](https://keeperhub.com/blog/008-first-hackathon-openagents) — verified ETHGlobal OpenAgents track structure, FEEDBACK requirement.
- [KeeperHub repo](https://github.com/KeeperHub/keeperhub) — verified MCP URL, REST base URL, supported chains incl. Sepolia, Better Auth, Para/Turnkey wallet (note: the README says "Para MPC integration" but the public marketing and the agentic-wallet repo say Turnkey; **clarify in Phase 0 spike** — likely both, with Turnkey for org-level and Para for user-level).
- [KeeperHub agentic-wallet repo](https://github.com/KeeperHub/agentic-wallet) — verified `@keeperhub/wallet` npm package, Turnkey custody, x402 auto-pay.
- [KeeperHub CLI repo](https://github.com/KeeperHub/cli) — verified Go CLI, `kh` commands, `KH_API_KEY` auth.

### Medium-confidence (MEDIUM)
- KeeperHub REST API endpoint details (`/api/workflows`, etc.) — derived from the keeperhub repo README; the actual OpenAPI schema is not publicly indexed. We will hit `/api/...` directly and adjust based on actual response shapes in Phase 1.
- KeeperHub wallet provider (Turnkey vs Para) — public materials are mixed (PRD says Turnkey, repo README mentions "Para MPC integration", agentic-wallet says Turnkey-backed custody). Likely both products coexist for different layers; verify by checking org wallet UI in their dashboard during Phase 0.
- AXL message body schema — endpoints documented but request/response JSON structure is referenced as "binary data" in the README. Will be empirically determined when we wire `AXLBus` in Phase 4. Plan: send a JSON-stringified `learning.v1` payload as the body of `POST /send`, parse the same on `/recv`.
- Bun compatibility with the two 0G SDKs — flagged for Phase 0 spike (see "Bun Compatibility Risks" table).

### Low-confidence (LOW) — flagged
- Specific 0G model IDs available on Galileo (qwen3.6-plus, gpt-oss-120b, deepseek-chat-v3) — model names exist in marketing/blog material, but the actual model ID strings used in API calls must come from `broker.inference.listService()` at runtime. **DO NOT hardcode model IDs.** Use a configurable `providerAddress` env var per agent and call `getServiceMetadata(providerAddress)` to resolve.

---
*Stack research for: autonomous on-chain AI trading agents (0G + KeeperHub + AXL on Sepolia)*
*Researched: 2026-04-30*
