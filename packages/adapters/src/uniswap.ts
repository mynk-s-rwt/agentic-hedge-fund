import contracts from '../../../config/contracts.sepolia.json';

import { type AssetPair, type Signal } from '@prima/shared';

import { createPublicClient, encodeFunctionData, http, parseAbi } from 'viem';

type HexAddress = `0x${string}`;

export interface UniswapQuoteRequest {
  pair: AssetPair;
  signal: Extract<Signal, 'BUY' | 'SELL'>;
  amountIn: bigint;
  recipient: HexAddress;
  deadline: bigint;
  slippageBps?: number;
}

export interface UniswapQuoteResult {
  pair: AssetPair;
  signal: Extract<Signal, 'BUY' | 'SELL'>;
  tokenIn: HexAddress;
  tokenOut: HexAddress;
  amountIn: bigint;
  amountOut: bigint;
  route: {
    pool: HexAddress;
    fee: number;
    quoter: HexAddress;
    router: HexAddress;
  };
  calldata: `0x${string}`;
  gasEstimate: bigint;
  priceImpactPct: number;
  value: bigint;
}

export interface UniswapAdapter {
  quote(request: UniswapQuoteRequest): Promise<UniswapQuoteResult>;
}

const QUOTER_ABI = parseAbi([
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96)) view returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)',
]);

const POOL_ABI = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96,int24 tick,uint16 observationIndex,uint16 observationCardinality,uint16 observationCardinalityNext,uint8 feeProtocol,bool unlocked)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
]);

const ROUTER_ABI = parseAbi([
  'function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256 amountOut)',
]);

const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL ?? contracts.rpcUrl;
const USDC = contracts.usdc as HexAddress;
const WETH = contracts.weth as HexAddress;
const POOL = contracts.uniswap_v3.pool_usdc_weth_005 as HexAddress;
const ROUTER = contracts.uniswap_v3.swap_router_02 as HexAddress;
const QUOTER = contracts.uniswap_v3.quoter_v2 as HexAddress;
const FEE = contracts.uniswap_v3.pool_fee;

const publicClient = createPublicClient({
  transport: http(SEPOLIA_RPC_URL),
});

export class UnsupportedPairError extends Error {
  constructor(pair: string) {
    super(`Unsupported pair for Phase 1 Uniswap adapter: ${pair}`);
    this.name = 'UnsupportedPairError';
  }
}

export class RealUniswapAdapter implements UniswapAdapter {
  async quote(request: UniswapQuoteRequest): Promise<UniswapQuoteResult> {
    assertSupportedPair(request.pair);

    const { tokenIn, tokenOut } = resolveTradeDirection(request.signal);
    const quoteArgs = {
      tokenIn,
      tokenOut,
      amountIn: request.amountIn,
      fee: FEE,
      sqrtPriceLimitX96: 0n,
    };

    const [amountOut, , , gasEstimate] = await publicClient.readContract({
      address: QUOTER,
      abi: QUOTER_ABI,
      functionName: 'quoteExactInputSingle',
      args: [quoteArgs],
    });

    const [sqrtPriceX96, token0, token1] = await Promise.all([
      publicClient
        .readContract({
          address: POOL,
          abi: POOL_ABI,
          functionName: 'slot0',
        })
        .then((result) => result[0]),
      publicClient.readContract({
        address: POOL,
        abi: POOL_ABI,
        functionName: 'token0',
      }),
      publicClient.readContract({
        address: POOL,
        abi: POOL_ABI,
        functionName: 'token1',
      }),
    ]);

    const slippageBps = request.slippageBps ?? 100;
    const amountOutMinimum = (amountOut * BigInt(10_000 - slippageBps)) / 10_000n;
    const calldata = encodeFunctionData({
      abi: ROUTER_ABI,
      functionName: 'exactInputSingle',
      args: [
        {
          tokenIn,
          tokenOut,
          fee: FEE,
          recipient: request.recipient,
          deadline: request.deadline,
          amountIn: request.amountIn,
          amountOutMinimum,
          sqrtPriceLimitX96: 0n,
        },
      ],
    });

    return {
      pair: request.pair,
      signal: request.signal,
      tokenIn,
      tokenOut,
      amountIn: request.amountIn,
      amountOut,
      route: {
        pool: POOL,
        fee: FEE,
        quoter: QUOTER,
        router: ROUTER,
      },
      calldata,
      gasEstimate,
      priceImpactPct: estimatePriceImpactPct({
        amountIn: request.amountIn,
        amountOut,
        sqrtPriceX96,
        tokenIn,
        tokenOut,
        token0,
        token1,
      }),
      value: 0n,
    };
  }
}

