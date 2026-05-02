import type { InternalEvent } from '@prima/shared';

export interface RuntimeApiClient {
  postInternalEvent(event: InternalEvent): Promise<void>;
}

interface HttpRuntimeApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const DEFAULT_API_BASE_URL = process.env.PRIMA_API_BASE_URL ?? 'http://127.0.0.1:3000';

export class HttpRuntimeApiClient implements RuntimeApiClient {
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;

  constructor(options: HttpRuntimeApiClientOptions = {}) {
    this.#baseUrl = options.baseUrl ?? DEFAULT_API_BASE_URL;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  async postInternalEvent(event: InternalEvent) {
    const response = await this.#fetch(`${this.#baseUrl}/internal/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(event),
    });

    if (!response.ok) {
      throw new Error(`Internal event post failed (${response.status})`);
    }
  }
}
