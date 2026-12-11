import { describe, expect, test } from 'bun:test';
import path from 'node:path';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { WorkspaceManager } from '../../src/platform/services/workspace/workspace_manager.ts';
import { CommandExecutor } from '../../src/platform/services/workspace/command_executor.ts';
import { ToolExecutor } from '../../src/platform/runtime/tool_executor.ts';

const noopLogger = {
  trace: async () => {},
  debug: async () => {},
  info: async () => {},
  warn: async () => {},
  error: async () => {},
};

function createToolRuntime(workspaceManager: WorkspaceManager, commandExecutor: CommandExecutor) {
  const agentTasks = new Map<string, string>([
    ['agent-A', 'task-A'],
    ['agent-B', 'task-B'],
  ]);

  return {
    log: noopLogger,
    moduleLoader: { hasToolName: () => false },
    workspaceManager,
    commandExecutor,
    taskStateManager: { getTask: () => ({ dataDirId: 'default' }) },
    _getDataDirConfig: () => ({
      absolutePath: path.dirname(workspaceManager.getWorkspacePath('task-A') ?? process.cwd()),
    }),
    _getAgentTaskId: (agentId: string) => agentTasks.get(agentId) ?? null,
    _agentManager: {
      findOrCreateWorkspaceForAgent: async (agentId: string) => agentTasks.get(agentId) ?? null,
    },
  };
}

describe('GAP-007 workspace security acceptance', () => {
  test('task file tools only access the current task workspace and reject escape paths', async () => {
    const root = path.resolve(
      process.cwd(),
      `test/.tmp/workspace_security_acceptance_${Date.now()}_${Math.random().toString(36).slice(2)}`
    );
    await rm(root, { recursive: true, force: true });
    await mkdir(root, { recursive: true });

    try {
      const workspaceManager = new WorkspaceManager({ workspaceRoot: root, logger: noopLogger });
      await workspaceManager.assignWorkspace('task-A', path.join(root, 'task-A'));
      await workspaceManager.assignWorkspace('task-B', path.join(root, 'task-B'));
      await workspaceManager.writeFile('task-B', 'secret.txt', 'task B secret');

      const commandExecutor = new CommandExecutor({ defaultTimeoutMs: 1000, logger: noopLogger });
      const toolExecutor = new ToolExecutor(createToolRuntime(workspaceManager, commandExecutor));
      const ctx = { agent: { id: 'agent-A' } };

      const traversalRead = await toolExecutor.executeToolCall(ctx, 'read_file', {
        path: '../task-B/secret.txt',
      });
      expect(traversalRead.error).toBe('path_traversal_blocked');

      const absoluteRead = await toolExecutor.executeToolCall(ctx, 'read_file', {
        path: path.join(root, 'task-B', 'secret.txt'),
      });
      expect(absoluteRead.error).toBe('absolute_path_blocked');

      const ignoredWorkspaceIdRead = await toolExecutor.executeToolCall(ctx, 'read_file', {
        workspaceId: 'task-B',
        path: 'secret.txt',
      });
      expect(ignoredWorkspaceIdRead.error).toBe('file_not_found');

      const writeResult = await toolExecutor.executeToolCall(ctx, 'write_file', {
        workspaceId: 'task-B',
        path: 'own.txt',
        content: 'task A content',
      });
      expect(writeResult.ok).toBe(true);

      const taskARead = await workspaceManager.readFile('task-A', 'own.txt');
      const taskBRead = await workspaceManager.readFile('task-B', 'own.txt');
      expect(taskARead.content).toBe('task A content');
      expect(taskBRead.error).toBe('file_not_found');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test('run_command is constrained by workspace cwd, allow list, path rules, and timeout', async () => {
    const root = path.resolve(
      process.cwd(),
      `test/.tmp/workspace_command_acceptance_${Date.now()}_${Math.random().toString(36).slice(2)}`
    );
    await rm(root, { recursive: true, force: true });
    await mkdir(root, { recursive: true });

    try {
      const workspaceManager = new WorkspaceManager({ workspaceRoot: root, logger: noopLogger });
      await workspaceManager.assignWorkspace('task-A', path.join(root, 'task-A'));
      const commandExecutor = new CommandExecutor({ defaultTimeoutMs: 1000, logger: noopLogger });
      const toolExecutor = new ToolExecutor(createToolRuntime(workspaceManager, commandExecutor));
      const ctx = { agent: { id: 'agent-A' } };

      await workspaceManager.writeFile('task-A', 'nested/value.txt', 'ok');

      const cwdResult = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: 'cat value.txt',
        cwd: 'nested',
      });
      expect(cwdResult.exitCode).toBe(0);
      expect(cwdResult.stdout).toContain('ok');

      const illegalCommand = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: 'curl https://example.com',
      });
      expect(illegalCommand.error).toBe('command_blocked');
      expect(illegalCommand.stderr).toContain('blocked_command:curl');

      const cwdEscape = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: 'pwd',
        cwd: '..',
      });
      expect(cwdEscape.error).toBe('path_traversal_blocked');

      const argEscape = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: 'cat ../task-B/secret.txt',
      });
      expect(argEscape.error).toBe('command_blocked');
      expect(argEscape.stderr).toContain('path_traversal_blocked');

      await workspaceManager.writeFile('task-B', 'secret.txt', 'task B secret');
      const cdEscape = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: 'cd .. && cat task-B/secret.txt',
      });
      expect(cdEscape.error).toBe('command_blocked');
      expect(cdEscape.stderr).toContain('dangerous_pattern');
      expect(cdEscape.stdout).not.toContain('task B secret');

      const outsidePath = path.join(root, 'outside.txt');
      const redirectEscape = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: `echo leaked > ${outsidePath}`,
      });
      expect(redirectEscape.error).toBe('command_blocked');
      expect(redirectEscape.stderr).toContain('dangerous_pattern');
      await expect(readFile(outsidePath, 'utf8')).rejects.toThrow();

      const interpreterEscape = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command:
          "node -e \"console.log(require('fs').readFileSync('../task-B/secret.txt','utf8'))\"",
      });
      expect(interpreterEscape.error).toBe('command_blocked');
      expect(interpreterEscape.stderr).toContain('not_allowed:node');
      expect(interpreterEscape.stdout).not.toContain('task B secret');

      const quoteConcatEscape = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: `cat ''${path.join(root, 'task-B', 'secret.txt')}`,
      });
      expect(quoteConcatEscape.error).toBe('command_blocked');
      expect(quoteConcatEscape.stderr).toContain('absolute_path_blocked');
      expect(quoteConcatEscape.stdout).not.toContain('task B secret');

      const sortReadEscape = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: 'sort ../task-B/secret.txt',
      });
      expect(sortReadEscape.error).toBe('command_blocked');
      expect(sortReadEscape.stderr).toContain('path_traversal_blocked');
      expect(sortReadEscape.stdout).not.toContain('task B secret');

      const sortWriteEscape = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: `sort nested/value.txt -o ${path.join(root, 'sorted-outside.txt')}`,
      });
      expect(sortWriteEscape.error).toBe('command_blocked');
      expect(sortWriteEscape.stderr).toContain('absolute_path_blocked');

      const timeoutResult = await toolExecutor.executeToolCall(ctx, 'run_command', {
        command: 'sleep 60',
        timeoutMs: 200,
      });
      expect(timeoutResult.error).toBe('command_timeout');
      expect(timeoutResult.timedOut).toBe(true);
      expect(timeoutResult.timeoutMs).toBe(200);
    } finally {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await rm(root, { recursive: true, force: true });
    }
  });
});
