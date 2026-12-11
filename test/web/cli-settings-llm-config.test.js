import { describe, expect, test } from 'vitest';
import { readFile } from 'node:fs/promises';
import { toLlmServiceInput } from '../../web/modern/src/components/settings/llmConfigPersistence.ts';

describe('CLI settings contract', () => {
  test('serializes CLI transport fields without API credentials', () => {
    const payload = toLlmServiceInput({
      id: 'codex-local',
      name: 'Codex Local',
      type: 'custom',
      transport: 'codex-app-server',
      apiKey: 'must-not-cross-cli-request-boundary',
      baseURL: '',
      model: 'gpt-5.6',
      maxTokens: 128000,
      temperature: 0.7,
      enabled: true,
      capabilityTags: ['工具调用'],
      executable: '/usr/local/bin/codex',
      args: ['app-server', '--listen', 'stdio://'],
      profile: 'work',
      sandbox: 'workspace-write',
      approvalPolicy: 'never',
      reasoningEffort: 'high',
      fallbackServiceId: 'api-fallback',
    });

    expect(payload).toMatchObject({
      transport: 'codex-app-server',
      executable: '/usr/local/bin/codex',
      args: ['app-server', '--listen', 'stdio://'],
      profile: 'work',
      sandbox: 'workspace-write',
      approvalPolicy: 'never',
      reasoningEffort: 'high',
      fallbackServiceId: 'api-fallback',
    });
    expect(payload).not.toHaveProperty('apiKey');
  });

  test('renders transport selection and version, auth, process, and session health fields', async () => {
    const source = await readFile('web/modern/src/components/settings/LLMConfigForm.tsx', 'utf8');
    expect(source).toContain('Codex CLI app-server');
    expect(source).toContain('Grok CLI ACP');
    expect(source).toContain('Claude Code ACP');
    expect(source).toContain('CLI executable');
    expect(source).toContain('版本：');
    expect(source).toContain('认证：');
    expect(source).toContain('进程：');
    expect(source).toContain('formatCliProcessStatus');
    expect(source).toContain('CliProcessControls');
    expect(source).toContain('Sessions：');
    expect(source).toContain('activeTurns');
  });

  test('CLI process controls show 未启动 and allow start/stop', async () => {
    const controls = await readFile(
      'web/modern/src/components/settings/CliProcessControls.tsx',
      'utf8'
    );
    expect(controls).toContain("'not-started': '未启动'");
    expect(controls).toContain('启动');
    expect(controls).toContain('关闭');
    expect(controls).toContain('运行中');
  });

  test('the LLM form no longer edits the capability remark owned by the Agent list', async () => {
    const source = await readFile(
      'web/modern/src/components/settings/LLMConfigForm.tsx',
      'utf8'
    );
    const payload = toLlmServiceInput({
      id: 'dsh-model',
      name: 'glm-4.6',
      type: 'custom',
      transport: 'dsh-acp',
      apiKey: '',
      baseURL: '',
      model: '["zai-coding-cn","glm-4.6"]',
      maxTokens: 4096,
      temperature: 0.7,
      enabled: true,
      capabilityTags: ['代码'],
      executable: 'dsh',
      args: [],
      profile: '',
      sandbox: 'workspace-write',
      approvalPolicy: 'never',
      reasoningEffort: '',
      fallbackServiceId: '',
    });

    expect(source).not.toContain('备注（特点、能力）');
    // 能力说明由「Agent 列表」保存，模型配置保存时不能把它覆盖掉。
    expect(payload).not.toHaveProperty('description');
    expect(source).toContain('ExternalModelImportPanel');
  });
});
