import { describe, expect, test } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Config } from '../../src/platform/utils/config/config.ts';

const execFileAsync = promisify(execFile);

describe('PRD FR-010 配置系统验收', () => {
  test('AC-010-01 loads app.json first and overlays app.local.json at startup', async () => {
    const configDir = await mkdtemp(path.join(os.tmpdir(), 'prd-config-'));
    try {
      await writeFile(
        path.join(configDir, 'app.json'),
        JSON.stringify({
          promptsDir: 'config/prompts',
          artifactsDir: 'artifacts',
          runtimeDir: 'runtime',
          maxSteps: 100,
          llm: {
            baseURL: 'https://default.example.com',
            model: 'default-model',
            maxTokens: 1000,
          },
        }),
        'utf8'
      );
      await writeFile(
        path.join(configDir, 'app.local.json'),
        JSON.stringify({
          maxSteps: 250,
          llm: {
            model: 'local-model',
          },
        }),
        'utf8'
      );

      const loaded = await new Config(configDir).loadApp();

      expect(loaded.maxSteps).toBe(250);
      expect(loaded.llm.baseURL).toBe('https://default.example.com');
      expect(loaded.llm.model).toBe('local-model');
      expect(loaded.promptsDir).toBe(path.resolve(process.cwd(), 'config/prompts'));
    } finally {
      await rm(configDir, { recursive: true, force: true });
    }
  });

  test('AC-010-01 keeps local app config out of git by default', async () => {
    const gitignore = await readFile(path.resolve(process.cwd(), '.gitignore'), 'utf8');

    expect(gitignore).toContain('config/app.local.json');
    expect(gitignore).toContain('config/llmservices.local.json');

    await expect(
      execFileAsync('git', ['check-ignore', 'config/app.local.json'])
    ).resolves.toBeTruthy();
    await expect(
      execFileAsync('git', ['check-ignore', 'config/llmservices.local.json'])
    ).resolves.toBeTruthy();

    const tracked = await execFileAsync('git', [
      'ls-files',
      'config/app.local.json',
      'config/llmservices.local.json',
    ]);
    expect(tracked.stdout.trim()).toBe('');
  });
});
