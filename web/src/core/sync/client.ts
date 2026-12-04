// HTTP client for the blind server (spec/sync.md, server/internal/api).
//
// Pure transport: it never decrypts and never merges. Failures are values (ARCHITECTURE.md
// rule 5): a rejected op is reported per op, a 429 carries retry_after, a compacted log points
// at the bootstrap snapshot.

export const PROTOCOL_VERSION = '1';

export interface SyncStatus {
  protocol_version: string;
  vault: string;
  head_seq: number;
  compact_floor: number;
  bootstrap_seq: number | null;
  device_id: string;
}

export interface PushOp {
  op_id: string;
  device_id: string;
  kind: 'obj' | 'type' | 'asset_meta' | 'derived' | 'snapshot' | 'node_request';
  wire_id: string;
  key_epoch: number;
  /** base64 of the crypto envelope. */
  blob: string;
}

export interface RemoteOp extends PushOp {
  seq: number;
  received_at: string;
}

export interface PullResponse {
  ops: RemoteOp[];
  head_seq: number;
  has_more: boolean;
}

export interface PushResponse {
  results: Array<{ op_id: string; seq: number }>;
  head_seq: number;
}

export interface BootstrapResponse {
  covered_seq: number;
  seq: number;
  blob: string;
}

export interface StreamEvent {
  v: number;
  /** Unknown events are passed through; callers ignore what they do not handle. */
  event: 'hello' | 'op' | 'login_request' | (string & {});
  head_seq?: number;
  op?: RemoteOp;
  login?: { login_id: string; name: string; platform: string; created_at: string };
}

export type SyncErrorCode =
  | 'bad_request'
  | 'bad_kind'
  | 'unauthorized'
  | 'forbidden_device'
  | 'not_found'
  | 'too_large'
  | 'rate_limited'
  | 'insufficient_storage'
  | 'oplog_compacted'
  | 'protocol_mismatch'
  | 'network'
  | 'server';

