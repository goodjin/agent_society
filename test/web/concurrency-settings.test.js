import { describe, expect, test } from 'vitest';
import { readFile } from 'node:fs/promises';

describe('Sub-agent concurrency settings contract', () => {
  test('frontend talks to the real concurrency config API', async () => {
    const api = await readFile('web/modern/src/services/api.ts', 'utf8');
    expect(api).toContain("'/config/concurrency'");
    expect(api).toContain('maxActiveChildrenPerAgent');
  });

  test('settings page renders the concurrency editor in the Agent Loop tab', async () => {
    const page = await readFile('web/modern/src/pages/Settings.tsx', 'utf8');
    const component = await readFile(
      'web/modern/src/components/settings/ConcurrencySettings.tsx',
      'utf8'
    );
    expect(page).toContain('<ConcurrencySettings />');
    expect(component).toContain('concurrencyApi.get()');
    expect(component).toContain('concurrencyApi.save(value)');
    expect(component).toContain('每个上级最多同时工作的子智能体数');
  });

  test('backend exposes GET/POST /api/config/concurrency and hot-applies the value', async () => {
    const server = await readFile('src/platform/services/http/http_server.ts', 'utf8');
    expect(server).toContain("pathname === '/api/config/concurrency'");
    expect(server).toContain('runtime.config.concurrency = saved');
  });
});
