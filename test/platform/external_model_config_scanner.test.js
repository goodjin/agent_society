import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ExternalModelConfigScanner } from '../../src/platform/services/llm/external_model_config_scanner.ts';

describe('ExternalModelConfigScanner', () => {
  let rootDir;
  let codexDir;
  let claudeDir;
  let opencodeDir;

  beforeEach(async () => {
    rootDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-external-models-'));
    codexDir = path.join(rootDir, '.codex');
    claudeDir = path.join(rootDir, '.claude');
    opencodeDir = path.join(rootDir, '.config', 'opencode');
    await mkdir(codexDir, { recursive: true });
    await mkdir(claudeDir, { recursive: true });
    await mkdir(opencodeDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true });
  });

  function createScanner() {
    return new ExternalModelConfigScanner({
      paths: { codexDir, claudeDir, opencodeDir },
      cliProbe: async () => null,
    });
  }

  it('parses OpenCode provider models and marks existing services', async () => {
    await writeFile(
      path.join(opencodeDir, 'opencode.json'),
      JSON.stringify({
        model: 'minimax-cn/MiniMax-M3',
        provider: {
          'minimax-cn': {
            options: { baseURL: 'https://api.minimaxi.com/v1' },
            models: {
              'MiniMax-M3': {
                name: 'MiniMax M3',
                tool_call: true,
                concurrency: 5,
                limit: { output: 131072 },
                modalities: { input: ['text', 'image', 'video'], output: ['text'] },
              },
            },
          },
        },
      }),
      'utf8'
    );

    const scanner = createScanner();
    const result = await scanner.scanPublic([{ id: 'opencode-minimax-cn-minimax-m3' }]);
    const candidate = result.candidates.find((item) => item.source === 'opencode');

    expect(candidate).toBeDefined();
    expect(candidate.id).toBe('opencode-minimax-cn-minimax-m3');
    expect(candidate.baseURL).toBe('https://api.minimaxi.com/v1');
    expect(candidate.capabilities.input).toContain('vision');
    expect(candidate.capabilities.input).toContain('video');
    expect(candidate.capabilities.output).toContain('tool_calling');
    expect(candidate.maxConcurrentRequests).toBe(5);
    expect(candidate.existingServiceId).toBe(candidate.id);
  });

  it('parses Claude settings without exposing the raw token in public scan', async () => {
    await writeFile(
      path.join(claudeDir, 'settings_minimaxi.json'),
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: 'https://claude-proxy.example/v1',
          ANTHROPIC_AUTH_TOKEN: 'secret-token-123456',
          ANTHROPIC_MODEL: 'claude-opus-4-1',
        },
      }),
      'utf8'
    );

    const scanner = createScanner();
    const result = await scanner.scanPublic();
    const candidate = result.candidates.find((item) => item.source === 'claude-code');

    expect(candidate).toBeDefined();
    expect(candidate.model).toBe('claude-opus-4-1');
    expect(candidate.hasApiKey).toBe(true);
    expect(candidate.apiKeyPreview).toBe('****3456');
    expect(JSON.stringify(candidate)).not.toContain('secret-token-123456');
  });

  it('returns a Codex placeholder candidate when only account model is configured', async () => {
    await writeFile(path.join(codexDir, 'config.toml'), 'model = "gpt-5.5"\n', 'utf8');

    const scanner = createScanner();
    const result = await scanner.scanPublic();
    const candidate = result.candidates.find((item) => item.source === 'codex');

    expect(candidate).toBeDefined();
    expect(candidate.model).toBe('gpt-5.5');
    expect(candidate.hasApiKey).toBe(false);
    expect(candidate.importable).toBe(false);
    expect(candidate.warnings.join(' ')).toContain('导入后可能需要补充');
  });

  it('converts an internal candidate into an Agent Society LLM service', async () => {
    await writeFile(
      path.join(opencodeDir, 'opencode.json'),
      JSON.stringify({
        provider: {
          local: {
            options: { baseURL: 'http://127.0.0.1:1234/v1', apiKey: 'local-key' },
            models: { 'coding-model': { name: 'Coding Model', tool_call: true } },
          },
        },
      }),
      'utf8'
    );

    const scanner = createScanner();
    const result = await scanner.scan();
    const candidate = result.candidates.find((item) => item.id === 'opencode-local-coding-model');
    const service = scanner.toService(candidate);

    expect(service.id).toBe('opencode-local-coding-model');
    expect(service.baseURL).toBe('http://127.0.0.1:1234/v1');
    expect(service.apiKey).toBe('local-key');
    expect(service.capabilities.output).toContain('tool_calling');
  });

  it('builds a copyable config with the full internal API key', async () => {
    await writeFile(
      path.join(opencodeDir, 'opencode.json'),
      JSON.stringify({
        provider: {
          minimax: {
            options: { baseURL: 'https://api.minimaxi.com/v1', apiKey: 'full-secret-key' },
            models: { 'MiniMax-M3': { name: 'MiniMax M3' } },
          },
        },
      }),
      'utf8'
    );

    const scanner = createScanner();
    const publicResult = await scanner.scanPublic();
    const internalResult = await scanner.scan();
    const publicCandidate = publicResult.candidates.find(
      (item) => item.id === 'opencode-minimax-minimax-m3'
    );
    const internalCandidate = internalResult.candidates.find(
      (item) => item.id === 'opencode-minimax-minimax-m3'
    );
    const config = scanner.toConfig([internalCandidate]);

    expect(JSON.stringify(publicCandidate)).not.toContain('full-secret-key');
    expect(config.version).toBe('1.0');
    expect(config.services[0].apiKey).toBe('full-secret-key');
  });
});
