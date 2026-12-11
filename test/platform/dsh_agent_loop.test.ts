// @ts-nocheck
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CliSessionStore,
  DshAcpBackend,
  LLM_TRANSPORTS,
  ProviderProcessSupervisor,
  readAdvertisedModels,
} from '../../src/platform/services/llm/backends/index.ts';
import { ExternalModelConfigScanner } from '../../src/platform/services/llm/external_model_config_scanner.ts';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

const MODEL_CONFIG_OPTIONS = [
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue: '["deepseek-official","deepseek-v4-flash"]',
    options: [
      {
        group: 'deepseek-official',
        name: 'DeepSeek',
        options: [
          { value: '["deepseek-official","Deepseek-Flash"]', name: 'Deepseek-Flash' },
          {
            value: '["deepseek-official","DeepSeek-V4-Pro"]',
            name: 'DeepSeek-V4-Pro',
            description: 'Stronger agentic coding and difficult reasoning.',
          },
        ],
      },
      {
        group: 'zai-coding-cn',
        name: 'zai-coding-cn',
        options: [{ value: '["zai-coding-cn","GLM-5.3"]', name: 'GLM-5.3' }],
      },
    ],
  },
];

/** 模拟 `dsh --profile acp`：initialize 无需认证，session/new 公布模型选项。 */
class FakeDshChild extends EventEmitter {
  constructor(pid) {
    super();
    this.pid = pid;
    this.stdin = new PassThrough();
    this.stdout = new PassThrough();
    this.stderr = new PassThrough();
    this.exitCode = null;
    this.killed = false;
    this.requests = [];
    this.sessionCounter = 0;
    this.buffer = '';
    this.stdin.on('data', (chunk) => this.consume(chunk.toString('utf8')));
  }

  consume(chunk) {
    this.buffer += chunk;
    while (this.buffer.includes('\n')) {
      const index = this.buffer.indexOf('\n');
      const line = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 1);
      if (line.trim()) this.handle(JSON.parse(line));
    }
  }

  handle(message) {
    this.requests.push(message);
    if (message.method === 'initialize') {
      this.reply(message.id, {
        protocolVersion: 1,
        agentInfo: { name: 'deepseek-harness-acp', version: '0.1.5' },
        agentCapabilities: { sessionCapabilities: { close: {}, list: {}, resume: {} } },
        authMethods: [],
      });
      return;
    }
    if (message.method === 'authenticate') {
      this.reply(message.id, {});
      return;
    }
    if (message.method === 'session/new') {
      this.reply(message.id, {
        sessionId: `dsh-${this.pid}-${++this.sessionCounter}`,
        configOptions: MODEL_CONFIG_OPTIONS,
      });
      return;
    }
    if (message.method === 'session/set_config_option') {
      if (message.params.value === '["broken","nope"]') {
        this.replyError(message.id, -32602, 'Invalid params');
        return;
      }
      this.reply(message.id, { configOptions: MODEL_CONFIG_OPTIONS });
      return;
    }
    if (message.method === 'session/resume') {
      this.reply(message.id, {});
    }
  }

  reply(id, result) {
    this.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
  }

  replyError(id, code, message) {
    this.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
  }

  kill(signal = 'SIGTERM') {
    this.killed = true;
    this.exitCode = 0;
    queueMicrotask(() => this.emit('exit', this.exitCode, signal));
    return true;
  }
}

