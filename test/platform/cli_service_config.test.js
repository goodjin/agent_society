import { afterEach, describe, expect, test } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LlmServiceRegistry } from '../../src/platform/services/llm/llm_service_registry.ts';
import { ExternalModelConfigScanner } from '../../src/platform/services/llm/external_model_config_scanner.ts';
import { ModelSelector } from '../../src/platform/services/llm/model_selector.ts';
import { Config } from '../../src/platform/utils/config/config.ts';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))
  );
});

async function temporaryDirectory(prefix) {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  temporaryDirectories.push(dir);
  return dir;
}

function baseFields(id, name) {
  return {
    id,
    name,
    capabilityTags: ['工具调用'],
    capabilities: { input: ['text'], output: ['text'] },
    description: `${name} service`,
    weight: 100,
  };
}

describe('CLI service configuration', () => {
  test('loads legacy API services unchanged and CLI services without baseURL or apiKey', async () => {
    const configDir = await temporaryDirectory('agent-society-cli-registry-');
    await writeFile(
      path.join(configDir, 'llmservices_template.json'),
      JSON.stringify({
        services: [
          {
            ...baseFields('legacy-api', 'Legacy API'),
            baseURL: 'https://api.example.test/v1',
            model: 'legacy-model',
            apiKey: 'test-key',
          },
          {
            ...baseFields('codex-local', 'Codex Local'),
            transport: 'codex-app-server',
            executable: '/opt/bin/codex',
            args: ['app-server', '--listen', 'stdio://'],
            sandbox: 'workspace-write',
            approvalPolicy: 'never',
            fallbackServiceId: 'legacy-api',
          },
        ],
      }),
      'utf8'
    );

    const registry = new LlmServiceRegistry({ configDir });
    registry.userConfigDir = path.join(configDir, 'no-user-config');
    const result = await registry.load();

    expect(result.errors).toEqual([]);
    expect(registry.getServiceById('legacy-api')).toMatchObject({
      transport: 'openai-compatible',
      baseURL: 'https://api.example.test/v1',
      model: 'legacy-model',
    });
    expect(registry.getServiceById('codex-local')).toMatchObject({
      transport: 'codex-app-server',
      executable: '/opt/bin/codex',
      args: ['app-server', '--listen', 'stdio://'],
      fallbackServiceId: 'legacy-api',
    });
  });

  test('loads Settings API managed local services into the runtime registry', async () => {
    const configDir = await temporaryDirectory('agent-society-cli-local-registry-');
    await writeFile(
      path.join(configDir, 'llmservices_template.json'),
      JSON.stringify({
        services: [
          {
            ...baseFields('codex-local', 'Codex Local'),
            transport: 'codex-app-server',
            executable: 'codex',
            weight: 0,
          },
        ],
      }),
      'utf8'
    );
    await writeFile(
      path.join(configDir, 'llmservices.local.json'),
      JSON.stringify({
        services: [
          {
            ...baseFields('codex-imported', 'Imported Codex'),
            transport: 'codex-app-server',
            executable: '/opt/homebrew/bin/codex',
            args: ['app-server', '--listen', 'stdio://'],
            authenticated: true,
          },
        ],
      }),
      'utf8'
    );

    const registry = new LlmServiceRegistry({ configDir });
    registry.userConfigDir = path.join(configDir, 'no-user-config');
    await registry.load();

    expect(registry.getServiceById('codex-imported')).toMatchObject({
      transport: 'codex-app-server',
      executable: '/opt/homebrew/bin/codex',
      weight: 100,
      authenticated: true,
    });

    await expect(registry.reloadServices()).resolves.toMatchObject({ ok: true, reloaded: true });
    expect(registry.getServiceById('codex-imported')).toMatchObject({
      transport: 'codex-app-server',
      args: ['app-server', '--listen', 'stdio://'],
    });
  });

  test('validates and persists CLI fields without requiring or storing credentials', async () => {
    const configDir = await temporaryDirectory('agent-society-cli-config-');
    await writeFile(
      path.join(configDir, 'llmservices.json'),
      JSON.stringify({ services: [] }),
      'utf8'
    );
    const config = new Config(configDir);
    const service = {
      ...baseFields('grok-local', 'Grok Local'),
      transport: 'grok-acp',
      executable: 'grok',
      args: ['--no-auto-update', 'agent', 'stdio'],
      profile: 'default',
      apiKey: 'must-not-be-persisted',
    };

    expect(config.validateService(service)).toEqual({ valid: true, errors: {} });
    expect(config.validateService({ ...service, executable: './grok' }).errors).toHaveProperty(
      'executable'
    );
    const saved = await config.addService(service);
    const raw = JSON.parse(await readFile(path.join(configDir, 'llmservices.local.json'), 'utf8'));

    expect(saved).toMatchObject({ transport: 'grok-acp', executable: 'grok', apiKey: '****' });
    expect(raw.services[0]).toMatchObject({
      transport: 'grok-acp',
      executable: 'grok',
      args: ['--no-auto-update', 'agent', 'stdio'],
      apiKey: '',
      baseURL: '',
    });
    expect(JSON.stringify(raw)).not.toContain('must-not-be-persisted');
  });

  test('accepts a DSH model service exactly like the other CLI transports', async () => {
    const configDir = await temporaryDirectory('agent-society-dsh-config-');
    await writeFile(path.join(configDir, 'llmservices.json'), JSON.stringify({ services: [] }), 'utf8');
    const config = new Config(configDir);
    const service = {
      ...baseFields('dsh-deepseek-v4-pro', 'DSH deepseek-v4-pro'),
      transport: 'dsh-acp',
      executable: '/opt/dsh',
      args: ['--profile', 'acp'],
      model: '["deepseek-official","deepseek-v4-pro"]',
      description: '更强的编程智能体与复杂推理。',
    };

    expect(config.validateService(service)).toEqual({ valid: true, errors: {} });
    const saved = await config.addService(service);
    expect(saved).toMatchObject({
      transport: 'dsh-acp',
      model: '["deepseek-official","deepseek-v4-pro"]',
      description: '更强的编程智能体与复杂推理。',
    });
  });

  test('scans CLI executable metadata and exposes no authentication material', async () => {
    const root = await temporaryDirectory('agent-society-cli-scan-');
    const codexDir = path.join(root, '.codex');
    const grokDir = path.join(root, '.grok');
    await mkdir(codexDir, { recursive: true });
    await mkdir(grokDir, { recursive: true });
    await writeFile(path.join(codexDir, 'config.toml'), 'model = "gpt-5.6"\n', 'utf8');
    await writeFile(path.join(codexDir, 'auth.json'), '{"token":"must-not-be-read"}', 'utf8');
    const scanner = new ExternalModelConfigScanner({
      paths: {
        codexDir,
        grokDir,
        claudeDir: path.join(root, '.claude'),
        opencodeDir: path.join(root, '.opencode'),
      },
      cliProbe: async (command) => ({
        executable: `/usr/local/bin/${command}`,
        version: `${command} 1.2.3`,
      }),
    });

    const result = await scanner.scanPublic();
    const codex = result.candidates.find((candidate) => candidate.transport === 'codex-app-server');
    const grok = result.candidates.find((candidate) => candidate.transport === 'grok-acp');
    const claude = result.candidates.find((candidate) => candidate.transport === 'claude-acp');

    expect(codex).toMatchObject({
      executable: '/usr/local/bin/codex',
      cliVersion: 'codex 1.2.3',
      authenticated: true,
      importable: true,
    });
    expect(grok).toMatchObject({
      executable: '/usr/local/bin/grok',
      cliVersion: 'grok 1.2.3',
      importable: true,
    });
    expect(claude).toMatchObject({
      source: 'claude-acp',
      executable: '/usr/local/bin/claude-agent-acp',
      cliVersion: 'claude-agent-acp claude-agent-acp 1.2.3',
      authenticated: false,
      importable: true,
    });
    expect(scanner.toService(claude)).toMatchObject({
      transport: 'claude-acp',
      executable: '/usr/local/bin/claude-agent-acp',
      apiKey: '',
      baseURL: '',
    });
    expect(JSON.stringify(result)).not.toContain('must-not-be-read');
    expect(scanner.toService(codex)).toMatchObject({
      transport: 'codex-app-server',
      executable: '/usr/local/bin/codex',
      apiKey: '',
      baseURL: '',
    });
  });

  test('keeps CLI services out of the API model selection path', async () => {
    const services = [
      { id: 'codex-local', transport: 'codex-app-server', weight: 1000 },
      { id: 'api-fallback', transport: 'openai-compatible', weight: 1 },
    ];
    const registry = {
      getServices: () => services,
      getServiceById: (id) => services.find((service) => service.id === id) || null,
    };
    const selector = new ModelSelector({
      serviceRegistry: registry,
      enableCache: false,
      enableCircuitBreaker: false,
      enableHealthCheck: false,
    });

    await expect(selector.selectService('agent-a')).resolves.toMatchObject({
      serviceId: 'api-fallback',
    });
  });

  test('management API exposes CLI health but never CLI credentials', async () => {
    let response;
    const target = {
      _configService: {
        getServices: async () => ({
          source: 'local',
          services: [
            {
              id: 'codex-local',
              transport: 'codex-app-server',
              apiKey: 'must-not-leak',
              executable: '/usr/local/bin/codex',
            },
          ],
        }),
        maskApiKey: () => {
          throw new Error('CLI keys must not be masked or returned');
        },
      },
      society: {
        runtime: {
          agentBackendFactory: {
            getHealthForService: async () => ({
              status: 'ready',
              transport: 'codex-app-server',
              serviceId: 'codex-local',
              pid: 42,
              cliVersion: 'codex 1.2.3',
              authenticated: true,
              activeSessions: 2,
              activeTurns: 1,
              restartCount: 0,
              lastError: 'provider failed with secret must-not-leak',
            }),
          },
        },
      },
      log: { error: () => {} },
      _sendJson: (_res, status, body) => {
        response = { status, body };
      },
      _publicCliRuntimeHealth: HTTPServer.prototype._publicCliRuntimeHealth,
    };

    await HTTPServer.prototype._handleGetLlmServicesConfig.call(target, {});

    expect(response.status).toBe(200);
    expect(response.body.services[0]).toMatchObject({
      apiKey: '',
      runtimeHealth: {
        status: 'ready',
        pid: 42,
        authenticated: true,
        activeSessions: 2,
        activeTurns: 1,
      },
    });
    expect(JSON.stringify(response)).not.toContain('must-not-leak');
  });

  test('management API can start and stop a CLI backend without leaking credentials', async () => {
    const backend = {
      health: async () => ({
        status: 'ready',
        transport: 'grok-acp',
        serviceId: 'grok-local',
        pid: 77,
        lastError: 'secret must-not-leak',
      }),
    };
    let response;
    const target = {
      _configService: {
        getServices: async () => ({
          source: 'local',
          services: [{ id: 'grok-local', transport: 'grok-acp', executable: 'grok' }],
        }),
      },
      society: {
        runtime: {
          agentBackendFactory: {
            startService: async () => backend,
            stopService: async () => {},
          },
        },
      },
      log: { error: () => {} },
      _sendJson: (_res, status, body) => {
        response = { status, body };
      },
      _publicCliRuntimeHealth: HTTPServer.prototype._publicCliRuntimeHealth,
      _getConfiguredLlmService: HTTPServer.prototype._getConfiguredLlmService,
    };

    await HTTPServer.prototype._handleStartLlmServiceBackend.call(target, 'grok-local', {});
    expect(response).toMatchObject({
      status: 200,
      body: {
        ok: true,
        serviceId: 'grok-local',
        runtimeHealth: { status: 'ready', pid: 77 },
      },
    });
    expect(JSON.stringify(response)).not.toContain('must-not-leak');

    await HTTPServer.prototype._handleStopLlmServiceBackend.call(target, 'grok-local', {});
    expect(response).toMatchObject({
      status: 200,
      body: {
        ok: true,
        serviceId: 'grok-local',
        runtimeHealth: { status: 'not-started', serviceId: 'grok-local' },
      },
    });
  });
});
