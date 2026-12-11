// @ts-nocheck
/* eslint-disable no-undef, require-await */
import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createNoopModuleLogger } from '../utils/logger/logger.js';
import { normalizeRoleType } from './role_types.js';
import {
  AGENT_LOOP_IDS,
  acceptsServiceBinding,
  isAgentLoopId,
  normalizeAgentLoopId,
} from '../services/llm/agent_loops/agent_loop.js';
import type {
  Role,
  AgentMetadata,
  TerminationRecord,
  ContactEntry,
  ContactRegistry,
  TaskBrief,
  OrgStateValidationResult,
  OrgState,
  RoleCreationResult,
  AgentCreationResult,
  RoleDeletionResult,
  TerminationResult,
} from '../../types/agent.js';
import type { Logger } from '../../types/global.js';

/**
 * 验证角色数据结构
 */
function validateRole(role: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!role || typeof role !== 'object') {
    errors.push('角色必须是对象');
    return { valid: false, errors };
  }
  if (typeof (role as any).id !== 'string' || (role as any).id.length === 0) {
    errors.push('角色ID必须是非空字符串');
  }
  if (typeof (role as any).name !== 'string' || (role as any).name.length === 0) {
    errors.push('角色名称必须是非空字符串');
  }
  if (typeof (role as any).rolePrompt !== 'string') {
    errors.push('角色提示词必须是字符串');
  }
  if ((role as any).promptTemplateId !== undefined && (role as any).promptTemplateId !== null) {
    if (typeof (role as any).promptTemplateId !== 'string') {
      errors.push('角色提示词模板ID必须是字符串或null');
    }
  }
  if ((role as any).roleType !== undefined && typeof (role as any).roleType !== 'string') {
    errors.push('角色类型必须是字符串');
  }
  if ((role as any).agentLoopId !== undefined && !isAgentLoopId((role as any).agentLoopId)) {
    errors.push('角色agentLoopId无效');
  }
  // toolGroups 是可选的，如果存在则必须是字符串数组或 null
  const toolGroups = (role as any).toolGroups;
  if (toolGroups !== undefined && toolGroups !== null) {
    if (!Array.isArray(toolGroups)) {
      errors.push('角色工具组必须是数组或null');
    } else if (!toolGroups.every((g: unknown) => typeof g === 'string')) {
      errors.push('角色工具组数组元素必须是字符串');
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * 验证智能体数据结构
 */
function validateAgent(agent: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!agent || typeof agent !== 'object') {
    errors.push('智能体必须是对象');
    return { valid: false, errors };
  }
  if (typeof (agent as any).id !== 'string' || (agent as any).id.length === 0) {
    errors.push('智能体ID必须是非空字符串');
  }
  if (typeof (agent as any).roleId !== 'string' || (agent as any).roleId.length === 0) {
    errors.push('智能体roleId必须是非空字符串');
  }
  if (
    typeof (agent as any).parentAgentId !== 'string' ||
    (agent as any).parentAgentId.length === 0
  ) {
    errors.push('智能体parentAgentId必须是非空字符串');
  }
  // taskId 是可选字段，如果存在则必须是字符串或 null
  const taskId = (agent as any).taskId;
  if (taskId !== undefined && taskId !== null && typeof taskId !== 'string') {
    errors.push('智能体taskId必须是字符串或null');
  }
  if ((agent as any).agentLoopId !== undefined && !isAgentLoopId((agent as any).agentLoopId)) {
    errors.push('智能体agentLoopId无效');
  }
  if (
    (agent as any).agentLoopServiceId !== undefined &&
    (agent as any).agentLoopServiceId !== null &&
    typeof (agent as any).agentLoopServiceId !== 'string'
  ) {
    errors.push('智能体agentLoopServiceId必须是字符串或null');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * 验证终止记录数据结构
 */
function validateTermination(termination: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!termination || typeof termination !== 'object') {
    errors.push('终止记录必须是对象');
    return { valid: false, errors };
  }
  if (
    typeof (termination as any).agentId !== 'string' ||
    (termination as any).agentId.length === 0
  ) {
    errors.push('终止记录agentId必须是非空字符串');
  }
  if (
    typeof (termination as any).terminatedBy !== 'string' ||
    (termination as any).terminatedBy.length === 0
  ) {
    errors.push('终止记录terminatedBy必须是非空字符串');
  }
  if (
    typeof (termination as any).terminatedAt !== 'string' ||
    (termination as any).terminatedAt.length === 0
  ) {
    errors.push('终止记录terminatedAt必须是非空字符串');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * 验证联系人条目数据结构
 */
function validateContactEntry(contact: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!contact || typeof contact !== 'object') {
    errors.push('联系人条目必须是对象');
    return { valid: false, errors };
  }
  if (typeof (contact as any).id !== 'string' || (contact as any).id.length === 0) {
    errors.push('联系人ID必须是非空字符串');
  }
  if (typeof (contact as any).source !== 'string' || (contact as any).source.length === 0) {
    errors.push('联系人来源必须是非空字符串');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * 验证联系人注册表数据结构
 */
function validateContactRegistries(contactRegistries: unknown): {
  valid: boolean;
  errors: string[];
  validRegistries: ContactRegistry;
} {
  const errors: string[] = [];
  const validRegistries: ContactRegistry = {};

  if (contactRegistries === undefined || contactRegistries === null) {
    // contactRegistries 是可选的
    return { valid: true, errors, validRegistries };
  }

  if (typeof contactRegistries !== 'object' || Array.isArray(contactRegistries)) {
    errors.push('contactRegistries必须是对象');
    return { valid: false, errors, validRegistries };
  }

  for (const [agentId, contacts] of Object.entries(contactRegistries as Record<string, unknown>)) {
    if (!Array.isArray(contacts)) {
      errors.push(`contactRegistries[${agentId}]必须是数组`);
      continue;
    }

    const validContacts: ContactEntry[] = [];
    for (let i = 0; i < contacts.length; i++) {
      const contact = contacts[i];
      const result = validateContactEntry(contact);
      if (result.valid) {
        validContacts.push(contact as ContactEntry);
      } else {
        errors.push(`contactRegistries[${agentId}][${i}]: ${result.errors.join(', ')}`);
      }
    }
    validRegistries[agentId] = validContacts;
  }

  return { valid: errors.length === 0, errors, validRegistries };
}

/**
 * 验证完整的组织状态数据结构
 */
function validateOrgState(data: unknown): OrgStateValidationResult {
  const errors: string[] = [];
  const validRoles: Role[] = [];
  const validAgents: AgentMetadata[] = [];
  const validTerminations: TerminationRecord[] = [];
  let validContactRegistries: ContactRegistry = {};
  const validRootTaskAgents: Array<[string, { id: string; roleId: string; roleName: string }]> = [];
  const validRootTaskRoles: Array<[string, string]> = [];
  const validAgentTaskBriefs: Array<{ agentId: string; brief: TaskBrief }> = [];
  const validTaskWorkspaces: Array<[string, string]> = [];
  const validAgentLastActivityTime: Array<[string, number]> = [];
  const validAgentMetaById: Array<{ agentId: string; meta: AgentMetadata }> = [];
  const validCrossTaskPermissions: import('../types/agent.js').CrossTaskPermission[] = [];
  const validCrossTaskPermissionRequests: import('../types/agent.js').CrossTaskPermissionRequest[] =
    [];

  if (!data || typeof data !== 'object') {
    errors.push('组织状态必须是对象');
    return {
      valid: false,
      errors,
      validRoles,
      validAgents,
      validTerminations,
      validContactRegistries,
      validRootTaskAgents,
      validRootTaskRoles,
      validAgentTaskBriefs,
      validTaskWorkspaces,
      validAgentLastActivityTime,
      validAgentMetaById,
    };
  }

  const orgData = data as OrgState;

  // 验证roles数组
  if (!Array.isArray(orgData.roles)) {
    errors.push('roles必须是数组');
  } else {
    for (let i = 0; i < orgData.roles.length; i++) {
      const role = orgData.roles[i];
      const result = validateRole(role);
      if (result.valid) {
        validRoles.push(role);
      } else {
        errors.push(`roles[${i}]: ${result.errors.join(', ')}`);
      }
    }
  }

  // 验证agents数组
  if (!Array.isArray(orgData.agents)) {
    errors.push('agents必须是数组');
  } else {
    for (let i = 0; i < orgData.agents.length; i++) {
      const agent = orgData.agents[i];
      const result = validateAgent(agent);
      if (result.valid) {
        validAgents.push(agent);
      } else {
        errors.push(`agents[${i}]: ${result.errors.join(', ')}`);
      }
    }
  }

  // 验证terminations数组
  if (orgData.terminations !== undefined && !Array.isArray(orgData.terminations)) {
    errors.push('terminations必须是数组');
  } else if (Array.isArray(orgData.terminations)) {
    for (let i = 0; i < orgData.terminations.length; i++) {
      const termination = orgData.terminations[i];
      const result = validateTermination(termination);
      if (result.valid) {
        validTerminations.push(termination);
      } else {
        errors.push(`terminations[${i}]: ${result.errors.join(', ')}`);
      }
    }
  }

  // 验证contactRegistries对象
  const contactResult = validateContactRegistries(orgData.contactRegistries);
  if (!contactResult.valid) {
    errors.push(...contactResult.errors);
  }
  validContactRegistries = contactResult.validRegistries;

  // 验证rootTaskAgents数组（可选）
  if (orgData.rootTaskAgents !== undefined) {
    if (!Array.isArray(orgData.rootTaskAgents)) {
      errors.push('rootTaskAgents必须是数组');
    } else {
      for (let i = 0; i < orgData.rootTaskAgents.length; i++) {
        const item = orgData.rootTaskAgents[i];
        if (
          Array.isArray(item) &&
          item.length === 2 &&
          typeof item[0] === 'string' &&
          typeof item[1] === 'object' &&
          (item[1] as any).id
        ) {
          validRootTaskAgents.push(
            item as [string, { id: string; roleId: string; roleName: string }]
          );
        } else {
          errors.push(`rootTaskAgents[${i}]: 格式无效，应为 [taskId, {id, roleId, roleName}]`);
        }
      }
    }
  }

  // 验证rootTaskRoles数组（可选）
  if (orgData.rootTaskRoles !== undefined) {
    if (!Array.isArray(orgData.rootTaskRoles)) {
      errors.push('rootTaskRoles必须是数组');
    } else {
      for (let i = 0; i < orgData.rootTaskRoles.length; i++) {
        const item = orgData.rootTaskRoles[i];
        if (
          Array.isArray(item) &&
          item.length === 2 &&
          typeof item[0] === 'string' &&
          typeof item[1] === 'string'
        ) {
          validRootTaskRoles.push(item);
        } else {
          errors.push(`rootTaskRoles[${i}]: 格式无效，应为 [taskId, roleId]`);
        }
      }
    }
  }

  // 验证agentTaskBriefs数组（可选）
  if (orgData.agentTaskBriefs !== undefined) {
    if (!Array.isArray(orgData.agentTaskBriefs)) {
      errors.push('agentTaskBriefs必须是数组');
    } else {
      for (let i = 0; i < orgData.agentTaskBriefs.length; i++) {
        const item = orgData.agentTaskBriefs[i];
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as any).agentId === 'string' &&
          typeof (item as any).brief === 'object'
        ) {
          validAgentTaskBriefs.push(item as { agentId: string; brief: TaskBrief });
        } else {
          errors.push(`agentTaskBriefs[${i}]: 格式无效，应为 {agentId, brief}`);
        }
      }
    }
  }

  // 验证taskWorkspaces数组（可选）
  if (orgData.taskWorkspaces !== undefined) {
    if (!Array.isArray(orgData.taskWorkspaces)) {
      errors.push('taskWorkspaces必须是数组');
    } else {
      for (let i = 0; i < orgData.taskWorkspaces.length; i++) {
        const item = orgData.taskWorkspaces[i];
        if (
          Array.isArray(item) &&
          item.length === 2 &&
          typeof item[0] === 'string' &&
          typeof item[1] === 'string'
        ) {
          validTaskWorkspaces.push(item);
        } else {
          errors.push(`taskWorkspaces[${i}]: 格式无效，应为 [taskId, workspacePath]`);
        }
      }
    }
  }

  // 验证agentLastActivityTime数组（可选）
  if (orgData.agentLastActivityTime !== undefined) {
    if (!Array.isArray(orgData.agentLastActivityTime)) {
      errors.push('agentLastActivityTime必须是数组');
    } else {
      for (let i = 0; i < orgData.agentLastActivityTime.length; i++) {
        const item = orgData.agentLastActivityTime[i];
        if (
          Array.isArray(item) &&
          item.length === 2 &&
          typeof item[0] === 'string' &&
          typeof item[1] === 'number'
        ) {
          validAgentLastActivityTime.push(item);
        } else {
          errors.push(`agentLastActivityTime[${i}]: 格式无效，应为 [agentId, timestamp]`);
        }
      }
    }
  }

  // 验证agentMetaById数组（可选）
  if (orgData.agentMetaById !== undefined) {
    if (!Array.isArray(orgData.agentMetaById)) {
      errors.push('agentMetaById必须是数组');
    } else {
      for (let i = 0; i < orgData.agentMetaById.length; i++) {
        const item = orgData.agentMetaById[i];
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as any).agentId === 'string' &&
          typeof (item as any).meta === 'object' &&
          (item as any).meta.id
        ) {
          validAgentMetaById.push(item as { agentId: string; meta: AgentMetadata });
        } else {
          errors.push(
            `agentMetaById[${i}]: 格式无效，应为 {agentId, meta: {id, roleId, parentAgentId, agentName}}`
          );
        }
      }
    }
  }

  // 验证crossTaskPermissions数组（可选）
  if (orgData.crossTaskPermissions !== undefined) {
    if (!Array.isArray(orgData.crossTaskPermissions)) {
      errors.push('crossTaskPermissions必须是数组');
    } else {
      for (let i = 0; i < orgData.crossTaskPermissions.length; i++) {
        const perm = orgData.crossTaskPermissions[i];
        if (
          perm &&
          typeof perm === 'object' &&
          typeof (perm as any).permissionId === 'string' &&
          typeof (perm as any).grantorAgentId === 'string' &&
          typeof (perm as any).grantedAgentId === 'string' &&
          typeof (perm as any).targetTaskId === 'string' &&
          typeof (perm as any).status === 'string' &&
          typeof (perm as any).createdAt === 'number'
        ) {
          validCrossTaskPermissions.push(perm as import('../types/agent.js').CrossTaskPermission);
        } else {
          errors.push(`crossTaskPermissions[${i}]: 格式无效`);
        }
      }
    }
  }

  // 验证crossTaskPermissionRequests数组（可选）
  if (orgData.crossTaskPermissionRequests !== undefined) {
    if (!Array.isArray(orgData.crossTaskPermissionRequests)) {
      errors.push('crossTaskPermissionRequests必须是数组');
    } else {
      for (let i = 0; i < orgData.crossTaskPermissionRequests.length; i++) {
        const req = orgData.crossTaskPermissionRequests[i];
        if (
          req &&
          typeof req === 'object' &&
          typeof (req as any).requestId === 'string' &&
          typeof (req as any).requesterAgentId === 'string' &&
          typeof (req as any).targetAgentId === 'string' &&
          typeof (req as any).status === 'string' &&
          typeof (req as any).requestedAt === 'number'
        ) {
          validCrossTaskPermissionRequests.push(
            req as import('../types/agent.js').CrossTaskPermissionRequest
          );
        } else {
          errors.push(`crossTaskPermissionRequests[${i}]: 格式无效`);
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    validRoles,
    validAgents,
    validTerminations,
    validContactRegistries,
    validRootTaskAgents,
    validRootTaskRoles,
    validAgentTaskBriefs,
    validTaskWorkspaces,
    validAgentLastActivityTime,
    validAgentMetaById,
    validCrossTaskPermissions,
    validCrossTaskPermissionRequests,
  };
}

function formatLocalTimestamp(date: Date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');

  const yyyy = date.getFullYear();
  const MM = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  const SSS = pad3(date.getMilliseconds());

  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const offH = pad2(Math.floor(abs / 60));
  const offM = pad2(abs % 60);

  return `${yyyy}-${MM}-${dd}T${hh}:${mm}:${ss}.${SSS}${sign}${offH}:${offM}`;
}

/**
 * OrgPrimitives 构造函数选项
 */
export interface OrgPrimitivesOptions {
  runtimeDir: string;
  logger?: Logger;
  resolveAgentLoopBinding?: (role: Role) => { agentLoopId: string; serviceId: string | null };
}

export interface AgentLoopMigrationOptions {
  inferLoopIdForService: (serviceId?: string | null) => string;
  resolveRoleBinding: (
    agentLoopId: string,
    providerServiceId?: string | null
  ) => {
    agentLoopId: string;
    serviceId: string | null;
  };
  persist?: boolean;
}

/**
 * 持久化数据选项
 */
export interface PersistOptions {
  rootTaskAgents?: Map<string, { id: string; roleId: string; roleName: string }>;
  rootTaskRoles?: Map<string, string>;
  agentTaskBriefs?: Map<string, TaskBrief>;
  taskWorkspaces?: Map<string, string>;
  agentLastActivityTime?: Map<string, number>;
  agentMetaById?: Map<string, AgentMetadata>;
}

/**
 * 加载结果
 */
export interface LoadResult {
  loaded: boolean;
  errors: string[];
  extraData?: {
    rootTaskAgents: Array<[string, { id: string; roleId: string; roleName: string }]>;
    rootTaskRoles: Array<[string, string]>;
    agentTaskBriefs: Array<{ agentId: string; brief: TaskBrief }>;
    taskWorkspaces: Array<[string, string]>;
    agentLastActivityTime: Array<[string, number]>;
    agentMetaById: Array<{ agentId: string; meta: AgentMetadata }>;
  };
}

/**
 * 加载或重置结果
 */
export interface LoadOrResetResult {
  loaded: boolean;
  reset: boolean;
  errors: string[];
}

/**
 * 损坏检查结果
 */
export interface CorruptionCheckResult {
  corrupted: boolean;
  errors: string[];
}

/**
 * 最小组织原语：创建角色与创建智能体实例，并将组织状态持久化到 data/runtime。
 */
export class OrgPrimitives {
  private runtimeDir: string;
  private _roles: Map<string, Role>;
  private _agents: Map<string, AgentMetadata>;
  private _terminations: TerminationRecord[];
  private _contactRegistries: ContactRegistry;
  private _crossTaskPermissions: import('../types/agent.js').CrossTaskPermission[];
  private _crossTaskPermissionRequests: import('../types/agent.js').CrossTaskPermissionRequest[];
  public log: Logger;
  private resolveAgentLoopBinding?: OrgPrimitivesOptions['resolveAgentLoopBinding'];
  private _rolesNeedingAgentLoopMigration: Set<string>;
  private _agentsNeedingAgentLoopMigration: Set<string>;

  constructor(options: OrgPrimitivesOptions) {
    this.runtimeDir = options.runtimeDir;
    this._roles = new Map<string, Role>();
    this._agents = new Map<string, AgentMetadata>();
    this._terminations = [];
    this._contactRegistries = {};
    this._crossTaskPermissions = [];
    this._crossTaskPermissionRequests = [];
    this.log = options.logger ?? createNoopModuleLogger();
    this.resolveAgentLoopBinding = options.resolveAgentLoopBinding;
    this._rolesNeedingAgentLoopMigration = new Set<string>();
    this._agentsNeedingAgentLoopMigration = new Set<string>();
  }

  setAgentLoopBindingResolver(resolver: OrgPrimitivesOptions['resolveAgentLoopBinding']): void {
    this.resolveAgentLoopBinding = resolver;
  }

  /**
   * 初始化运行时目录。
   */
  async ensureReady(): Promise<void> {
    await mkdir(this.runtimeDir, { recursive: true });
  }

  /**
   * 加载已存在的组织状态（如果存在）。
   * 包含数据结构验证，无效数据将被跳过。
   */
  async loadIfExists(): Promise<LoadResult> {
    await this.ensureReady();
    const filePath = path.resolve(this.runtimeDir, 'org.json');
    try {
      const raw = await readFile(filePath, 'utf8');
      let data: unknown;
      try {
        data = JSON.parse(raw);
      } catch (parseErr: unknown) {
        const errMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        void this.log.error('组织状态JSON解析失败', { filePath, error: errMsg });
        return { loaded: false, errors: [`JSON解析失败: ${errMsg}`] };
      }

      // 验证数据结构
      const validation = validateOrgState(data);
      if (!validation.valid) {
        void this.log.warn('组织状态数据结构验证有错误，将使用有效数据', {
          filePath,
          errors: validation.errors,
          validRoles: validation.validRoles.length,
          validAgents: validation.validAgents.length,
          validTerminations: validation.validTerminations.length,
        });
      }

      // 使用验证后的有效数据
      this._rolesNeedingAgentLoopMigration = new Set(
        validation.validRoles
          .filter((role: Role) => (role as any).agentLoopId === undefined)
          .map((role: Role) => role.id)
      );
      this._agentsNeedingAgentLoopMigration = new Set(
        validation.validAgents
          .filter(
            (agent: AgentMetadata) =>
              (agent as any).agentLoopId === undefined ||
              (agent as any).agentLoopServiceId === undefined
          )
          .map((agent: AgentMetadata) => agent.id)
      );
      this._roles = new Map<string, Role>(
        validation.validRoles
          .filter((r: Role) => r?.id !== 'root')
          .map((r: Role) => [
            r.id,
            {
              ...r,
              roleType: normalizeRoleType((r as any).roleType),
              agentLoopId: normalizeAgentLoopId((r as any).agentLoopId),
            },
          ])
      );
      this._agents = new Map<string, AgentMetadata>(
        validation.validAgents
          .filter((a: AgentMetadata) => a?.id !== 'root')
          .map((a: AgentMetadata) => [
            a.id,
            {
              ...a,
              agentLoopId: normalizeAgentLoopId((a as any).agentLoopId),
              agentLoopServiceId: (a as any).agentLoopServiceId ?? null,
            },
          ])
      );
      this._terminations = validation.validTerminations;
      // 旧版只在运行时保存姓名，终止时会丢失。优先从原始元数据、身份档案恢复，
      // 不为历史智能体重新起名。组织记录会在下一次 persist 时保留恢复的姓名。
      const savedNames = new Map((validation.validAgentMetaById || [])
        .map(({ agentId, meta }) => [agentId, meta.agentName]));
      await Promise.all([...this._agents.values()].map(async agent => {
        if (agent.agentName) return;
        const savedName = savedNames.get(agent.id);
        if (typeof savedName === 'string' && savedName.trim()) {
          agent.agentName = savedName.trim();
          return;
        }
        if (!/^[a-zA-Z0-9_-]+$/.test(agent.id)) return;
        try {
          const identity = await readFile(path.join(this.runtimeDir, 'agents', agent.id, 'profile', 'identity.md'), 'utf8');
          const name = identity.match(/^\s*-\s*\*\*姓名\*\*\s*[:：]\s*(.+)$/m)?.[1]?.trim();
          if (name) agent.agentName = name;
        } catch { /* 没有档案时保持未命名，不用角色冒充姓名。 */ }
      }));
      this._contactRegistries = validation.validContactRegistries || {};
      this._crossTaskPermissions = validation.validCrossTaskPermissions || [];
      this._crossTaskPermissionRequests = validation.validCrossTaskPermissionRequests || [];

      void this.log.info('加载组织状态成功', {
        roles: this._roles.size,
        agents: this._agents.size,
        terminations: this._terminations.length,
        contactRegistries: Object.keys(this._contactRegistries).length,
        crossTaskPermissions: this._crossTaskPermissions.length,
        crossTaskPermissionRequests: this._crossTaskPermissionRequests.length,
        validationErrors: validation.errors.length,
        sampleRoleIds: Array.from(this._roles.keys()).slice(0, 10),
      });

      // 返回加载的额外数据（如果有）
      const extraData = {
        rootTaskAgents: validation.validRootTaskAgents || [],
        rootTaskRoles: validation.validRootTaskRoles || [],
        agentTaskBriefs: validation.validAgentTaskBriefs || [],
        taskWorkspaces: validation.validTaskWorkspaces || [],
        agentLastActivityTime: validation.validAgentLastActivityTime || [],
        agentMetaById: validation.validAgentMetaById || [],
      };

      return { loaded: true, errors: validation.errors, extraData };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      void this.log.warn('组织状态不存在或不可读取，已跳过加载', { filePath, error: errMsg });
      return { loaded: false, errors: [errMsg] };
    }
  }

  /**
   * 将旧组织数据中的角色 loop 和智能体执行服务回填为不可变快照。
   * 调用方应在 LLM service registry 就绪后执行，以便识别旧 llmServiceId 的 transport。
   */
  async migrateAgentLoopBindings(options: AgentLoopMigrationOptions): Promise<{
    migratedRoles: number;
    migratedAgents: number;
  }> {
    let migratedRoles = 0;
    let migratedAgents = 0;
    const legacyRoleServiceIds = new Map<string, string | null>();

    for (const roleId of this._rolesNeedingAgentLoopMigration) {
      const role = this._roles.get(roleId);
      if (!role) {
        continue;
      }
      const legacyServiceId = role.llmServiceId ?? null;
      legacyRoleServiceIds.set(roleId, legacyServiceId);
      role.agentLoopId = normalizeAgentLoopId(options.inferLoopIdForService(legacyServiceId));
      if (!acceptsServiceBinding(role.agentLoopId)) {
        role.llmServiceId = null;
      }
      migratedRoles += 1;
    }

    for (const agentId of this._agentsNeedingAgentLoopMigration) {
      const agent = this._agents.get(agentId);
      const role = agent ? this._roles.get(agent.roleId) : null;
      if (!agent || !role) {
        continue;
      }

      let binding: { agentLoopId: string; serviceId: string | null };
      const hasLegacyRoleService = legacyRoleServiceIds.has(role.id);
      const legacyRoleServiceId = legacyRoleServiceIds.get(role.id) ?? null;
      try {
        // 旧智能体在迁移前实际使用的是角色持久化的 llmServiceId；即使当前
        // Codex/Grok/Claude 全局映射已经变化，也必须先固化旧值，避免恢复时偷换 session 后端。
        binding =
          hasLegacyRoleService && legacyRoleServiceId
            ? { agentLoopId: role.agentLoopId, serviceId: legacyRoleServiceId }
            : options.resolveRoleBinding(role.agentLoopId, role.llmServiceId);
      } catch {
        // 兼容已禁用或暂时不可用的旧 service：保留可定位的旧 ID，
        // 让恢复后的 session 在真正执行时给出后端不可用错误，而不是丢弃智能体。
        binding = {
          agentLoopId: role.agentLoopId,
          serviceId:
            acceptsServiceBinding(role.agentLoopId)
              ? (role.llmServiceId ?? null)
              : legacyRoleServiceId,
        };
      }
      agent.agentLoopId = normalizeAgentLoopId(binding.agentLoopId);
      agent.agentLoopServiceId = binding.serviceId ?? null;
      migratedAgents += 1;
    }

    this._rolesNeedingAgentLoopMigration.clear();
    this._agentsNeedingAgentLoopMigration.clear();
    if ((migratedRoles > 0 || migratedAgents > 0) && options.persist !== false) {
      await this.persist();
    }
    return { migratedRoles, migratedAgents };
  }

  /**
   * 补齐角色绑定的 Agent。旧角色只记了 loop，这里按现有设置解析出具体 Agent 并写回，
   * 让每个角色都指向一份 Agent 清单里的条目（DSH 即具体模型）。
   * 已经绑定 Agent 的角色不会被覆盖，所以手工改过的设置保持有效。
   */
  async migrateRoleAgentBindings(options: {
    resolveRoleBinding: (role: Role) => { agentLoopId: string; serviceId: string | null } | null;
    persist?: boolean;
  }): Promise<{ migratedRoles: number }> {
    let migratedRoles = 0;
    for (const role of this._roles.values()) {
      if (role.status === 'deleted' || (role as any).agentId) {
        continue;
      }
      let serviceId: string | null = null;
      try {
        serviceId = options.resolveRoleBinding(role).serviceId ?? null;
      } catch {
        // 解析不出来（例如对应服务被禁用）时保持为空，运行时会给出明确错误。
        serviceId = null;
      }
      if (serviceId) {
        role.agentId = serviceId;
        migratedRoles += 1;
      }
    }
    if (migratedRoles > 0 && options.persist !== false) {
      await this.persist();
    }
    return { migratedRoles };
  }

  /**
   * 持久化组织状态（原子性写入）。
   * 使用临时文件+重命名策略确保原子性。
   * 在Windows上如果重命名失败，会回退到直接写入。
   */
  async persist(runtimeData: PersistOptions = {}): Promise<void> {
    await this.ensureReady();
    const filePath = path.resolve(this.runtimeDir, 'org.json');
    const tempFilePath = path.resolve(this.runtimeDir, `org.json.tmp.${randomUUID()}`);
    const data: OrgState = {
      roles: Array.from(this._roles.values()).filter((r) => r?.id !== 'root'),
      agents: Array.from(this._agents.values()).filter((a) => a?.id !== 'root'),
      terminations: this._terminations,
      contactRegistries: this._contactRegistries,
      crossTaskPermissions: this._crossTaskPermissions,
      crossTaskPermissionRequests: this._crossTaskPermissionRequests,

      // Runtime 状态数据
      rootTaskAgents: runtimeData.rootTaskAgents
        ? Array.from(runtimeData.rootTaskAgents.entries())
        : [],
      rootTaskRoles: runtimeData.rootTaskRoles
        ? Array.from(runtimeData.rootTaskRoles.entries())
        : [],
      agentTaskBriefs: runtimeData.agentTaskBriefs
        ? Array.from(runtimeData.agentTaskBriefs.entries())
            .filter(([agentId]) => this._agents.has(agentId)) // 只保留存在的智能体
            .map(([agentId, brief]) => ({ agentId, brief }))
        : [],
      taskWorkspaces: runtimeData.taskWorkspaces
        ? Array.from(runtimeData.taskWorkspaces.entries())
        : [],
      agentLastActivityTime: runtimeData.agentLastActivityTime
        ? Array.from(runtimeData.agentLastActivityTime.entries()).filter(([agentId]) =>
            this._agents.has(agentId)
          ) // 只保留存在的智能体
        : [],
      agentMetaById: runtimeData.agentMetaById
        ? Array.from(runtimeData.agentMetaById.entries())
            .filter(([agentId]) => this._agents.has(agentId)) // 只保留存在的智能体
            .map(([agentId, meta]) => ({ agentId, meta }))
        : [],
    };

    try {
      // 先写入临时文件
      await writeFile(tempFilePath, JSON.stringify(data, null, 2), 'utf8');

      try {
        // 尝试原子性重命名
        await rename(tempFilePath, filePath);
      } catch (renameErr: unknown) {
        // Windows上可能因为文件锁定而失败，回退到直接写入
        const err = renameErr as NodeJS.ErrnoException;
        if (err.code === 'EPERM' || err.code === 'EBUSY') {
          void this.log.warn('原子重命名失败，回退到直接写入', { error: err.message });
          await writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
          // 清理临时文件
          try {
            await unlink(tempFilePath);
          } catch {
            // 忽略清理错误
          }
        } else {
          throw renameErr;
        }
      }

      void this.log.debug('持久化组织状态完成', {
        filePath,
        roles: this._roles.size,
        agents: this._agents.size,
        terminations: this._terminations.length,
        contactRegistries: Object.keys(this._contactRegistries).length,
        rootTaskAgents: data.rootTaskAgents.length,
        rootTaskRoles: data.rootTaskRoles.length,
        agentTaskBriefs: data.agentTaskBriefs.length,
        taskWorkspaces: data.taskWorkspaces.length,
        agentLastActivityTime: data.agentLastActivityTime.length,
      });
    } catch (err: unknown) {
      // 清理临时文件（如果存在）
      try {
        await unlink(tempFilePath);
      } catch {
        // 忽略清理错误
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      void this.log.error('持久化组织状态失败', { filePath, error: errMsg });
      throw err;
    }
  }

  /**
   * 创建角色（Role）。
   */
  async createRole(input: {
    name: string;
    roleType?: string;
    rolePrompt: string;
    createdBy?: string;
    agentLoopId?: string;
    /** 选中的 Agent（一个模型服务）。给出时它同时成为角色使用的模型服务。 */
    agentId?: string | null;
    llmServiceId?: string;
    toolGroups?: string[];
    promptTemplateId?: string;
  }): Promise<RoleCreationResult> {
    const existing = this.findRoleByName(input.name);
    if (existing && existing.status !== 'deleted') {
      void this.log.warn('角色已存在，已复用', { id: existing.id, name: existing.name });
      return existing;
    }
    const id = randomUUID();
    const agentId = typeof input.agentId === 'string' && input.agentId.trim()
      ? input.agentId.trim()
      : null;
    // 选了 Agent 就等于选了它背后的模型服务；没选时沿用旧的 loop 级设置。
    const agentLoopId = normalizeAgentLoopId(agentId ? input.agentLoopId : input.agentLoopId);
    if (
      input.agentLoopId !== undefined
      && !acceptsServiceBinding(agentLoopId)
      && input.llmServiceId
    ) {
      throw new Error('provider_service_not_allowed');
    }
    const role: Role = {
      id,
      name: input.name,
      roleType: normalizeRoleType(input.roleType),
      rolePrompt: input.rolePrompt,
      createdBy: input.createdBy ?? null,
      createdAt: formatLocalTimestamp(),
      status: 'active',
      agentLoopId,
      agentId,
      llmServiceId: agentId
        ?? (acceptsServiceBinding(agentLoopId) ? (input.llmServiceId ?? null) : null),
      toolGroups: Array.isArray(input.toolGroups) ? input.toolGroups : null,
      promptTemplateId: input.promptTemplateId ?? null,
    };
    this._roles.set(id, role);
    await this.persist();
    void this.log.info('创建角色', {
      id,
      name: role.name,
      createdBy: role.createdBy,
      agentId: role.agentId,
      llmServiceId: role.llmServiceId,
      agentLoopId: role.agentLoopId,
      toolGroups: role.toolGroups,
      promptTemplateId: role.promptTemplateId,
      roleType: role.roleType,
    });
    return role;
  }

  /**
   * 更新角色信息。
   */
  async updateRole(
    roleId: string,
    updates: {
      rolePrompt?: string;
      roleType?: string;
      agentLoopId?: string;
      /** 换 Agent：同时决定角色使用的模型服务。 */
      agentId?: string | null;
      llmServiceId?: string | null;
      toolGroups?: string[] | null;
      promptTemplateId?: string | null;
    }
  ): Promise<RoleCreationResult | null> {
    const role = this._roles.get(roleId);
    if (!role) {
      void this.log.warn('更新角色失败：角色不存在', { roleId });
      return null;
    }

    // 更新允许修改的字段
    if (updates.rolePrompt !== undefined && typeof updates.rolePrompt === 'string') {
      role.rolePrompt = updates.rolePrompt;
    }

    if (updates.roleType !== undefined) {
      role.roleType = normalizeRoleType(updates.roleType);
    }

    if (updates.agentLoopId !== undefined) {
      if (!isAgentLoopId(updates.agentLoopId)) {
        throw new Error('invalid_agent_loop');
      }
      if (!acceptsServiceBinding(updates.agentLoopId) && updates.llmServiceId) {
        throw new Error('provider_service_not_allowed');
      }
      role.agentLoopId = updates.agentLoopId;
      if (!acceptsServiceBinding(role.agentLoopId)) {
        role.llmServiceId = null;
      }
    }

    // 换 Agent：它背后的模型服务就是该 Agent 本身。
    if (updates.agentId !== undefined) {
      role.agentId = updates.agentId === '' ? null : (updates.agentId ?? null);
      if (role.agentId) {
        role.llmServiceId = role.agentId;
      }
    }

    // 更新 LLM 服务 ID（允许设置为 null 表示使用默认服务）
    if (updates.llmServiceId !== undefined) {
      if (!acceptsServiceBinding(role.agentLoopId) && updates.llmServiceId) {
        throw new Error('provider_service_not_allowed');
      }
      role.llmServiceId = updates.llmServiceId === '' ? null : (updates.llmServiceId ?? null);
    }

    // 更新工具组列表（允许设置为 null 表示按 roleType 使用默认工具组）
    if (updates.toolGroups !== undefined) {
      if (Array.isArray(updates.toolGroups)) {
        // 空数组也视为 null（使用 roleType 默认工具组）
        role.toolGroups = updates.toolGroups.length > 0 ? updates.toolGroups : null;
      } else {
        role.toolGroups = null;
      }
    }

    if (updates.promptTemplateId !== undefined) {
      role.promptTemplateId =
        updates.promptTemplateId === '' ? null : (updates.promptTemplateId ?? null);
    }

    role.updatedAt = formatLocalTimestamp();

    await this.persist();
    void this.log.info('更新角色', {
      id: roleId,
      name: role.name,
      agentLoopId: role.agentLoopId,
      llmServiceId: role.llmServiceId,
      toolGroups: role.toolGroups,
      promptTemplateId: role.promptTemplateId,
    });
    return role;
  }

  /**
   * 创建智能体实例（Agent Instance），必须绑定角色 roleId。
   */
  async createAgent(input: {
    roleId: string;
    agentName?: string;
    parentAgentId?: string;
    taskId?: string;
  }): Promise<AgentCreationResult> {
    const id = randomUUID();
    const parentAgentId = input.parentAgentId;
    if (
      typeof parentAgentId !== 'string' ||
      parentAgentId.length === 0 ||
      parentAgentId === 'null' ||
      parentAgentId === 'undefined'
    ) {
      throw new Error('invalid_parentAgentId');
    }
    const role = this._roles.get(input.roleId);
    if (!role) {
      throw new Error('role_not_found');
    }
    const binding = this.resolveAgentLoopBinding
      ? this.resolveAgentLoopBinding(role)
      : {
          agentLoopId: normalizeAgentLoopId(role.agentLoopId),
          serviceId: role.llmServiceId ?? null,
        };
    if (!isAgentLoopId(binding.agentLoopId)) {
      throw new Error('invalid_agent_loop');
    }
    const agent: AgentMetadata = {
      id,
      agentName: input.agentName,
      roleId: input.roleId,
      parentAgentId,
      taskId: input.taskId ?? null,
      createdAt: formatLocalTimestamp(),
      lastActiveAt: formatLocalTimestamp(),
      status: 'active',
      agentLoopId: binding.agentLoopId,
      agentLoopServiceId: binding.serviceId ?? null,
    };
    this._agents.set(id, agent);
    await this.persist();
    void this.log.info('创建智能体元数据', {
      id,
      roleId: agent.roleId,
      parentAgentId: agent.parentAgentId,
      taskId: agent.taskId,
      agentLoopId: agent.agentLoopId,
      agentLoopServiceId: agent.agentLoopServiceId,
      status: agent.status,
    });
    return agent;
  }

  /**
   * 获取角色信息。
   */
  getRole(roleId: string): Role | null {
    return this._roles.get(roleId) ?? null;
  }

  /**
   * 根据角色名查找角色（最小实现，用于演示）。
   */
  findRoleByName(name: string): Role | null {
    for (const r of this._roles.values()) {
      if (r.name === name) {
        return r;
      }
    }
    return null;
  }

  /**
   * 记录智能体终止事件。
   * 会级联标记所有子智能体为已终止状态。
   */
  async recordTermination(
    agentId: string,
    terminatedBy: string,
    reason?: string
  ): Promise<TerminationResult> {
    const termination: TerminationRecord = {
      agentId,
      terminatedBy,
      terminatedAt: formatLocalTimestamp(),
      reason: reason ?? null,
    };
    this._terminations.push(termination);

    // 更新智能体状态为已终止
    const agent = this._agents.get(agentId);
    if (agent) {
      agent.terminatedAt = termination.terminatedAt;
      agent.status = 'terminated';
    }

    // 级联终止所有子智能体
    const cascadeTerminated: string[] = [];
    for (const [id, childAgent] of this._agents) {
      if (childAgent.parentAgentId === agentId && childAgent.status !== 'terminated') {
        const childTermination: TerminationRecord = {
          agentId: id,
          terminatedBy: agentId,
          terminatedAt: termination.terminatedAt,
          reason: '父智能体已终止（级联终止）',
        };
        this._terminations.push(childTermination);
        childAgent.terminatedAt = childTermination.terminatedAt;
        childAgent.status = 'terminated';
        cascadeTerminated.push(id);

        // 递归处理孙子智能体
        await this._cascadeTerminateChildren(id, childTermination.terminatedAt);
      }
    }

    if (cascadeTerminated.length > 0) {
      void this.log.info('级联终止子智能体', {
        parentAgentId: agentId,
        cascadeTerminated,
        count: cascadeTerminated.length,
      });
    }

    await this.persist();
    void this.log.info('记录智能体终止', {
      agentId,
      terminatedBy,
      reason: reason ?? null,
      cascadeCount: cascadeTerminated.length,
    });
    return termination;
  }

  /**
   * 递归级联终止子智能体（内部方法）。
   */
  private async _cascadeTerminateChildren(parentId: string, terminatedAt: string): Promise<void> {
    for (const [id, childAgent] of this._agents) {
      if (childAgent.parentAgentId === parentId && childAgent.status !== 'terminated') {
        const childTermination: TerminationRecord = {
          agentId: id,
          terminatedBy: parentId,
          terminatedAt,
          reason: '父智能体已终止（级联终止）',
        };
        this._terminations.push(childTermination);
        childAgent.terminatedAt = terminatedAt;
        childAgent.status = 'terminated';

        // 递归处理更深层的子智能体
        await this._cascadeTerminateChildren(id, terminatedAt);
      }
    }
  }

  /**
   * 删除角色（软删除）。
   * 会级联终止该角色上的所有智能体，并递归删除子角色。
   */
  async deleteRole(
    roleId: string,
    deletedBy: string,
    reason?: string
  ): Promise<RoleDeletionResult> {
    const role = this._roles.get(roleId);
    if (!role) {
      throw new Error(`角色不存在: ${roleId}`);
    }

    const deletedAt = formatLocalTimestamp();
    const affectedAgents: string[] = [];
    const affectedRoles: string[] = [];

    // 1. 终止该角色上的所有智能体
    for (const [agentId, agent] of this._agents) {
      if (agent.roleId === roleId && agent.status !== 'terminated') {
        await this.recordTermination(agentId, deletedBy, `角色已删除: ${role.name}`);
        affectedAgents.push(agentId);
      }
    }

    // 2. 递归删除子角色（通过智能体的父子关系推断角色层级）
    await this._cascadeDeleteChildRoles(
      roleId,
      deletedBy,
      deletedAt,
      affectedAgents,
      affectedRoles
    );

    // 3. 标记角色为已删除
    role.status = 'deleted';
    role.deletedAt = deletedAt;
    role.deletedBy = deletedBy;
    role.deleteReason = reason ?? null;

    affectedRoles.push(roleId);

    await this.persist();
    void this.log.info('删除角色', {
      roleId,
      roleName: role.name,
      deletedBy,
      reason: reason ?? null,
      affectedAgentsCount: affectedAgents.length,
      affectedRolesCount: affectedRoles.length,
    });

    return {
      roleId,
      deletedBy,
      deletedAt,
      reason: reason ?? null,
      affectedAgents,
      affectedRoles,
    };
  }

  /**
   * 递归删除子角色（内部方法）。
   */
  private async _cascadeDeleteChildRoles(
    parentRoleId: string,
    deletedBy: string,
    deletedAt: string,
    affectedAgents: string[],
    affectedRoles: string[]
  ): Promise<void> {
    // 找到该角色下的智能体创建的子角色
    const parentAgents: string[] = [];
    for (const [agentId, agent] of this._agents) {
      if (agent.roleId === parentRoleId) {
        parentAgents.push(agentId);
      }
    }

    // 找到这些智能体创建的子智能体的角色
    const childRoleIds = new Set<string>();
    for (const parentAgentId of parentAgents) {
      for (const [, childAgent] of this._agents) {
        if (childAgent.parentAgentId === parentAgentId && childAgent.roleId !== parentRoleId) {
          childRoleIds.add(childAgent.roleId);
        }
      }
    }

    // 递归删除子角色
    for (const childRoleId of childRoleIds) {
      const childRole = this._roles.get(childRoleId);
      if (childRole && childRole.status !== 'deleted') {
        // 终止该子角色上的所有智能体
        for (const [agentId, agent] of this._agents) {
          if (agent.roleId === childRoleId && agent.status !== 'terminated') {
            await this.recordTermination(agentId, deletedBy, `父角色已删除（级联删除）`);
            affectedAgents.push(agentId);
          }
        }

        // 标记子角色为已删除
        childRole.status = 'deleted';
        childRole.deletedAt = deletedAt;
        childRole.deletedBy = deletedBy;
        childRole.deleteReason = '父角色已删除（级联删除）';
        affectedRoles.push(childRoleId);

        // 递归处理更深层的子角色
        await this._cascadeDeleteChildRoles(
          childRoleId,
          deletedBy,
          deletedAt,
          affectedAgents,
          affectedRoles
        );
      }
    }
  }

  /**
   * 获取智能体元数据。
   */
  getAgent(agentId: string): AgentMetadata | null {
    return this._agents.get(agentId) ?? null;
  }

  /**
   * 更新智能体的最后活动时间。
   */
  async updateAgentActivity(agentId: string): Promise<void> {
    const agent = this._agents.get(agentId);
    if (!agent) {
      return;
    }
    agent.lastActiveAt = formatLocalTimestamp();
    // 不立即持久化，由调用者决定何时持久化
  }

  /**
   * 重置为空状态。
   * 清空所有内存中的数据，但不删除持久化文件。
   */
  resetToEmpty(): void {
    this._roles = new Map<string, Role>();
    this._agents = new Map<string, AgentMetadata>();
    this._terminations = [];
    this._contactRegistries = {};
    this._rolesNeedingAgentLoopMigration.clear();
    this._agentsNeedingAgentLoopMigration.clear();
    void this.log.info('组织状态已重置为空');
  }

  /**
   * 加载组织状态，如果损坏则重置为空状态。
   * 这是推荐的启动时加载方法。
   */
  async loadOrReset(): Promise<LoadOrResetResult> {
    const result = await this.loadIfExists();

    // 如果加载失败（文件不存在或完全损坏），以空状态启动
    if (!result.loaded) {
      void this.log.error('组织状态损坏或不存在，以空状态启动', { errors: result.errors });
      this.resetToEmpty();
      return { loaded: false, reset: true, errors: result.errors };
    }

    // 如果加载成功但有验证错误，记录警告但继续使用有效数据
    if (result.errors.length > 0) {
      void this.log.warn('组织状态部分损坏，已跳过无效数据', {
        errorCount: result.errors.length,
        errors: result.errors,
      });
    }

    return { loaded: true, reset: false, errors: result.errors };
  }

  /**
   * 检查组织状态是否损坏。
   */
  async checkCorruption(): Promise<CorruptionCheckResult> {
    const filePath = path.resolve(this.runtimeDir, 'org.json');
    try {
      const raw = await readFile(filePath, 'utf8');
      let data: unknown;
      try {
        data = JSON.parse(raw);
      } catch (parseErr: unknown) {
        const errMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        return { corrupted: true, errors: [`JSON解析失败: ${errMsg}`] };
      }

      const validation = validateOrgState(data);
      return { corrupted: !validation.valid, errors: validation.errors };
    } catch (err: unknown) {
      const nodeErr = err as NodeJS.ErrnoException;
      // 文件不存在不算损坏
      if (nodeErr.code === 'ENOENT') {
        return { corrupted: false, errors: [] };
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      return { corrupted: true, errors: [errMsg] };
    }
  }

  /**
   * 列出所有角色（用于调试）。
   */
  listRoles(): Role[] {
    return Array.from(this._roles.values());
  }

  /**
   * 列出所有智能体（用于调试）。
   */
  listAgents(): AgentMetadata[] {
    return Array.from(this._agents.values());
  }

  /**
   * 列出所有终止记录（用于调试）。
   */
  listTerminations(): TerminationRecord[] {
    return [...this._terminations];
  }

  /**
   * 获取组织状态摘要（用于调试）。
   */
  getSummary(): {
    roleCount: number;
    agentCount: number;
    terminationCount: number;
    activeAgentCount: number;
    contactRegistryCount: number;
  } {
    const agents = this.listAgents();
    const activeAgents = agents.filter((a) => a.status !== 'terminated');
    return {
      roleCount: this._roles.size,
      agentCount: this._agents.size,
      terminationCount: this._terminations.length,
      activeAgentCount: activeAgents.length,
      contactRegistryCount: Object.keys(this._contactRegistries).length,
    };
  }

  /**
   * 保存联系人注册表数据。
   */
  async saveContactRegistry(agentId: string, contacts: ContactEntry[]): Promise<void> {
    if (!agentId || typeof agentId !== 'string') {
      throw new Error('invalid_agentId');
    }
    if (!Array.isArray(contacts)) {
      throw new Error('contacts_must_be_array');
    }

    this._contactRegistries[agentId] = contacts;
    await this.persist();
    void this.log.debug('保存联系人注册表', { agentId, contactCount: contacts.length });
  }

  /**
   * 加载联系人注册表数据。
   */
  loadContactRegistry(agentId: string): ContactEntry[] {
    return this._contactRegistries[agentId] || [];
  }

  /**
   * 删除联系人注册表数据。
   */
  async removeContactRegistry(agentId: string): Promise<void> {
    if (this._contactRegistries[agentId]) {
      delete this._contactRegistries[agentId];
      await this.persist();
      void this.log.debug('删除联系人注册表', { agentId });
    }
  }

  /**
   * 获取所有联系人注册表数据。
   */
  getAllContactRegistries(): ContactRegistry {
    return { ...this._contactRegistries };
  }

  /**
   * 保存跨任务权限数据。
   */
  async saveCrossTaskPermissions(
    permissions: import('../types/agent.js').CrossTaskPermission[]
  ): Promise<void> {
    this._crossTaskPermissions = permissions;
    await this.persist();
    void this.log.debug('保存跨任务权限', { count: permissions.length });
  }

  /**
   * 获取跨任务权限数据。
   */
  getCrossTaskPermissions(): import('../types/agent.js').CrossTaskPermission[] {
    return [...this._crossTaskPermissions];
  }

  /**
   * 保存跨任务权限请求数据。
   */
  async saveCrossTaskPermissionRequests(
    requests: import('../types/agent.js').CrossTaskPermissionRequest[]
  ): Promise<void> {
    this._crossTaskPermissionRequests = requests;
    await this.persist();
    void this.log.debug('保存跨任务权限请求', { count: requests.length });
  }

  /**
   * 获取跨任务权限请求数据。
   */
  getCrossTaskPermissionRequests(): import('../types/agent.js').CrossTaskPermissionRequest[] {
    return [...this._crossTaskPermissionRequests];
  }
}
