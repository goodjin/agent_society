/**
 * 任务恢复机制使用示例
 * 演示如何使用 MessageStore、ProcessedMessageTracker 和 TaskStateManager
 */

import { MessageStore } from '../src/platform/services/message/message_store.js';
import { ProcessedMessageTracker } from '../src/platform/services/message/processed_message_tracker.js';
import { TaskStateManager } from '../src/platform/services/task/task_state_manager.js';
import { randomUUID } from 'node:crypto';

// 创建 logger（简化版）
const logger = {
  info: (msg, data) => console.log(`[INFO] ${msg}`, data || ''),
  warn: (msg, data) => console.warn(`[WARN] ${msg}`, data || ''),
  error: (msg, data) => console.error(`[ERROR] ${msg}`, data || ''),
  debug: (msg, data) => console.log(`[DEBUG] ${msg}`, data || '')
};

async function example1() {
  console.log('\n========== 示例 1: 消息队列持久化 ==========\n');

  // 假设这是你的运行时目录
  const runtimeDir = 'agent-society-data';

  // 1. 创建 MessageStore
  const messageStore = new MessageStore(runtimeDir, logger);
  await messageStore.initialize();

  // 2. 模拟消息队列
  const queues = new Map([
    ['agent-developer-1', [
      {
        id: randomUUID(),
        to: 'agent-developer-1',
        from: 'root',
        taskId: randomUUID(),
        payload: { text: '创建一个Python脚本来处理数据' },
        createdAt: new Date().toISOString()
      }
    ]],
    ['agent-tester-1', [
      {
        id: randomUUID(),
        to: 'agent-tester-1',
        from: 'agent-developer-1',
        taskId: randomUUID(),
        payload: { text: '请测试这个脚本' },
        createdAt: new Date().toISOString()
      }
    ]]
  ]);

  // 3. 立即保存（关键操作）
  await messageStore.saveNow(queues, []);
  console.log('✓ 消息队列已保存');

  // 4. 系统重启后恢复
  const restored = await messageStore.load();
  console.log('✓ 消息队列已恢复', {
    queueCount: Object.keys(restored.queues).length
  });

  // 5. 正常关闭时清空
  await messageStore.clear();
  console.log('✓ 消息队列已清空');
}

async function example2() {
  console.log('\n========== 示例 2: 消息去重机制 ==========\n');

  const runtimeDir = 'agent-society-data';

  // 1. 创建 ProcessedMessageTracker
  const tracker = new ProcessedMessageTracker(runtimeDir, logger);
  await tracker.initialize();

  // 2. 模拟处理消息
  const messageId1 = randomUUID();
  const messageId2 = randomUUID();

  // 标记为已处理
  await tracker.markAsProcessed(messageId1, 'agent-1');
  console.log('✓ 消息1已标记为已处理');

  // 3. 检查是否已处理
  if (tracker.isProcessed(messageId1)) {
    console.log('✓ 消息1已处理，跳过重复处理');
  }

  if (!tracker.isProcessed(messageId2)) {
    console.log('✓ 消息2未处理，可以处理');
  }

  // 4. 批量标记
  await tracker.markManyAsProcessed([
    { id: messageId2, agentId: 'agent-1' },
    { id: randomUUID(), agentId: 'agent-2' }
  ]);
  console.log('✓ 批量标记完成');

  // 5. 获取统计信息
  const stats = tracker.getStats();
  console.log('✓ 统计信息', stats);

  // 6. 清理旧记录（防止无限增长）
  await tracker.cleanup(10000); // 保留最近10000条
  console.log('✓ 旧记录已清理');
}

