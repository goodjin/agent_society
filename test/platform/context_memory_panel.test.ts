import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConversationManager } from '../../src/platform/services/conversation/conversation_manager.ts';
import { MemorySystem } from '../../src/platform/services/memory/index.ts';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';

function createReq(body: unknown = {}) {
  const req = new EventEmitter() as EventEmitter & {
    url: string;
    on: EventEmitter['on'];
  };
  req.url = '/api/agent/agent-1/context/compress';
  queueMicrotask(() => {
    req.emit('data', JSON.stringify(body));
    req.emit('end');
  });
  return req;
}

function createRes() {
  let statusCode = 0;
  let payload = '';
  return {
    headersSent: false,
    setHeader() {},
    writeHead(code: number) {
      statusCode = code;
      this.headersSent = true;
    },
    end(chunk: string) {
      payload = chunk;
    },
    json() {
      return JSON.parse(payload);
    },
    get statusCode() {
      return statusCode;
    },
  };
}

function waitForResponse(res: ReturnType<typeof createRes>) {
  return new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      if (res.statusCode !== 0) {
        clearInterval(timer);
        resolve();
      }
    }, 1);
  });
}

async function createServerFixture() {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-m1-005-'));
  const conversationsDir = path.join(tempDir, 'conversations');
  const agentsDir = path.join(tempDir, 'agents');
  const conversationManager = new ConversationManager({
    conversationsDir,
    contextLimit: {
      maxTokens: 1000,
      warningThreshold: 0.7,
      criticalThreshold: 0.9,
      hardLimitThreshold: 0.95,
    },
  });
  conversationManager.conversations.set('agent-1', [
    { role: 'system', content: 'system secret prompt' },
    { role: 'user', content: 'USER_PRIVATE_CONTENT', timestamp: '2026-07-04T01:00:00.000Z' },
    { role: 'assistant', content: 'ASSISTANT_PRIVATE_CONTENT' },
    { role: 'tool', content: 'TOOL_PRIVATE_CONTENT', tool_call_id: 'tool-1' },
    { role: 'user', content: 'another private message' },
    { role: 'assistant', content: 'final private answer', tool_calls: [{ id: 'tool-2' }] },
  ]);
  conversationManager.updateTokenUsage('agent-1', {
    promptTokens: 820,
    completionTokens: 120,
    totalTokens: 940,
  });

  await mkdir(path.join(agentsDir, 'agent-1', 'memories'), { recursive: true });
  await writeFile(
    path.join(agentsDir, 'agent-1', 'memories', 'projects.md'),
    '# Projects\n\n## Secret Project\nFULL_MEMORY_CONTENT',
    'utf8'
  );

  const server = new HTTPServer({
    society: {
      runtime: {
        _conversationManager: conversationManager,
        memorySystem: new MemorySystem({ agentsDir }),
        org: {
          getAgent: (agentId: string) =>
            agentId === 'agent-1' ? { id: agentId, status: 'active' } : null,
        },
        _agents: new Map(),
        getAgentComputeStatus: () => 'idle',
        _executeCompressContext(
          ctx: { agent: { id: string } },
          args: { summary: string; keepRecentCount: number }
        ) {
          const result = conversationManager.compress(
            ctx.agent.id,
            args.summary,
            args.keepRecentCount
          );
          if (result.ok && result.compressed) {
            conversationManager.clearTokenUsage(ctx.agent.id);
          }
          return result;
        },
      },
    },
  });

  return { tempDir, server, conversationManager };
}

describe('M1-005 context memory panel API', () => {
  test('context panel returns token status, history metadata, and memory entries without raw content', async () => {
    const fixture = await createServerFixture();
    try {
      const res = createRes();
      await (fixture.server as any)._handleGetAgentContextPanel('agent-1', res);

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body).toMatchObject({
        ok: true,
        agentId: 'agent-1',
        context: {
          usedTokens: 820,
          maxTokens: 1000,
          status: 'warning',
          recommendCompression: true,
        },
        history: {
          messageCount: 6,
          messagesByRole: { system: 1, user: 2, assistant: 2, tool: 1 },
        },
        memory: {
          available: true,
          entries: [{ filename: 'projects.md' }],
        },
      });

      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain('USER_PRIVATE_CONTENT');
      expect(serialized).not.toContain('ASSISTANT_PRIVATE_CONTENT');
      expect(serialized).not.toContain('FULL_MEMORY_CONTENT');
      expect(serialized).not.toContain('Secret Project');
      expect(body.memory.entries[0]).not.toHaveProperty('headings');
    } finally {
      await rm(fixture.tempDir, { recursive: true, force: true });
    }
  });

  test('manual compression returns clear result and reduces conversation without leaking summary content', async () => {
    const fixture = await createServerFixture();
    try {
      const res = createRes();
      await (fixture.server as any)._handleCompressAgentContext(
        createReq({ summary: 'SAFE_SUMMARY_ONLY', keepRecentCount: 2 }),
        'agent-1',
        res
      );
      await waitForResponse(res);

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({
        ok: true,
        agentId: 'agent-1',
        compressed: true,
        originalCount: 6,
        newCount: 4,
        keepRecentCount: 2,
      });
      expect(fixture.conversationManager.getConversation('agent-1')).toHaveLength(4);

      const serialized = JSON.stringify(res.json());
      expect(serialized).not.toContain('SAFE_SUMMARY_ONLY');
      expect(serialized).not.toContain('USER_PRIVATE_CONTENT');
    } finally {
      await rm(fixture.tempDir, { recursive: true, force: true });
    }
  });

  test('missing history and invalid compression summary return explicit errors', async () => {
    const fixture = await createServerFixture();
    try {
      const missingRes = createRes();
      await (fixture.server as any)._handleGetAgentContextPanel('missing-agent', missingRes);
      expect(missingRes.statusCode).toBe(404);
      expect(missingRes.json()).toMatchObject({ error: 'agent_not_found' });

      const invalidRes = createRes();
      await (fixture.server as any)._handleCompressAgentContext(
        createReq({ summary: '' }),
        'agent-1',
        invalidRes
      );
      await waitForResponse(invalidRes);
      expect(invalidRes.statusCode).toBe(400);
      expect(invalidRes.json()).toMatchObject({ error: 'invalid_summary' });
    } finally {
      await rm(fixture.tempDir, { recursive: true, force: true });
    }
  });
});
