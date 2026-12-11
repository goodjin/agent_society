import { describe, expect, test } from 'bun:test';
import { PromptLoader } from '../../src/platform/prompt_loader.ts';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

describe('PromptLoader', () => {
  test('compose replaces placeholders', async () => {
    const loader = new PromptLoader({ promptsDir: path.resolve(process.cwd(), 'config/prompts') });
    const template = 'A={{BASE}} B={{ROLE}} C={{TASK}}';
    const out = loader.compose({
      base: 'b',
      composeTemplate: template,
      rolePrompt: 'r',
      taskText: 't',
    });
    expect(out).toBe('A=b B=r C=t');
  });

  test('root prompt requires concise rolePrompt and clarified task message', async () => {
    const rootPath = path.resolve(process.cwd(), 'config/prompts/root.txt');
    const content = await readFile(rootPath, 'utf8');
    expect(content).toContain('rolePrompt 必须包含');
    expect(content).toContain('保持简洁');
    expect(content).toContain('send_message');
    expect(content).toContain('to=user');
  });

  test('tool rules require stopping after delivery', async () => {
    const toolRulesPath = path.resolve(process.cwd(), 'config/prompts/tool_rules.txt');
    const content = await readFile(toolRulesPath, 'utf8');
    expect(content).toContain('【防重复执行（提示词规则）】');
    expect(content).toContain('停止调用工具');
  });

  test('saves prompt templates by type with metadata and version bump', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'prompt-loader-'));
    try {
      const loader = new PromptLoader({ promptsDir: tmpDir });

      const saved = await loader.savePromptTemplate({
        type: 'role',
        name: 'reviewer',
        content: 'Review {{artifactId}} for {{owner}}.',
      });
      expect(saved.id).toBe('role/reviewer');
      expect(saved.version).toBe('1.0.0');
      expect(saved.variables).toEqual(['artifactId', 'owner']);

      const content = await readFile(path.join(tmpDir, 'role', 'reviewer.txt'), 'utf8');
      expect(content).toBe('Review {{artifactId}} for {{owner}}.');

      const updated = await loader.savePromptTemplate({
        type: 'role',
        name: 'reviewer',
        content: 'Review {{artifactId}}.',
      });
      expect(updated.version).toBe('1.0.1');
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('dynamically reloads templates and replaces variables', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'prompt-loader-'));
    try {
      const loader = new PromptLoader({ promptsDir: tmpDir });
      await loader.savePromptTemplate({
        type: 'task',
        name: 'brief',
        content: 'Task {{taskId}}: {{objective}}',
      });

      const first = await loader.renderPromptTemplate('task/brief', {
        taskId: 'T-1',
        objective: 'write tests',
      });
      expect(first).toBe('Task T-1: write tests');

      await writeFile(path.join(tmpDir, 'task', 'brief.txt'), 'Updated {{taskId}}', 'utf8');
      const second = await loader.renderPromptTemplate(
        { type: 'task', name: 'brief' },
        { taskId: 'T-2' }
      );
      expect(second).toBe('Updated T-2');

      const loaded = await loader.loadPromptTemplate('task/brief');
      expect(loaded.variables).toEqual(['taskId']);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('does not silently ignore corrupted prompt template metadata', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'prompt-loader-'));
    try {
      const loader = new PromptLoader({ promptsDir: tmpDir });
      await loader.savePromptTemplate({
        type: 'tool',
        name: 'runner',
        content: 'Run {{command}}',
      });
      await writeFile(path.join(tmpDir, 'tool', 'runner.meta.json'), '{not-json', 'utf8');

      await expect(loader.loadPromptTemplate('tool/runner')).rejects.toThrow(
        '提示词模板元数据损坏'
      );
      await expect(
        loader.savePromptTemplate({
          type: 'tool',
          name: 'runner',
          content: 'Run {{command}} safely',
        })
      ).rejects.toThrow('提示词模板元数据损坏');
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  test('rejects prompt template path traversal', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'prompt-loader-'));
    try {
      const loader = new PromptLoader({ promptsDir: tmpDir });
      await expect(
        loader.savePromptTemplate({
          type: 'role',
          name: '../escape',
          content: 'bad',
        })
      ).rejects.toThrow('不能包含路径片段');
      await expect(loader.loadSystemPromptFile('../outside.txt')).rejects.toThrow(
        '不能超出 promptsDir'
      );
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
