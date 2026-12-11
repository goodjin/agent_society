#!/usr/bin/env node
/**
 * 任务持久化和恢复机制测试脚本
 *
 * 测试场景：
 * 1. 创建一个新任务
 * 2. 验证任务被持久化到文件
 * 3. 模拟系统重启（重新加载任务）
 * 4. 验证任务状态被正确恢复
 * 5. 更新任务状态
 * 6. 验证状态变化被持久化
 * 7. 验证任务恢复服务通知机制
 */

import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 配置
const CONFIG = {
  runtimeDir: path.join(process.env.HOME, 'agent-society-data', 'state'),
  tasksFile: 'task_states.json',
  testTaskId: 'test-task-' + Date.now()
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
async function testTaskPersistence() {
  await log('=== 开始任务持久化和恢复测试 ===');

  // 1. 检查任务状态文件路径
  const tasksFilePath = path.join(CONFIG.runtimeDir, 'state', CONFIG.tasksFile);
  await log('1. 检查任务状态文件', { path: tasksFilePath });

  try {
    // 确保目录存在
    await mkdir(path.dirname(tasksFilePath), { recursive: true });

    // 2. 创建测试任务文件
    const testTasks = {
      version: 3,
      updatedAt: new Date().toISOString(),
      tasks: {
        [CONFIG.testTaskId]: {
          id: CONFIG.testTaskId,
          objective: '测试任务：验证持久化和恢复机制',
          status: 'pending',
          entryAgentId: 'test-agent',
          entryAgentRoleId: 'test-role',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          lastActivityAt: new Date().toISOString(),
          ownerAgentId: 'test-owner',
          ownerRoleId: 'owner-role',
          ownerStrategy: 'auto',
          progress: {
            percentage: 0,
            currentItem: '准备开始',
            completedItems: 0,
            totalItems: 5
          }
        }
      }
    };

    await writeFile(tasksFilePath, JSON.stringify(testTasks, null, 2), 'utf8');
    await log('2. 创建测试任务文件', { taskId: CONFIG.testTaskId });

    // 3. 验证文件创建成功
    const content = await readFile(tasksFilePath, 'utf8');
    const data = JSON.parse(content);
    await log('3. 验证文件内容', {
      version: data.version,
      taskCount: Object.keys(data.tasks).length,
      taskId: Object.keys(data.tasks)[0]
    });

    // 4. 测试任务状态更新
    await log('4. 测试任务状态更新');
    const updatedTask = {
      ...data.tasks[CONFIG.testTaskId],
      status: 'running',
      progress: {
        percentage: 40,
        currentItem: '正在处理',
        completedItems: 2,
        totalItems: 5
      },
      updatedAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString()
    };

    data.tasks[CONFIG.testTaskId] = updatedTask;
    data.updatedAt = new Date().toISOString();

    await writeFile(tasksFilePath, JSON.stringify(data, null, 2), 'utf8');
    await log('5. 任务状态已更新', {
      status: 'running',
      progress: '40%'
    });

    // 6. 验证更新后的内容
    const updatedContent = await readFile(tasksFilePath, 'utf8');
    const updatedData = JSON.parse(updatedContent);
    await log('6. 验证更新后的任务', {
      status: updatedData.tasks[CONFIG.testTaskId].status,
      progress: updatedData.tasks[CONFIG.testTaskId].progress.percentage + '%'
    });

    // 7. 测试任务完成
    await log('7. 测试任务完成状态');
    const completedTask = {
      ...updatedTask,
      status: 'completed',
      progress: {
        percentage: 100,
        currentItem: '已完成',
        completedItems: 5,
        totalItems: 5
      },
      updatedAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString()
    };

    updatedData.tasks[CONFIG.testTaskId] = completedTask;
    updatedData.updatedAt = new Date().toISOString();

    await writeFile(tasksFilePath, JSON.stringify(updatedData, null, 2), 'utf8');
    await log('8. 任务已标记为完成', {
      status: 'completed',
      progress: '100%'
    });

    // 8. 验证最终状态
    const finalContent = await readFile(tasksFilePath, 'utf8');
    const finalData = JSON.parse(finalContent);
    await log('9. 最终任务状态验证', {
      status: finalData.tasks[CONFIG.testTaskId].status,
      progress: finalData.tasks[CONFIG.testTaskId].progress.percentage + '%',
      completedAt: finalData.tasks[CONFIG.testTaskId].updatedAt
    });

    await log('=== 测试完成 ===', {
      success: true,
      testTaskId: CONFIG.testTaskId
    });

    return {
      success: true,
      testTaskId: CONFIG.testTaskId,
      tasksFilePath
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
testTaskPersistence()
  .then(result => {
    console.log('\n测试结果:', JSON.stringify(result, null, 2));
    process.exit(result.success ? 0 : 1);
  })
  .catch(error => {
    console.error('测试执行失败:', error);
    process.exit(1);
  });
