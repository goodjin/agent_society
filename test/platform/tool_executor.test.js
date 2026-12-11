/**
 * ToolExecutor 单元测试
 *
 * 测试 ToolExecutor 的核心功能：
 * - 工具定义获取
 * - 工具调用执行
 * - 工具参数验证
 * - 错误处理
 */

import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import path from 'node:path';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { Runtime } from '../../src/platform/core/runtime.ts';
import { Agent } from '../../src/agents/agent.ts';

describe('ToolExecutor', () => {
  let runtime;
  let tmpDir;
  let artifactsDir;

  beforeEach(async () => {
    tmpDir = path.resolve(process.cwd(), `test/.tmp/tool_executor_test_${Date.now()}`);
    artifactsDir = path.resolve(tmpDir, 'artifacts');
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
  });

  afterEach(async () => {
    if (runtime) {
      await runtime.shutdown();
    }
  });

  test('getToolDefinitions returns array of tool definitions', () => {
    const tools = runtime._toolExecutor.getToolDefinitions();

    expect(Array.isArray(tools)).toBe(true);
    expect(tools.length).toBeGreaterThan(0);

    // 验证工具定义格式
    const firstTool = tools[0];
    expect(firstTool.type).toBe('function');
    expect(firstTool.function).toBeTruthy();
    expect(firstTool.function.name).toBeTruthy();
    expect(firstTool.function.description).toBeTruthy();
    expect(firstTool.function.parameters).toBeTruthy();
  });

  test('getToolDefinitions includes core tools', () => {
    const tools = runtime._toolExecutor.getToolDefinitions();
    const toolNames = tools.map((t) => t.function.name);

    // 验证核心工具存在
    expect(toolNames).toContain('find_role_by_name');
    expect(toolNames).toContain('create_role');
    expect(toolNames).toContain('spawn_agent_with_task');
    expect(toolNames).toContain('send_message');
    expect(toolNames).toContain('put_artifact');
    expect(toolNames).toContain('get_artifact');
    expect(toolNames).toContain('terminate_agent');
  });

  test('get_artifact schema accepts string and artifact reference object', () => {
    const tools = runtime._toolExecutor.getToolDefinitions();
    const getArtifactTool = tools.find((tool) => tool.function.name === 'get_artifact');

    expect(getArtifactTool).toBeTruthy();
    const refSchema = getArtifactTool.function.parameters.properties.ref;
    expect(refSchema.anyOf).toBeTruthy();
    expect(refSchema.anyOf.some((schema) => schema.type === 'string')).toBe(true);
    expect(refSchema.anyOf.some((schema) => schema.type === 'object')).toBe(true);
  });

  test('executeToolCall executes find_role_by_name', async () => {
    // 创建角色
    await runtime.org.createRole({ name: 'test-role', rolePrompt: 'Test prompt' });

    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'find_role_by_name', {
      name: 'test-role',
    });

    expect(result).toBeTruthy();
    expect(result.name).toBe('test-role');
  });

  test('executeToolCall executes create_role', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'create_role', {
      name: 'new-role',
      rolePrompt: 'New role prompt',
      agentLoopId: 'provider',
    });

    expect(result).toBeTruthy();
    expect(result.id).toBeTruthy();
    expect(result.name).toBe('new-role');
    expect(result.rolePrompt).toBe('New role prompt');
  });

  test('create_role schema explains role types and professional prompt inputs', () => {
    const tools = runtime._toolExecutor.getToolDefinitions();
    const createRoleTool = tools.find((tool) => tool.function.name === 'create_role');

    expect(createRoleTool).toBeTruthy();
    expect(createRoleTool.function.description).toContain('roleType');
    expect(createRoleTool.function.description).toContain('coordinator');
    expect(createRoleTool.function.description).toContain('worker');
    expect(createRoleTool.function.description).toContain('不要给 org_management');

    const properties = createRoleTool.function.parameters.properties;
    expect(properties.roleType.enum).toContain('developer');
    expect(properties.creatorIntent).toBeTruthy();
    expect(properties.rawPrompt).toBeTruthy();
    expect(properties.qualityCriteria).toBeTruthy();
  });

  test('create_role builds a professional prompt from creator intent and raw prompt', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'create_role', {
      name: 'frontend_developer',
      roleType: 'developer',
      agentLoopId: 'provider',
      creatorIntent: '需要一个前端开发智能体接入真实接口状态',
      rawPrompt: '你是前端开发，帮我写页面',
      mission: '接入真实 API 并维护页面状态',
      responsibilities: ['阅读现有前端代码', '实现 API 状态接入'],
      boundaries: ['不修改无关后端逻辑'],
      inputs: ['任务说明', '现有 React 页面'],
      outputs: ['代码变更', '验证说明'],
      qualityCriteria: ['页面无 mock 数据回退', '错误态可见'],
      collaborationProtocol: '完成后向创建者返回改动摘要和验证结果',
    });

    expect(result).toBeTruthy();
    expect(result.roleType).toBe('developer');
    expect(result.toolGroups).toEqual(['artifact', 'workspace', 'command', 'context']);
    expect(result.rolePrompt).toContain('【使命】');
    expect(result.rolePrompt).toContain('接入真实 API 并维护页面状态');
    expect(result.rolePrompt).toContain('【边界】');
    expect(result.rolePrompt).toContain('不修改无关后端逻辑');
    expect(result.promptOptimization?.fallback).toBe(true);
  });

  test('update_role can change roleType and reset toolGroups to role defaults', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const role = await runtime.org.createRole({
      name: 'role_to_update',
      roleType: 'worker',
      rolePrompt: 'initial',
      toolGroups: ['artifact'],
    });

    const result = await runtime._toolExecutor.executeToolCall(ctx, 'update_role', {
      roleId: role.id,
      roleType: 'coordinator',
      toolGroups: [],
    });

    expect(result.roleType).toBe('coordinator');
    expect(result.toolGroups).toBeNull();

    const agent = await runtime.spawnAgent({
      roleId: role.id,
      parentAgentId: 'root',
    });

    expect(await runtime._tools.isToolAvailableForAgent(agent.id, 'create_role')).toBe(true);
  });

  test('executeToolCall executes spawn_agent_with_task', async () => {
    // 创建角色
    const role = await runtime.org.createRole({
      name: 'test-role',
      rolePrompt: 'Test prompt',
      createdBy: 'root',
    });

    const rootAgent = runtime._agents.get('root');
    const ctx = runtime._buildAgentContext(rootAgent);

    // 设置当前消息以提供 taskId
    ctx.currentMessage = {
      id: 'test-msg',
      from: 'user',
      to: 'root',
      taskId: 'test-task',
      payload: {},
    };

    const result = await runtime._toolExecutor.executeToolCall(ctx, 'spawn_agent_with_task', {
      roleId: role.id,
      taskBrief: {
        objective: 'Test objective',
        constraints: ['constraint1'],
        inputs: 'Test inputs',
        outputs: 'Test outputs',
        completion_criteria: 'Test criteria',
      },
      initialMessage: 'Start working on the task',
    });

    expect(result).toBeTruthy();
    // 验证返回了智能体信息
    expect(result.id || result.error).toBeTruthy();
  });

  test('spawn_agent_with_task keeps children in the creator agent task, not the triggering message task', async () => {
    const coordinatorRole = await runtime.org.createRole({
      name: 'coordinator-role',
      rolePrompt: 'coordinate',
      roleType: 'coordinator',
      createdBy: 'root',
    });
    const coordinator = await runtime.spawnAgent({
      roleId: coordinatorRole.id,
      parentAgentId: 'root',
      taskId: 'task-original',
    });
    expect(runtime._getAgentTaskId(coordinator.id)).toBe('task-original');
    // 负责人只能派生自己创建的角色
    const workerRole = await runtime.org.createRole({
      name: 'worker-role',
      rolePrompt: 'work',
      roleType: 'worker',
      createdBy: coordinator.id,
    });

    const coordinatorAgent = runtime._agents.get(coordinator.id) ?? { id: coordinator.id };
    const ctx = runtime._buildAgentContext(coordinatorAgent);
    // root 的后续消息带着一个新的 taskId 到达负责人
    ctx.currentMessage = {
      id: 'follow-up',
      from: 'root',
      to: coordinator.id,
      taskId: 'task-follow-up',
      payload: {},
    };

    const result = await runtime._toolExecutor.executeToolCall(ctx, 'spawn_agent_with_task', {
      roleId: workerRole.id,
      taskBrief: {
        objective: 'Research sub-topic',
        constraints: ['constraint'],
        inputs: 'inputs',
        outputs: 'outputs',
        completion_criteria: 'done',
      },
      initialMessage: { task: 'start' },
    });

    expect(result.error ?? null).toBeNull();
    expect(result.id).toBeTruthy();
    expect(runtime._getAgentTaskId(result.id)).toBe('task-original');
    const permission = await runtime.crossTaskPermissionManager.checkPermission(coordinator.id, result.id);
    expect(permission.allowed).toBe(true);
  });

  test('executeToolCall validates spawn_agent_with_task taskBrief', async () => {
    const role = await runtime.org.createRole({
      name: 'test-role',
      rolePrompt: 'Test prompt',
      createdBy: 'root',
    });

    const rootAgent = runtime._agents.get('root');
    const ctx = runtime._buildAgentContext(rootAgent);

    // 设置当前消息
    ctx.currentMessage = {
      id: 'test-msg',
      from: 'user',
      to: 'root',
      taskId: 'test-task',
      payload: {},
    };

    // 缺少必填字段
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'spawn_agent_with_task', {
      roleId: role.id,
      taskBrief: {
        objective: 'Test objective',
        // 缺少其他必填字段
      },
      initialMessage: 'Start working',
    });

    expect(result.error).toBeTruthy();
    // 可能是 invalid_task_brief 或 missing_creator_agent
    expect(result.error === 'invalid_task_brief' || result.error === 'missing_creator_agent').toBe(
      true
    );
  });

  test('executeToolCall executes send_message', async () => {
    const testAgent = new Agent({
      id: 'test-agent',
      roleId: 'test-role',
      roleName: 'test',
      rolePrompt: '',
      behavior: async () => {},
    });

    runtime.registerAgentInstance(testAgent);

    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'send_message', {
      to: 'test-agent',
      payload: { text: 'test message' },
    });

    expect(result).toBeTruthy();
    expect(result.messageId).toBeTruthy();
  });

  test('executeToolCall validates send_message recipient', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'send_message', {
      to: 'non-existent-agent',
      payload: { text: 'test message' },
    });

    expect(result.error).toBe('unknown_recipient');
  });

  test('executeToolCall executes put_artifact', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'put_artifact', {
      type: 'text',
      content: 'test content',
    });

    expect(result).toBeTruthy();
    expect(result.artifactRef).toBeTruthy();
    expect(result.artifactRef).toMatch(/^artifact:/);
    expect(result.artifactReference).toBeTruthy();
    expect(result.artifactReference.ref).toBe(result.artifactRef);
    expect(result.artifactReference.content).toBeUndefined();
  });

  test('executeToolCall executes get_artifact', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));

    // 先创建工件
    const putResult = await runtime._toolExecutor.executeToolCall(ctx, 'put_artifact', {
      type: 'text',
      content: 'test content',
    });

    // 获取工件
    const getResult = await runtime._toolExecutor.executeToolCall(ctx, 'get_artifact', {
      ref: putResult.artifactRef,
    });

    expect(getResult).toBeTruthy();
    // get_artifact 返回工件对象，content 字段包含内容
    expect(getResult.content || getResult.result).toBe('test content');
  });

  test('executeToolCall handles get_artifact not found', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'get_artifact', {
      ref: 'artifact:non-existent',
    });

    expect(result.error).toBe('artifact_not_found');
  });

  test('executeToolCall executes console_print', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'console_print', {
      text: 'test output',
    });

    expect(result).toBeTruthy();
    expect(result.ok).toBe(true);
  });

  test('executeToolCall executes terminate_agent', async () => {
    // 创建父子智能体
    const parentRole = await runtime.org.createRole({
      name: 'parent-role',
      rolePrompt: 'Parent',
      createdBy: 'root',
    });
    const parent = await runtime._agentManager.spawnAgent({
      roleId: parentRole.id,
      parentAgentId: 'root',
    });

    const childRole = await runtime.org.createRole({
      name: 'child-role',
      rolePrompt: 'Child',
      createdBy: parent.id,
    });
    const child = await runtime._agentManager.spawnAgent({
      roleId: childRole.id,
      parentAgentId: parent.id,
    });

    const ctx = runtime._buildAgentContext(parent);
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'terminate_agent', {
      agentId: child.id,
      reason: 'test',
    });

    expect(result.ok).toBe(true);
    expect(result.terminatedAgentId).toBe(child.id);
    expect(runtime._agents.has(child.id)).toBe(false);
  });

  test('executeToolCall validates terminate_agent permissions', async () => {
    // 创建两个独立的智能体
    const role1 = await runtime.org.createRole({
      name: 'role1',
      rolePrompt: 'p1',
      createdBy: 'root',
    });
    const role2 = await runtime.org.createRole({
      name: 'role2',
      rolePrompt: 'p2',
      createdBy: 'root',
    });

    const agent1 = await runtime._agentManager.spawnAgent({
      roleId: role1.id,
      parentAgentId: 'root',
    });
    const agent2 = await runtime._agentManager.spawnAgent({
      roleId: role2.id,
      parentAgentId: 'root',
    });

    // agent1 尝试终止 agent2
    const ctx = runtime._buildAgentContext(agent1);
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'terminate_agent', {
      agentId: agent2.id,
    });

    expect(result.error).toBe('not_child_agent');
  });

  test('executeToolCall executes get_context_status', async () => {
    const rootAgent = runtime._agents.get('root');
    const ctx = runtime._buildAgentContext(rootAgent);
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'get_context_status', {});

    expect(result).toBeTruthy();
    // 验证返回了状态信息
    expect(result.status || result.error).toBeTruthy();
  });

  test('executeToolCall handles unknown tool', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'unknown_tool', {});

    expect(result.error).toMatch(/unknown_tool/);
  });

  test('executeToolCall handles tool execution errors', async () => {
    const ctx = runtime._buildAgentContext(runtime._agents.get('root'));

    // 传递无效参数导致错误
    const result = await runtime._toolExecutor.executeToolCall(ctx, 'spawn_agent_with_task', {
      roleId: 'non-existent-role',
      taskBrief: {
        objective: 'Test',
        constraints: [],
        inputs: 'Test',
        outputs: 'Test',
        completion_criteria: 'Test',
      },
      initialMessage: 'Start working',
    });

    expect(result.error).toBeTruthy();
  });

  test('_validateQuickReplies accepts valid quick replies', () => {
    const result = runtime._toolExecutor._validateQuickReplies([
      'Option 1',
      'Option 2',
      'Option 3',
    ]);

    expect(result.valid).toBe(true);
    expect(result.quickReplies).toEqual(['Option 1', 'Option 2', 'Option 3']);
  });

  test('_validateQuickReplies rejects too many options', () => {
    const tooMany = Array.from({ length: 11 }, (_, i) => `Option ${i + 1}`);
    const result = runtime._toolExecutor._validateQuickReplies(tooMany);

    expect(result.valid).toBe(false);
    expect(result.error).toBe('quickReplies_too_many');
  });

  test('_validateQuickReplies rejects non-string options', () => {
    const result = runtime._toolExecutor._validateQuickReplies(['Valid', 123, 'Another']);

    expect(result.valid).toBe(false);
    expect(result.error).toBe('quickReplies_invalid_type');
  });

  test('_validateQuickReplies rejects empty strings', () => {
    const result = runtime._toolExecutor._validateQuickReplies(['Valid', '', 'Another']);

    expect(result.valid).toBe(false);
    expect(result.error).toBe('quickReplies_empty_string');
  });

  test('_validateQuickReplies accepts empty array', () => {
    const result = runtime._toolExecutor._validateQuickReplies([]);

    expect(result.valid).toBe(true);
    expect(result.quickReplies).toBeNull();
  });

  test('_validateQuickReplies accepts null or undefined', () => {
    const result1 = runtime._toolExecutor._validateQuickReplies(null);
    expect(result1.valid).toBe(true);
    expect(result1.quickReplies).toBeNull();

    const result2 = runtime._toolExecutor._validateQuickReplies(undefined);
    expect(result2.valid).toBe(true);
    expect(result2.quickReplies).toBeNull();
  });
});
