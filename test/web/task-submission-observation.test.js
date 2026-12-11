import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import {
  normalizeTask,
  normalizeTasksPayload,
  taskMatchesStatus,
} from '../../web/modern/src/services/api.ts';

const apiPath = 'web/modern/src/services/api.ts';
const tasksPagePath = 'web/modern/src/pages/Tasks.tsx';
const taskDetailPath = 'web/modern/src/components/tasks/TaskDetailModal.tsx';

describe('M1-002 task submission observation web flow', () => {
  test('normalizes submitted task detail with brief, owner chain, messages, and result summary', () => {
    const task = normalizeTask({
      id: 'task-1',
      objective: '提交需求后可观察',
      status: 'running',
      createdAt: '2026-07-04T02:00:00.000Z',
      updatedAt: '2026-07-04T02:01:00.000Z',
      taskBrief: {
        objective: '提交需求后可观察',
        inputs: '用户需求',
      },
      ownerChain: [
        { agentId: 'root', roleId: 'root', roleName: 'Root' },
        { agentId: 'agent-1', roleId: 'engineer', roleName: 'Engineer' },
      ],
      messages: [
        {
          id: 'msg-1',
          agentId: 'root',
          content: '已收到',
          timestamp: '2026-07-04T02:01:00.000Z',
          type: 'agent',
          taskId: 'task-1',
        },
      ],
      resultSummary: '已生成 1 个工件引用',
    });

    expect(task.status).toBe('active');
    expect(task.taskBrief?.inputs).toBe('用户需求');
    expect(task.ownerChain).toHaveLength(2);
    expect(task.messages).toHaveLength(1);
    expect(task.resultSummary).toBe('已生成 1 个工件引用');
    expect(taskMatchesStatus(task, 'running')).toBe(true);
  });

  test('normalizes task list payload from backend tasks response', () => {
    const payload = normalizeTasksPayload({
      tasks: [
        {
          id: 'task-2',
          name: '新任务',
          status: 'pending',
          createdAt: '2026-07-04T02:00:00.000Z',
        },
      ],
    });

    expect(payload.tasks).toHaveLength(1);
    expect(payload.tasks[0]).toMatchObject({
      id: 'task-2',
      name: '新任务',
      status: 'pending',
    });
  });

  test('tasks API exposes create and detail normalization contracts', async () => {
    const source = await readFile(apiPath, 'utf8');

    expect(source).toContain("request<unknown>('/tasks'");
    expect(source).toContain("method: 'POST'");
    expect(source).toContain('normalizeTask(response.data)');
    expect(source).toContain('TaskSubmissionResult');
  });

  test('Tasks page submits requirements, refreshes list, and opens created task detail', async () => {
    const source = await readFile(tasksPagePath, 'utf8');

    expect(source).toContain('handleSubmitRequirement');
    expect(source).toContain('tasksApi.create({ text })');
    expect(source).toContain('await loadTasks({ showLoading: false })');
    expect(source).toContain('setSelectedTask(createdTask)');
    expect(source).toContain('Submit Requirement');
    expect(source).toContain('任务数据加载失败');
  });

  test('Task detail modal renders loading, failure, brief, owner chain, messages, and summary states', async () => {
    const source = await readFile(taskDetailPath, 'utf8');

    expect(source).toContain('detailError');
    expect(source).toContain('任务详情加载失败');
    expect(source).toContain('Owner Chain');
    expect(source).toContain('Result Summary');
    expect(source).toContain('Recent Messages');
    expect(source).toContain('暂无可展示的任务消息');
    expect(source).toContain('Task Brief');
  });
});
