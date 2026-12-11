import { afterEach, describe, expect, test } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Config } from '../../src/platform/utils/config/config.ts';
import {
  AGENT_LOOP_IDS,
  normalizeAgentLoopSettings,
} from '../../src/platform/services/llm/agent_loops/agent_loop.ts';
import { AgentLoopRegistry } from '../../src/platform/services/llm/agent_loops/agent_loop_registry.ts';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function createServiceRegistry() {
  const services = [
    { id: 'provider-a', transport: 'openai-compatible', weight: 100 },
    { id: 'codex-a', transport: 'codex-app-server', weight: 100 },
    { id: 'grok-a', transport: 'grok-acp', weight: 100 },
    { id: 'dsh-flash', transport: 'dsh-acp', weight: 100 },
    { id: 'dsh-pro', transport: 'dsh-acp', weight: 100 },
  ];
  return {
    getServices: () => services,
    getServiceById: (id: string) => services.find((item) => item.id === id) ?? null,
  };
}

describe('Agent Loop contract', () => {
  test('keeps Provider, Codex, Grok, Claude and DSH as stable peer loop ids', () => {
    expect(Object.values(AGENT_LOOP_IDS)).toEqual([
      'provider',
      'codex',
      'grok',
      'claude',
      'dsh',
    ]);
    expect(normalizeAgentLoopSettings({ root: 'provider' }).root).toBe('codex');
  });

  test('treats DSH as a model-selectable loop: every DSH model service is its own Agent', () => {
    const registry = new AgentLoopRegistry({
      serviceRegistry: createServiceRegistry(),
      getSettings: () => ({ root: 'dsh', services: { dsh: null } }),
    });
    const loop = registry.list().find((item) => item.id === 'dsh');
    expect(loop).toMatchObject({
      name: 'DSH',
      rootAllowed: true,
      transport: 'dsh-acp',
      serviceSelectable: true,
    });
    expect(registry.listServicesForLoop('dsh').map((item) => item.id)).toEqual([
      'dsh-flash',
      'dsh-pro',
    ]);
    // 未指定模型时取该 Loop 下第一个模型服务；指定时精确使用该模型。
    expect(registry.resolveRoleBinding('dsh', null).serviceId).toBe('dsh-flash');
    expect(registry.resolveRoleBinding('dsh', 'dsh-pro').serviceId).toBe('dsh-pro');
    expect(registry.inferLoopIdForService('dsh-pro')).toBe('dsh');
    expect(() => registry.resolveRoleBinding('dsh', 'provider-a')).toThrow(
      'agent_loop_service_unavailable'
    );
  });

  test('runs Root on the DSH model saved for that loop', () => {
    const registry = new AgentLoopRegistry({
      serviceRegistry: createServiceRegistry(),
      getSettings: () => ({ root: 'dsh', services: { dsh: 'dsh-pro' } }),
    });
    // Root 只带 loop id 来解析，必须回落到设置里保存的那个模型，而不是第一个 DSH 模型。
    expect(registry.getRootLoopId()).toBe('dsh');
    expect(registry.resolveRootBinding()).toEqual({
      agentLoopId: 'dsh',
      serviceId: 'dsh-pro',
    });
  });

  test('runtime registers a backend loop adapter for every CLI loop including DSH', async () => {
    // Root 绑定 DSH 模型时走 BackendAgentLoop；漏注册会让每条消息直接抛
    // agent_loop_adapter_unavailable: dsh（回归：启动注册列表曾漏掉 DSH）。
    const runtimeSourcePath = fileURLToPath(
      new URL('../../src/platform/core/runtime.ts', import.meta.url)
    );
    const source = await readFile(runtimeSourcePath, 'utf8');
    const registration = source.match(
      /for \(const loopId of \[([^\]]+)\]\) \{\s*\n\s*this\.agentLoopRegistry\.register/
    );
    expect(registration).not.toBeNull();
    const registered = registration![1];
    for (const loopId of ['CODEX', 'GROK', 'CLAUDE', 'DSH']) {
      expect(registered).toContain(`AGENT_LOOP_IDS.${loopId}`);
    }
  });

  test('resolves provider explicitly and root only through Codex or Grok', () => {
    const registry = new AgentLoopRegistry({
      serviceRegistry: createServiceRegistry(),
      getSettings: () => ({ root: 'grok', services: { codex: 'codex-a', grok: 'grok-a' } }),
    });
    expect(registry.resolveRoleBinding('provider', 'provider-a')).toEqual({
      agentLoopId: 'provider',
      serviceId: 'provider-a',
    });
    expect(registry.resolveRootBinding()).toEqual({ agentLoopId: 'grok', serviceId: 'grok-a' });
    expect(() => registry.resolveRootBinding('provider')).toThrow('invalid_agent_loop');
    expect(() => registry.resolveRoleBinding('codex', 'provider-a')).not.toThrow();
  });

  test('rejects a service whose transport does not match the loop', () => {
    const registry = new AgentLoopRegistry({
      serviceRegistry: createServiceRegistry(),
      getSettings: () => ({ root: 'codex', services: { codex: 'provider-a', grok: null } }),
    });
    expect(() => registry.resolveRootBinding()).toThrow('agent_loop_service_unavailable');
    expect(() => registry.resolveRoleBinding('provider', 'codex-a')).toThrow(
      'agent_loop_service_unavailable'
    );
  });

  test('persists root and transport service settings without replacing unrelated config', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'agent-loop-config-'));
    tempDirs.push(dir);
    await writeFile(
      path.join(dir, 'app.json'),
      JSON.stringify({
        promptsDir: 'config/prompts',
        artifactsDir: './artifacts',
        runtimeDir: './runtime',
        marker: 'keep-me',
      }),
      'utf8'
    );
    const config = new Config(dir);
    await config.saveAgentLoops({
      root: 'grok',
      services: { codex: 'codex-a', grok: 'grok-a', dsh: null },
    });
    const saved = JSON.parse(await readFile(path.join(dir, 'app.local.json'), 'utf8'));
    expect(saved.marker).toBe('keep-me');
    expect(saved.agentLoops).toEqual({
      root: 'grok',
      services: { codex: 'codex-a', grok: 'grok-a', claude: null, dsh: null },
    });
    expect((await config.loadApp()).agentLoops.root).toBe('grok');
  });

  test('reads Agent Loop settings through the same base/local merge as app config', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'agent-loop-merge-'));
    tempDirs.push(dir);
    await writeFile(
      path.join(dir, 'app.json'),
      JSON.stringify({
        promptsDir: 'config/prompts',
        artifactsDir: './artifacts',
        runtimeDir: './runtime',
        agentLoops: { root: 'grok', services: { codex: 'codex-a', grok: 'grok-a' } },
      }),
      'utf8'
    );
    await writeFile(path.join(dir, 'app.local.json'), JSON.stringify({ maxSteps: 9 }), 'utf8');
    const config = new Config(dir);
    expect((await config.getAgentLoops()).agentLoops).toEqual({
      root: 'grok',
      services: { codex: 'codex-a', grok: 'grok-a', claude: null, dsh: null },
    });
  });
});
