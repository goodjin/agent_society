import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  TASK_STATUSES,
  TASK_STATUS_MODEL,
  isIncompleteTaskStatus,
  isTerminalTaskStatus,
  isRecoverableTaskStatus,
  TaskStateManager,
} from '../../src/platform/services/task/task_state_manager.ts';
import { TASK_API_STATUS_MAP, TaskAPIHandler } from '../../src/platform/routes/task_api_handler.ts';

const tempDirs: string[] = [];

async function createManager() {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'agent-society-task-state-'));
  tempDirs.push(dataDir);

  const manager = new TaskStateManager(dataDir, {
    info: () => {},
    warn: () => {},
    debug: () => {},
    error: () => {},
  });
  await manager.initialize();
  return manager;
}

function createCaptureResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(statusCode: number, headers: Record<string, string>) {
      this.statusCode = statusCode;
      this.headers = headers;
    },
    end(body: string) {
      this.body = body;
    },
  };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('GAP-005 task state acceptance', () => {
  test('covers the canonical PRD task status set', () => {
    expect([...TASK_STATUSES]).toEqual([
      'pending',
      'running',
      'waiting',
      'paused',
      'completed',
      'failed',
      'cancelled',
      'timeout',
    ]);
    expect(Object.keys(TASK_STATUS_MODEL)).toEqual([...TASK_STATUSES]);
  });

  test('supports normal flow: pending -> running -> completed', async () => {
    const manager = await createManager();
    const created = manager.createTask('task-normal', '正常状态流转', 'agent-1', 'role-1');

    expect(created.status).toBe('pending');
    expect(manager.startTask('task-normal')?.status).toBe('running');
    expect(manager.completeTask('task-normal')?.status).toBe('completed');
    expect(manager.getTask('task-normal')?.progress.percentage).toBe(100);
    expect(manager.getIncompleteTasks()).toHaveLength(0);
  });

  test('supports failure flow: running -> failed', async () => {
    const manager = await createManager();
    manager.createTask('task-failure', '失败状态流转', 'agent-1', 'role-1');

    expect(manager.startTask('task-failure')?.status).toBe('running');
    const failed = manager.failTask('task-failure', new Error('execution failed'));

    expect(failed?.status).toBe('failed');
    expect(failed?.error.message).toBe('execution failed');
    expect(manager.getIncompleteTasks()).toHaveLength(0);
  });

  test('classifies incomplete, terminal, and recoverable states consistently', async () => {
    const manager = await createManager();
    const incompleteStatuses = ['pending', 'running', 'waiting', 'paused'];
    const terminalStatuses = ['completed', 'failed', 'cancelled', 'timeout'];

    for (const status of TASK_STATUSES) {
      manager.createTask(`task-${status}`, `${status} 状态任务`, 'agent-1', 'role-1');
      manager.updateTask(`task-${status}`, { status });
    }

    expect(
      manager
        .getIncompleteTasks()
        .map((task) => task.status)
        .sort()
    ).toEqual(incompleteStatuses.sort());

    for (const status of incompleteStatuses) {
      expect(isIncompleteTaskStatus(status)).toBe(true);
      expect(isRecoverableTaskStatus(status)).toBe(true);
      expect(isTerminalTaskStatus(status)).toBe(false);
    }

    for (const status of terminalStatuses) {
      expect(isIncompleteTaskStatus(status)).toBe(false);
      expect(isRecoverableTaskStatus(status)).toBe(false);
      expect(isTerminalTaskStatus(status)).toBe(true);
    }
  });

  test('keeps running as the internal state while exposing active for task list API compatibility', async () => {
    const manager = await createManager();
    manager.createTask('task-api', 'API 状态映射', 'agent-1', 'role-1');
    manager.startTask('task-api', { activeAgentId: 'agent-1' });

    const runtime = {
      taskStateManager: manager,
      artifacts: { listArtifacts: async () => [] },
      _agents: new Map([['agent-1', { agentName: '执行智能体', roleName: 'worker' }]]),
      org: { getAgent: () => ({ status: 'active', roleName: 'worker' }) },
      _rootTaskAgentByTaskId: new Map(),
    };
    const handler = new TaskAPIHandler(runtime, { getCustomName: () => null });
    const res = createCaptureResponse();

    await handler.getTasks({}, res);

    const body = JSON.parse(res.body);
    expect(manager.getTask('task-api')?.status).toBe('running');
    expect(TASK_API_STATUS_MAP.running).toBe('active');
    expect(body.tasks).toHaveLength(1);
    expect(body.tasks[0].status).toBe('active');
  });
});
