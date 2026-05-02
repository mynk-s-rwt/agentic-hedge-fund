import { createHash } from 'node:crypto';

import { Batcher, Indexer, KvClient, MemData, getFlowContract } from '@0gfoundation/0g-ts-sdk';
import { ethers } from 'ethers';

export interface OGStorageUploadResult {
  rootHash: string;
  txHash: string;
  keyPath: string;
}

export interface OGStorageDownloadResult {
  keyPath: string;
  content: Uint8Array;
}

export interface OGStorageKVWriteResult {
  txHash: string;
  key: string;
}

export interface OGStorageAdapter {
  uploadDecisionFile(
    agentHandle: string,
    fileName: string,
    content: Uint8Array | string,
  ): Promise<OGStorageUploadResult>;
  uploadTradeFile(
    agentHandle: string,
    fileName: string,
    content: Uint8Array | string,
  ): Promise<OGStorageUploadResult>;
  downloadFile(keyPath: string, rootHash: string): Promise<OGStorageDownloadResult>;
  kvSet(agentHandle: string, streamId: string, key: string, value: string): Promise<OGStorageKVWriteResult>;
  kvGet(agentHandle: string, streamId: string, key: string): Promise<string | null>;
}

interface OGStorageAdapterOptions {
  useSidecar?: boolean;
  sidecarUrl?: string;
  rpcUrl?: string;
  indexerUrl?: string;
  kvUrl?: string;
  flowAddress?: string;
  privateKey?: string;
  encryptionKey?: string;
}

const DEFAULT_RPC_URL = 'https://evmrpc-testnet.0g.ai';
const DEFAULT_INDEXER_URL = 'https://indexer-storage-testnet-turbo.0g.ai';
const DEFAULT_KV_URL = 'http://3.101.147.150:6789';

export class OGStorageInitError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'OGStorageInitError';
  }
}

export class RealOGStorageAdapter implements OGStorageAdapter {
  readonly #useSidecar: boolean;
  readonly #sidecarUrl: string;
  readonly #rpcUrl: string;
  readonly #indexerUrl: string;
  readonly #kvUrl: string;
  readonly #flowAddress: string;
  readonly #privateKey: string;
  readonly #encryptionKeyHex: string;
  readonly #encryptionKey: Uint8Array;

  readonly #indexer: Indexer;
  readonly #kvClient: KvClient;
  readonly #wallet: ethers.Wallet;
  readonly #flowContract;

  constructor(options: OGStorageAdapterOptions = {}) {
    this.#useSidecar = options.useSidecar ?? (process.env.OG_USE_SIDECAR ?? 'false') === 'true';
    this.#sidecarUrl = options.sidecarUrl ?? process.env.OG_SIDECAR_URL ?? 'http://127.0.0.1:9101';
    this.#rpcUrl = options.rpcUrl ?? process.env.OG_RPC_URL ?? DEFAULT_RPC_URL;
    this.#indexerUrl = options.indexerUrl ?? process.env.OG_INDEXER_URL ?? DEFAULT_INDEXER_URL;
    this.#kvUrl = options.kvUrl ?? process.env.OG_KV_URL ?? DEFAULT_KV_URL;
    this.#flowAddress = options.flowAddress ?? process.env.OG_FLOW_ADDRESS ?? '';
    this.#privateKey =
      options.privateKey ??
      process.env.OG_STORAGE_PRIVATE_KEY ??
      process.env.OG_BROKER_PRIVATE_KEY ??
      '';
    this.#encryptionKeyHex = normalizeStorageEncryptionKey(
      options.encryptionKey ?? process.env.OG_STORAGE_ENCRYPTION_KEY ?? '',
    );
    this.#encryptionKey = ethers.getBytes(this.#encryptionKeyHex);

    if (!this.#useSidecar) {
      if (!this.#flowAddress) {
        throw new OGStorageInitError('OG_FLOW_ADDRESS is required for direct 0G KV writes');
      }
      if (!this.#privateKey) {
        throw new OGStorageInitError('OG_STORAGE_PRIVATE_KEY is required');
      }
    }

