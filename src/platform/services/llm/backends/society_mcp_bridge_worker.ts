import { createConnection, type Socket } from 'node:net';
import type { Readable, Writable } from 'node:stream';
import { JsonRpcPeer } from './json_rpc_peer.js';

export async function runSocietyMcpBridgeWorker(
  options: {
    input?: Readable;
    output?: Writable;
    socketPath?: string;
    token?: string;
    connect?: (_socketPath: string) => Socket;
  } = {}
): Promise<void> {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const socketPath = options.socketPath ?? process.env.AGENT_SOCIETY_BRIDGE_SOCKET;
  const token = options.token ?? process.env.AGENT_SOCIETY_BRIDGE_TOKEN;
  if (!socketPath || !token) {
    throw new Error('Society MCP bridge worker is missing socket credentials');
  }
  const socket = (options.connect ?? createConnection)(socketPath);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  const bridge = new JsonRpcPeer({
    readable: socket,
    writable: socket,
    includeJsonRpcVersion: true,
  });
  const mcp = new JsonRpcPeer({ readable: input, writable: output, includeJsonRpcVersion: true });
  mcp.onRequest('initialize', (params) => ({
    protocolVersion: (params as any)?.protocolVersion ?? '2025-06-18',
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: 'agent-society-control', version: '1.0.0' },
  }));
  mcp.onRequest('ping', () => ({}));
  mcp.onRequest('tools/list', () => bridge.request('_society/tools/list', { token }));
  mcp.onRequest('tools/call', async (params) => {
    try {
      const result = await bridge.request('_society/tools/call', {
        token,
        name: (params as any)?.name,
        arguments: (params as any)?.arguments ?? {},
      });
      return { content: [{ type: 'text', text: JSON.stringify(result ?? null) }], isError: false };
    } catch (error) {
      return {
        content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
        isError: true,
      };
    }
  });
  const closedBy = await Promise.race([
    new Promise<'mcp'>((resolve) => mcp.once('close', () => resolve('mcp'))),
    new Promise<'bridge'>((resolve) => bridge.once('close', () => resolve('bridge'))),
  ]);
  if (closedBy === 'bridge') {
    mcp.close(new Error('Society MCP bridge disconnected'));
  } else {
    bridge.close();
  }
  input.pause();
  socket.destroy();
}

if (process.argv.includes('--society-mcp-worker')) {
  void runSocietyMcpBridgeWorker().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
