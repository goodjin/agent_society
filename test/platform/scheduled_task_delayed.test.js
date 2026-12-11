/**
 * 延迟任务功能测试
 */

import { describe, expect, test } from "bun:test";
import { ScheduledTaskService } from "../src/platform/services/scheduling/scheduled_task_service.ts";

describe("ScheduledTaskService - 延迟任务功能", () => {
  test("scheduleDelayedTask - 使用delayMs成功调度", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    // Mock messageBus
    service.setMessageBus({
      send: (message) => {
        // Mock implementation
      }
    });

    const result = service.scheduleDelayedTask({
      targetAgentId: 'agent-1',
      delayMs: 1000,
      message: { type: 'test', data: 'hello' }
    });

    expect(result.success).toBe(true);
    expect(result.scheduleId).toBeTruthy();
    expect(result.executeAt).toBeTruthy();
    expect(service.delayedTasks.size).toBe(1);

    // 清理
    service.cancelDelayedTask(result.scheduleId);
  });

  test("scheduleDelayedTask - 使用executeAt成功调度", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    service.setMessageBus({
      send: (message) => {}
    });

    const futureTime = new Date(Date.now() + 5000).toISOString();
    const result = service.scheduleDelayedTask({
      targetAgentId: 'agent-2',
      executeAt: futureTime,
      message: { type: 'test', data: 'world' }
    });

    expect(result.success).toBe(true);
    expect(result.scheduleId).toBeTruthy();
    expect(service.delayedTasks.size).toBe(1);

    // 清理
    service.cancelDelayedTask(result.scheduleId);
  });

  test("scheduleDelayedTask - 缺少必需参数", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    // 缺少 targetAgentId
    const result1 = service.scheduleDelayedTask({
      delayMs: 1000,
      message: { type: 'test' }
    });
    expect(result1.success).toBe(false);
    expect(result1.error).toContain('targetAgentId');

    // 缺少 message
    const result2 = service.scheduleDelayedTask({
      targetAgentId: 'agent-1',
      delayMs: 1000
    });
    expect(result2.success).toBe(false);
    expect(result2.error).toContain('message');
  });

  test("scheduleDelayedTask - 没有指定时间", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    const result = service.scheduleDelayedTask({
      targetAgentId: 'agent-1',
      message: { type: 'test' }
    });
    
    expect(result.success).toBe(false);
    expect(result.error).toContain('delayMs or executeAt');
  });

  test("scheduleDelayedTask - 过去时间", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    const pastTime = new Date(Date.now() - 1000).toISOString();
    const result = service.scheduleDelayedTask({
      targetAgentId: 'agent-1',
      executeAt: pastTime,
      message: { type: 'test' }
    });
    
    expect(result.success).toBe(false);
    expect(result.error).toContain('future');
  });

  test("cancelDelayedTask - 成功取消", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    service.setMessageBus({ send: () => {} });
    
    const scheduleResult = service.scheduleDelayedTask({
      targetAgentId: 'agent-1',
      delayMs: 10000,
      message: { type: 'test' }
    });
    
    expect(scheduleResult.success).toBe(true);
    expect(service.delayedTasks.size).toBe(1);
    
    const cancelResult = service.cancelDelayedTask(scheduleResult.scheduleId);
    
    expect(cancelResult.success).toBe(true);
    expect(service.delayedTasks.size).toBe(0);
  });

  test("cancelDelayedTask - 任务不存在", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    const result = service.cancelDelayedTask('non-existent-id');
    
    expect(result.success).toBe(false);
    expect(result.error).toContain('not found');
  });

  test("getDelayedTask - 成功获取", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    service.setMessageBus({ send: () => {} });
    
    const scheduleResult = service.scheduleDelayedTask({
      targetAgentId: 'agent-1',
      delayMs: 10000,
      message: { type: 'test', data: 'hello' }
    });
    
    const task = service.getDelayedTask(scheduleResult.scheduleId);
    
    expect(task).not.toBeNull();
    expect(task.id).toBe(scheduleResult.scheduleId);
    expect(task.targetAgentId).toBe('agent-1');
    expect(task.executeAt).toBeTruthy();

    // 清理
    service.cancelDelayedTask(scheduleResult.scheduleId);
  });

  test("getDelayedTask - 任务不存在", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    const task = service.getDelayedTask('non-existent-id');
    
    expect(task).toBeNull();
  });

  test("listDelayedTasks - 列出所有延迟任务", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    service.setMessageBus({ send: () => {} });
    
    // 创建多个延迟任务
    const task1 = service.scheduleDelayedTask({
      targetAgentId: 'agent-1',
      delayMs: 10000,
      message: { type: 'test1' }
    });
    
    const task2 = service.scheduleDelayedTask({
      targetAgentId: 'agent-2',
      delayMs: 15000,
      message: { type: 'test2' }
    });
    
    const tasks = service.listDelayedTasks();
    
    expect(tasks.length).toBe(2);
    expect(tasks[0].targetAgentId).toBe('agent-1');
    expect(tasks[1].targetAgentId).toBe('agent-2');

    // 清理
    service.cancelDelayedTask(task1.scheduleId);
    service.cancelDelayedTask(task2.scheduleId);
  });

  test("autoDelete=false - 任务执行后保留", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    service.setMessageBus({ send: () => {} });
    
    const result = service.scheduleDelayedTask({
      targetAgentId: 'agent-1',
      delayMs: 10000,
      message: { type: 'test' },
      autoDelete: false
    });
    
    expect(result.success).toBe(true);
    
    const task = service.getDelayedTask(result.scheduleId);
    expect(task.autoDelete).toBe(false);

    // 清理
    service.cancelDelayedTask(result.scheduleId);
  });

  test("close() - 清除所有延迟任务", async () => {
    const service = new ScheduledTaskService({ logger: console });
    
    service.setMessageBus({ send: () => {} });
    
    // 创建多个延迟任务
    const task1 = service.scheduleDelayedTask({
      targetAgentId: 'agent-1',
      delayMs: 10000,
      message: { type: 'test1' }
    });
    
    const task2 = service.scheduleDelayedTask({
      targetAgentId: 'agent-2',
      delayMs: 15000,
      message: { type: 'test2' }
    });
    
    expect(service.delayedTasks.size).toBe(2);
    
    // 关闭服务
    await service.close();
    
    expect(service.delayedTasks.size).toBe(0);
  });
});
