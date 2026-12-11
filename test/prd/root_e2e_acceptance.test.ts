import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import path from 'node:path';
import { mkdir, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { ToolExecutor } from '../../src/platform/runtime/tool_executor.ts';
import { OrgPrimitives } from '../../src/platform/core/org_primitives.ts';
import { TaskHistoryManager } from '../../src/platform/runtime/task_history_manager.ts';
import { RootContextBuilder } from '../../src/platform/runtime/root_context_builder.ts';
import { validateTaskBrief } from '../../src/platform/utils/message/task_brief.ts';

const roleName = 'PRD验收负责人';
const requirementText =
  '请建立一个离线 PRD 验收夹具，验证用户需求经 Root 分派给负责人子智能体并回传结果。';

const delegatedTaskBrief = {
  objective: '建立 Root 端到端验收夹具，证明用户需求可以被稳定分发给负责人子智能体。',
  constraints: [
    '不得接入真实 LLM',
    '不得依赖网络或密钥',
    '必须能定位 Root、角色、子智能体、委托书和结果回传阶段的失败点',
  ],
  inputs: '用户自然语言需求、Root 当前 taskId、测试内固定工具调用序列。',
  outputs: '一条负责人子智能体回传给 Root 并转发给用户的验收结果。',
  completion_criteria:
    '角色已创建，负责人子智能体已创建，TaskBrief 字段完整，最终结果进入任务历史并可被 Root 上下文加载。',
};

type AgentLike = {
  id: string;
  roleId: string;
  roleName: string;
  rolePrompt: string;
  onMessage: (ctx: any, message: any) => Promise<void>;
};

type Fixture = {
  tmpDir: string;
  runtime: any;
  userInbox: any[];
  receivedTaskBriefs: unknown[];
  drainMessages: () => Promise<void>;
};

let fixture: Fixture | null = null;

function noopLogger() {
  return {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };
}

function makeAgent(
  input: Omit<AgentLike, 'onMessage'> & { behavior: (ctx: any, message: any) => Promise<void> }
): AgentLike {
  return {
    id: input.id,
    roleId: input.roleId,
    roleName: input.roleName,
    rolePrompt: input.rolePrompt,
    onMessage: input.behavior,
  };
}

async function createFixture(): Promise<Fixture> {
  const tmpDir = path.resolve(process.cwd(), `test/.tmp/root_e2e_acceptance_${Date.now()}`);
  await rm(tmpDir, { recursive: true, force: true });
  await mkdir(tmpDir, { recursive: true });

  const messageQueue: any[] = [];
  const userInbox: any[] = [];
  const receivedTaskBriefs: unknown[] = [];

  const runtime: any = {
    log: noopLogger(),
    loggerRoot: { logAgentLifecycleEvent: () => {}, forModule: () => noopLogger() },
    moduleLoader: { hasToolName: () => false },
    org: new OrgPrimitives({ runtimeDir: tmpDir, logger: noopLogger() }),
    _agents: new Map<string, AgentLike>(),
    _agentMetaById: new Map(),
    _agentTaskBriefs: new Map(),
    _rootTaskAgentByTaskId: new Map(),
    _rootTaskRoleByTaskId: new Map(),
    _agentLastActivityTime: new Map(),
    _taskWorkspaces: new Map(),
    _behaviorRegistry: new Map(),
    _persistRuntimeMappings: () => {},
    _getAgentTaskId(agentId: string) {
      if (agentId === 'root' || agentId === 'user') return null;
      const meta = runtime.org.getAgent(agentId);
      if (meta?.taskId) return meta.taskId;
      for (const [taskId, agent] of runtime._rootTaskAgentByTaskId.entries()) {
        if (agent.id === agentId) return taskId;
      }
      return null;
    },
    workspaceManager: { hasWorkspace: () => true },
    taskStateManager: { setTaskOwner: () => {} },
    contactManager: { hasRegistry: () => false, getContact: () => null, addContact: () => {} },
    crossTaskPermissionManager: { checkPermission: async () => ({ allowed: true }) },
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
      const meta = await runtime.org.createAgent({
        roleId: input.roleId,
        parentAgentId: callerAgentId,
        taskId: input.taskId ?? null,
      });
      const role = runtime.org.getRole(meta.roleId);
      const behaviorFactory = runtime._behaviorRegistry.get(role.name);
      const agent = makeAgent({
        id: meta.id,
        roleId: meta.roleId,
        roleName: role.name,
        rolePrompt: role.rolePrompt,
        behavior: behaviorFactory ? behaviorFactory() : async () => {},
      });

      runtime._agents.set(agent.id, agent);
      runtime._agentMetaById.set(agent.id, {
        id: agent.id,
        roleId: agent.roleId,
        parentAgentId: callerAgentId,
        taskId: meta.taskId ?? null,
      });
      runtime._agentTaskBriefs.set(agent.id, input.taskBrief);
      return agent;
    },
    _buildAgentContext(agent: AgentLike) {
      return {
        runtime,
        org: runtime.org,
        bus: runtime.bus,
        tools: {
          findRoleByName: (name: string) => runtime.org.findRoleByName(name),
          createRole: (input: any) => runtime.org.createRole(input),
          updateRole: (roleId: string, updates: any) => runtime.org.updateRole(roleId, updates),
          sendMessage: (message: any) => runtime.bus.send(message),
        },
        agent,
      };
    },
  };

  runtime._toolExecutor = new ToolExecutor(runtime);
  runtime._taskHistoryManager = new TaskHistoryManager({
    logger: noopLogger(),
    options: { compressThreshold: 50, keepLatestMessages: 20 },
  });
  runtime._rootContextBuilder = new RootContextBuilder({
    runtime,
    taskHistoryManager: runtime._taskHistoryManager,
    logger: noopLogger(),
    options: { enableTaskClassification: false, defaultToRecentTask: true },
  });

  runtime._behaviorRegistry.set(roleName, () => async (ctx: any, message: any) => {
    const taskBrief = ctx.runtime._agentTaskBriefs.get(ctx.agent.id);
    receivedTaskBriefs.push(taskBrief);

    const validation = validateTaskBrief(taskBrief);
    if (!validation.valid) {
      throw new Error(`TaskBrief 字段不足：${validation.errors.join(', ')}`);
    }

    const resultText = `验收完成：${taskBrief.objective}`;
    ctx.runtime._taskHistoryManager.addMessage(`${message.id}:worker-result`, message.taskId, {
      role: 'assistant',
      content: resultText,
      agentId: ctx.agent.id,
    });

    ctx.currentMessage = message;
    const sendResult = await ctx.runtime._toolExecutor.executeToolCall(ctx, 'send_message', {
      to: 'root',
      payload: {
        message_type: 'task_result',
        text: resultText,
        taskBrief,
      },
    });
    if (sendResult?.error) throw new Error(`结果未能回传 Root：${sendResult.error}`);
  });

  const rootAgent = makeAgent({
    id: 'root',
    roleId: 'root',
    roleName: '系统',
    rolePrompt: 'Root 离线验收行为',
    behavior: async (ctx, message) => {
      ctx.currentMessage = message;

      if (message.from === 'user') {
        ctx.runtime._taskHistoryManager.setTaskObjective(message.taskId, message.payload.text);
        ctx.runtime._taskHistoryManager.addMessage(message.id, message.taskId, {
          role: 'user',
          content: message.payload.text,
        });

        const role = await ctx.runtime._toolExecutor.executeToolCall(ctx, 'create_role', {
          name: roleName,
          rolePrompt: '负责接收 Root 委派并产出可验证的 PRD 验收结果。',
        });
        if (!role?.id) throw new Error(`角色未创建：${JSON.stringify(role)}`);

        const spawnResult = await ctx.runtime._toolExecutor.executeToolCall(
          ctx,
          'spawn_agent_with_task',
          {
            roleId: role.id,
            taskBrief: delegatedTaskBrief,
            initialMessage: {
              message_type: 'task_assignment',
              task: '执行 GAP-003 Root 端到端验收夹具',
              interfaces: { input: 'Root 固定委托书', output: '验收结果消息' },
              deliverable: 'root-e2e-acceptance-result',
              dependencies: [],
            },
          }
        );
        if (!spawnResult?.id || spawnResult?.error) {
          throw new Error(`子智能体未创建：${JSON.stringify(spawnResult)}`);
        }

        ctx.runtime._taskHistoryManager.addMessage(`${message.id}:delegation`, message.taskId, {
          role: 'assistant',
          content: `Root 已委派 ${roleName}（${spawnResult.id}）：${JSON.stringify(delegatedTaskBrief)}`,
        });
        return;
      }

      if (message.payload?.message_type === 'task_result') {
        ctx.runtime._taskHistoryManager.addMessage(message.id, message.taskId, {
          role: 'assistant',
          content: message.payload.text,
          from: message.from,
        });

        const sendResult = await ctx.runtime._toolExecutor.executeToolCall(ctx, 'send_message', {
          to: 'user',
          payload: {
            message_type: 'final_result',
            text: message.payload.text,
            taskBrief: message.payload.taskBrief,
          },
        });
        if (sendResult?.error) throw new Error(`结果未进入用户可观测链路：${sendResult.error}`);
      }
    },
  });

  const userAgent = makeAgent({
    id: 'user',
    roleId: 'user',
    roleName: 'user',
    rolePrompt: '',
    behavior: async (_ctx, message) => {
      userInbox.push(message);
    },
  });

  runtime._agents.set('root', rootAgent);
  runtime._agents.set('user', userAgent);

  async function drainMessages() {
    let guard = 0;
    while (messageQueue.length > 0) {
      guard += 1;
      if (guard > 20) throw new Error('消息泵超过 20 轮，疑似循环投递');
      const message = messageQueue.shift();
      const agent = runtime._agents.get(message.to);
      if (!agent) throw new Error(`消息收件智能体不存在：${message.to}`);
      await agent.onMessage(runtime._buildAgentContext(agent), message);
    }
  }

  return { tmpDir, runtime, userInbox, receivedTaskBriefs, drainMessages };
}

