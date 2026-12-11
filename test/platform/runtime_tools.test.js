/**
 * RuntimeTools 单元测试
 *
 * 测试 RuntimeTools 类的工具管理功能，包括：
 * - 工具定义获取
 * - 工具权限检查
 * - 工具执行
 * - 工具组管理
 */

import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import path from 'node:path';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { Runtime } from '../../src/platform/core/runtime.ts';
import { RuntimeTools } from '../../src/platform/runtime/runtime_tools.ts';

describe('RuntimeTools', () => {
  let runtime;
  let tools;
  let tmpDir;

  beforeEach(async () => {
    tmpDir = path.resolve(process.cwd(), 'test/.tmp/runtime_tools_test_' + Date.now());
    const artifactsDir = path.resolve(tmpDir, 'artifacts');
    await rm(tmpDir, { recursive: true, force: true });
    await mkdir(tmpDir, { recursive: true });

    const configPath = path.resolve(tmpDir, 'app.json');
    await writeFile(
      configPath,
      JSON.stringify(
        {
          promptsDir: 'config/prompts',
          artifactsDir,
          runtimeDir: tmpDir,
          maxSteps: 50,
        },
        null,
        2
      ),
      'utf8'
    );

    // spawnAgent 需要至少一个 provider（openai-compatible）服务来解析角色的 agentLoop 绑定；
    // 服务注册表从 configPath 所在目录读取模板，这里写入一个测试用服务，避免依赖开发者本机配置。
    await writeFile(
      path.resolve(tmpDir, 'llmservices_template.json'),
      JSON.stringify({
        services: [
          {
            id: 'test-provider',
            name: 'Test Provider',
            transport: 'openai-compatible',
            weight: 100,
            baseURL: 'http://127.0.0.1:1234/v1',
            model: 'test-model',
            apiKey: 'test-key',
            capabilityTags: ['文本对话', '工具调用'],
            description: '测试用 provider 服务',
            capabilities: { input: ['text'], output: ['text', 'tool_calling'] },
          },
        ],
      }),
      'utf8'
    );

    runtime = new Runtime({ configPath });
    await runtime.init();
    tools = new RuntimeTools(runtime);
  });

  afterEach(async () => {
    if (runtime) {
      await runtime.shutdown();
    }
  });

  describe('工具定义获取', () => {
    test('获取所有工具定义', () => {
      const toolDefs = tools.getToolDefinitions();

      expect(Array.isArray(toolDefs)).toBe(true);
      expect(toolDefs.length).toBeGreaterThan(0);

      // 验证工具定义格式
      const firstTool = toolDefs[0];
      expect(firstTool.type).toBe('function');
      expect(firstTool.function).toBeTruthy();
      expect(firstTool.function.name).toBeTruthy();
    });

    test('root 智能体只能获取 org_management 工具', () => {
      const toolDefs = tools.getToolDefinitionsForAgent('root');

      expect(Array.isArray(toolDefs)).toBe(true);

      // 验证只包含 org_management 工具
      const toolNames = toolDefs.map((t) => t.function?.name).filter(Boolean);
      const orgTools = [
        'find_role_by_name',
        'create_role',
        'spawn_agent_with_task',
        'terminate_agent',
        'send_message',
      ];

      // root 应该只有组织管理工具
      for (const toolName of toolNames) {
        expect(orgTools).toContain(toolName);
      }
    });

    test('非 root 智能体可以获取配置的工具组', async () => {
      // 创建角色并指定工具组
      const role = await runtime.org.createRole({
        name: 'test_role',
        rolePrompt: 'test',
        toolGroups: ['artifact', 'workspace'],
      });

      const agent = await runtime.spawnAgent({
        roleId: role.id,
        parentAgentId: 'root',
      });

      const toolDefs = tools.getToolDefinitionsForAgent(agent.id);

      expect(Array.isArray(toolDefs)).toBe(true);
      expect(toolDefs.length).toBeGreaterThan(0);

      // 验证包含指定工具组的工具
      const toolNames = toolDefs.map((t) => t.function?.name).filter(Boolean);
      expect(toolNames.some((name) => ['put_artifact', 'get_artifact'].includes(name))).toBe(true);
      expect(
        toolNames.some((name) => ['read_file', 'write_file', 'list_files'].includes(name))
      ).toBe(true);
    });
  });

  describe('工具权限检查', () => {
    test('root 只能使用 org_management 工具', async () => {
      expect(await tools.isToolAvailableForAgent('root', 'create_role')).toBe(true);
      expect(await tools.isToolAvailableForAgent('root', 'spawn_agent_with_task')).toBe(true);
      expect(await tools.isToolAvailableForAgent('root', 'put_artifact')).toBe(false);
      expect(await tools.isToolAvailableForAgent('root', 'read_file')).toBe(false);
    });

    test('非 root 智能体根据角色配置检查权限', async () => {
      const role = await runtime.org.createRole({
        name: 'test_role',
        rolePrompt: 'test',
        toolGroups: ['artifact'],
      });

      const agent = await runtime.spawnAgent({
        roleId: role.id,
        parentAgentId: 'root',
      });

      expect(await tools.isToolAvailableForAgent(agent.id, 'put_artifact')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'get_artifact')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'read_file')).toBe(false);
    });

    test('未配置工具组的 worker 角色使用默认基础工具集', async () => {
      const role = await runtime.org.createRole({
        name: 'test_role',
        rolePrompt: 'test',
        roleType: 'worker',
        // 不指定 toolGroups
      });

      const agent = await runtime.spawnAgent({
        roleId: role.id,
        parentAgentId: 'root',
      });

      expect(await tools.isToolAvailableForAgent(agent.id, 'put_artifact')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'read_file')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'get_context_status')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'http_request')).toBe(false);
      expect(await tools.isToolAvailableForAgent(agent.id, 'create_role')).toBe(false);
    });

    test('未配置工具组的 coordinator 角色默认可创建子智能体', async () => {
      const role = await runtime.org.createRole({
        name: 'coordinator_role',
        rolePrompt: 'coordinate',
        roleType: 'coordinator',
      });

      const agent = await runtime.spawnAgent({
        roleId: role.id,
        parentAgentId: 'root',
      });

      expect(await tools.isToolAvailableForAgent(agent.id, 'create_role')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'spawn_agent_with_task')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'put_artifact')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'run_command')).toBe(false);
    });

    test('显式工具组覆盖 roleType 默认工具集', async () => {
      const role = await runtime.org.createRole({
        name: 'restricted_developer',
        rolePrompt: 'develop with restricted tools',
        roleType: 'developer',
        toolGroups: ['artifact'],
      });

      const agent = await runtime.spawnAgent({
        roleId: role.id,
        parentAgentId: 'root',
      });

      expect(await tools.isToolAvailableForAgent(agent.id, 'put_artifact')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'run_command')).toBe(false);
      expect(await tools.isToolAvailableForAgent(agent.id, 'read_file')).toBe(false);
    });

    test('没有 org_management 的角色仍可使用 send_message 向上级汇报', async () => {
      const role = await runtime.org.createRole({
        name: 'researcher_role',
        rolePrompt: 'research',
        roleType: 'researcher',
        toolGroups: ['artifact', 'workspace', 'network', 'context'],
      });

      const agent = await runtime.spawnAgent({
        roleId: role.id,
        parentAgentId: 'root',
      });

      expect(await tools.isToolAvailableForAgent(agent.id, 'send_message')).toBe(true);
      expect(await tools.isToolAvailableForAgent(agent.id, 'create_role')).toBe(false);
      expect(await tools.isToolAvailableForAgent(agent.id, 'spawn_agent_with_task')).toBe(false);

      const names = tools.getToolDefinitionsForAgent(agent.id).map((def) => def.function.name);
      expect(names).toContain('send_message');
      expect(names).toContain('http_request');
      expect(names).not.toContain('create_role');
      expect(names.filter((name) => name === 'send_message')).toHaveLength(1);
    });
  });

  describe('工具组描述', () => {
    test('生成工具组描述文本', () => {
      const description = tools.generateToolGroupsDescription();

      expect(typeof description).toBe('string');
      expect(description.length).toBeGreaterThan(0);
      expect(description).toContain('工具组');
    });
  });

  describe('工具执行', () => {
    test('执行工具调用', async () => {
      const role = await runtime.org.createRole({
        name: 'test_role',
        rolePrompt: 'test',
      });

      const agent = await runtime.spawnAgent({
        roleId: role.id,
        parentAgentId: 'root',
      });

      const ctx = runtime._buildAgentContext(agent);

      // 执行 console_print 工具（简单且不依赖外部状态）
      const result = await tools.executeToolCall(ctx, 'console_print', {
        message: 'test message',
      });

      expect(result).toBeTruthy();
      expect(result.error).toBeUndefined();
    });

    test('执行不存在的工具返回错误', async () => {
      const role = await runtime.org.createRole({
        name: 'test_role',
        rolePrompt: 'test',
      });

      const agent = await runtime.spawnAgent({
        roleId: role.id,
        parentAgentId: 'root',
      });

      const ctx = runtime._buildAgentContext(agent);

      const result = await tools.executeToolCall(ctx, 'nonexistent_tool', {});

      expect(result.error).toBeTruthy();
    });
  });

  describe('内置工具组注册', () => {
    test('注册内置工具组', () => {
      // 这个方法在 init 时已经被调用
      // 验证工具组已经被注册
      const groups = runtime.toolGroupManager.listGroups();

      expect(groups.length).toBeGreaterThan(0);
      expect(groups.some((g) => g.id === 'org_management')).toBe(true);
      expect(groups.some((g) => g.id === 'artifact')).toBe(true);
      expect(groups.some((g) => g.id === 'workspace')).toBe(true);
    });
  });
});
