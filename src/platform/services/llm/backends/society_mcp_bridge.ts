import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, chmod, unlink } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { createNoopModuleLogger } from '../../../utils/logger/logger.js';
import type { SocietyToolDispatcher } from './society_tool_dispatcher.js';

type BridgeBinding = { agentId: string; taskId?: string | null; revokeContext?: () => void };

export class SocietyMcpBridge {
  private readonly dispatcher: SocietyToolDispatcher;
  private readonly socketDirectory: string;
  private readonly log: any;
  private readonly tokens = new Map<string, BridgeBinding>();
  private readonly sockets = new Set<Socket>();
  private server: Server | null = null;
  private socketPath?: string;

  constructor(options: {
    dispatcher: SocietyToolDispatcher;
    socketDirectory?: string;
    logger?: any;
  }) {
    if (!options?.dispatcher) {
      throw new Error('SocietyMcpBridge requires dispatcher');
    }
    this.dispatcher = options.dispatcher;
    this.socketDirectory =
      options.socketDirectory ?? (process.platform === 'darwin' ? '/tmp' : os.tmpdir());
    this.log = options.logger ?? createNoopModuleLogger();
  }

  async start(): Promise<void> {
    if (this.server) {
      return;
    }
    await mkdir(this.socketDirectory, { recursive: true });
    this.socketPath = path.join(
      this.socketDirectory,
      `as-${process.pid}-${randomBytes(6).toString('hex')}.sock`
    );
    if (Buffer.byteLength(this.socketPath, 'utf8') > 100) {
      this.socketPath = undefined;
      throw new Error(
        'Society MCP bridge socket path is too long; configure a shorter socketDirectory'
      );
    }
    const server = createServer((socket) => this.handleConnection(socket));
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(this.socketPath, () => {
          server.off('error', reject);
          resolve();
        });
      });
      await chmod(this.socketPath, 0o600);
      this.server = server;
    } catch (error) {
      server.close();
      const socketPath = this.socketPath;
      this.socketPath = undefined;
      if (socketPath) {
        await unlink(socketPath).catch(() => undefined);
      }
      throw error;
    }
  }

  registerAgent(
    agentId: string,
    options: { taskId?: string | null; ctx?: any } = {}
  ): {
    token: string;
    mcpServer: Record<string, unknown>;
    revoke: () => void;
  } {
    if (!this.server || !this.socketPath) {
      throw new Error('Society MCP bridge is not started');
    }
    const token = randomBytes(32).toString('base64url');
    const revokeContext =
      options.ctx || options.taskId
        ? this.dispatcher.bindAgent(agentId, { ctx: options.ctx, taskId: options.taskId })
        : undefined;
    this.tokens.set(token, { agentId, taskId: options.taskId, revokeContext });
    const builtWorkerPath = fileURLToPath(
      new URL('./society_mcp_bridge_worker.js', import.meta.url)
    );
    const workerPath = existsSync(builtWorkerPath)
      ? builtWorkerPath
      : fileURLToPath(new URL('./society_mcp_bridge_worker.ts', import.meta.url));
    return {
      token,
      mcpServer: {
        name: `agent-society-${agentId}`,
        command: process.execPath,
        args: [workerPath, '--society-mcp-worker'],
        env: [
          { name: 'AGENT_SOCIETY_BRIDGE_SOCKET', value: this.socketPath },
          { name: 'AGENT_SOCIETY_BRIDGE_TOKEN', value: token },
        ],
      },
      revoke: () => this.revoke(token),
    };
  }

  revoke(token: string): void {
    const binding = this.tokens.get(token);
    binding?.revokeContext?.();
    this.tokens.delete(token);
  }

  async stop(): Promise<void> {
    for (const token of [...this.tokens.keys()]) {
      this.revoke(token);
    }
    const server = this.server;
    this.server = null;
    for (const socket of this.sockets) {
      socket.destroy();
    }
    this.sockets.clear();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    const socketPath = this.socketPath;
    this.socketPath = undefined;
    if (socketPath) {
      await unlink(socketPath).catch(() => undefined);
    }
  }

  private handleConnection(socket: Socket): void {
    this.sockets.add(socket);
    socket.once('close', () => this.sockets.delete(socket));
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      buffer += chunk;
      if (Buffer.byteLength(buffer, 'utf8') > 2 * 1024 * 1024) {
        socket.destroy(new Error('Society MCP bridge request is too large'));
        return;
      }
      while (buffer.includes('\n')) {
        const index = buffer.indexOf('\n');
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (line.trim()) {
          void this.handleLine(socket, line);
        }
      }
    });
    socket.on('error', (error) => {
      void this.log.warn?.('Society MCP bridge socket error', { error: error.message });
    });
  }

  private async handleLine(socket: Socket, line: string): Promise<void> {
    let message: any;
    try {
      message = JSON.parse(line);
      const token = message?.params?.token;
      const binding = typeof token === 'string' ? this.tokens.get(token) : undefined;
      if (!binding) {
        throw new Error('Unauthorized Society MCP bridge token');
      }
      let result: unknown;
      if (message.method === '_society/tools/list') {
        result = { tools: this.dispatcher.getMcpTools(binding.agentId) };
      } else if (message.method === '_society/tools/call') {
        result = await this.dispatcher.execute(
          binding.agentId,
          message.params?.name,
          message.params?.arguments ?? {}
        );
      } else {
        throw new Error(`Unknown Society MCP bridge method: ${message.method}`);
      }
      socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result })}\n`);
    } catch (error) {
      socket.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: message?.id ?? null,
          error: { code: -32000, message: error instanceof Error ? error.message : String(error) },
        })}\n`
      );
    }
  }
}
