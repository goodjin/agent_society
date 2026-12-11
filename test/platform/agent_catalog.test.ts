// @ts-nocheck
import { describe, expect, it } from 'vitest';
import {
  buildAgentCatalog,
  loopIdForTransport,
  normalizeAgentSettings,
  renderAgentCatalogForPrompt,
} from '../../src/platform/services/llm/agent_catalog.ts';

const SERVICES = [
  {
    id: 'codex-gpt-5-6-sol',
    name: 'Codex',
    transport: 'codex-app-server',
    weight: 100,
    description: '长任务编码。',
    capabilityTags: ['编码'],
  },
  {
    id: 'dsh-deepseek-v4-pro',
    name: 'DSH deepseek-v4-pro',
    transport: 'dsh-acp',
    weight: 100,
    model: '["deepseek-official","deepseek-v4-pro"]',
    description: '更强的编程智能体与复杂推理。',
    capabilityTags: ['推理'],
  },
  {
    id: 'dsh-glm-5-3',
    name: 'DSH GLM-5.3',
    transport: 'dsh-acp',
    weight: 100,
    model: '["zai-coding-cn","GLM-5.3"]',
    description: '',
  },
  {
    id: 'dsh-mini',
    name: 'DSH Mini',
    transport: 'dsh-acp',
    weight: 0,
    model: '["minimax-cn","MiniMax-M3.1-Flash-Preview"]',
    description: '便宜好用。',
  },
  {
    id: 'api-deepseek',
    name: 'API DeepSeek',
    transport: 'openai-compatible',
    weight: 100,
    model: 'deepseek-chat',
    description: '通用对话。',
  },
];

describe('Agent catalog', () => {
  it('treats every model service as one Agent and splits DSH per model', () => {
    const agents = buildAgentCatalog(SERVICES);
    expect(agents.map((agent) => agent.agentId)).toEqual([
      'codex-gpt-5-6-sol',
      'dsh-deepseek-v4-pro',
      'dsh-glm-5-3',
      'dsh-mini',
      'api-deepseek',
    ]);
    // DSH 的每个模型各自是一个 Agent，并带上它所属的提供方。
    expect(agents.find((agent) => agent.agentId === 'dsh-glm-5-3')).toMatchObject({
      loopId: 'dsh',
      transport: 'dsh-acp',
      cli: true,
      provider: 'zai-coding-cn',
      backendKey: 'dsh-acp',
    });
    // API 服务不是本地进程。
    expect(agents.find((agent) => agent.agentId === 'api-deepseek')).toMatchObject({
      loopId: 'provider',
      cli: false,
      provider: null,
    });
    // 同一提供方共用一个进程。
    expect(agents.filter((agent) => agent.loopId === 'dsh').every(
      (agent) => agent.backendKey === 'dsh-acp'
    )).toBe(true);
  });

  it('reads the enabled flag from the service weight', () => {
    const agents = buildAgentCatalog(SERVICES);
    expect(agents.find((agent) => agent.agentId === 'dsh-mini').enabled).toBe(false);
    expect(buildAgentCatalog(SERVICES, { includeDisabled: false }).map((a) => a.agentId)).toEqual([
      'codex-gpt-5-6-sol',
      'dsh-deepseek-v4-pro',
      'dsh-glm-5-3',
      'api-deepseek',
    ]);
  });

  it('shows the model only the enabled Agents with their capabilities', () => {
    const catalog = renderAgentCatalogForPrompt(buildAgentCatalog(SERVICES));
    // 禁用的 Agent 不会出现在给模型的清单里。
    expect(catalog).toContain('dsh-deepseek-v4-pro');
    expect(catalog).toContain('更强的编程智能体与复杂推理。');
    expect(catalog).toContain('zai-coding-cn 提供');
    expect(catalog).not.toContain('dsh-mini');
    // 没写能力说明时明确提示模型谨慎选择。
    expect(catalog).toContain('dsh-glm-5-3');
    expect(catalog).toMatch(/能力：未填写/);
  });

  it('falls back to a default when nothing is enabled', () => {
    const catalog = renderAgentCatalogForPrompt(
      buildAgentCatalog([{ id: 'off', name: 'off', transport: 'dsh-acp', weight: 0 }])
    );
    expect(catalog).toContain('没有启用任何 Agent');
  });

  it('normalizes the root Agent setting and tolerates junk', () => {
    expect(normalizeAgentSettings({ root: ' dsh-pro ' })).toEqual({ root: 'dsh-pro' });
    expect(normalizeAgentSettings({ root: 12 })).toEqual({ root: null });
    expect(normalizeAgentSettings(null)).toEqual({ root: null });
  });

  it('maps transports to their loop', () => {
    expect(loopIdForTransport('dsh-acp')).toBe('dsh');
    expect(loopIdForTransport('claude-acp')).toBe('claude');
    expect(loopIdForTransport('unknown-transport')).toBe('provider');
    expect(loopIdForTransport(undefined)).toBe('provider');
  });
});
