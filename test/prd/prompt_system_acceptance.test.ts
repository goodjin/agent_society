import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Runtime } from '../../src/platform/core/runtime.ts';
import { PromptLoader } from '../../src/platform/prompt_loader.ts';

describe('PRD FR-009 提示词系统验收', () => {
  test('AC-009-01 creates and saves prompt templates under config/prompts type directories', async () => {
    const promptsDir = await mkdtemp(path.join(os.tmpdir(), 'prd-prompts-'));
    try {
      const loader = new PromptLoader({ promptsDir });

      const template = await loader.savePromptTemplate({
        type: 'role',
        name: 'planner',
        content: '你是{{team}}的计划智能体。',
      });

      expect(template.id).toBe('role/planner');
      expect(template.type).toBe('role');
      expect(template.version).toBe('1.0.0');
      expect(template.variables).toEqual(['team']);
      expect(await readFile(path.join(promptsDir, 'role', 'planner.txt'), 'utf8')).toBe(
        '你是{{team}}的计划智能体。'
      );

      const listed = await loader.listPromptTemplates({ type: 'role' });
      expect(listed.map((item) => item.id)).toContain('role/planner');
    } finally {
      await rm(promptsDir, { recursive: true, force: true });
    }
  });

  test('AC-009-02 dynamically loads role prompt templates and replaces variables', async () => {
    const promptsDir = await mkdtemp(path.join(os.tmpdir(), 'prd-prompts-'));
    let runtime: Runtime | null = null;
    try {
      const loader = new PromptLoader({ promptsDir });
      await loader.savePromptTemplate({
        type: 'role',
        name: 'executor',
        content: '执行任务 {{taskId}}，工作区 {{workspace}}。',
      });

      const first = await loader.renderPromptTemplate('role/executor', {
        taskId: 'task-1',
        workspace: '/tmp/a',
      });
      expect(first).toBe('执行任务 task-1，工作区 /tmp/a。');

      await writeFile(path.join(promptsDir, 'role', 'executor.txt'), '刷新后的 {{taskId}}', 'utf8');
      const second = await loader.renderPromptTemplate('role/executor', { taskId: 'task-2' });
      expect(second).toBe('刷新后的 task-2');

      const runtimeDir = path.join(promptsDir, 'runtime');
      const configPath = path.join(promptsDir, 'app.json');
      await writeFile(
        configPath,
        JSON.stringify({
          promptsDir: path.resolve(process.cwd(), 'config/prompts'),
          artifactsDir: path.join(promptsDir, 'artifacts'),
          runtimeDir,
          maxSteps: 5,
        }),
        'utf8'
      );

      runtime = new Runtime({ configPath });
      await runtime.init();
      runtime.prompts = loader;
      const role = await runtime.org.createRole({
        name: 'executor-role',
        rolePrompt: 'fallback',
        promptTemplateId: 'role/executor',
      });
      const agent = await runtime._agentManager.spawnAgent({
        roleId: role.id,
        parentAgentId: 'root',
        taskId: 'task-3',
      });
      expect(agent.rolePrompt).toBe('刷新后的 task-3');
    } finally {
      if (runtime) {
        await runtime.shutdown();
      }
      await rm(promptsDir, { recursive: true, force: true });
    }
  });

  test('AC-009-02 rejects corrupted role templates before persisting agent metadata', async () => {
    const promptsDir = await mkdtemp(path.join(os.tmpdir(), 'prd-prompts-'));
    let runtime: Runtime | null = null;
    try {
      const loader = new PromptLoader({ promptsDir });
      await loader.savePromptTemplate({
        type: 'role',
        name: 'broken',
        content: '坏模板 {{taskId}}',
      });
      await writeFile(path.join(promptsDir, 'role', 'broken.meta.json'), '{bad-json', 'utf8');

      const configPath = path.join(promptsDir, 'app.json');
      await writeFile(
        configPath,
        JSON.stringify({
          promptsDir: path.resolve(process.cwd(), 'config/prompts'),
          artifactsDir: path.join(promptsDir, 'artifacts'),
          runtimeDir: path.join(promptsDir, 'runtime'),
          maxSteps: 5,
        }),
        'utf8'
      );

      runtime = new Runtime({ configPath });
      await runtime.init();
      runtime.prompts = loader;
      const role = await runtime.org.createRole({
        name: 'broken-role',
        rolePrompt: 'fallback',
        promptTemplateId: 'role/broken',
      });
      const beforeOrgAgents = runtime.org._agents.size;
      const beforeRuntimeAgents = runtime._agents.size;

      await expect(
        runtime._agentManager.spawnAgent({
          roleId: role.id,
          parentAgentId: 'root',
          taskId: 'task-broken',
        })
      ).rejects.toThrow('提示词模板元数据损坏');

      expect(runtime.org._agents.size).toBe(beforeOrgAgents);
      expect(runtime._agents.size).toBe(beforeRuntimeAgents);
    } finally {
      if (runtime) {
        await runtime.shutdown();
      }
      await rm(promptsDir, { recursive: true, force: true });
    }
  });
});
