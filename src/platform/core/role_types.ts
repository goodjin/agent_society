// @ts-nocheck

export const ROLE_TYPES = [
  'coordinator',
  'worker',
  'researcher',
  'developer',
  'multimodal_worker',
  'reviewer',
  'assistant',
];

export const DEFAULT_ROLE_TYPE = 'worker';

/**
 * 所有非 root 智能体始终可用的基础工具，不受角色 toolGroups 限制。
 * 子智能体必须能向上级汇报进度和交付结果，否则层级分派无法闭环。
 */
export const BASE_AGENT_TOOLS = ['send_message'];

export const ROLE_TYPE_DEFAULT_TOOL_GROUPS = {
  coordinator: ['org_management', 'artifact', 'context'],
  worker: ['artifact', 'workspace', 'context'],
  researcher: ['artifact', 'workspace', 'network', 'context'],
  developer: ['artifact', 'workspace', 'command', 'context'],
  multimodal_worker: ['artifact', 'workspace', 'multimodal', 'context'],
  reviewer: ['artifact', 'workspace', 'context'],
  assistant: ['artifact', 'context'],
};

export function normalizeRoleType(roleType) {
  return ROLE_TYPES.includes(roleType) ? roleType : DEFAULT_ROLE_TYPE;
}

export function getDefaultToolGroupsForRoleType(roleType) {
  return [...ROLE_TYPE_DEFAULT_TOOL_GROUPS[normalizeRoleType(roleType)]];
}

export function resolveToolGroupsForRole(role) {
  if (Array.isArray(role?.toolGroups) && role.toolGroups.length > 0) {
    return [...role.toolGroups];
  }

  return getDefaultToolGroupsForRoleType(role?.roleType);
}

export function formatRoleTypeDescriptions() {
  return [
    'coordinator：任务拆解、分派、验收整合；默认工具组 org_management、artifact、context。',
    'worker：普通执行；默认工具组 artifact、workspace、context，不能继续创建智能体。',
    'researcher：资料查询和分析；默认工具组 artifact、workspace、network、context。',
    'developer：代码和工程任务；默认工具组 artifact、workspace、command、context。',
    'multimodal_worker：图像、视频、语音任务；默认工具组 artifact、workspace、multimodal、context。',
    'reviewer：审查和验收；默认工具组 artifact、workspace、context。',
    'assistant：轻量通用协助；默认工具组 artifact、context。',
  ].join('\n');
}
