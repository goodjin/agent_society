import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { TaskAPIHandler } from '../../src/platform/routes/task_api_handler.ts';

function createReq(body: unknown, url = '/api/tasks') {
  const req = new EventEmitter() as EventEmitter & {
    url: string;
    on: EventEmitter['on'];
  };
  req.url = url;
  queueMicrotask(() => {
    req.emit('data', JSON.stringify(body));
    req.emit('end');
  });
  return req;
}

function createRes() {
  let statusCode = 0;
  let payload = '';
  return {
    writeHead(code: number) {
      statusCode = code;
    },
    end(chunk: string) {
      payload = chunk;
    },
    json() {
      return JSON.parse(payload);
    },
    get statusCode() {
      return statusCode;
    },
  };
}

function waitForResponse(res: ReturnType<typeof createRes>) {
  return new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      if (res.statusCode !== 0) {
        clearInterval(timer);
        resolve();
      }
    }, 1);
  });
}

function createFakeSociety() {
  const taskState = {
    id: 'task-observable-1',
    objective: '实现任务提交观察闭环',
    status: 'pending',
    entryAgentId: 'root',
    entryAgentRoleId: 'root',
    ownerAgentId: 'root',
    ownerRoleId: 'root',
    ownerStrategy: 'auto',
    createdAt: '2026-07-04T02:30:00.000Z',
    updatedAt: '2026-07-04T02:30:00.000Z',
    progress: { percentage: 0, currentItem: '待开始' },
    workspacePath: '/tmp/agent-society/task-observable-1',
    dataDirId: 'default',
    metadata: {
      taskBrief: {
        objective: '实现任务提交观察闭环',
        constraints: ['使用真实 submitRequirement'],
        inputs: '用户提交需求',
        outputs: '任务 ID 和详情',
        completion_criteria: '详情页可观察',
      },
    },
  };

  return {
    submitted: [] as Array<{ text: string; options: Record<string, unknown> }>,
    async submitRequirement(text: string, options: Record<string, unknown>) {
      this.submitted.push({ text, options });
      return {
        taskId: taskState.id,
        taskDirName: taskState.id,
        workspacePath: taskState.workspacePath,
        dataDirId: taskState.dataDirId,
      };
    },
    runtime: {
      taskStateManager: {
        getTask: (taskId: string) => (taskId === taskState.id ? taskState : null),
        getAllTasks: () => [taskState],
      },
      artifacts: {
        listArtifacts: async () => [{ id: 'artifact-1', name: 'result.md', type: 'text/markdown' }],
      },
      _agents: new Map(),
      _rootTaskAgentByTaskId: new Map(),
      _agentTaskBriefs: new Map(),
      _conversationManager: { getConversation: () => [] },
      _agentLastActivityTime: new Map(),
      _taskWorkspaces: new Map([[taskState.id, taskState.workspacePath]]),
      org: { getAgent: () => null },
    },
  };
}

describe('M1-002 task submission observation API', () => {
  test('POST /api/tasks creates a task through submitRequirement and returns a traceable task', async () => {
    const society = createFakeSociety();
    const handler = new TaskAPIHandler(society, {
      getMessagesByTaskId: () => [
        {
          id: 'message-1',
          from: 'root',
          taskId: 'task-observable-1',
          payload: { text: '已收到需求' },
          createdAt: '2026-07-04T02:31:00.000Z',
        },
      ],
      getCustomName: () => null,
    });
    const req = createReq({
      text: '实现任务提交观察闭环',
      dataDirId: 'default',
    });
    const res = createRes();

    handler.createTask(req, res);
    await waitForResponse(res);

    expect(res.statusCode).toBe(200);
    expect(society.submitted).toEqual([
      {
        text: '实现任务提交观察闭环',
        options: { workspacePath: undefined, dataDirId: 'default' },
      },
    ]);
    expect(res.json()).toMatchObject({
      ok: true,
      taskId: 'task-observable-1',
      task: {
        id: 'task-observable-1',
        status: 'pending',
        taskBrief: { objective: '实现任务提交观察闭环' },
        ownerChain: [{ agentId: 'root', roleId: 'root' }],
        artifactsCount: 1,
      },
    });
  });

  test('GET /api/tasks/:id observes a taskStateManager task before Root delegates an agent', async () => {
    const society = createFakeSociety();
    const handler = new TaskAPIHandler(society, {
      getMessagesByTaskId: () => [],
      getCustomName: () => null,
    });
    const req = createReq(null, '/api/tasks/task-observable-1');
    const res = createRes();

    await handler.getTaskDetail(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: 'task-observable-1',
      status: 'pending',
      workspacePath: '/tmp/agent-society/task-observable-1',
      dataDirId: 'default',
      taskBrief: {
        inputs: '用户提交需求',
        outputs: '任务 ID 和详情',
      },
      ownerAgentId: 'root',
      ownerChain: [{ agentId: 'root', roleName: 'Root' }],
      resultSummary: '已生成 1 个工件引用',
    });
  });
});
