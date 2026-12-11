import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';

function createLoggerSink() {
  const entries = [];
  const logger = {
    debug: (message, meta) => entries.push({ level: 'debug', message, meta }),
    info: (message, meta) => entries.push({ level: 'info', message, meta }),
    warn: (message, meta) => entries.push({ level: 'warn', message, meta }),
    error: (message, meta) => entries.push({ level: 'error', message, meta }),
  };
  return { logger, entries };
}

function createConfigService() {
  const services = [];
  return {
    services,
    async getServices() {
      return { services, source: 'test' };
    },
    maskApiKey(apiKey) {
      if (!apiKey || apiKey.length <= 4) return '****';
      return `****${apiKey.slice(-4)}`;
    },
    validateService(service) {
      const errors = {};
      for (const field of ['id', 'name', 'baseURL', 'model']) {
        if (!service[field]) errors[field] = `${field} required`;
      }
      return { valid: Object.keys(errors).length === 0, errors };
    },
    async addService(service) {
      if (services.some((item) => item.id === service.id)) {
        throw new Error(`服务 ID "${service.id}" 已存在`);
      }
      services.push({ ...service });
      return { ...service, apiKey: this.maskApiKey(service.apiKey) };
    },
  };
}

function createScannerFactory(configService) {
  const makeCandidate = () => ({
    source: 'opencode',
    sourceLabel: 'OpenCode',
    configPath: '/tmp/opencode.json',
    id: 'opencode-local-coding-model',
    name: 'Coding Model',
    provider: 'local',
    baseURL: 'http://127.0.0.1:1234/v1',
    model: 'coding-model',
    hasApiKey: true,
    apiKeyPreview: '****3456',
    capabilityTags: ['OpenCode', '工具调用'],
    capabilities: { input: ['text'], output: ['text', 'tool_calling'] },
    maxTokens: 8192,
    maxConcurrentRequests: 2,
    warnings: [],
    importable: true,
    _apiKey: 'super-secret-token-123456',
  });

  return () => ({
    async scanPublic(existingServices = []) {
      const candidate = makeCandidate();
      if (existingServices.some((service) => service.id === candidate.id)) {
        candidate.existingServiceId = candidate.id;
      }
      delete candidate._apiKey;
      return { candidates: [candidate], errors: [] };
    },
    async scan(existingServices = []) {
      const candidate = makeCandidate();
      if (existingServices.some((service) => service.id === candidate.id)) {
        candidate.existingServiceId = candidate.id;
      }
      return { candidates: [candidate], errors: [] };
    },
    toService(candidate) {
      return {
        id: candidate.id,
        name: candidate.name,
        baseURL: candidate.baseURL,
        model: candidate.model,
        apiKey: candidate._apiKey,
        capabilityTags: candidate.capabilityTags,
        capabilities: candidate.capabilities,
      };
    },
  });
}

describe('external model config API', () => {
  let server;
  let baseURL;
  let configService;
  let loggerSink;

  beforeEach(async () => {
    configService = createConfigService();
    loggerSink = createLoggerSink();
    const port = 37000 + Math.floor(Math.random() * 1000);
    server = new HTTPServer({
      port,
      configService,
      logger: loggerSink.logger,
      externalModelConfigScannerFactory: createScannerFactory(configService),
    });
    const started = await server.start();
    expect(started.ok).toBe(true);
    baseURL = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await server?.stop();
  });

  test('scan returns masked candidates without leaking raw secrets', async () => {
    const response = await fetch(`${baseURL}/api/config/external-models/scan`);
    const body = await response.json();
    const serialized = JSON.stringify(body);

    expect(response.status).toBe(200);
    expect(body.candidates).toHaveLength(1);
    expect(body.candidates[0].apiKeyPreview).toBe('****3456');
    expect(serialized).not.toContain('super-secret-token-123456');
    expect(JSON.stringify(loggerSink.entries)).not.toContain('super-secret-token-123456');
  });

  test('import writes selected candidate once and skips duplicate imports', async () => {
    const importBody = {
      candidates: [{ source: 'opencode', id: 'opencode-local-coding-model' }],
    };

    const firstResponse = await fetch(`${baseURL}/api/config/external-models/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(importBody),
    });
    const firstBody = await firstResponse.json();

    expect(firstResponse.status).toBe(200);
    expect(firstBody.imported).toHaveLength(1);
    expect(firstBody.imported[0].apiKey).toBe('****3456');
    expect(JSON.stringify(firstBody)).not.toContain('super-secret-token-123456');
    expect(configService.services).toHaveLength(1);
    expect(configService.services[0].apiKey).toBe('super-secret-token-123456');

    const secondResponse = await fetch(`${baseURL}/api/config/external-models/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(importBody),
    });
    const secondBody = await secondResponse.json();

    expect(secondResponse.status).toBe(200);
    expect(secondBody.imported).toHaveLength(0);
    expect(secondBody.skipped).toEqual([
      {
        id: 'opencode-local-coding-model',
        source: 'opencode',
        reason: 'already_exists',
      },
    ]);
    expect(configService.services).toHaveLength(1);
  });
});
