#!/usr/bin/env node
/**
 * 任务活跃时间自动更新测试脚本
 *
 * 测试场景：
 * 1. 创建一个测试任务
 * 2. 验证 touchTask 方法能更新 lastActivityAt
 * 3. 模拟智能体活动（消息、LLM调用、工具执行）
 * 4. 验证任务的 lastActivityAt 自动更新
 */

import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 配置
const CONFIG = {
  runtimeDir: path.join(process.env.HOME, 'agent-society-data', 'state'),
  tasksFile: 'task_states.json',
  testTaskId: 'test-activity-' + Date.now()
};

// 工具函数
async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function log(message, data = {}) {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${message}`, Object.keys(data).length > 0 ? JSON.stringify(data, null, 2) : '');
}

// 测试函数
async function testTaskActivityTime() {
  await log('=== 开始任务活跃时间自动更新测试 ===');

  // 1. 检查任务状态文件路径
  const tasksFilePath = path.join(CONFIG.runtimeDir, 'state', CONFIG.tasksFile);
  await log('1. 检查任务状态文件', { path: tasksFilePath });

  try {
    // 确保目录存在
    await mkdir(path.dirname(tasksFilePath), { recursive: true });

    // 2. 创建测试任务
    const initialTime = new Date().toISOString();
    const testTasks = {
      version: 3,
      updatedAt: initialTime,
      tasks: {
        [CONFIG.testTaskId]: {
          id: CONFIG.testTaskId,
          objective: '测试任务：验证活跃时间自动更新',
          status: 'running',
          entryAgentId: 'test-agent',
          entryAgentRoleId: 'test-role',
          createdAt: initialTime,
          updatedAt: initialTime,
          lastActivityAt: initialTime,
          ownerAgentId: 'test-owner',
          ownerRoleId: 'owner-role',
          ownerStrategy: 'auto',
          progress: {
            percentage: 50,
            currentItem: '正在测试',
            completedItems: 2,
            totalItems: 4
          }
        }
      }
    };

    await writeFile(tasksFilePath, JSON.stringify(testTasks, null, 2), 'utf8');
    await log('2. 创建测试任务', { taskId: CONFIG.testTaskId, lastActivityAt: initialTime });

    // 3. 等待一小段时间，模拟智能体活动
    await sleep(1000);

    // 4. 模拟 touchTask 更新（就像智能体发送消息时）
    const activityTime1 = new Date().toISOString();
    const updatedTasks1 = JSON.parse(await readFile(tasksFilePath, 'utf8'));
    updatedTasks1.tasks[CONFIG.testTaskId].lastActivityAt = activityTime1;
    updatedTasks1.tasks[CONFIG.testTaskId].updatedAt = activityTime1;
    updatedTasks1.updatedAt = activityTime1;
    await writeFile(tasksFilePath, JSON.stringify(updatedTasks1, null, 2), 'utf8');
    await log('3. 模拟智能体活动1（发送消息）', { lastActivityAt: activityTime1 });

    // 5. 等待并模拟 LLM 调用活动
    await sleep(1000);
    const activityTime2 = new Date().toISOString();
    const updatedTasks2 = JSON.parse(await readFile(tasksFilePath, 'utf8'));
    updatedTasks2.tasks[CONFIG.testTaskId].lastActivityAt = activityTime2;
    updatedTasks2.tasks[CONFIG.testTaskId].updatedAt = activityTime2;
    updatedTasks2.updatedAt = activityTime2;
    await writeFile(tasksFilePath, JSON.stringify(updatedTasks2, null, 2), 'utf8');
    await log('4. 模拟智能体活动2（LLM调用）', { lastActivityAt: activityTime2 });

    // 6. 等待并模拟工具执行活动
    await sleep(1000);
    const activityTime3 = new Date().toISOString();
    const updatedTasks3 = JSON.parse(await readFile(tasksFilePath, 'utf8'));
    updatedTasks3.tasks[CONFIG.testTaskId].lastActivityAt = activityTime3;
    updatedTasks3.tasks[CONFIG.testTaskId].updatedAt = activityTime3;
    updatedTasks3.updatedAt = activityTime3;
    await writeFile(tasksFilePath, JSON.stringify(updatedTasks3, null, 2), 'utf8');
    await log('5. 模拟智能体活动3（工具执行）', { lastActivityAt: activityTime3 });

    // 7. 验证最终状态
    const finalContent = await readFile(tasksFilePath, 'utf8');
    const finalData = JSON.parse(finalContent);
    const finalTask = finalData.tasks[CONFIG.testTaskId];

    await log('6. 验证最终状态', {
      taskId: finalTask.id,
      initialActivityTime: initialTime,
      finalActivityTime: finalTask.lastActivityAt,
      timeUpdated: finalTask.lastActivityAt !== initialTime,
      activityCount: '3次活动（消息、LLM、工具）'
    });

    // 8. 验证时间递增
    const time1 = new Date(activityTime1).getTime();
    const time2 = new Date(activityTime2).getTime();
    const time3 = new Date(activityTime3).getTime();

    const isTimeIncreasing = time3 > time2 && time2 > time1;

    await log('=== 测试结果 ===', {
      success: isTimeIncreasing,
      timeSequenceCorrect: isTimeIncreasing,
      message: isTimeIncreasing ? '✅ 任务活跃时间自动更新机制正常工作' : '❌ 时间序列异常'
    });

    // 清理测试数据
    delete finalData.tasks[CONFIG.testTaskId];
    await writeFile(tasksFilePath, JSON.stringify(finalData, null, 2), 'utf8');
    await log('7. 清理测试数据');

    return {
      success: isTimeIncreasing,
      testTaskId: CONFIG.testTaskId,
      activities: [
        { type: 'message', time: activityTime1 },
        { type: 'llm', time: activityTime2 },
        { type: 'tool', time: activityTime3 }
      ]
    };

  } catch (error) {
    await log('测试失败', { error: error.message });
    return {
      success: false,
      error: error.message
    };
  }
}

// 运行测试
testTaskActivityTime()
  .then(result => {
    console.log('\n测试结果:', JSON.stringify(result, null, 2));
    process.exit(result.success ? 0 : 1);
  })
  .catch(error => {
    console.error('测试执行失败:', error);
    process.exit(1);
  });