export class MockUniswapAdapter implements UniswapAdapter {
  async quote(request: UniswapQuoteRequest): Promise<UniswapQuoteResult> {
    assertSupportedPair(request.pair);
    const { tokenIn, tokenOut } = resolveTradeDirection(request.signal);
    const amountOut =
      request.signal === 'BUY'
        ? (request.amountIn * 10n ** 12n) / 3_500n
        : (request.amountIn * 3_450n) / 10n ** 12n;

    return {
      pair: request.pair,
      signal: request.signal,
      tokenIn,
      tokenOut,
      amountIn: request.amountIn,
      amountOut,
      route: {
        pool: POOL,
        fee: FEE,
        quoter: QUOTER,
        router: ROUTER,
      },
      calldata: `0x${'ab'.repeat(32)}`,
      gasEstimate: 175_000n,
      priceImpactPct: 0.15,
      value: 0n,
    };
  }
}

function assertSupportedPair(pair: string): asserts pair is AssetPair {
  if (pair !== 'USDC/WETH') {
    throw new UnsupportedPairError(pair);
  }
}

function resolveTradeDirection(signal: Extract<Signal, 'BUY' | 'SELL'>) {
  return signal === 'BUY'
    ? { tokenIn: USDC, tokenOut: WETH }
    : { tokenIn: WETH, tokenOut: USDC };
}

function estimatePriceImpactPct(args: {
  amountIn: bigint;
  amountOut: bigint;
  sqrtPriceX96: bigint;
  tokenIn: HexAddress;
  tokenOut: HexAddress;
  token0: HexAddress;
  token1: HexAddress;
}) {
  const midAmountOut = estimateMidAmountOut(args);
  if (midAmountOut <= 0) {
    return 0;
  }

  const impact = ((midAmountOut - Number(args.amountOut)) / midAmountOut) * 100;
  return impact > 0 ? Number(impact.toFixed(4)) : 0;
}

function estimateMidAmountOut(args: {
  amountIn: bigint;
  sqrtPriceX96: bigint;
  tokenIn: HexAddress;
  tokenOut: HexAddress;
  token0: HexAddress;
  token1: HexAddress;
}) {
  const sqrtRatio = Number(args.sqrtPriceX96) / 2 ** 96;
  const priceToken1PerToken0 = sqrtRatio * sqrtRatio;

  if (args.tokenIn === args.token0 && args.tokenOut === args.token1) {
    const amountInFloat = Number(args.amountIn) / 10 ** getTokenDecimals(args.tokenIn);
    return amountInFloat * priceToken1PerToken0 * 10 ** getTokenDecimals(args.tokenOut);
  }

  if (args.tokenIn === args.token1 && args.tokenOut === args.token0) {
    const amountInFloat = Number(args.amountIn) / 10 ** getTokenDecimals(args.tokenIn);
    return (amountInFloat / priceToken1PerToken0) * 10 ** getTokenDecimals(args.tokenOut);
  }

  return 0;
}

function getTokenDecimals(token: HexAddress) {
  if (token.toLowerCase() === USDC.toLowerCase()) {
    return 6;
  }

  if (token.toLowerCase() === WETH.toLowerCase()) {
    return 18;
  }

  return 18;
}
