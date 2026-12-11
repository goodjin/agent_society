import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import path from 'node:path';
import { mkdir, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { ToolExecutor } from '../../src/platform/runtime/tool_executor.ts';
import { OrgPrimitives } from '../../src/platform/core/org_primitives.ts';
import { CrossTaskPermissionManager } from '../../src/platform/services/permissions/cross_task_permission_manager.ts';

type Fixture = {
  tmpDir: string;
  runtime: any;
};

let fixture: Fixture | null = null;

const taskBrief = {
  objective: '验证组织权限规则',
  constraints: ['离线运行', '不接真实 LLM'],
  inputs: '固定测试夹具',
  outputs: '权限规则验收结果',
  completion_criteria: '越权路径返回明确错误，授权路径可通过',
};

async function createFixture(): Promise<Fixture> {
  const tmpDir = path.resolve(
    process.cwd(),
    `test/.tmp/org_permission_acceptance_${Date.now()}_${Math.random().toString(36).slice(2)}`
  );
  await rm(tmpDir, { recursive: true, force: true });
  await mkdir(tmpDir, { recursive: true });

  const noopLogger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };

  const messageQueue: any[] = [];
  const runtime: any = {
    log: noopLogger,
    loggerRoot: { logAgentLifecycleEvent: () => {}, forModule: () => noopLogger },
    moduleLoader: { hasToolName: () => false, executeToolCall: async () => ({ error: 'unused' }) },
    org: new OrgPrimitives({ runtimeDir: tmpDir, logger: noopLogger }),
    _agents: new Map<string, any>(),
    _agentMetaById: new Map<string, any>(),
    _rootTaskAgentByTaskId: new Map<string, any>(),
    _rootTaskRoleByTaskId: new Map<string, string>(),
    _agentLastActivityTime: new Map<string, number>(),
    _behaviorRegistry: new Map(),
    _persistRuntimeMappings: () => {},
    workspaceManager: { hasWorkspace: () => true },
    taskStateManager: { setTaskOwner: () => {} },
    contactManager: { hasRegistry: () => false, getContact: () => null, addContact: () => {} },
    _getAgentTaskId(agentId: string) {
      const meta = runtime.org.getAgent(agentId) ?? runtime._agentMetaById.get(agentId);
      return meta?.taskId ?? null;
    },
    bus: {
      send(message: any) {
        const envelope = {
          id: randomUUID(),
          createdAt: new Date().toISOString(),
          taskId: message.taskId ?? null,
          ...message,
        };
        messageQueue.push(envelope);
        return { messageId: envelope.id };
      },
      getQueueDepth(agentId: string) {
        return messageQueue.filter((message) => message.to === agentId).length;
      },
    },
    async spawnAgentAs(callerAgentId: string, input: any) {
      const rawParent = input?.parentAgentId;
      const missingParent =
        rawParent === null ||
        rawParent === undefined ||
        rawParent === '' ||
        rawParent === 'null' ||
        rawParent === 'undefined';

      if (!missingParent && String(rawParent) !== String(callerAgentId)) {
        throw new Error('invalid_parentAgentId');
      }

      const inheritedTaskId = input.taskId ?? runtime._getAgentTaskId(callerAgentId) ?? null;
      const meta = await runtime.org.createAgent({
        roleId: input.roleId,
        parentAgentId: callerAgentId,
        taskId: inheritedTaskId,
      });
      const role = runtime.org.getRole(meta.roleId);
      const agent = {
        id: meta.id,
        roleId: meta.roleId,
        roleName: role?.name ?? 'unknown',
        rolePrompt: role?.rolePrompt ?? '',
        agentName: role?.name ?? 'unknown',
      };

      runtime._agents.set(agent.id, agent);
      runtime._agentMetaById.set(agent.id, {
        id: agent.id,
        roleId: agent.roleId,
        parentAgentId: callerAgentId,
        taskId: inheritedTaskId,
        agentName: agent.agentName,
      });
      runtime._agentLastActivityTime.set(agent.id, Date.now());
      return agent;
    },
    _buildAgentContext(agent: any) {
      return {
        runtime,
        org: runtime.org,
        bus: runtime.bus,
        agent,
        tools: {
          findRoleByName: (name: string) => runtime.org.findRoleByName(name),
          createRole: (input: any) => runtime.org.createRole(input),
          updateRole: (roleId: string, updates: any) => runtime.org.updateRole(roleId, updates),
          sendMessage: (message: any) => runtime.bus.send(message),
        },
      };
    },
  };

  runtime._agents.set('root', {
    id: 'root',
    roleId: 'root',
    roleName: 'Root',
    rolePrompt: '',
    agentName: 'Root',
  });
  runtime._agents.set('user', {
    id: 'user',
    roleId: 'user',
    roleName: 'User',
    rolePrompt: '',
    agentName: 'User',
  });
  runtime._toolExecutor = new ToolExecutor(runtime);
  runtime.crossTaskPermissionManager = new CrossTaskPermissionManager({
    org: runtime.org,
    rbac: null,
    audit: null,
  });

  return { tmpDir, runtime };
}

