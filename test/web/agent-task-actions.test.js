import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { normalizeAgent, normalizeTask } from '../../web/modern/src/services/api.ts';

const apiPath = 'web/modern/src/services/api.ts';
const taskDetailPath = 'web/modern/src/components/tasks/TaskDetailModal.tsx';
const agentDetailPath = 'web/modern/src/components/agents/AgentDetailModal.tsx';
const agentListPath = 'web/modern/src/components/agents/AgentList.tsx';
const agentsPagePath = 'web/modern/src/pages/Agents.tsx';

describe('M1-003 agent task control web contracts', () => {
  test('normalizes available task and agent actions from backend responses', () => {
    const task = normalizeTask({
      id: 'task-1',
      status: 'paused',
      createdAt: '2026-07-04T02:00:00.000Z',
      availableActions: ['resume', 'cancel'],
    });
    const agent = normalizeAgent({
      id: 'agent-1',
      status: 'paused',
      availableActions: ['resume', 'terminate'],
      unavailableReasons: { pause: 'agent_already_paused' },
    });

    expect(task.availableActions).toEqual(['resume', 'cancel']);
    expect(agent.availableActions).toEqual(['resume', 'terminate']);
    expect(agent.unavailableReasons).toMatchObject({
      pause: 'agent_already_paused',
    });
  });

  test('API service exposes task and agent control endpoints', async () => {
    const source = await readFile(apiPath, 'utf8');

    expect(source).toContain('TaskControlResult');
    expect(source).toContain('AgentControlResult');
    expect(source).toContain('`/tasks/${taskId}/pause`');
    expect(source).toContain('`/tasks/${taskId}/resume`');
    expect(source).toContain('`/tasks/${taskId}/retry`');
    expect(source).toContain('`/agent/${encodeURIComponent(agentId)}/pause`');
    expect(source).toContain('`/agent/${encodeURIComponent(agentId)}/terminate`');
    expect(source).toContain("data.message || data.error || 'An error occurred'");
  });

  test('task detail modal gates actions by availableActions and confirms control requests', async () => {
    const source = await readFile(taskDetailPath, 'utf8');

    expect(source).toContain('availableActions.has');
    expect(source).toContain("runTaskControl('pause')");
    expect(source).toContain("runTaskControl('resume')");
    expect(source).toContain("runTaskControl('retry')");
    expect(source).toContain("runTaskControl('cancel')");
    expect(source).toContain('window.confirm');
    expect(source).toContain('操作失败');
    expect(source).not.toContain('window.location.reload()');
  });

  test('agent detail modal shows pause, resume, terminate and unavailable reasons', async () => {
    const source = await readFile(agentDetailPath, 'utf8');

    expect(source).toContain("runAgentAction('pause')");
    expect(source).toContain("runAgentAction('resume')");
    expect(source).toContain("runAgentAction('terminate')");
    expect(source).toContain('unavailableReasons[action]');
    expect(source).toContain('window.confirm');
    expect(source).toContain('发送消息不属于 M1-003 控制动作范围');
  });

  test('agent list and page refresh after modal control actions', async () => {
    const [listSource, pageSource] = await Promise.all([
      readFile(agentListPath, 'utf8'),
      readFile(agentsPagePath, 'utf8'),
    ]);

    expect(pageSource).toContain('onRefresh={() => loadAgents(false)}');
    expect(listSource).toContain('onChanged={onRefresh}');
  });
});