    const provider = new ethers.JsonRpcProvider(this.#rpcUrl);
    this.#wallet = new ethers.Wallet(this.#privateKey || ethers.Wallet.createRandom().privateKey, provider);
    this.#indexer = new Indexer(this.#indexerUrl);
    this.#kvClient = new KvClient(this.#kvUrl);
    this.#flowContract = this.#flowAddress ? getFlowContract(this.#flowAddress, this.#wallet) : null;
  }

  async uploadDecisionFile(agentHandle: string, fileName: string, content: Uint8Array | string) {
    return this.#uploadFile('decision', agentHandle, fileName, content);
  }

  async uploadTradeFile(agentHandle: string, fileName: string, content: Uint8Array | string) {
    return this.#uploadFile('trade', agentHandle, fileName, content);
  }

  async downloadFile(keyPath: string, rootHash: string): Promise<OGStorageDownloadResult> {
    if (this.#useSidecar) {
      const response = await postJson<{
        keyPath: string;
        base64Content: string;
      }>(`${this.#sidecarUrl}/storage/file/download`, {
        keyPath,
        rootHash,
        encryptionKey: this.#encryptionKeyHex,
      });
      return {
        keyPath: response.keyPath,
        content: decodeBase64(response.base64Content),
      };
    }

    const [blob, error] = await this.#indexer.downloadToBlob(rootHash, {
      proof: true,
      decryption: { symmetricKey: this.#encryptionKeyHex },
    });
    if (error) {
      throw error;
    }

    return {
      keyPath,
      content: new Uint8Array(await blob.arrayBuffer()),
    };
  }

  async kvSet(agentHandle: string, streamId: string, key: string, value: string): Promise<OGStorageKVWriteResult> {
    const namespacedKey = toNamespacedKvKey(agentHandle, key);
    if (this.#useSidecar) {
      return postJson<OGStorageKVWriteResult>(`${this.#sidecarUrl}/storage/kv/set`, {
        streamId,
        key: namespacedKey,
        value,
      });
    }

    if (!this.#flowContract) {
      throw new OGStorageInitError('OG_FLOW_ADDRESS is required for direct 0G KV writes');
    }

    const [nodes, nodeError] = await this.#indexer.selectNodes(1);
    if (nodeError) {
      throw nodeError;
    }

    const batcher = new Batcher(1, nodes, this.#flowContract, this.#rpcUrl);
    batcher.streamDataBuilder.set(
      streamId,
      ethers.toUtf8Bytes(namespacedKey),
      ethers.toUtf8Bytes(value),
    );

    const [tx, execError] = await batcher.exec();
    if (execError) {
      throw execError;
    }

    return {
      txHash: tx.txHash,
      key: namespacedKey,
    };
  }

  async kvGet(agentHandle: string, streamId: string, key: string): Promise<string | null> {
    const namespacedKey = toNamespacedKvKey(agentHandle, key);
    if (this.#useSidecar) {
      const response = await postJson<{ value: string | null }>(`${this.#sidecarUrl}/storage/kv/get`, {
        streamId,
        key: namespacedKey,
      });
      return response.value;
    }

    const value = await this.#kvClient.getValue(streamId, ethers.encodeBase64(ethers.toUtf8Bytes(namespacedKey)));
    if (!value) {
      return null;
    }

    return decodeUtf8FromBase64(value.data);
  }

  async #uploadFile(
    artifact: 'decision' | 'trade',
    agentHandle: string,
    fileName: string,
    content: Uint8Array | string,
  ): Promise<OGStorageUploadResult> {
    const keyPath = toStoragePath(artifact, agentHandle, fileName);
    if (this.#useSidecar) {
      return postJson<OGStorageUploadResult>(`${this.#sidecarUrl}/storage/file/upload`, {
        keyPath,
        base64Content: encodeBase64(toUint8Array(content)),
        encryptionKey: this.#encryptionKeyHex,
      });
    }

    const file = new MemData(toUint8Array(content));
    const [tx, error] = await this.#indexer.upload(file, this.#rpcUrl, this.#wallet, {
      encryption: { type: 'aes256', key: this.#encryptionKey },
    });
    if (error) {
      throw error;
    }
    const singleUpload = toSingleUploadResult(tx);

    return {
      keyPath,
      rootHash: singleUpload.rootHash,
      txHash: singleUpload.txHash,
    };
  }
}