async function example3() {
  console.log('\n========== 示例 3: 任务状态管理 ==========\n');

  const runtimeDir = 'agent-society-data';

  // 1. 创建 TaskStateManager
  const taskManager = new TaskStateManager(runtimeDir, logger);
  await taskManager.initialize();

  // 2. 创建任务
  const taskId = randomUUID();
  const task = taskManager.createTask(
    taskId,
    '创建一个Python脚本来处理CSV数据并生成报告',
    'agent-developer-1',
    'developer',
    {
      workspacePath: '/workspace/project-1',
      progress: {
        percentage: 0,
        currentItem: '待开始',
        totalItems: 100
      }
    }
  );
  console.log('✓ 任务已创建', { id: task.id, status: task.status });

  // 3. 开始任务
  taskManager.startTask(taskId, { subStatus: 'coding.analyzing' });
  console.log('✓ 任务已开始', { status: taskManager.getTask(taskId).status });

  // 4. 更新进度
  taskManager.updateProgress(taskId, {
    percentage: 25,
    currentItem: '正在分析数据结构',
    completedItems: 25
  });
  console.log('✓ 进度已更新', taskManager.getTask(taskId).progress);

  // 5. 设置检查点（可以随时恢复）
  await taskManager.setCheckpoint(taskId, {
    summary: '数据分析完成，开始编写脚本',
    data: {
      dataFields: ['id', 'name', 'value'],
      rowCount: 1000
    },
    canResume: true
  });
  console.log('✓ 检查点已设置', taskManager.getTask(taskId).checkpoint.summary);

  // 6. 继续更新进度
  taskManager.updateProgress(taskId, {
    percentage: 50,
    currentItem: '正在编写Python脚本',
    completedItems: 50
  });

  // 7. 再设置一个检查点
  await taskManager.setCheckpoint(taskId, {
    summary: '脚本编写完成，开始测试',
    data: {
      scriptPath: '/workspace/project-1/process_data.py',
      linesWritten: 150
    },
    canResume: true
  });
  console.log('✓ 检查点已更新', taskManager.getTask(taskId).checkpoint.summary);

  // 8. 完成任务
  taskManager.completeTask(taskId, {
    scriptPath: '/workspace/project-1/process_data.py',
    executionTime: 120000
  });
  console.log('✓ 任务已完成', { status: taskManager.getTask(taskId).status });

  // 9. 查询未完成任务
  const incompleteTasks = taskManager.getIncompleteTasks();
  console.log('✓ 未完成任务数量', incompleteTasks.length);

  // 10. 查询可恢复任务
  const resumableTasks = taskManager.getResumableTasks();
  console.log('✓ 可恢复任务数量', resumableTasks.length);

  // 11. 获取统计信息
  const stats = taskManager.getStats();
  console.log('✓ 任务统计', stats);
}

async function example4() {
  console.log('\n========== 示例 4: 完整的工作流程 ==========\n');

  const runtimeDir = 'agent-society-data';

  // 初始化所有服务
  const messageStore = new MessageStore(runtimeDir, logger);
  await messageStore.initialize();

  const processedTracker = new ProcessedMessageTracker(runtimeDir, logger);
  await processedTracker.initialize();

  const taskManager = new TaskStateManager(runtimeDir, logger);
  await taskManager.initialize();

  // 1. 创建任务
  const taskId = randomUUID();
  const task = taskManager.createTask(
    taskId,
    '处理数据并生成报告',
    'agent-developer-1',
    'developer'
  );
  console.log('✓ 步骤1: 任务已创建');

  // 2. 模拟发送消息
  const messageId = randomUUID();
  const queues = new Map([
    ['agent-developer-1', [{
      id: messageId,
      to: 'agent-developer-1',
      from: 'root',
      taskId: taskId,
      payload: { text: '开始处理数据' },
      createdAt: new Date().toISOString()
    }]]
  ]);
  await messageStore.saveNow(queues, []);
  console.log('✓ 步骤2: 消息已保存');

  // 3. 模拟消息处理
  if (!processedTracker.isProcessed(messageId)) {
    await processedTracker.markAsProcessed(messageId, 'agent-developer-1');
    console.log('✓ 步骤3: 消息已处理');
  }

  // 4. 更新任务进度
  taskManager.updateProgress(taskId, {
    percentage: 30,
    currentItem: '正在处理数据'
  });
  console.log('✓ 步骤4: 任务进度已更新');

  // 5. 设置检查点
  await taskManager.setCheckpoint(taskId, {
    summary: '数据处理完成',
    data: { processedRecords: 500 },
    canResume: true
  });
  console.log('✓ 步骤5: 检查点已设置');

  // 6. 系统重启后恢复
  console.log('\n--- 模拟系统重启 ---\n');

  // 重新加载
  await messageStore.initialize();
  await processedTracker.initialize();
  await taskManager.initialize();

  // 恢复消息队列
  const restoredMessages = await messageStore.load();
  console.log('✓ 恢复: 消息队列已加载', {
    queueCount: Object.keys(restoredMessages.queues).length
  });

  // 检查消息是否已处理
  if (processedTracker.isProcessed(messageId)) {
    console.log('✓ 恢复: 消息已处理，跳过');
  }

  // 恢复任务状态
  const restoredTask = taskManager.getTask(taskId);
  console.log('✓ 恢复: 任务状态已加载', {
    status: restoredTask.status,
    progress: restoredTask.progress.percentage,
    checkpoint: restoredTask.checkpoint?.summary
  });

  // 7. 从检查点继续
  if (restoredTask.checkpoint?.canResume) {
    console.log('✓ 恢复: 任务可以从检查点继续');
    console.log('  - 检查点数据:', restoredTask.checkpoint.data);
  }

  // 8. 完成任务
  taskManager.completeTask(taskId, { totalRecords: 1000 });
  console.log('✓ 步骤8: 任务已完成');

  // 9. 正常关闭时清空消息队列
  await messageStore.clear();
  console.log('✓ 步骤9: 消息队列已清空');
}

// 运行所有示例
async function runAllExamples() {
  try {
    await example1();
    await example2();
    await example3();
    await example4();

    console.log('\n========== 所有示例运行完成 ✓ ==========\n');
  } catch (error) {
    console.error('\n========== 示例运行失败 ✗ ==========\n');
    console.error(error);
  }
}

runAllExamples();