async function createHarness(model, options = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-dsh-'));
  temporaryDirectories.push(dataDir);
  const children = [];
  const spawnFn = vi.fn(() => {
    const child = new FakeDshChild(7100 + children.length);
    children.push(child);
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  const supervisor = new ProviderProcessSupervisor({
    serviceId: 'dsh-model',
    command: 'dsh',
    args: ['--profile', 'acp'],
    spawnFn,
    restartBaseDelayMs: 1,
    restartMaxDelayMs: 2,
    stopTimeoutMs: 20,
  });
  const backend = new DshAcpBackend({
    serviceId: 'dsh-model',
    dataDir,
    supervisor,
    sessionStore: new CliSessionStore({ dataDir }),
    model,
    requestTimeoutMs: 200,
    turnTimeoutMs: 1000,
    ...options,
  });
  return { backend, children, dataDir };
}

describe('DSH Agent Loop', () => {
  it('reads every model DSH advertises as a selectable Agent option', () => {
    const models = readAdvertisedModels(MODEL_CONFIG_OPTIONS);
    expect(models.map((model) => model.value)).toEqual([
      '["deepseek-official","Deepseek-Flash"]',
      '["deepseek-official","DeepSeek-V4-Pro"]',
      '["zai-coding-cn","GLM-5.3"]',
    ]);
    expect(models[1]).toMatchObject({
      provider: 'deepseek-official',
      name: 'DeepSeek-V4-Pro',
      description: 'Stronger agentic coding and difficult reasoning.',
    });
    expect(models[2].description).toBe('');
  });

  it('pins the service model on each new session through set_config_option', async () => {
    const { backend, children, dataDir } = await createHarness(
      '["deepseek-official","DeepSeek-V4-Pro"]'
    );
    await backend.start();
    const binding = await backend.openSession({
      agentId: 'agent-dsh',
      serviceId: 'dsh-model',
      workspacePath: dataDir,
    });

    expect(binding.transport).toBe(LLM_TRANSPORTS.DSH_ACP);
    const setModel = children[0].requests.find(
      (request) => request.method === 'session/set_config_option'
    );
    expect(setModel?.params).toMatchObject({
      sessionId: binding.providerSessionId,
      configId: 'model',
      value: '["deepseek-official","DeepSeek-V4-Pro"]',
    });
    expect(
      children[0].requests.some((request) => request.method === 'authenticate')
    ).toBe(false);
    await backend.close();
  });

  it('refuses a model that DSH no longer advertises', async () => {
    const { backend, dataDir } = await createHarness('["broken","nope"]');
    await backend.start();
    await expect(
      backend.openSession({ agentId: 'agent-dsh', serviceId: 'dsh-model', workspacePath: dataDir })
    ).rejects.toThrow(/模型不可用/);
    await backend.close();
  });


  it('serves several model Agents from one DSH process, pinning the model per session', async () => {
    // 同一提供方只启动一个进程：ownsService 说明哪些模型服务由它承载。
    const owned = new Set(['dsh-pro', 'dsh-glm']);
    const { backend, children, dataDir } = await createHarness(undefined, {
      ownsService: (serviceId) => owned.has(serviceId),
      listServiceIds: () => [...owned],
    });
    await backend.start();

    const pro = await backend.openSession({
      agentId: 'agent-pro',
      serviceId: 'dsh-pro',
      model: '["deepseek-official","DeepSeek-V4-Pro"]',
      workspacePath: dataDir,
    });
    const glm = await backend.openSession({
      agentId: 'agent-glm',
      serviceId: 'dsh-glm',
      model: '["zai-coding-cn","GLM-5.3"]',
      workspacePath: dataDir,
    });

    // 只有一个子进程，两个会话各自固定自己的模型，互不干扰。
    expect(children).toHaveLength(1);
    expect(pro.serviceId).toBe('dsh-pro');
    expect(glm.serviceId).toBe('dsh-glm');
    const pinned = children[0].requests
      .filter((request) => request.method === 'session/set_config_option')
      .map((request) => [request.params.sessionId, request.params.value]);
    expect(pinned).toEqual([
      [pro.providerSessionId, '["deepseek-official","DeepSeek-V4-Pro"]'],
      [glm.providerSessionId, '["zai-coding-cn","GLM-5.3"]'],
    ]);

    const health = await backend.health();
    expect(health.activeSessions).toBe(2);
    await backend.close();
  });

  it('refuses a model service that another provider owns', async () => {
    const { backend, dataDir } = await createHarness(undefined, {
      ownsService: (serviceId) => serviceId === 'dsh-pro',
      listServiceIds: () => ['dsh-pro'],
    });
    await backend.start();
    await expect(
      backend.openSession({
        agentId: 'agent-other',
        serviceId: 'grok-1',
        model: '["zai-coding-cn","GLM-5.3"]',
        workspacePath: dataDir,
      })
    ).rejects.toThrow(/Expected service/);
    await backend.close();
  });

  it('offers one importable candidate per DSH model, using the model description as the remark', async () => {
    const scanner = new ExternalModelConfigScanner({
      paths: {
        codexDir: '/nonexistent-codex',
        grokDir: '/nonexistent-grok',
        claudeDir: '/nonexistent-claude',
        opencodeDir: '/nonexistent-opencode',
        dshDir: '/tmp/.dsh',
      },
      cliProbe: async () => null,
      dshCatalog: async () => ({
        available: true,
        executable: '/opt/dsh',
        probedAt: '2026-01-01T00:00:00.000Z',
        error: null,
        models: [
          {
            value: '["deepseek-official","Deepseek-Flash"]',
            provider: 'deepseek-official',
            model: 'Deepseek-Flash',
            name: 'Deepseek-Flash',
            description: 'Fast, economical; suited to routine or parallel tasks.',
          },
          {
            value: '["zai-coding-cn","GLM-5.3"]',
            provider: 'zai-coding-cn',
            model: 'GLM-5.3',
            name: 'GLM-5.3',
            description: '',
          },
        ],
      }),
    });

    const result = await scanner.scanPublic();
    const dshCandidates = result.candidates.filter((candidate) => candidate.source === 'dsh');

    expect(dshCandidates.map((candidate) => candidate.id)).toEqual([
      'dsh-deepseek-official-deepseek-flash',
      'dsh-zai-coding-cn-glm-5-3',
    ]);
    expect(dshCandidates.every((candidate) => candidate.transport === 'dsh-acp')).toBe(true);
    expect(dshCandidates[0].description).toBe(
      'Fast, economical; suited to routine or parallel tasks.'
    );

    const service = scanner.toService(dshCandidates[0]);
    expect(service).toMatchObject({
      transport: 'dsh-acp',
      args: ['--profile', 'acp'],
      baseURL: '',
      model: '["deepseek-official","Deepseek-Flash"]',
      description: 'Fast, economical; suited to routine or parallel tasks.',
    });
  });
});
