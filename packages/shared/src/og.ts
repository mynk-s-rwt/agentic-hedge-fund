/**
 * 0G Compute type pins — see .planning/phases/00-scaffold-sponsor-spikes/00-RESEARCH.md "Pitfall A".
 *
 * The processResponse signature is the canonical TEE attestation verification call.
 * Argument order MUST be (providerAddress, chatId, content) per 0G v0.6.x+ docs.
 * The architecture research mistakenly wrote (provider, content, chatId) — wrong order
 * silently returns false for every valid response.
 *
 * Phase 1 adapters MUST consume this type — do not redefine the signature inline.
 */
export type ProcessResponseFn = (
  providerAddress: string,
  chatId: string,
  content: string,
) => Promise<boolean>;

/** 0G Compute provider response shape (subset; populated as Phase 1 lands). */
export interface OgComputeResponseMeta {
  providerAddress: string;
  chatId: string;
  model: string;
  endpoint: string;
}
