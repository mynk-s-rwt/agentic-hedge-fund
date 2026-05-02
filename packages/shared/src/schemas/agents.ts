import { z } from 'zod';

/**
 * Per-agent identity + KeeperHub binding + AXL port assignment.
 *
 * walletAddress: locally-generated EOA (agent identity and signing key).
 * keeperHubWalletAddress: KeeperHub org-level shared wallet (gas/tx submission via KeeperHub).
 * Both populated in Phase 0 by `scripts/provision-agents.ts`.
 *
 * Pitfall #19 (two agents share a wallet) enforced by the .refine() check below.
 * Pitfall #14 (duplicate AXL ports) enforced by second .refine() check.
 */
export const AgentSchema = z.object({
  handle: z.string().min(1),
  style: z.enum(['cycle', 'scalper']),
  walletAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Must be a valid 0x-prefixed EVM address'),
  keeperHubWalletAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Must be a valid 0x-prefixed EVM address'),
  tradeWorkflowId: z.string().min(1),
  reflectWorkflowId: z.string().min(1),
  axlPort: z.number().int().min(9000).max(9100),
  subscriptions: z.array(z.string()).default([]),
});

export const AgentsConfigSchema = z
  .record(z.string(), AgentSchema)
  .refine(
    (cfg) => {
      const addrs = Object.values(cfg).map((a) => a.walletAddress.toLowerCase());
      return new Set(addrs).size === addrs.length;
    },
    { message: 'Agent wallet addresses must be unique (Pitfall #19)' },
  )
  .refine(
    (cfg) => {
      const ports = Object.values(cfg).map((a) => a.axlPort);
      return new Set(ports).size === ports.length;
    },
    { message: 'Agent AXL ports must be unique (Pitfall #14)' },
  )
  .refine(
    (cfg) => {
      const wfs = Object.values(cfg).flatMap((a) => [a.tradeWorkflowId, a.reflectWorkflowId]);
      return new Set(wfs).size === wfs.length;
    },
    { message: 'KeeperHub workflow IDs must be unique across all agents' },
  );

export type Agent = z.infer<typeof AgentSchema>;
export type AgentsConfig = z.infer<typeof AgentsConfigSchema>;
