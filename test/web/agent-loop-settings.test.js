import { describe, expect, test } from 'vitest';
import { readFile } from 'node:fs/promises';
import {
  AGENT_SUMMARY_MAX_LENGTH,
  agentCapabilityFullText,
  agentCapabilitySummary,
  agentStatusLabel,
  agentTechnicalDetails,
  describeAgentLabel,
  groupAgentsByBackend,
  roleAgentId,
  summarizeAgentCapability,
} from '../../web/modern/src/components/settings/agentListView.ts';

const agent = (patch) => ({
  agentId: patch.agentId,
  name: patch.name ?? patch.agentId,
  loopId: patch.transport === 'dsh-acp' ? 'dsh' : 'codex',
  transport: patch.transport,
  serviceId: patch.agentId,
  model: patch.model ?? null,
  provider: patch.provider ?? null,
  description: patch.description ?? '',
  capabilityTags: patch.capabilityTags ?? [],
  enabled: patch.enabled ?? true,
  cli: patch.transport !== 'openai-compatible',
  backendKey: patch.backendKey ?? patch.transport,
  isRoot: patch.isRoot ?? false,
  runtimeHealth: null,
});

describe('Agent settings contract', () => {
  test('the settings API talks to the real Agent list endpoints', async () => {
    const api = await readFile('web/modern/src/services/api.ts', 'utf8');
    expect(api).toContain("'/config/agents'");
    expect(api).toContain("'/config/agents/root'");
    expect(api).toContain('export interface AgentRow');
    expect(api).toContain('export interface AgentsPayload');
    expect(api).toContain('export const configAgentsApi');
    // 角色的绑定接口支持 agentId。
    expect(api).toContain('agentId?: string | null');
    expect(api).toContain('/agent-loop`');
    // DSH 模型刷新与外部模型扫描导入沿用原有接口。
    expect(api).toContain('/config/dsh-models');
    expect(api).toContain('/config/external-models/scan');
    expect(api).toContain('/config/external-models/import');
  });

  test('renders one compact row per Agent, collapsed by default', async () => {
    const settings = await readFile(
      'web/modern/src/components/settings/AgentSettings.tsx',
      'utf8'
    );
    // 列表按 Agent 渲染，按提供方分组。
    expect(settings).toContain('groupAgentsByBackend');
    expect(settings).toContain('data-testid="agent-row"');
    expect(settings).toContain('Agent 列表');
    // 默认全部收起：展开集合初始为空，行上标出 data-expanded。
    expect(settings).toContain('useState<Set<string>>');
    expect(settings).toContain('() => new Set()');
    expect(settings).toContain("data-expanded={expanded ? 'true' : 'false'}");
    expect(settings).toContain('const expanded = expandedAgentIds.has(agent.agentId)');
    // 单行上就有展开箭头、能力摘要、启用开关与 Root。
    expect(settings).toContain('data-testid="agent-summary"');
    expect(settings).toContain('启用 ${agent.name}');
    expect(settings).toContain('设为 Root');
    // 展开区才出现能力输入框（DOM 里默认不渲染）。
    expect(settings).toContain('data-testid="agent-detail"');
    expect(settings).toContain('{expanded && (');
    expect(settings).toContain('的能力说明');
    // 被禁用的 Agent 降低不透明度，且不能设为 Root。
    expect(settings).toContain('bg-gray-50 opacity-60');
    expect(settings).toContain(
      'disabled={!agent.enabled || rootBusyAgentId === agent.agentId}'
    );
    // Root 正在使用的 Agent 不能直接禁用。
    expect(settings).toContain('请先把 Root 换到其他 Agent');
    // 逐项保存：启用/能力说明走 PUT，Root 走独立接口。
    expect(settings).toContain('configAgentsApi.update');
    expect(settings).toContain('configAgentsApi.saveRoot');
    // 顶部提供刷新 DSH 模型与扫描导入入口。
    expect(settings).toContain('configApi.getDshModels({ refresh: true })');
    expect(settings).toContain('ExternalModelImportPanel');
  });

  test('the row itself expands on click and is keyboard reachable', async () => {
    const settings = await readFile(
      'web/modern/src/components/settings/AgentSettings.tsx',
      'utf8'
    );
    // 点行展开/收起，内部控件不触发冒泡。
    expect(settings).toContain('onClick={() => toggleExpanded(agent.agentId)}');
    expect(settings).toContain('event.stopPropagation()');
    // 行可聚焦，回车/空格展开。
    expect(settings).toContain('tabIndex={0}');
    expect(settings).toContain('event.key === \'Enter\' || event.key === \' \'');
    expect(settings).toContain('aria-expanded={expanded}');
    // 状态只有启用/禁用两种，摘要与全文都有。
    expect(settings).toContain('summarizeAgentCapability');
    expect(settings).toContain('agentCapabilityFullText');
    expect(settings).toContain('agentStatusLabel');
    // 展开区里还有进程启停与技术信息。
    expect(settings).toContain('CliProcessControls');
    expect(settings).toContain('agentTechnicalDetails');
  });

  test('summarizes capability on one line and keeps the full text', () => {
    const longDescription =
      '更强的编程智能体与复杂推理，适合需要高质量结果的关键任务，但成本也更高，适合重要交付与大规模重构。';
    const long = agent({
      agentId: 'dsh-pro',
      transport: 'dsh-acp',
      description: longDescription,
    });

    // 超长说明压成一行并省略。
    const summary = summarizeAgentCapability(long);
    expect(longDescription.length).toBeGreaterThan(AGENT_SUMMARY_MAX_LENGTH);
    expect(summary).toBe(
      `${longDescription.slice(0, AGENT_SUMMARY_MAX_LENGTH)}…`
    );
    expect(summary.length).toBeLessThanOrEqual(AGENT_SUMMARY_MAX_LENGTH + 1);
    // 没超长就不加省略号。
    expect(summarizeAgentCapability(long, 200)).toBe(longDescription);
    // 悬停看到的仍是全文。
    expect(agentCapabilityFullText(long)).toBe(longDescription);
    // 没写说明时用能力标签兜底，再没有就给出明确提示。
    expect(
      summarizeAgentCapability(
        agent({ agentId: 'x', transport: 'dsh-acp', capabilityTags: ['编码'] })
      )
    ).toBe('编码');
    expect(
      summarizeAgentCapability(agent({ agentId: 'y', transport: 'dsh-acp' }))
    ).toBe('未填写能力说明');
    expect(summarizeAgentCapability(null)).toBe('');

    // 状态只有启用与禁用。
    expect(agentStatusLabel(agent({ agentId: 'on', enabled: true }))).toBe('已启用');
    expect(agentStatusLabel(agent({ agentId: 'off', enabled: false }))).toBe('已禁用');

    // 技术信息包含模型与服务 id，排查时用得上。
    const details = agentTechnicalDetails(
      agent({
        agentId: 'dsh-glm',
        transport: 'dsh-acp',
        model: '["zai-coding-cn","GLM-5.3"]',
      })
    );
    expect(details.map(item => item.label)).toContain('模型');
    expect(details.find(item => item.label === '模型').value).toBe(
      '["zai-coding-cn","GLM-5.3"]'
    );
    expect(details.find(item => item.label === '服务 ID').value).toBe('dsh-glm');
  });

  test('keeps DSH models as distinct Agents and refreshes the catalog', () => {
    const dshA = agent({
      agentId: 'dsh-zai',
      name: 'glm-4.6',
      transport: 'dsh-acp',
      model: '["zai-coding-cn","glm-4.6"]',
      provider: 'zai-coding-cn',
    });
    const dshB = agent({
      agentId: 'dsh-deepseek',
      name: 'deepseek-v4',
      transport: 'dsh-acp',
      model: '["deepseek-official","deepseek-v4"]',
      provider: 'deepseek-official',
    });
    const codex = agent({
      agentId: 'codex-local',
      name: 'Codex',
      transport: 'codex-app-server',
      model: 'gpt-5.6',
    });

    const groups = groupAgentsByBackend([dshA, dshB, codex]);
    const dshGroup = groups.find(group => group.key === 'dsh-acp');

    // DSH 的每个模型各自成一项，落在同一个提供方分组里。
    expect(groups.map(group => group.key)).toEqual([
      'codex-app-server',
      'dsh-acp',
    ]);
    expect(dshGroup.agents.map(item => item.agentId)).toEqual([
      'dsh-zai',
      'dsh-deepseek',
    ]);
    expect(dshGroup.label).toContain('每个模型一个 Agent');
    // 一眼能看出是哪个提供方的模型。
    expect(describeAgentLabel(dshA)).toBe('glm-4.6 · zai-coding-cn');
    expect(describeAgentLabel(dshB)).toBe('deepseek-v4 · deepseek-official');
    expect(describeAgentLabel(codex)).toBe('Codex · gpt-5.6');
  });

  test('summarizes capabilities and resolves the Agent a role is bound to', () => {
    const bound = agent({
      agentId: 'dsh-zai',
      transport: 'dsh-acp',
      description: '  长上下文，适合复杂重构  ',
      capabilityTags: ['代码', '工具调用'],
    });

    expect(agentCapabilitySummary(bound)).toEqual([
      '长上下文，适合复杂重构',
      '代码、工具调用',
    ]);
    expect(agentCapabilitySummary(null)).toEqual([]);

    const role = {
      id: 'r1',
      name: '架构师',
      rolePrompt: '负责设计',
      createdBy: null,
      createdAt: null,
      agentCount: 2,
      agentLoopId: 'dsh',
      llmServiceId: 'dsh-zai',
      toolGroups: null,
    };
    expect(roleAgentId(role)).toBe('dsh-zai');
    expect(roleAgentId({ ...role, agentId: 'other' })).toBe('other');
  });

  test('roles pick a single Agent and only send agentId when saving', async () => {
    const roleManager = await readFile(
      'web/modern/src/components/settings/RoleManager.tsx',
      'utf8'
    );
    expect(roleManager).toContain('configAgentsApi.get');
    // 只有一个下拉，选项来自 Agent 列表且只列已启用的。
    expect(roleManager).toContain('agents.filter(agent => agent.enabled)');
    expect(roleManager).toContain('默认 Agent');
    expect(roleManager).not.toContain('agentLoopId:');
    expect(roleManager).not.toContain('llmServiceId:');
    // 保存时只发 agentId。
    expect(roleManager).toContain('const binding = { agentId: draft.agentId }');
    expect(roleManager).toContain('rolesApi.updateAgentLoop');
    expect(roleManager).toContain('既有智能体继续使用创建时快照');
    // 角色绑定优先读 GET /api/roles 返回的 agentId 字段。
    expect(roleManager).toContain('roleAgentId');
    // 角色卡片展示绑定的 Agent 与能力摘要。
    expect(roleManager).toContain('Agent：');
    expect(roleManager).toContain('capabilitySummary');
  });

  test('the LLM form keeps connectivity fields but drops the capability remark', async () => {
    const llmForm = await readFile(
      'web/modern/src/components/settings/LLMConfigForm.tsx',
      'utf8'
    );
    const persistence = await readFile(
      'web/modern/src/components/settings/llmConfigPersistence.ts',
      'utf8'
    );
    expect(llmForm).not.toContain('备注（特点、能力）');
    expect(llmForm).not.toContain('provider.description');
    // 能力说明只在 Agent 列表里保存，模型配置不再回写。
    expect(persistence).not.toContain('description:');
    // 其余功能保留。
    expect(llmForm).toContain('Base URL');
    expect(llmForm).toContain('API Key');
    expect(llmForm).toContain('CLI executable');
    expect(llmForm).toContain('ExternalModelImportPanel');
  });

  test('agent bindings stay read-only snapshots without a mutation API', async () => {
    const detail = await readFile(
      'web/modern/src/components/agents/AgentDetailModal.tsx',
      'utf8'
    );
    const api = await readFile('web/modern/src/services/api.ts', 'utf8');
    expect(detail).toContain('Agent Loop（创建快照）');
    expect(detail).toContain('执行 Service（只读）');
    expect(api).not.toContain(
      '/agent/${encodeURIComponent(agentId)}/agent-loop'
    );
  });
});
