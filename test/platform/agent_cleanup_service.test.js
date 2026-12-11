import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { AgentCleanupService } from '../../src/platform/services/agent/agent_cleanup_service.ts';

/**
 * 智能体清理服务测试
 */
describe('AgentCleanupService', () => {
  let mockRuntime;
  let cleanupService;

  before(() => {
    // 模拟 Runtime
    mockRuntime = {
      listAgentInstances: () => [],
      org: {
        getAgent: (id) => null
      },
      taskStateManager: {
        getTask: (taskId) => null
      },
      scheduledTaskService: {
        listTasks: ({ agentId }) => []
      },
      _agentMetaById: new Map(),
      _executeTerminateAgent: async (ctx, args) => ({ ok: true })
    };
  });

  it('should initialize with default config', () => {
    cleanupService = new AgentCleanupService({
      runtime: mockRuntime,
      logger: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {}
      },
      config: {}
    });

    assert.strictEqual(cleanupService.checkIntervalMs, 60 * 60 * 1000);
    assert.strictEqual(cleanupService.idleTimeoutMs, 24 * 60 * 60 * 1000);
  });

  it('should initialize with custom config', () => {
    cleanupService = new AgentCleanupService({
      runtime: mockRuntime,
      logger: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {}
      },
      config: {
        checkIntervalMs: 30 * 60 * 1000,
        idleTimeoutMs: 12 * 60 * 60 * 1000
      }
    });

    assert.strictEqual(cleanupService.checkIntervalMs, 30 * 60 * 1000);
    assert.strictEqual(cleanupService.idleTimeoutMs, 12 * 60 * 60 * 1000);
  });

  it('should not terminate root and user agents', async () => {
    let terminateCalled = false;
    mockRuntime.listAgentInstances = () => [
      { id: 'root', roleId: 'root', roleName: 'root' },
      { id: 'user', roleId: 'user', roleName: 'user' }
    ];
    mockRuntime._executeTerminateAgent = async (ctx, args) => {
      terminateCalled = true;
      return { ok: true };
    };

    cleanupService = new AgentCleanupService({
      runtime: mockRuntime,
      logger: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {}
      }
    });

    const result = await cleanupService.manualCleanup();
    assert.strictEqual(result.terminatedCount, 0);
    assert.strictEqual(terminateCalled, false);
  });

  it('should terminate idle agents with finished tasks', async () => {
    const terminatedAgents = [];
    const now = Date.now();
    const idleTime = 25 * 60 * 60 * 1000; // 25小时前

    mockRuntime.listAgentInstances = () => [
      { id: 'agent-1', roleId: 'role-1', roleName: '程序员' }
    ];
    mockRuntime.org.getAgent = (id) => ({
      id,
      lastActiveAt: new Date(now - idleTime).toISOString(),
      taskId: 'task-1'
    });
    mockRuntime.taskStateManager.getTask = (taskId) => ({
      id: taskId,
      status: 'completed'
    });
    mockRuntime._agentMetaById.set('agent-1', {
      id: 'agent-1',
      parentAgentId: 'root',
      roleId: 'role-1'
    });
    mockRuntime._executeTerminateAgent = async (ctx, args) => {
      terminatedAgents.push(args.agentId);
      return { ok: true };
    };

    cleanupService = new AgentCleanupService({
      runtime: mockRuntime,
      logger: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {}
      }
    });

    const result = await cleanupService.manualCleanup();
    assert.strictEqual(result.terminatedCount, 1);
    assert.deepStrictEqual(terminatedAgents, ['agent-1']);
  });

  it('should not terminate agents with scheduled tasks', async () => {
    const terminatedAgents = [];
    const now = Date.now();
    const idleTime = 25 * 60 * 60 * 1000;

    mockRuntime.listAgentInstances = () => [
      { id: 'agent-2', roleId: 'role-2', roleName: '定时报告生成器' }
    ];
    mockRuntime.org.getAgent = (id) => ({
      id,
      lastActiveAt: new Date(now - idleTime).toISOString(),
      taskId: 'task-2'
    });
    mockRuntime.taskStateManager.getTask = (taskId) => ({
      id: taskId,
      status: 'running'
    });
    mockRuntime.scheduledTaskService.listTasks = ({ agentId }) => [
      { id: 'scheduled-1', targetAgentId: 'agent-2', enabled: true }
    ];
    mockRuntime._agentMetaById.set('agent-2', {
      id: 'agent-2',
      parentAgentId: 'root',
      roleId: 'role-2'
    });
    mockRuntime._executeTerminateAgent = async (ctx, args) => {
      terminatedAgents.push(args.agentId);
      return { ok: true };
    };

    cleanupService = new AgentCleanupService({
      runtime: mockRuntime,
      logger: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {}
      }
    });

    const result = await cleanupService.manualCleanup();
    assert.strictEqual(result.terminatedCount, 0);
    assert.deepStrictEqual(terminatedAgents, []);
  });

  it('should terminate agents without tasks after timeout', async () => {
    const terminatedAgents = [];
    const now = Date.now();
    const idleTime = 25 * 60 * 60 * 1000;

    mockRuntime.listAgentInstances = () => [
      { id: 'agent-3', roleId: 'role-3', roleName: '分析师' }
    ];
    mockRuntime.org.getAgent = (id) => ({
      id,
      lastActiveAt: new Date(now - idleTime).toISOString(),
      createdAt: new Date(now - idleTime).toISOString(),
      taskId: null
    });
    mockRuntime._agentMetaById.set('agent-3', {
      id: 'agent-3',
      parentAgentId: 'root',
      roleId: 'role-3'
    });
    mockRuntime._executeTerminateAgent = async (ctx, args) => {
      terminatedAgents.push(args.agentId);
      return { ok: true };
    };
    // 确保没有定时任务
    mockRuntime.scheduledTaskService.listTasks = ({ agentId }) => [];

    cleanupService = new AgentCleanupService({
      runtime: mockRuntime,
      logger: {
        info: () => {},
        warn: () => {},
        error: () => {},
        debug: () => {}
      }
    });

    const result = await cleanupService.manualCleanup();
    assert.strictEqual(result.terminatedCount, 1);
    assert.deepStrictEqual(terminatedAgents, ['agent-3']);
  });

  after(() => {
    if (cleanupService && cleanupService._timer) {
      clearInterval(cleanupService._timer);
    }
  });
});
