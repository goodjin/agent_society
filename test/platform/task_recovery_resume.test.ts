import { describe, expect, test } from 'bun:test';
import { TaskRecoveryService } from '../../src/platform/services/task/task_recovery_service.ts';

function createTask(overrides: Record<string, unknown> = {}) {
  return {
    id: 'task-1',
    objective: 'SECRET_OBJECTIVE_SHOULD_NOT_BE_SENT',
    status: 'pending',
    entryAgentId: 'agent-1',
    entryAgentRoleId: 'engineer',
    ownerAgentId: 'agent-1',
    ownerRoleId: 'engineer',
    createdAt: '2026-07-04T06:00:00.000Z',
    updatedAt: '2026-07-04T06:00:00.000Z',
    progress: { percentage: 10, currentItem: 'SECRET_PROGRESS_SHOULD_NOT_BE_SENT' },
    metadata: { preserved: true },
    ...overrides,
  };
}

function createRuntime(
  tasks: Array<Record<string, unknown>>,
  options: Record<string, unknown> = {}
) {
  const sentMessages: any[] = [];
  const taskMap = new Map(tasks.map((task) => [task.id, task]));
  const loadedAgents = new Map<string, unknown>(
    options.loaded === false ? [] : [['agent-1', { id: 'agent-1', agentName: 'Owner' }]]
  );
  let loadCount = 0;

  const runtime: any = {
    _agents: loadedAgents,
    org: {
      getAgent: (agentId: string) => (agentId === 'agent-1' ? { roleName: 'Engineer' } : null),
    },
    _agentManager: {
      getAgentLifecycleView: (agentId: string) => {
        if (options.unrecoverableOwner) {
          return { id: agentId, recoverable: false, recoveryStatus: 'role_missing' };
        }
        return { id: agentId, recoverable: true, recoveryStatus: 'state_missing' };
      },
      getAgentOrLoad: async (agentId: string) => {
        loadCount += 1;
        if (options.unrecoverableOwner) {
          return null;
        }
        const agent = { id: agentId, agentName: 'Loaded owner' };
        loadedAgents.set(agentId, agent);
        return agent;
      },
    },
    taskStateManager: {
      getIncompleteTasks: () =>
        Array.from(taskMap.values()).filter((task: any) =>
          ['pending', 'running', 'waiting', 'paused'].includes(task.status)
        ),
      getTask: (taskId: string) => taskMap.get(taskId),
      updateTask: (taskId: string, updates: Record<string, unknown>) => {
        const task = taskMap.get(taskId);
        if (!task) {
          return null;
        }
        Object.assign(task, updates, { updatedAt: '2026-07-04T06:30:00.000Z' });
        return task;
      },
    },
    bus: {
      send: async (message: unknown) => {
        sentMessages.push(message);
        return { messageId: `message-${sentMessages.length}` };
      },
    },
  };

  return {
    runtime,
    sentMessages,
    taskMap,
    get loadCount() {
      return loadCount;
    },
  };
}

function createService(runtime: any) {
  return new TaskRecoveryService({
    runtime,
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    config: {},
  });
}

describe('M3 task recovery decisions', () => {
  test('pending and waiting tasks send structured recovery notifications', async () => {
    const pending = createTask({ id: 'task-pending', status: 'pending' });
    const waiting = createTask({ id: 'task-waiting', status: 'waiting' });
    const fake = createRuntime([pending, waiting]);
    const service: any = createService(fake.runtime);

    await service._checkIncompleteTasks();

    expect(fake.sentMessages).toHaveLength(2);
    expect(fake.sentMessages.map((message) => message.payload.decision).sort()).toEqual([
      'auto_start',
      'resume_waiting',
    ]);
    expect(pending.metadata).toMatchObject({
      preserved: true,
      recovery: { decision: 'auto_start', autoExecutable: true },
    });
    expect(waiting.metadata).toMatchObject({
      recovery: { decision: 'resume_waiting', autoExecutable: false },
    });
  });

  test('paused and running without checkpoint are recorded but not auto-notified', async () => {
    const paused = createTask({ id: 'task-paused', status: 'paused' });
    const running = createTask({ id: 'task-running', status: 'running' });
    const fake = createRuntime([paused, running]);
    const service: any = createService(fake.runtime);

    await service._checkIncompleteTasks();

    expect(fake.sentMessages).toHaveLength(0);
    expect(paused.metadata.recovery).toMatchObject({
      decision: 'keep_paused',
      reason: 'paused_by_user',
      autoExecutable: false,
    });
    expect(running.metadata.recovery).toMatchObject({
      decision: 'needs_recovery_decision',
      reason: 'running_without_checkpoint',
      autoExecutable: false,
    });
  });

  test('running task with resumable checkpoint sends only safe checkpoint summary', async () => {
    const task = createTask({
      id: 'task-checkpoint',
      status: 'running',
      checkpoint: {
        checkpointId: 'ckpt-1',
        summary: 'SECRET_CHECKPOINT_SUMMARY_TOKEN',
        canResume: true,
        createdAt: '2026-07-04T06:10:00.000Z',
        payload: 'SECRET_CHECKPOINT_PAYLOAD',
        fullState: 'SECRET_FULL_STATE',
      },
    });
    const fake = createRuntime([task]);
    const service: any = createService(fake.runtime);

    await service._checkIncompleteTasks();

    expect(fake.sentMessages).toHaveLength(1);
    expect(fake.sentMessages[0].payload).toMatchObject({
      type: 'task_recovery_notification',
      taskId: 'task-checkpoint',
      decision: 'resume_from_checkpoint',
      checkpoint: {
        checkpointId: 'ckpt-1',
        canResume: true,
        createdAt: '2026-07-04T06:10:00.000Z',
      },
    });
    expect(JSON.stringify(fake.sentMessages[0])).not.toContain('SECRET_CHECKPOINT_SUMMARY_TOKEN');
    expect(JSON.stringify(fake.sentMessages[0])).not.toContain('SECRET_CHECKPOINT_PAYLOAD');
    expect(JSON.stringify(fake.sentMessages[0])).not.toContain('SECRET_FULL_STATE');
  });

  test('unloaded owner is loaded before notification, unrecoverable owner is blocked', async () => {
    const recoverable = createTask({ id: 'task-recover-owner', status: 'pending' });
    const fake = createRuntime([recoverable], { loaded: false });
    const service: any = createService(fake.runtime);

    await service._checkIncompleteTasks();

    expect(fake.loadCount).toBe(1);
    expect(fake.sentMessages).toHaveLength(1);
    expect(recoverable.metadata.recovery).toMatchObject({ decision: 'auto_start' });

    const blocked = createTask({ id: 'task-blocked', status: 'pending' });
    const blockedFake = createRuntime([blocked], { loaded: false, unrecoverableOwner: true });
    const blockedService: any = createService(blockedFake.runtime);

    await blockedService._checkIncompleteTasks();

    expect(blockedFake.sentMessages).toHaveLength(0);
    expect(blocked.metadata.recovery).toMatchObject({
      decision: 'owner_unavailable',
      recoverable: false,
      blockedReason: 'role_missing',
    });
  });
});
