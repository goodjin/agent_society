/**
 * 智能体自动终止集成测试
 *
 * 测试场景：
 * 1. 验证运行时初始化
 * 2. 验证 agent cleanup 服务初始化
 * 3. 验证基本清理服务功能
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { AgentSociety } from '../../src/platform/core/agent_society.ts';
import { Config } from '../../src/platform/utils/config/config.ts';

describe('Agent Termination Integration', { timeout: 60000 }, () => {
  let society;
  let configService;

  before(async () => {
    // 使用测试配置 - Config 期望传入的是 config 目录路径
    const testDir = process.cwd();
    const configDir = path.join(testDir, 'config');
    configService = new Config(configDir);

    // 配置清理服务参数（更短的间隔以便测试）
    const testConfig = {
      configService,
      agentCleanup: {
        enabled: true,
        checkIntervalMs: 5 * 1000, // 5秒检查一次
        idleTimeoutMs: 10 * 1000   // 10秒超时
      },
      httpPort: 3001, // 使用不同端口避免冲突
      enableHttp: false,
      // 添加快速初始化配置
      runtime: {
        skipBrowserInit: true, // 跳过浏览器初始化
        skipModules: true       // 跳过模块加载
      }
    };

    society = new AgentSociety(testConfig);

    try {
      await Promise.race([
        society.init(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Init timeout after 25s')), 25000))
      ]);
    } catch (error) {
      console.error('Failed to initialize society:', error);
      throw error;
    }
  });

  after(async () => {
    if (society) {
      try {
        await society.shutdown();
      } catch (error) {
        console.error('Error during shutdown:', error);
      }
    }
  });

  it('should have runtime initialized', () => {
    assert.ok(society.runtime, 'runtime should exist');
    assert.ok(society.runtime.org, 'org should exist');
  });

  it('should create root and user agents', () => {
    const agents = society.runtime.listAgentInstances();
    const rootAgent = agents.find(a => a.id === 'root');
    const userAgent = agents.find(a => a.id === 'user');

    assert.ok(rootAgent, 'root agent should exist');
    assert.ok(userAgent, 'user agent should exist');
  });

  it('should initialize agent cleanup service', () => {
    assert.ok(society.runtime.agentCleanupService, 'cleanup service should be initialized');
    assert.strictEqual(society.runtime.agentCleanupService._isRunning, true);
    assert.ok(society.runtime.agentCleanupService.archiveService, 'archive service should be set');
  });

  it('should track agent activity time', () => {
    // 验证活动时间跟踪功能存在
    // 注意：getAgentLastActivityTime 返回 number | null
    // 如果 agent 还没有活动记录，会返回 null
    const activityTime = society.runtime.getAgentLastActivityTime('root');
    assert.ok(activityTime === null || typeof activityTime === 'number',
      'activity time should be null or a number');
  });

  it('should support cleanupIdleAgents method (deprecated)', async () => {
    const result = await society.runtime.agentCleanupService.cleanupIdleAgents();

    assert.ok(result, 'cleanup result should exist');
    assert.strictEqual(typeof result.checkedCount, 'number', 'checkedCount should be a number');
    assert.strictEqual(typeof result.terminatedCount, 'number', 'terminatedCount should be a number');
    assert.strictEqual(typeof result.skippedCount, 'number', 'skippedCount should be a number');
    assert.ok(Array.isArray(result.details), 'details should be an array');
  });

  it('should support archiveAgentNow method', async () => {
    // archiveAgentNow 需要 agentId 参数，我们传入一个不存在的 ID 来测试方法存在
    const result = await society.runtime.agentCleanupService.archiveAgentNow('non-existent-agent-id');

    assert.ok(result, 'result should exist');
    assert.ok(typeof result.ok === 'boolean', 'result.ok should be a boolean');
    assert.strictEqual(result.ok, false, 'should return false for non-existent agent');
  });

  it('should support restoreAgent method', async () => {
    // restoreAgent 需要 agentId 参数，我们传入一个不存在的 ID 来测试方法存在
    const result = await society.runtime.agentCleanupService.restoreAgent('non-existent-agent-id');

    assert.ok(result, 'result should exist');
    assert.ok(typeof result.ok === 'boolean', 'result.ok should be a boolean');
    assert.strictEqual(result.ok, false, 'should return false for non-existent agent');
  });
});
