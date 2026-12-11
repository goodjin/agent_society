import { afterEach, describe, expect, test, vi } from 'vitest';
import { stat } from 'node:fs/promises';
import { PassThrough } from 'node:stream';
import {
  JsonRpcPeer,
  SocietyMcpBridge,
  SocietyToolDispatcher,
} from '../../src/platform/services/llm/backends/index.ts';
import { runSocietyMcpBridgeWorker } from '../../src/platform/services/llm/backends/society_mcp_bridge_worker.ts';

const runningBridges = [];

afterEach(async () => {
  await Promise.all(runningBridges.splice(0).map((bridge) => bridge.stop()));
});

function tool(name, properties = {}) {
  return {
    type: 'function',
    function: {
      name,
      description: `${name} description`,
      parameters: { type: 'object', properties },
    },
  };
}

function createRuntime() {
  const agents = new Map([
    ['agent-a', { id: 'agent-a' }],
    ['agent-b', { id: 'agent-b' }],
  ]);
  const definitions = [
    tool('send_message', { to: { type: 'string' } }),
    tool('query_agent_status', { agentId: { type: 'string' } }),
    tool('read_file', { path: { type: 'string' } }),
  ];
  const executeToolCall = vi.fn(async (ctx, name, args) => ({
    ok: true,
    caller: ctx.agent.id,
    taskId: ctx.currentMessage?.taskId,
    name,
    args,
    accessToken: 'must-not-cross-provider-boundary',
    nested: { api_key: 'also-secret' },
    inputTokens: 42,
  }));
  return {
    _agents: agents,
    _getAgentTaskId: (agentId) => `task-for-${agentId}`,
    _contextBuilder: {
      buildAgentContext: () => ({ agent: null, currentMessage: { source: 'runtime' } }),
    },
    getToolDefinitionsForAgent: () => definitions,
    isToolAvailableForAgent: async (agentId, name) =>
      agentId === 'agent-a' && name !== 'query_agent_status',
    executeToolCall,
  };
}

async function createBridge(dispatcher) {
  const bridge = new SocietyMcpBridge({ dispatcher });
  runningBridges.push(bridge);
  await bridge.start();
  return bridge;
}

describe('SocietyToolDispatcher', () => {
  test('exports only governed control tools in Codex and MCP schemas', () => {
    const dispatcher = new SocietyToolDispatcher({ runtime: createRuntime() });
    expect(dispatcher.getCodexDynamicTools('agent-a')).toEqual([
      {
        type: 'function',
        name: 'send_message',
        description: 'send_message description',
        inputSchema: { type: 'object', properties: { to: { type: 'string' } } },
      },
      {
        type: 'function',
        name: 'query_agent_status',
        description: 'query_agent_status description',
        inputSchema: { type: 'object', properties: { agentId: { type: 'string' } } },
      },
    ]);
    expect(dispatcher.getMcpTools('agent-a').map((item) => item.name)).toEqual([
      'send_message',
      'query_agent_status',
    ]);
    const attemptedExpansion = new SocietyToolDispatcher({
      runtime: createRuntime(),
      allowedTools: ['send_message', 'read_file'],
    });
    expect(attemptedExpansion.getMcpTools('agent-a').map((item) => item.name)).toEqual([
      'send_message',
    ]);
  });

  test('binds the real agent and task, enforces permission, and sanitizes results', async () => {
    const runtime = createRuntime();
    const dispatcher = new SocietyToolDispatcher({ runtime });
    const originalContext = {
      agent: runtime._agents.get('agent-a'),
      currentMessage: { source: 'bound' },
    };
    const revoke = dispatcher.bindAgent('agent-a', { ctx: originalContext, taskId: 'task-bound' });

    await expect(dispatcher.execute('agent-a', 'send_message', { to: 'agent-b' })).resolves.toEqual(
      {
        ok: true,
        caller: 'agent-a',
        taskId: 'task-bound',
        name: 'send_message',
        args: { to: 'agent-b' },
        accessToken: '[redacted]',
        nested: { api_key: '[redacted]' },
        inputTokens: 42,
      }
    );
    expect(runtime.executeToolCall).toHaveBeenCalledTimes(1);
    expect(originalContext.currentMessage).toEqual({ source: 'bound' });
    await expect(
      dispatcher.execute('agent-a', 'query_agent_status', { agentId: 'agent-b' })
    ).rejects.toThrow('not authorized');
    await expect(
      dispatcher.execute('agent-a', 'read_file', { path: 'secret.txt' })
    ).rejects.toThrow('not allowed');
    await expect(
      dispatcher.execute('agent-a', 'send_message', { to: 'agent-b', callerAgentId: 'agent-b' })
    ).rejects.toThrow('Identity override');
    revoke();
  });

  test('rejects unknown and cross-bound agent identities before Runtime compatibility fallbacks', async () => {
    const runtime = createRuntime();
    const dispatcher = new SocietyToolDispatcher({ runtime });
    expect(() => dispatcher.getToolDefinitions('ghost-agent')).toThrow('does not exist');
    await expect(
      dispatcher.execute('ghost-agent', 'send_message', { to: 'agent-a' })
    ).rejects.toThrow('does not exist');
    expect(() =>
      dispatcher.bindAgent('agent-a', { ctx: { agent: runtime._agents.get('agent-b') } })
    ).toThrow('different agent');
    expect(runtime.executeToolCall).not.toHaveBeenCalled();
  });
});