function currentMessage(taskId: string) {
  return {
    id: `msg-${taskId}`,
    from: 'user',
    to: 'root',
    taskId,
    payload: { text: `任务 ${taskId}` },
  };
}

async function createRole(runtime: any, name: string, createdBy = 'root') {
  return runtime.org.createRole({
    name: `${name}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    rolePrompt: `角色 ${name}`,
    createdBy,
  });
}

async function spawnFromRoot(runtime: any, roleId: string, taskId: string) {
  const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
  ctx.currentMessage = currentMessage(taskId);

  const result = await runtime._toolExecutor.executeToolCall(ctx, 'spawn_agent_with_task', {
    roleId,
    taskBrief,
    initialMessage: {
      message_type: 'task_assignment',
      task: `执行 ${taskId}`,
      interfaces: { input: 'test', output: 'result' },
      deliverable: 'org-permission-result',
      dependencies: [],
    },
  });

  expect(result?.error, JSON.stringify(result)).toBeUndefined();
  expect(result?.id, JSON.stringify(result)).toBeTruthy();
  return result;
}

function agentContext(runtime: any, agentId: string, taskId?: string) {
  const ctx = runtime._buildAgentContext(runtime._agents.get(agentId));
  if (taskId) {
    ctx.currentMessage = {
      id: `ctx-${agentId}-${taskId}`,
      from: agentId,
      to: agentId,
      taskId,
      payload: {},
    };
  }
  return ctx;
}

async function sendMessage(runtime: any, fromAgentId: string, toAgentId: string, taskId?: string) {
  return runtime._toolExecutor.executeToolCall(
    agentContext(runtime, fromAgentId, taskId),
    'send_message',
    {
      to: toAgentId,
      payload: {
        message_type: 'coordination',
        text: `hello from ${fromAgentId}`,
      },
    }
  );
}

describe('GAP-004 组织权限规则验收', () => {
  beforeEach(async () => {
    fixture = await createFixture();
  });

  afterEach(async () => {
    if (fixture?.tmpDir) {
      await rm(fixture.tmpDir, { recursive: true, force: true });
    }
    fixture = null;
  });

  test('parentAgentId 由调用者自动填充，显式不一致时失败并返回可定位错误', async () => {
    if (!fixture) throw new Error('测试夹具未初始化');
    const { runtime } = fixture;

    const parentRole = await createRole(runtime, 'parent');
    const parent = await runtime.spawnAgentAs('root', {
      roleId: parentRole.id,
      taskId: 'task-parent',
    });
    const childRole = await createRole(runtime, 'child', parent.id);

    const child = await runtime.spawnAgentAs(parent.id, { roleId: childRole.id });
    const childMeta = runtime.org.getAgent(child.id);
    expect(childMeta?.parentAgentId).toBe(parent.id);
    expect(childMeta?.taskId).toBe('task-parent');

    await expect(
      runtime.spawnAgentAs(parent.id, {
        roleId: childRole.id,
        parentAgentId: 'root',
      })
    ).rejects.toThrow('invalid_parentAgentId');
  });

  test('智能体只能基于自己创建或兼容无 createdBy 的角色生成子智能体，越权角色返回明确错误', async () => {
    if (!fixture) throw new Error('测试夹具未初始化');
    const { runtime } = fixture;

    const ownerRole = await createRole(runtime, 'owner');
    const otherRole = await createRole(runtime, 'other');
    const owner = await runtime.spawnAgentAs('root', {
      roleId: ownerRole.id,
      taskId: 'task-owner',
    });
    const other = await runtime.spawnAgentAs('root', {
      roleId: otherRole.id,
      taskId: 'task-other',
    });

    const ownedChildRole = await createRole(runtime, 'owned-child', owner.id);
    expect(ownedChildRole.createdBy).toBe(owner.id);

    const denied = await runtime._toolExecutor.executeToolCall(
      agentContext(runtime, other.id, 'task-other'),
      'spawn_agent_with_task',
      {
        roleId: ownedChildRole.id,
        taskBrief,
        initialMessage: {
          message_type: 'task_assignment',
          task: '尝试使用其他智能体创建的角色',
          interfaces: { input: 'roleId', output: 'agent' },
          deliverable: 'role-ownership-gap',
          dependencies: [],
        },
      }
    );

    expect(denied).toEqual({
      error: 'role_ownership_denied',
      roleId: ownedChildRole.id,
      createdBy: owner.id,
      creatorId: other.id,
    });

    const allowed = await runtime._toolExecutor.executeToolCall(
      agentContext(runtime, owner.id, 'task-owner'),
      'spawn_agent_with_task',
      {
        roleId: ownedChildRole.id,
        taskBrief,
        initialMessage: {
          message_type: 'task_assignment',
          task: '使用自己创建的角色',
          interfaces: { input: 'roleId', output: 'agent' },
          deliverable: 'role-ownership-pass',
          dependencies: [],
        },
      }
    );
    expect(allowed?.error, JSON.stringify(allowed)).toBeUndefined();
    expect(runtime.org.getAgent(allowed.id)?.parentAgentId).toBe(owner.id);

    const legacyRole = await runtime.org.createRole({
      name: `legacy-role-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      rolePrompt: '历史兼容角色',
    });
    expect(legacyRole.createdBy).toBeNull();

    const legacyAllowed = await runtime._toolExecutor.executeToolCall(
      agentContext(runtime, other.id, 'task-other'),
      'spawn_agent_with_task',
      {
        roleId: legacyRole.id,
        taskBrief,
        initialMessage: {
          message_type: 'task_assignment',
          task: '使用历史无归属角色',
          interfaces: { input: 'roleId', output: 'agent' },
          deliverable: 'role-ownership-legacy',
          dependencies: [],
        },
      }
    );
    expect(legacyAllowed?.error, JSON.stringify(legacyAllowed)).toBeUndefined();
    expect(runtime.org.getAgent(legacyAllowed.id)?.parentAgentId).toBe(other.id);
  });

  test('跨 taskId 通信默认拒绝，审批授权后允许，同 taskId 通信允许', async () => {
    if (!fixture) throw new Error('测试夹具未初始化');
    const { runtime } = fixture;

    const role = await createRole(runtime, 'cross-task-worker');
    const taskAAgent = await spawnFromRoot(runtime, role.id, 'task-a');
    const taskBAgent = await spawnFromRoot(runtime, role.id, 'task-b');
    const sameTaskRole = await createRole(runtime, 'same-task-worker', taskAAgent.id);
    const sameTaskAgent = await runtime.spawnAgentAs(taskAAgent.id, {
      roleId: sameTaskRole.id,
      taskId: 'task-a',
    });

    const denied = await sendMessage(runtime, taskAAgent.id, taskBAgent.id, 'task-a');
    expect(denied.error).toBe('cross_task_communication_denied');
    expect(denied.senderTaskId).toBe('task-a');
    expect(denied.recipientTaskId).toBe('task-b');
    expect(denied.hint).toContain('request_cross_task_permission');

    const sameTask = await sendMessage(runtime, taskAAgent.id, sameTaskAgent.id, 'task-a');
    expect(sameTask.error, JSON.stringify(sameTask)).toBeUndefined();
    expect(sameTask.messageId).toBeTruthy();

    const request = await runtime._toolExecutor.executeToolCall(
      agentContext(runtime, taskAAgent.id, 'task-a'),
      'request_cross_task_permission',
      {
        targetAgentId: taskBAgent.id,
        reason: '需要跨任务同步验收信息',
      }
    );
    expect(request.success).toBe(true);
    expect(request.requestId).toBeTruthy();

    const approval = await runtime._toolExecutor.executeToolCall(
      agentContext(runtime, taskBAgent.id, 'task-b'),
      'approve_cross_task_permission',
      {
        requestId: request.requestId,
        approve: true,
        scope: 'unilateral',
        expiresIn: 0,
      }
    );
    expect(approval.success).toBe(true);
    expect(approval.permissionId).toBeTruthy();

    const allowed = await sendMessage(runtime, taskAAgent.id, taskBAgent.id, 'task-a');
    expect(allowed.error, JSON.stringify(allowed)).toBeUndefined();
    expect(allowed.messageId).toBeTruthy();
  });

  test('Root 对同一 taskId 和角色复用直接子智能体，不重复创建', async () => {
    if (!fixture) throw new Error('测试夹具未初始化');
    const { runtime } = fixture;

    const role = await createRole(runtime, 'root-reuse-worker');
    const first = await spawnFromRoot(runtime, role.id, 'task-reuse');
    const second = await spawnFromRoot(runtime, role.id, 'task-reuse');

    expect(first.id).toBe(second.id);
    expect(first.reused).toBe(false);
    expect(second.reused).toBe(true);

    const directChildren = runtime.org
      .listAgents()
      .filter((agent: any) => agent.parentAgentId === 'root' && agent.taskId === 'task-reuse');
    expect(directChildren).toHaveLength(1);
    expect(runtime._rootTaskAgentByTaskId.get('task-reuse')?.id).toBe(first.id);
  });
});
