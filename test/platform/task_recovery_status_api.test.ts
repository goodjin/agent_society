import { describe, expect, test } from 'bun:test';
import { TaskAPIHandler } from '../../src/platform/routes/task_api_handler.ts';
import { TaskRecoveryService } from '../../src/platform/services/task/task_recovery_service.ts';

function createRes() {
  let statusCode = 0;
  let payload = '';
  return {
    headersSent: false,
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
    raw() {
      return payload;
    },
    get statusCode() {
      return statusCode;
    },
  };
}

describe('M3 task recovery status API', () => {
  test('returns recovery decisions and counts without leaking task body or checkpoint payload', () => {
    const runtime: any = {
      taskStateManager: {
        getIncompleteTasks: () => [
          {
            id: 'task-auto',
            status: 'pending',
            ownerAgentId: 'agent-1',
            objective: 'SECRET_OBJECTIVE_SHOULD_NOT_LEAK',
            progress: { current: 'SECRET_PROGRESS_SHOULD_NOT_LEAK' },
            checkpoint: {
              checkpointId: 'ckpt-auto',
              summary: 'SECRET_CHECKPOINT_SUMMARY_TOKEN',
              canResume: true,
              createdAt: '2026-07-04T06:10:00.000Z',
              payload: 'SECRET_TOOL_RESULT_SHOULD_NOT_LEAK',
              fullState: 'SECRET_LLM_TEXT_SHOULD_NOT_LEAK',
            },
            metadata: { recovery: { decision: 'auto_start', autoExecutable: true } },
          },
          {
            id: 'task-waiting',
            status: 'waiting',
            ownerAgentId: 'agent-1',
            metadata: { recovery: { decision: 'resume_waiting', autoExecutable: false } },
            checkpoint: null,
          },
          {
            id: 'task-blocked',
            status: 'pending',
            ownerAgentId: 'missing-agent',
            metadata: {
              recovery: {
                decision: 'owner_unavailable',
                recoverable: false,
                autoExecutable: false,
                reason: 'role_missing',
                blockedReason: 'role_missing',
              },
            },
            checkpoint: {
              checkpointId: 'ckpt-safe',
              summary: 'SECRET_CHECKPOINT_SUMMARY_TOKEN',
              canResume: true,
              createdAt: '2026-07-04T06:10:00.000Z',
            },
          },
        ],
      },
    };
    runtime.taskRecoveryService = new TaskRecoveryService({
      runtime,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
      config: {},
    });
    const handler = new TaskAPIHandler(runtime, {});
    const res = createRes();

    handler.getRecoveryStatus({ url: '/api/tasks/recovery/status' }, res);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      service: {
        isRunning: false,
        incompleteTaskCount: 3,
        notifiedTaskCount: 0,
        autoExecutableCount: 1,
        waitingCount: 1,
        pausedCount: 0,
        blockedCount: 1,
        needsDecisionCount: 0,
      },
      tasks: [
        {
          id: 'task-auto',
          status: 'pending',
          decision: 'auto_start',
          recoverable: true,
          autoExecutable: true,
          reason: 'pending_safe_to_start',
          ownerAgentId: 'agent-1',
          checkpoint: {
            checkpointId: 'ckpt-auto',
            canResume: true,
            createdAt: '2026-07-04T06:10:00.000Z',
          },
          blockedReason: null,
          lastEvaluatedAt: null,
          lastNotifiedAt: null,
        },
        {
          id: 'task-waiting',
          status: 'waiting',
          decision: 'resume_waiting',
          recoverable: true,
          autoExecutable: false,
          reason: 'waiting_resume_listener',
          ownerAgentId: 'agent-1',
          checkpoint: null,
          blockedReason: null,
          lastEvaluatedAt: null,
          lastNotifiedAt: null,
        },
        {
          id: 'task-blocked',
          status: 'pending',
          decision: 'owner_unavailable',
          recoverable: false,
          autoExecutable: false,
          reason: 'role_missing',
          ownerAgentId: 'missing-agent',
          checkpoint: {
            checkpointId: 'ckpt-safe',
            canResume: true,
            createdAt: '2026-07-04T06:10:00.000Z',
          },
          blockedReason: 'role_missing',
          lastEvaluatedAt: null,
          lastNotifiedAt: null,
        },
      ],
    });
    expect(res.raw()).not.toContain('SECRET_OBJECTIVE_SHOULD_NOT_LEAK');
    expect(res.raw()).not.toContain('SECRET_PROGRESS_SHOULD_NOT_LEAK');
    expect(res.raw()).not.toContain('SECRET_TOOL_RESULT_SHOULD_NOT_LEAK');
    expect(res.raw()).not.toContain('SECRET_LLM_TEXT_SHOULD_NOT_LEAK');
    expect(res.raw()).not.toContain('SECRET_CHECKPOINT_SUMMARY_TOKEN');
    expect(res.raw()).not.toContain('payload');
    expect(res.raw()).not.toContain('fullState');
  });

  test('returns 503 when recovery service is unavailable', () => {
    const handler = new TaskAPIHandler({}, {});
    const res = createRes();

    handler.getRecoveryStatus({ url: '/api/tasks/recovery/status' }, res);

    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: '任务恢复服务未启用' });
  });
});
