# Gensyn AXL Daemon — Phase 4 Build Notes

**Status:** placeholder. The AXL daemon binaries are NOT built in Phase 0.

## Why deferred to Phase 4

Per `.planning/phases/00-scaffold-sponsor-spikes/00-RESEARCH.md` correction-level finding #3:

- AXL build requires **Go 1.25.5 or newer**.
- Host machine currently has **Go 1.21.8**.
- AXL is a Phase 4 dependency only (`InMemoryBus` carries Phases 1-3).
- Bumping Go on the host is bandwidth that should be spent on Phases 1-3 work.

**Decision:** Pre-build is moved to "Phase 4 day 0" — the first task of Phase 4 is to upgrade Go and run `make build` here.

## Phase 4 day 0 checklist

1. Verify Go version:
   ```bash
   go version
   ```
   Must be `>= go1.25.5`. If not, install via `brew install go` or `gvm install 1.25.5`.

2. Clone the AXL repo into this directory:
   ```bash
   cd tools/axl
   git clone https://github.com/gensyn-ai/axl repo
   cd repo
   make build
   ```

3. Generate ed25519 keypairs (one per agent — distinct identities; Pitfall #14):
   ```bash
   openssl genpkey -algorithm ed25519 -out cycle.private.pem
   openssl genpkey -algorithm ed25519 -out scalper.private.pem
   ```
   Both `*.pem` files must be in `.gitignore` (already configured).

4. Write two `node-config.json` files — one per agent — listing each peer's `tls://localhost:PORT`:
   - `cycle-node-config.json`: listen on `9002`, peer entry for `9012`
   - `scalper-node-config.json`: listen on `9012`, peer entry for `9002`

5. Run both daemons (Phase 4 implementation):
   ```bash
   ./repo/node -config cycle-node-config.json &
   ./repo/node -config scalper-node-config.json &
   ```

6. AXL HTTP API endpoints exposed by each daemon (consumed by `packages/learning-bus/src/axl-bus.ts` in Phase 4):
   - `POST /send` — broadcast a learning to a destination peer ID
   - `GET /recv` — drain the inbox
   - `GET /topology` — list peers
   - `POST /mcp/{peer_id}/{service}` — direct service call (not used in MVP)
   - `POST /a2a/{peer_id}` — agent-to-agent direct (not used in MVP)

## Sources

- [Gensyn AXL repo](https://github.com/gensyn-ai/axl) — `make build`, `openssl genpkey -algorithm ed25519`, default ports `9001/9002`
- [Gensyn AXL docs](https://docs.gensyn.ai/tech/agent-exchange-layer) — endpoints, multi-daemon model

## Phase 0 commitment

This placeholder file is the **only** AXL artifact in Phase 0. No `make build`, no peer-key generation, no daemon process — those land in Phase 4 day 0.
