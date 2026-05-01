// Phase 0 balance reader — confirms both Turnkey wallets are funded on Sepolia.
//
// Reads:
//   - config/agents.json (Plan 04 deliverable; record of two agents)
//   - config/contracts.sepolia.json (Plan 01 deliverable; USDC address)
//
// Verifies:
//   - ETH >= 0.05 per wallet (gas budget)
//   - USDC >= 50 per wallet (capital; 6 decimals)
//
// Logs `all_eth_funded: <bool>` and `all_usdc_funded: <bool>` for the
// VALIDATION.md grep matchers. Exits non-zero if either is false.

import { createPublicClient, http, formatEther, formatUnits, erc20Abi } from 'viem';
import { sepolia } from 'viem/chains';
import agents from '../config/agents.json' with { type: 'json' };
import contracts from '../config/contracts.sepolia.json' with { type: 'json' };

const client = createPublicClient({
  chain: sepolia,
  transport: http(process.env.SEPOLIA_RPC_URL ?? 'https://sepolia.drpc.org'),
});

const MIN_ETH = 50_000_000_000_000_000n;  // 0.05 ETH in wei
const MIN_USDC = 50_000_000n;             // 50 USDC (6 decimals)

async function main() {
  console.log('[INFO] chain:', sepolia.id, 'rpc:', process.env.SEPOLIA_RPC_URL ?? 'https://sepolia.drpc.org');
  console.log('[INFO] usdc:', contracts.usdc);

  let allEth = true;
  let allUsdc = true;

  for (const [handle, agent] of Object.entries(agents as Record<string, { walletAddress: `0x${string}` }>)) {
    const addr = agent.walletAddress;
    const eth = await client.getBalance({ address: addr });
    const usdc = (await client.readContract({
      address: contracts.usdc as `0x${string}`,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [addr],
    })) as bigint;

    console.log(`${handle} (${addr}): ETH=${formatEther(eth)} USDC=${formatUnits(usdc, 6)}`);
    if (eth < MIN_ETH) allEth = false;
    if (usdc < MIN_USDC) allUsdc = false;
  }

  console.log(`all_eth_funded: ${allEth}`);
  console.log(`all_usdc_funded: ${allUsdc}`);
  if (!allEth || !allUsdc) {
    console.error('[FAIL] one or more agents underfunded. See README.md for faucet links.');
    process.exit(1);
  }
  console.log('[OK] balances verified');
}

main().catch((e) => {
  console.error('[FAIL]', e);
  process.exit(1);
});