export class MockOGStorageAdapter implements OGStorageAdapter {
  readonly #files = new Map<string, { rootHash: string; content: Uint8Array }>();
  readonly #kv = new Map<string, string>();
  #counter = 0;

  async uploadDecisionFile(agentHandle: string, fileName: string, content: Uint8Array | string) {
    return this.#storeFile('decision', agentHandle, fileName, content);
  }

  async uploadTradeFile(agentHandle: string, fileName: string, content: Uint8Array | string) {
    return this.#storeFile('trade', agentHandle, fileName, content);
  }

  async downloadFile(keyPath: string, rootHash: string): Promise<OGStorageDownloadResult> {
    const entry = this.#files.get(keyPath);
    if (!entry || entry.rootHash !== rootHash) {
      throw new Error(`mock storage file not found: ${keyPath}`);
    }

    return {
      keyPath,
      content: entry.content,
    };
  }

  async kvSet(agentHandle: string, streamId: string, key: string, value: string): Promise<OGStorageKVWriteResult> {
    const namespacedKey = `${streamId}:${toNamespacedKvKey(agentHandle, key)}`;
    this.#kv.set(namespacedKey, value);
    this.#counter += 1;
    return {
      txHash: `mock-kv-tx-${this.#counter}`,
      key: toNamespacedKvKey(agentHandle, key),
    };
  }

  async kvGet(agentHandle: string, streamId: string, key: string): Promise<string | null> {
    const namespacedKey = `${streamId}:${toNamespacedKvKey(agentHandle, key)}`;
    return this.#kv.get(namespacedKey) ?? null;
  }

  async #storeFile(
    artifact: 'decision' | 'trade',
    agentHandle: string,
    fileName: string,
    content: Uint8Array | string,
  ): Promise<OGStorageUploadResult> {
    const keyPath = toStoragePath(artifact, agentHandle, fileName);
    const bytes = toUint8Array(content);
    const rootHash = `0x${createHash('sha256').update(bytes).digest('hex')}`;
    this.#files.set(keyPath, { rootHash, content: bytes });
    this.#counter += 1;
    return {
      keyPath,
      rootHash,
      txHash: `mock-file-tx-${this.#counter}`,
    };
  }
}

function toStoragePath(artifact: 'decision' | 'trade', agentHandle: string, fileName: string) {
  const safeFileName = fileName.replaceAll(/[^a-zA-Z0-9._-]/g, '_');
  const folder = artifact === 'decision' ? 'decisions' : 'trades';
  return `agent:${agentHandle}:${folder}:${safeFileName}`;
}

function toNamespacedKvKey(agentHandle: string, key: string) {
  return `agent:${agentHandle}:${key}`;
}

function toUint8Array(content: Uint8Array | string) {
  return typeof content === 'string' ? new TextEncoder().encode(content) : content;
}

function encodeBase64(bytes: Uint8Array) {
  return Buffer.from(bytes).toString('base64');
}

function decodeBase64(value: string) {
  return new Uint8Array(Buffer.from(value, 'base64'));
}

function decodeUtf8FromBase64(value: string) {
  return new TextDecoder().decode(Buffer.from(value, 'base64'));
}

export function normalizeStorageEncryptionKey(raw: string) {
  const normalized = raw.trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(normalized)) {
    throw new OGStorageInitError(
      'OG_STORAGE_ENCRYPTION_KEY must be exactly 64 hex chars (32 bytes) after optional 0x normalization',
    );
  }

  return `0x${normalized.toLowerCase()}`;
}

async function postJson<T>(url: string, body: Record<string, unknown>) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Sidecar request failed (${response.status}): ${await response.text()}`);
  }

  return (await response.json()) as T;
}

function toSingleUploadResult(tx: { txHash: string; rootHash: string; txSeq: number } | { txHashes: string[]; rootHashes: string[]; txSeqs: number[] }) {
  if ('rootHash' in tx && 'txHash' in tx) {
    return tx;
  }

  throw new Error('Expected single-file 0G upload result');
}