describe('SocietyMcpBridge', () => {
  test('uses a private local socket and token-bound agent identity', async () => {
    const runtime = createRuntime();
    const dispatcher = new SocietyToolDispatcher({ runtime });
    const bridge = await createBridge(dispatcher);
    const registrationA = bridge.registerAgent('agent-a', { taskId: 'task-a' });
    const registrationB = bridge.registerAgent('agent-b', { taskId: 'task-b' });

    const envA = Object.fromEntries(
      registrationA.mcpServer.env.map((item) => [item.name, item.value])
    );
    const envB = Object.fromEntries(
      registrationB.mcpServer.env.map((item) => [item.name, item.value])
    );
    expect(envA.AGENT_SOCIETY_BRIDGE_TOKEN).not.toBe(envB.AGENT_SOCIETY_BRIDGE_TOKEN);
    expect((await stat(envA.AGENT_SOCIETY_BRIDGE_SOCKET)).mode & 0o777).toBe(0o600);

    const input = new PassThrough();
    const output = new PassThrough();
    const worker = runSocietyMcpBridgeWorker({
      input,
      output,
      socketPath: envA.AGENT_SOCIETY_BRIDGE_SOCKET,
      token: envA.AGENT_SOCIETY_BRIDGE_TOKEN,
    });
    const client = new JsonRpcPeer({
      readable: output,
      writable: input,
      includeJsonRpcVersion: true,
    });
    await expect(
      client.request('initialize', { protocolVersion: '2025-06-18' })
    ).resolves.toMatchObject({
      serverInfo: { name: 'agent-society-control' },
    });
    await expect(client.request('tools/list')).resolves.toMatchObject({
      tools: [{ name: 'send_message' }, { name: 'query_agent_status' }],
    });
    const called = await client.request('tools/call', {
      name: 'send_message',
      arguments: { to: 'agent-b' },
    });
    expect(called.isError).toBe(false);
    expect(JSON.parse(called.content[0].text)).toMatchObject({
      caller: 'agent-a',
      taskId: 'task-a',
    });

    registrationA.revoke();
    const denied = await client.request('tools/call', {
      name: 'send_message',
      arguments: { to: 'agent-b' },
    });
    expect(denied.isError).toBe(true);
    expect(denied.content[0].text).toContain('Unauthorized');
    expect(runtime.executeToolCall).toHaveBeenCalledTimes(1);

    client.close();
    input.end();
    await worker;
    registrationB.revoke();
  });

  test('stops connected workers without waiting for provider stdin to close', async () => {
    const dispatcher = new SocietyToolDispatcher({ runtime: createRuntime() });
    const bridge = await createBridge(dispatcher);
    const registration = bridge.registerAgent('agent-a');
    const env = Object.fromEntries(
      registration.mcpServer.env.map((item) => [item.name, item.value])
    );
    const input = new PassThrough();
    const output = new PassThrough();
    const worker = runSocietyMcpBridgeWorker({
      input,
      output,
      socketPath: env.AGENT_SOCIETY_BRIDGE_SOCKET,
      token: env.AGENT_SOCIETY_BRIDGE_TOKEN,
    });
    const client = new JsonRpcPeer({
      readable: output,
      writable: input,
      includeJsonRpcVersion: true,
    });
    await client.request('initialize', { protocolVersion: '2025-06-18' });
    await bridge.stop();
    await expect(worker).resolves.toBeUndefined();
    expect(input.readableFlowing).toBe(false);
    client.close();
    input.end();
  });
});

describe('Society MCP worker lifecycle', () => {
  test('pauses provider stdin when the bridge disconnects', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const socket = new PassThrough();
    const worker = runSocietyMcpBridgeWorker({
      input,
      output,
      socketPath: '/unused-by-injected-connect',
      token: 'worker-test-token',
      connect: () => {
        queueMicrotask(() => socket.emit('connect'));
        return socket;
      },
    });
    const client = new JsonRpcPeer({
      readable: output,
      writable: input,
      includeJsonRpcVersion: true,
    });
    await client.request('initialize', { protocolVersion: '2025-06-18' });
    expect(input.readableFlowing).toBe(true);

    socket.end();
    await expect(worker).resolves.toBeUndefined();
    expect(input.readableFlowing).toBe(false);
    client.close();
    input.end();
  });
});