describe('GAP-003 Root 端到端验收夹具', () => {
  beforeEach(async () => {
    fixture = await createFixture();
  });

  afterEach(async () => {
    if (fixture?.tmpDir) await rm(fixture.tmpDir, { recursive: true, force: true });
    fixture = null;
  });

  test('用户需求经 Root 分派给负责人子智能体并回传可观测结果', async () => {
    if (!fixture) throw new Error('测试夹具未初始化');

    const { runtime, userInbox, receivedTaskBriefs, drainMessages } = fixture;
    expect(runtime._agents.has('root'), 'Root 未注册').toBe(true);
    expect(typeof runtime._agents.get('root')?.onMessage, 'Root 未启动').toBe('function');

    const taskId = randomUUID();
    runtime.bus.send({
      to: 'root',
      from: 'user',
      taskId,
      payload: { text: requirementText },
    });
    await drainMessages();

    const finalMessage = userInbox.find(
      (message) =>
        message.taskId === taskId &&
        message.payload?.message_type === 'final_result' &&
        String(message.payload?.text ?? '').includes('验收完成')
    );
    expect(finalMessage, '结果未进入用户端点可观测消息').toBeTruthy();

    const role = runtime.org.findRoleByName(roleName);
    expect(role?.id, '角色未创建').toBeTruthy();

    const rootTaskAgent = runtime._rootTaskAgentByTaskId.get(taskId);
    expect(rootTaskAgent?.id, '负责人子智能体未绑定到 Root 任务').toBeTruthy();

    const workerAgent = rootTaskAgent?.id ? runtime._agents.get(rootTaskAgent.id) : null;
    expect(workerAgent?.roleName, '子智能体未创建或角色不正确').toBe(roleName);

    expect(receivedTaskBriefs.length, '子智能体未收到 TaskBrief').toBeGreaterThan(0);
    const taskBrief = receivedTaskBriefs.at(-1) as typeof delegatedTaskBrief;
    expect(validateTaskBrief(taskBrief).valid, 'TaskBrief 必填字段不足').toBe(true);
    expect(taskBrief.objective).toContain('Root 端到端验收夹具');
    expect(taskBrief.constraints).toContain('不得接入真实 LLM');
    expect(taskBrief.constraints).toContain('不得依赖网络或密钥');
    expect(taskBrief.inputs).toContain('用户自然语言需求');
    expect(taskBrief.outputs).toContain('验收结果');
    expect(taskBrief.completion_criteria).toContain('最终结果进入任务历史');

    const history = runtime._taskHistoryManager.getTaskHistory(taskId);
    expect(history?.messages.length, '任务上下文没有记录验收链路').toBeGreaterThanOrEqual(4);
    expect(
      history?.messages.some((message: any) => String(message.content ?? '').includes('验收完成')),
      '最终结果未进入任务历史'
    ).toBe(true);

    const rootContext = await runtime._rootContextBuilder.buildContext(
      {
        id: 'follow-up',
        from: 'user',
        to: 'root',
        taskId,
        payload: { text: '继续汇总刚才的验收结果' },
      },
      'root-system-prompt',
      64000
    );
    expect(
      rootContext.some((message: any) => String(message.content ?? '').includes('验收完成')),
      'Root 上下文无法加载子智能体结果'
    ).toBe(true);
  });
});
