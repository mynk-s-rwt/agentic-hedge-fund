# Prima — Agentic Hedge Fund

Hackathon entry: ETHGlobal OpenAgents 2026 (https://ethglobal.com/events/openagents).

Three sponsors as load-bearing infrastructure:
- **0G** (Compute + Storage) — TEE-attested LLM inference and decentralized encrypted file/KV storage
- **KeeperHub** — workflow execution with Turnkey-secured per-agent wallets
- **Gensyn AXL** — peer-to-peer learning bus between agents (Phase 4)

## Phase 0 — Funding Both Agent Wallets (manual step)

After running `bun run scripts/provision-agents.ts`, the two Turnkey wallets exist on KeeperHub but are unfunded. Fund both before proceeding to Phase 1.

### Read the wallet addresses

```bash
jq -r '.[] | "\(.handle): \(.walletAddress)"' config/agents.json
```

Two `0x...` addresses will print — one for `prima-cycle`, one for `prima-scalper`.

### Fund Sepolia ETH (gas)

Per wallet, send >= 0.05 ETH. Faucets:
- **Alchemy Sepolia faucet** (recommended): https://www.alchemy.com/faucets/ethereum-sepolia — 0.05 ETH per request, daily limit. Sign in to claim.
- **QuickNode Sepolia faucet** (fallback): https://faucet.quicknode.com/ethereum/sepolia

Run twice (once per wallet). Pitfall F: each faucet rate-limits per address per 24h.

### Fund Circle test USDC (capital)

Per wallet, send >= 50 USDC (100+ recommended for buffer). Faucet:
- **Circle Sepolia USDC faucet**: https://faucet.circle.com/ — 20 USDC per 2h per address. Run 5 times per wallet to hit 100 USDC.

USDC contract on Sepolia: `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` (verified — see `config/contracts.sepolia.json`).

### Fund 0G Compute broker wallet (separate concern)

The 0G Compute broker wallet (`OG_BROKER_PRIVATE_KEY` in `.env`) is NOT a Turnkey wallet — it pays for inference calls in 0G token.
- **0G testnet faucet**: https://faucet.0g.ai — 0.1 0G per day per wallet. Pre-fund 2x expected burn (Pitfall #1).

### Verify funding

```bash
bun run scripts/check-balances.ts
```

Must print `all_eth_funded: true` and `all_usdc_funded: true`. Script exits 1 if either is false.

### Run full Phase 0 verification

```bash
bash scripts/verify-phase-0.sh full
```

Must exit 0 to gate `/gsd:verify-work`.

## Architecture overview

See `.planning/research/ARCHITECTURE.md` for the multi-process topology.
See `.planning/PROJECT.md` for the full vision and constraints.

## Tech stack

Bun 1.3.x · Hono · TypeScript 5.7 · viem · ethers (where 0G SDKs require it) · `bun:sqlite` · Vite + React + Tailwind v4 (Phase 6 only).