export class SyncError extends Error {
  constructor(
    readonly code: SyncErrorCode,
    message: string,
    readonly status = 0,
    readonly retryAfter = 0,
    readonly compactFloor = 0,
    readonly bootstrap: { covered_seq: number; seq: number } | null = null,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

export interface SyncClientOptions {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
  /** Called before each retry of a 429 so the UI can show "waiting". */
  onRetry?: (waitMs: number) => void;
}

export class SyncClient {
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: SyncClientOptions) {
    this.base = options.baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  get baseUrl(): string {
    return this.base;
  }

  async status(): Promise<SyncStatus> {
    const status = await this.request<SyncStatus>('GET', '/v1/sync/status');
    if (status.protocol_version !== PROTOCOL_VERSION) {
      // Never sync blindly against another protocol (product §16.4).
      throw new SyncError(
        'protocol_mismatch',
        `server speaks ${status.protocol_version}, client speaks ${PROTOCOL_VERSION}`,
      );
    }
    return status;
  }

  pull(sinceSeq: number, limit = 200): Promise<PullResponse> {
    return this.request<PullResponse>('POST', '/v1/sync/pull', {
      since_seq: Math.max(0, Math.trunc(sinceSeq)),
      limit: Math.min(1000, Math.max(1, Math.trunc(limit))),
    });
  }

  push(ops: PushOp[]): Promise<PushResponse> {
    if (ops.length === 0) return Promise.resolve({ results: [], head_seq: 0 });
    return this.request<PushResponse>('POST', '/v1/sync/push', { ops });
  }

  bootstrap(): Promise<BootstrapResponse> {
    return this.request<BootstrapResponse>('GET', '/v1/sync/bootstrap');
  }

  uploadStatus(wireId: string): Promise<{ received: number; length: number }> {
    return this.request('GET', `/v1/assets/${wireId}/upload`);
  }

  uploadChunk(
    wireId: string,
    body: Uint8Array,
    offset: number,
    total: number,
  ): Promise<{ offset: number }> {
    return this.request('PUT', `/v1/assets/${wireId}/upload`, body, {
      'Content-Type': 'application/octet-stream',
      'Upload-Offset': String(offset),
      'Upload-Length': String(total),
    });
  }

  chunkInfo(wireId: string): Promise<{ chunks: Array<{ index: number; size: number }> }> {
    return this.request('GET', `/v1/assets/${wireId}/chunks`);
  }

  async chunk(wireId: string, index: number): Promise<Uint8Array> {
    const response = await this.send('GET', `/v1/assets/${wireId}/chunk/${index}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  /**
   * Live stream (SSE, spec/sync.md). Yields each parsed event; the caller applies ops and
   * keeps the cursor. The stream belongs to the token's device and never carries this device's
   * own ops; a slow consumer is disconnected, so the caller reconnects (or pulls) when it ends.
   * Aborting the signal closes the connection without retrying here.
   */
  async *stream(sinceSeq: number, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
    const url = `${this.base}/v1/sync/stream?since_seq=${Math.max(0, Math.trunc(sinceSeq))}`;
    const response = await this.fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.options.token}`,
        Accept: 'text/event-stream',
        ...(sinceSeq > 0 ? { 'Last-Event-ID': String(sinceSeq) } : {}),
      },
      signal,
    });
    if (!response.ok || !response.body) {
      throw await this.toError(response);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = block
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('');
        if (data !== '') {
          yield JSON.parse(data) as StreamEvent;
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    const response = await this.send(method, path, body, headers);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  /** One request, with the single retry a 429 asks for (Retry-After, spec/sync.md). */
  private async send(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    for (let attempt = 0; attempt < 3; attempt++) {
      let response: Response;
      try {
        response = await this.fetchImpl(`${this.base}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${this.options.token}`,
            ...(body === undefined || body instanceof Uint8Array
              ? {}
              : { 'Content-Type': 'application/json' }),
            ...headers,
          },
          body:
            body === undefined
              ? undefined
              : body instanceof Uint8Array
                ? (body as BodyInit)
                : JSON.stringify(body),
        });
      } catch (error) {
        throw new SyncError('network', error instanceof Error ? error.message : 'network error');
      }
      if (response.ok) return response;
      const err = await this.toError(response);
      if (err.code === 'rate_limited' && attempt < 2) {
        const waitMs = Math.min(30_000, Math.max(250, err.retryAfter * 1000));
        this.options.onRetry?.(waitMs);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }
      throw err;
    }
    throw new SyncError('server', 'retry exhausted');
  }

  private async toError(response: Response): Promise<SyncError> {
    let code: SyncErrorCode = 'server';
    let message = `HTTP ${response.status}`;
    let retryAfter = Number(response.headers.get('Retry-After') ?? '0') || 0;
    let compactFloor = 0;
    let bootstrap: { covered_seq: number; seq: number } | null = null;
    try {
      const payload = (await response.json()) as {
        error?: {
          code?: SyncErrorCode;
          message?: string;
          retry_after?: number;
          compact_floor?: number;
          bootstrap?: { covered_seq: number; seq: number };
        };
      };
      if (payload.error) {
        code = payload.error.code ?? code;
        message = payload.error.message ?? message;
        retryAfter = payload.error.retry_after ?? retryAfter;
        compactFloor = payload.error.compact_floor ?? 0;
        bootstrap = payload.error.bootstrap ?? null;
      }
    } catch {
      /* not JSON: keep the status */
    }
    if (response.status === 401) code = 'unauthorized';
    if (response.status === 403) code = 'forbidden_device';
    if (response.status === 404) code = 'not_found';
    if (response.status === 413) code = 'too_large';
    if (response.status === 429) code = 'rate_limited';
    if (response.status === 410) code = 'oplog_compacted';
    if (response.status === 507) code = 'insufficient_storage';
    return new SyncError(code, message, response.status, retryAfter, compactFloor, bootstrap);
  }
}

/** Merge two cursors: the client keeps the highest seq it has applied. */
export function nextCursor(current: number, ops: RemoteOp[]): number {
  return ops.reduce((max, op) => (op.seq > max ? op.seq : max), current);
}

/**
 * Exchanges the master token (the setup QR) for this device's own token
 * (POST /v1/devices/enroll, spec/crypto.md §First device). The master token is used once and
 * forgotten by the caller.
 */
export async function enrollDevice(options: {
  baseUrl: string;
  masterToken: string;
  deviceId: string;
  name: string;
  fetchImpl?: typeof fetch;
}): Promise<{ device_id: string; token: string }> {
  const doFetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const response = await doFetch(`${options.baseUrl.replace(/\/+$/, '')}/v1/devices/enroll`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${options.masterToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ device_id: options.deviceId, name: options.name }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    throw new SyncError(
      body.error?.code === 'unauthorized' ? 'unauthorized' : 'server',
      body.error?.message ?? `enroll failed (${response.status})`,
      response.status,
    );
  }
  const payload = (await response.json()) as { device_id?: string; token?: string };
  if (!payload.token || !payload.device_id) throw new SyncError('server', 'enroll: empty answer');
  return { device_id: payload.device_id, token: payload.token };
}
