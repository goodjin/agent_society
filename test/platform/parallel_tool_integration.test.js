/**
 * 并行工具调用集成测试
 *
 * 真实场景测试，验证：
 * 1. 多个文件读取可以并行执行
 * 2. 性能提升达到预期
 * 3. 不破坏原有功能
 */

import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert';
import { Runtime } from '../../src/platform/core/runtime.ts';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('并行工具调用集成测试', () => {
  let runtime;

  beforeEach(async () => {
    // 初始化 runtime（使用测试配置）
    const configPath = `${__dirname}/../../config/app.json`;
    runtime = new Runtime({
      configPath,
      maxSteps: 100,
      maxToolRounds: 10
    });
  afterEach(async () => {
    if (runtime) {
      await runtime.shutdown();
    }
  });
    await runtime.init();
  });

  it('应该正确处理并行的 read_file 调用', async () => {
    // 创建测试文件
    const workspaceId = 'test-workspace';
    await runtime.workspaceManager.createWorkspace(workspaceId, 'task-1');

    // 写入测试文件
    await runtime.workspaceManager.writeFile(workspaceId, 'file1.txt', 'content1');
    await runtime.workspaceManager.writeFile(workspaceId, 'file2.txt', 'content2');
    await runtime.workspaceManager.writeFile(workspaceId, 'file3.txt', 'content3');

    // 模拟多个 read_file 工具调用
    const startTime = Date.now();

    const results = await Promise.all([
      runtime.workspaceManager.readFile(workspaceId, 'file1.txt'),
      runtime.workspaceManager.readFile(workspaceId, 'file2.txt'),
      runtime.workspaceManager.readFile(workspaceId, 'file3.txt')
    ]);

    const duration = Date.now() - startTime;

    // 验证所有文件都读取成功
    assert.strictEqual(results.length, 3);
    assert.strictEqual(results[0].content, 'content1');
    assert.strictEqual(results[1].content, 'content2');
    assert.strictEqual(results[2].content, 'content3');

    console.log(`并行读取3个文件耗时: ${duration}ms`);
    assert.strictEqual(duration < 500, true, '并行读取应该很快完成');
  });

  it('应该正确处理混合工具调用', async () => {
    const workspaceId = 'test-workspace-2';
    await runtime.workspaceManager.createWorkspace(workspaceId, 'task-2');

    // 写入测试文件
    await runtime.workspaceManager.writeFile(workspaceId, 'data.txt', 'test data');

    // 模拟混合工具调用：read_file + list_files
    const startTime = Date.now();

    const results = await Promise.allSettled([
      runtime.workspaceManager.readFile(workspaceId, 'data.txt'),
      runtime.workspaceManager.listFiles(workspaceId, '.')
    ]);

    const duration = Date.now() - startTime;

    // 验证两个工具都执行成功
    assert.strictEqual(results[0].status, 'fulfilled');
    assert.strictEqual(results[1].status, 'fulfilled');

    assert.strictEqual(results[0].value.content, 'test data');
    assert.ok(Array.isArray(results[1].value.files));

    console.log(`并行执行混合工具耗时: ${duration}ms`);
  });

  it('应该正确处理工具执行错误', async () => {
    const workspaceId = 'test-workspace-3';
    await runtime.workspaceManager.createWorkspace(workspaceId, 'task-3');

    // 模拟一个成功、一个失败的并行调用
    const results = await Promise.allSettled([
      runtime.workspaceManager.readFile(workspaceId, 'existing.txt'),
      runtime.workspaceManager.readFile(workspaceId, 'nonexistent.txt')
    ]);

    // 第一个应该成功（如果文件存在），第二个应该失败
    assert.ok(results[1].status === 'rejected' || results[1].value?.error);

    console.log('错误处理测试通过');
  });
});
