import { EventEmitter } from 'node:events';
import { StringDecoder } from 'node:string_decoder';
import type { Readable, Writable } from 'node:stream';
import { createNoopModuleLogger } from '../../../utils/logger/logger.js';

export class JsonRpcError extends Error {
  code: number;
  data: unknown;
  method?: string;
  requestId?: number;

  constructor(message: string, code = -32000, data?: unknown) {
    super(message);
    this.name = 'JsonRpcError';
    this.code = code;
    this.data = data;
  }
}

type PendingRequest = {
  method: string;
  resolve: (_value: unknown) => void;
  reject: (_error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type RequestHandler = (
  _params: unknown,
  _message: Record<string, unknown>
) => unknown | Promise<unknown>;

/**
 * 线上一帧的中立描述：方向、id、method、params 的信封。
 * 宿主（agent_host）把各协议的帧翻译成这种形状，再做归属与记账。
 */
export interface WireMessage {
  direction: 'in' | 'out';
  kind: 'request' | 'response' | 'notification';
  method: string;
  params?: unknown;
  requestId?: number;
  at: number;
}

export type WireFrameHandler = (_frame: WireMessage) => void;

export class JsonRpcPeer extends EventEmitter {
  private readonly readable: Readable;
  private readonly writable: Writable;
  private readonly log: any;
  private readonly requestTimeoutMs: number;
  private readonly maxLineBytes: number;
  private readonly includeJsonRpcVersion: boolean;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly requestHandlers = new Map<string, RequestHandler>();
  private readonly notificationHandlers = new Map<string, Set<RequestHandler>>();
  private readonly decoder = new StringDecoder('utf8');
  private nextId = 1;
  private buffer = '';
  private overflowed = false;
  private closed = false;

  constructor(options: {
    readable: Readable;
    writable: Writable;
    logger?: any;
    requestTimeoutMs?: number;
    maxLineBytes?: number;
    includeJsonRpcVersion?: boolean;
  }) {
    super();
    if (!options?.readable || !options?.writable) {
      throw new Error('JsonRpcPeer requires readable and writable streams');
    }
    this.readable = options.readable;
    this.writable = options.writable;
    this.log = options.logger ?? createNoopModuleLogger();
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
    this.maxLineBytes = options.maxLineBytes ?? 8 * 1024 * 1024;
    this.includeJsonRpcVersion = options.includeJsonRpcVersion ?? false;

    this.readable.on('data', this.handleData);
    this.readable.on('end', this.handleEnd);
    this.readable.on('error', this.handleStreamError);
  }

  get pendingRequestCount(): number {
    return this.pending.size;
  }

  /** 订阅线上每一帧（含出向）；宿主用它做帧归属与账本。 */
  onFrame(handler: WireFrameHandler): () => void {
    this.frameHandlers.add(handler);
    return () => this.frameHandlers.delete(handler);
  }

  private readonly frameHandlers = new Set<WireFrameHandler>();

  private emitFrame(frame: WireMessage): void {
    for (const handler of this.frameHandlers) {
      try {
        handler(frame);
      } catch (error) {
        void this.log.warn?.('Wire frame handler failed', {
          method: frame.method,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  request(
    method: string,
    params: unknown = {},
    options: { timeoutMs?: number } = {}
  ): Promise<any> {
    if (this.closed) {
      return Promise.reject(new JsonRpcError('JSON-RPC peer is closed'));
    }
    if (!method || typeof method !== 'string') {
      return Promise.reject(new JsonRpcError('JSON-RPC method must be a non-empty string', -32600));
    }

    const id = this.nextId++;
    const timeoutMs = options.timeoutMs ?? this.requestTimeoutMs;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          Object.assign(
            new JsonRpcError(`JSON-RPC request timed out: ${method}`, -32001, { method, timeoutMs }),
            { method, requestId: id }
          )
        );
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { method, resolve, reject, timer });

      try {
        this.writeMessage({ id, method, params });
        this.emitFrame({
          direction: 'out',
          kind: 'request',
          method,
          params,
          requestId: id,
          at: Date.now(),
        });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  notify(method: string, params: unknown = {}): void {
    this.writeMessage({ method, params });
    this.emitFrame({ direction: 'out', kind: 'notification', method, params, at: Date.now() });
  }

  respond(id: string | number, result: unknown): void {
    this.writeMessage({ id, result });
    this.emitFrame({
      direction: 'out',
      kind: 'response',
      method: '',
      params: result,
      requestId: Number(id),
      at: Date.now(),
    });
  }

  respondError(id: string | number, error: unknown): void {
    const rpcError =
      error instanceof JsonRpcError
        ? error
        : new JsonRpcError(error instanceof Error ? error.message : String(error));
    this.writeMessage({
      id,
      error: {
        code: rpcError.code,
        message: rpcError.message,
        ...(rpcError.data === undefined ? {} : { data: rpcError.data }),
      },
    });
    this.emitFrame({
      direction: 'out',
      kind: 'response',
      method: '',
      params: { error: rpcError.message },
      requestId: Number(id),
      at: Date.now(),
    });
  }

  onRequest(method: string, handler: RequestHandler): () => void {
    this.requestHandlers.set(method, handler);
    return () => {
      if (this.requestHandlers.get(method) === handler) {
        this.requestHandlers.delete(method);
      }
    };
  }

  onNotification(method: string, handler: RequestHandler): () => void {
    const handlers = this.notificationHandlers.get(method) ?? new Set<RequestHandler>();
    handlers.add(handler);
    this.notificationHandlers.set(method, handlers);
    return () => handlers.delete(handler);
  }

  close(reason: Error = new JsonRpcError('JSON-RPC peer closed')): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.readable.off('data', this.handleData);
    this.readable.off('end', this.handleEnd);
    this.readable.off('error', this.handleStreamError);
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(reason);
    }
    this.pending.clear();
    this.emit('close', reason);
  }

  private readonly handleData = (chunk: Buffer | string): void => {
    if (this.closed) {
      return;
    }
    const text = typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
    this.buffer += text;

    while (true) {
      const newlineIndex = this.buffer.indexOf('\n');
      if (newlineIndex === -1) {
        break;
      }
      const line = this.buffer.slice(0, newlineIndex).replace(/\r$/u, '');
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (this.overflowed) {
        this.overflowed = false;
        continue;
      }
      if (Buffer.byteLength(line, 'utf8') > this.maxLineBytes) {
        this.emitProtocolError(new JsonRpcError('JSON-RPC line exceeds maximum size', -32700));
        continue;
      }
      if (line.trim()) {
        void this.handleLine(line);
      }
    }

    if (Buffer.byteLength(this.buffer, 'utf8') > this.maxLineBytes) {
      this.buffer = '';
      this.overflowed = true;
      this.emitProtocolError(new JsonRpcError('JSON-RPC line exceeds maximum size', -32700));
    }
  };

  private readonly handleEnd = (): void => {
    const tail = this.decoder.end();
    if (tail) {
      this.buffer += tail;
    }
    if (!this.overflowed && this.buffer.trim()) {
      void this.handleLine(this.buffer.replace(/\r$/u, ''));
    }
    this.buffer = '';
    this.close(new JsonRpcError('JSON-RPC input stream ended'));
  };

  private readonly handleStreamError = (error: Error): void => {
    this.close(error);
  };

  private async handleLine(line: string): Promise<void> {
    let message: Record<string, any>;
    try {
      message = JSON.parse(line);
    } catch (error) {
      this.emitProtocolError(
        new JsonRpcError('Invalid JSON-RPC JSON', -32700, {
          message: error instanceof Error ? error.message : String(error),
        })
      );
      return;
    }

    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      this.emitProtocolError(new JsonRpcError('Invalid JSON-RPC message', -32600));
      return;
    }

    if (
      message.id !== undefined &&
      (message.result !== undefined || message.error !== undefined) &&
      !message.method
    ) {
      const pending = this.pending.get(Number(message.id));
      if (!pending) {
        this.emit('orphanResponse', message);
        return;
      }
      this.pending.delete(Number(message.id));
      clearTimeout(pending.timer);
      this.emitFrame({
        direction: 'in',
        kind: 'response',
        method: pending.method,
        params: message.error ? { error: message.error } : message.result,
        requestId: Number(message.id),
        at: Date.now(),
      });
      if (message.error) {
        pending.reject(
          Object.assign(new JsonRpcError(
            message.error.message ?? `JSON-RPC request failed: ${pending.method}`,
            message.error.code ?? -32000,
            message.error.data
          ), { method: pending.method, requestId: Number(message.id) })
        );
      } else {
        pending.resolve(message.result);
      }
      return;
    }

    if (typeof message.method !== 'string') {
      this.emitProtocolError(new JsonRpcError('JSON-RPC message is missing method', -32600));
      return;
    }

    if (message.id !== undefined) {
      this.emitFrame({
        direction: 'in',
        kind: 'request',
        method: message.method,
        params: message.params,
        requestId: Number(message.id),
        at: Date.now(),
      });
      const handler = this.requestHandlers.get(message.method);
      if (!handler) {
        this.respondError(
          message.id,
          new JsonRpcError(`Method not found: ${message.method}`, -32601)
        );
        return;
      }
      try {
        this.respond(message.id, await handler(message.params, message));
      } catch (error) {
        this.respondError(message.id, error);
      }
      return;
    }

    const handlers = this.notificationHandlers.get(message.method);
    this.emitFrame({
      direction: 'in',
      kind: 'notification',
      method: message.method,
      params: message.params,
      at: Date.now(),
    });
    if (handlers) {
      for (const handler of handlers) {
        try {
          await handler(message.params, message);
        } catch (error) {
          void this.log.warn?.('JSON-RPC notification handler failed', {
            method: message.method,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
    this.emit('notification', message);
  }

  private writeMessage(message: Record<string, unknown>): void {
    if (this.closed) {
      throw new JsonRpcError('JSON-RPC peer is closed');
    }
    const envelope = this.includeJsonRpcVersion ? { jsonrpc: '2.0', ...message } : message;
    const serialized = `${JSON.stringify(envelope)}\n`;
    if (Buffer.byteLength(serialized, 'utf8') > this.maxLineBytes) {
      throw new JsonRpcError('JSON-RPC outgoing message exceeds maximum size', -32600);
    }
    this.writable.write(serialized);
  }

  private emitProtocolError(error: JsonRpcError): void {
    void this.log.warn?.('JSON-RPC protocol error', { code: error.code, error: error.message });
    this.emit('protocolError', error);
  }
}
