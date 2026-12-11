/**
 * 任务调度器单元测试
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TaskScheduler, TaskPriority, TaskStatus } from '../../../src/platform/runtime/coordinator/task_scheduler.js';

describe('TaskScheduler', () => {
  let mockRuntime: any;
  let taskScheduler: TaskScheduler;

  beforeEach(() => {
    mockRuntime = {
      log: {
        info: vi.fn(),
        debug: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      }
    };

    taskScheduler = new TaskScheduler(mockRuntime, {
      maxConcurrentTasks: 10,
      defaultTimeout: 30000,
      checkInterval: 1000,
      enablePreemption: true
    });
  });

  afterEach(() => {
    taskScheduler.stop();
  });

  describe('addTask', () => {
    it('should add task to queue', () => {
      const task = taskScheduler.addTask({
        type: 'test_task',
        data: { foo: 'bar' }
      });

      expect(task).toBeDefined();
      expect(task.id).toBeDefined();
      expect(task.type).toBe('test_task');
      expect(task.priority).toBe(TaskPriority.NORMAL);
      expect(task.status).toBe(TaskStatus.PENDING);
    });

    it('should add task with custom priority', () => {
      const task = taskScheduler.addTask({
        type: 'high_priority_task',
        priority: TaskPriority.HIGH
      });

      expect(task.priority).toBe(TaskPriority.HIGH);
    });

    it('should sort tasks by priority', () => {
      taskScheduler.addTask({ type: 'low', priority: TaskPriority.LOW });
      taskScheduler.addTask({ type: 'urgent', priority: TaskPriority.URGENT });
      taskScheduler.addTask({ type: 'normal', priority: TaskPriority.NORMAL });

      const nextTask = taskScheduler.getNextTask();
      expect(nextTask?.priority).toBe(TaskPriority.URGENT);
    });
  });

  describe('getNextTask', () => {
    it('should return next task from queue', () => {
      taskScheduler.addTask({ type: 'task1' });
      taskScheduler.addTask({ type: 'task2' });

      const task = taskScheduler.getNextTask();
      expect(task).toBeDefined();
      expect(task?.type).toBe('task1');
      expect(task?.status).toBe(TaskStatus.RUNNING);
    });

    it('should return null when queue is empty', () => {
      const task = taskScheduler.getNextTask();
      expect(task).toBeNull();
    });

    it('should respect max concurrent tasks limit', () => {
      const scheduler = new TaskScheduler(mockRuntime, {
        maxConcurrentTasks: 2
      });

      scheduler.addTask({ type: 'task1' });
      scheduler.addTask({ type: 'task2' });
      scheduler.addTask({ type: 'task3' });

      const task1 = scheduler.getNextTask();
      const task2 = scheduler.getNextTask();
      const task3 = scheduler.getNextTask();

      expect(task1).toBeDefined();
      expect(task2).toBeDefined();
      expect(task3).toBeNull(); // 达到并发限制

      scheduler.stop();
    });
  });

  describe('completeTask', () => {
    it('should mark task as completed', () => {
      const task = taskScheduler.addTask({ type: 'task1' });
      taskScheduler.getNextTask(); // 移到运行中

      const result = taskScheduler.completeTask(task.id, { success: true });

      expect(result).toBe(true);
      const completedTask = taskScheduler.getTask(task.id);
      expect(completedTask?.status).toBe(TaskStatus.COMPLETED);
      expect(completedTask?.result).toEqual({ success: true });
    });

    it('should return false for non-existent task', () => {
      const result = taskScheduler.completeTask('non_existent', {});
      expect(result).toBe(false);
    });
  });

  describe('failTask', () => {
    it('should mark task as failed after max retries', () => {
      const task = taskScheduler.addTask({
        type: 'task1',
        maxRetries: 2
      });
      taskScheduler.getNextTask();

      // 第一次失败
      taskScheduler.failTask(task.id, new Error('Error 1'));
      let currentTask = taskScheduler.getTask(task.id);
      expect(currentTask?.status).toBe(TaskStatus.PENDING);
      expect(currentTask?.retryCount).toBe(1);

      // 第二次失败
      taskScheduler.getNextTask();
      taskScheduler.failTask(task.id, new Error('Error 2'));
      currentTask = taskScheduler.getTask(task.id);
      expect(currentTask?.status).toBe(TaskStatus.PENDING);
      expect(currentTask?.retryCount).toBe(2);

      // 第三次失败（达到最大重试次数）
      taskScheduler.getNextTask();
      taskScheduler.failTask(task.id, new Error('Error 3'));
      currentTask = taskScheduler.getTask(task.id);
      expect(currentTask?.status).toBe(TaskStatus.FAILED);
      expect(currentTask?.retryCount).toBe(2);
    });
  });

  describe('cancelTask', () => {
    it('should cancel pending task', () => {
      const task = taskScheduler.addTask({ type: 'task1' });

      const result = taskScheduler.cancelTask(task.id);

      expect(result).toBe(true);
      const cancelledTask = taskScheduler.getTask(task.id);
      expect(cancelledTask?.status).toBe(TaskStatus.CANCELLED);
    });

    it('should cancel running preemptible task', () => {
      const task = taskScheduler.addTask({
        type: 'task1',
        preemptible: true
      });
      taskScheduler.getNextTask();

      const result = taskScheduler.cancelTask(task.id);

      expect(result).toBe(true);
      const cancelledTask = taskScheduler.getTask(task.id);
      expect(cancelledTask?.status).toBe(TaskStatus.CANCELLED);
    });

    it('should not cancel non-preemptible running task', () => {
      const task = taskScheduler.addTask({
        type: 'task1',
        preemptible: false
      });
      taskScheduler.getNextTask();

      const result = taskScheduler.cancelTask(task.id);

      expect(result).toBe(false);
    });
  });

  describe('preemptTask', () => {
    it('should preempt running task', () => {
      const task = taskScheduler.addTask({
        type: 'task1',
        preemptible: true
      });
      taskScheduler.getNextTask();

      const result = taskScheduler.preemptTask(task.id);

      expect(result).toBe(true);
      const preemptedTask = taskScheduler.getTask(task.id);
      expect(preemptedTask?.status).toBe(TaskStatus.PENDING);
    });

    it('should return false for non-preemptible task', () => {
      const task = taskScheduler.addTask({
        type: 'task1',
        preemptible: false
      });
      taskScheduler.getNextTask();

      const result = taskScheduler.preemptTask(task.id);

      expect(result).toBe(false);
    });
  });

  describe('tryPreemptLowPriorityTask', () => {
    it('should preempt low priority task', () => {
      taskScheduler.addTask({
        type: 'low',
        priority: TaskPriority.LOW,
        preemptible: true
      });
      const lowTask = taskScheduler.getNextTask();

      const preemptedId = taskScheduler.tryPreemptLowPriorityTask(TaskPriority.NORMAL);

      expect(preemptedId).toBe(lowTask?.id);
    });

    it('should not preempt high priority task', () => {
      taskScheduler.addTask({
        type: 'high',
        priority: TaskPriority.HIGH,
        preemptible: true
      });
      taskScheduler.getNextTask();

      const preemptedId = taskScheduler.tryPreemptLowPriorityTask(TaskPriority.HIGH);

      expect(preemptedId).toBeNull();
    });
  });

  describe('getQueueStats', () => {
    it('should return queue statistics', () => {
      taskScheduler.addTask({ type: 'task1' });
      taskScheduler.addTask({ type: 'task2' });
      taskScheduler.getNextTask();

      const stats = taskScheduler.getQueueStats();

      expect(stats.pendingTasks).toBe(1);
      expect(stats.runningTasks).toBe(1);
      expect(stats.completedTasks).toBe(0);
      expect(stats.totalTasks).toBe(2);
    });
  });

  describe('event listeners', () => {
    it('should notify task start event', () => {
      const onStart = vi.fn();
      taskScheduler.addEventListener({ onTaskStart: onStart });

      taskScheduler.addTask({ type: 'task1' });
      taskScheduler.getNextTask();

      expect(onStart).toHaveBeenCalledTimes(1);
    });

    it('should notify task complete event', () => {
      const onComplete = vi.fn();
      taskScheduler.addEventListener({ onTaskComplete: onComplete });

      const task = taskScheduler.addTask({ type: 'task1' });
      taskScheduler.getNextTask();
      taskScheduler.completeTask(task.id);

      expect(onComplete).toHaveBeenCalledTimes(1);
    });

    it('should notify task fail event', () => {
      const onFail = vi.fn();
      taskScheduler.addEventListener({ onTaskFail: onFail });

      const task = taskScheduler.addTask({ type: 'task1', maxRetries: 0 });
      taskScheduler.getNextTask();
      taskScheduler.failTask(task.id, new Error('Test error'));

      expect(onFail).toHaveBeenCalledTimes(1);
    });
  });
});
