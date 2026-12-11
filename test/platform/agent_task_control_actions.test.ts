import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { TaskAPIHandler } from '../../src/platform/routes/task_api_handler.ts';
import { HTTPServer } from '../../src/platform/services/http/http_server.ts';

function createReq(body: unknown = {}, url = '/api/tasks/task-1/cancel') {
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
    headersSent: false,
    setHeader() {},
    writeHead(code: number) {
      statusCode = code;
      this.headersSent = true;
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

function createTaskRuntime(status = 'running') {
  const sentMessages: unknown[] = [];
  const clearedQueues: string[] = [];
  const abortedAgents: string[] = [];
  const taskState = {
    id: 'task-1',
    objective: '实现控制动作',
    status,
    entryAgentId: 'root',
    entryAgentRoleId: 'root',
    ownerAgentId: 'agent-1',
    ownerRoleId: 'engineer',
    ownerStrategy: 'auto',
    createdAt: '2026-07-04T02:30:00.000Z',
    updatedAt: '2026-07-04T02:30:00.000Z',
    progress: { percentage: 20, currentItem: '处理中' },
    metadata: {},
  };

  return {
    taskState,
    sentMessages,
    clearedQueues,
    abortedAgents,
    runtime: {
      taskStateManager: {
        getTask: (taskId: string) => (taskId === taskState.id ? taskState : null),
        updateTask: (_taskId: string, updates: Record<string, unknown>) => {
          Object.assign(taskState, updates, {
            updatedAt: '2026-07-04T03:00:00.000Z',
          });
          return taskState;
        },
      },
      artifacts: { listArtifacts: async () => [] },
      _rootTaskAgentByTaskId: new Map([
        ['task-1', { id: 'agent-1', roleId: 'engineer', roleName: 'Engineer' }],
      ]),
      _agents: new Map([['agent-1', { id: 'agent-1', agentName: 'A', roleName: 'Engineer' }]]),
      _agentTaskBriefs: new Map(),
      _conversationManager: { getConversation: () => [] },
      _agentLastActivityTime: new Map(),
      _taskWorkspaces: new Map(),
      org: { getAgent: () => ({ status: 'active' }) },
      bus: {
        clearQueue: (agentId: string) => {
          clearedQueues.push(agentId);
          return [];
        },
        send: (message: unknown) => {
          sentMessages.push(message);
          return { messageId: 'message-1' };
        },
      },
      abortAgentLlmCall: (agentId: string) => {
        abortedAgents.push(agentId);
        return { ok: true, aborted: true };
      },
    },
  };
}

describe('M1-003 agent and task control actions', () => {
  test('task cancel changes a running task to cancelled and clears owner runtime work', async () => {
    const fake = createTaskRuntime('running');
    const handler = new TaskAPIHandler(fake.runtime, {
      getMessagesByTaskId: () => [],
      getCustomName: () => null,
    });
    const res = createRes();

    await handler.cancelTask(createReq({ reason: '用户取消' }), res);
    await waitForResponse(res);

    expect(res.statusCode).toBe(200);
    expect(fake.taskState.status).toBe('cancelled');
    expect(fake.taskState.controlHistory.at(-1)).toMatchObject({
      action: 'cancel',
      fromStatus: 'running',
      toStatus: 'cancelled',
    });
    expect(fake.clearedQueues).toEqual(['agent-1']);
    expect(fake.abortedAgents).toEqual(['agent-1']);
    expect(res.json()).toMatchObject({
      ok: true,
      action: 'cancel',
      task: { status: 'cancelled' },
    });
  });

  test('task retry is rejected for running tasks with allowed action details', async () => {
    const fake = createTaskRuntime('running');
    const handler = new TaskAPIHandler(fake.runtime, {});
    const res = createRes();

    await handler.retryTask(createReq({}, '/api/tasks/task-1/retry'), res);
    await waitForResponse(res);

    expect(res.statusCode).toBe(409);
    expect(fake.taskState.status).toBe('running');
    expect(res.json()).toMatchObject({
      ok: false,
      error: 'task_not_retryable',
      currentStatus: 'running',
      allowedActions: ['cancel', 'pause'],
    });
  });

  test('task resume sends a continuation message to the owner', async () => {
    const fake = createTaskRuntime('paused');
    const handler = new TaskAPIHandler(fake.runtime, {
      getMessagesByTaskId: () => [],
      getCustomName: () => null,
    });
    const res = createRes();

    await handler.resumeTask(createReq({}, '/api/tasks/task-1/resume'), res);
    await waitForResponse(res);

    expect(res.statusCode).toBe(200);
    expect(fake.taskState.status).toBe('running');
    expect(fake.sentMessages).toHaveLength(1);
    expect(fake.sentMessages[0]).toMatchObject({
      to: 'agent-1',
      taskId: 'task-1',
      payload: { action: 'resume' },
    });
  });

  test('agent control state exposes unavailable reasons for system and terminated agents', () => {
    const server = new HTTPServer({
      society: {
        runtime: {
          org: {
            getAgent: (agentId: string) =>
              agentId === 'dead-agent' ? { status: 'terminated' } : null,
          },
          _agents: new Map(),
          getAgentComputeStatus: () => 'idle',
        },
      },
    });

    expect(server._getAgentControlState('root')).toMatchObject({
      allowedActions: ['pause'],
      unavailableReasons: { terminate: 'cannot_terminate_system_agent' },
    });
    expect(server._getAgentControlState('dead-agent')).toMatchObject({
      allowedActions: [],
      unavailableReasons: {
        pause: 'agent_already_terminated',
        resume: 'agent_already_terminated',
        terminate: 'agent_already_terminated',
      },
    });
  });

  test('agent pause aborts current LLM call without clearing pending queue', async () => {
    const clearedQueues: string[] = [];
    const abortedAgents: string[] = [];
    let computeStatus = 'idle';
    const orgAgent = { status: 'active' };
    const server = new HTTPServer({
      society: {
        runtime: {
          org: {
            getAgent: (agentId: string) => (agentId === 'agent-1' ? orgAgent : null),
            persist: async () => {},
          },
          _agents: new Map([['agent-1', { id: 'agent-1' }]]),
          getAgentComputeStatus: () => computeStatus,
          setAgentComputeStatus: (_agentId: string, status: string) => {
            computeStatus = status;
          },
          abortAgentLlmCall: (agentId: string) => {
            abortedAgents.push(agentId);
            return { ok: true, aborted: true };
          },
          bus: {
            clearQueue: (agentId: string) => {
              clearedQueues.push(agentId);
              return [];
            },
          },
        },
      },
    });
    const res = createRes();

    await server._handleAgentControlAction(
      createReq({ reason: '暂停但保留队列' }, '/api/agent/agent-1/pause'),
      'agent-1',
      'pause',
      res
    );
    await waitForResponse(res);

    expect(res.statusCode).toBe(200);
    expect(computeStatus).toBe('paused');
    expect(orgAgent.status).toBe('paused');
    expect(abortedAgents).toEqual(['agent-1']);
    expect(clearedQueues).toEqual([]);
    expect(res.json()).toMatchObject({
      ok: true,
      action: 'pause',
      status: 'paused',
      computeStatus: 'paused',
    });
  });

  test('agent terminate still clears pending queue', async () => {
    const clearedQueues: string[] = [];
    const orgAgent = { status: 'active' };
    const server = new HTTPServer({
      society: {
        runtime: {
          org: {
            getAgent: (agentId: string) => (agentId === 'agent-1' ? orgAgent : null),
            recordTermination: async () => ({ ok: true }),
          },
          _agents: new Map([['agent-1', { id: 'agent-1' }]]),
          _conversations: new Map(),
          _agentMetaById: new Map(),
          _agentLastActivityTime: new Map(),
          _idleWarningEmitted: new Set(),
          getAgentComputeStatus: () => 'idle',
          setAgentComputeStatus: () => {},
          abortAgentLlmCall: () => ({ ok: true, aborted: true }),
          bus: {
            clearQueue: (agentId: string) => {
              clearedQueues.push(agentId);
              return [];
            },
          },
        },
      },
    });
    const res = createRes();

    await server._handleAgentControlAction(
      createReq({ reason: '终止并清理' }, '/api/agent/agent-1/terminate'),
      'agent-1',
      'terminate',
      res
    );
    await waitForResponse(res);

    expect(res.statusCode).toBe(200);
    expect(clearedQueues).toEqual(['agent-1']);
    expect(res.json()).toMatchObject({
      ok: true,
      action: 'terminate',
    });
  });
});
