// @ts-nocheck
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskStateManager } from '../../src/platform/services/task/task_state_manager.ts';

describe('TaskStateManager task activity', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes touchTask for message, LLM, and tool activity updates', () => {
    const manager = new TaskStateManager('/tmp/agent-society-task-activity-test', {
      warn: vi.fn(),
      debug: vi.fn(),
      info: vi.fn(),
    });
    manager._persist = vi.fn(async () => undefined);

    vi.setSystemTime(new Date('2026-08-29T00:00:00.000Z'));
    manager.createTask('task-root', 'Root message', 'root', 'root');

    vi.setSystemTime(new Date('2026-08-29T00:01:00.000Z'));
    const touched = manager.touchTask('task-root');

    expect(touched).toMatchObject({
      id: 'task-root',
      lastActivityAt: '2026-08-29T00:01:00.000Z',
      updatedAt: '2026-08-29T00:01:00.000Z',
    });
  });

  it('returns null instead of throwing for an unknown task', () => {
    const manager = new TaskStateManager('/tmp/agent-society-task-activity-test', {
      warn: vi.fn(),
    });
    manager._persist = vi.fn(async () => undefined);

    expect(manager.touchTask('missing-task')).toBeNull();
  });
});
