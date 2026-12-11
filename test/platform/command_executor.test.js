import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import path from 'node:path';
import { rm, mkdir, writeFile } from 'node:fs/promises';
import { CommandExecutor } from '../../src/platform/services/workspace/command_executor.ts';

describe('CommandExecutor', () => {
  /**
   * Property 5: 危险命令拦截
   * *For any* 包含危险关键词的命令（如 sudo、rm -rf /），run_command 应拒绝执行并返回错误
   *
   * **Validates: Requirements 10.5**
   */
  test('Property 5: 危险命令拦截', async () => {
    await fc.assert(
      fc.asyncProperty(
        // 生成包含危险关键词的命令
        fc.oneof(
          // sudo 命令
          fc.constantFrom(
            'sudo apt-get install',
            'sudo rm -rf /',
            'sudo chmod 777 /etc',
            'SUDO apt update',
            'echo test && sudo ls'
          ),
          // rm -rf / 命令
          fc.constantFrom('rm -rf /', 'rm -rf /*', 'RM -RF /', 'rm    -rf   /'),
          // su 命令
          fc.constantFrom('su root', 'su - admin', 'SU root'),
          // 其他危险命令
          fc.constantFrom(
            'chmod 777 /etc/passwd',
            'mkfs /dev/sda',
            'dd if=/dev/zero of=/dev/sda',
            '> /dev/sda',
            'shutdown -h now',
            'reboot',
            'init 0',
            'init 6',
            ':(){ :|:& };:'
          )
        ),
        async (dangerousCommand) => {
          const workspaceDir = path.resolve(
            process.cwd(),
            `test/.tmp/pbt_cmd_danger_${Date.now()}_${Math.random().toString(36).slice(2)}`
          );
          await rm(workspaceDir, { recursive: true, force: true });
          await mkdir(workspaceDir, { recursive: true });

          try {
            const executor = new CommandExecutor();

            // 验证 _checkCommandSafety 检测到危险命令
            const safetyCheck = executor._checkCommandSafety(dangerousCommand);
            expect(safetyCheck.blocked).toBe(true);
            expect(safetyCheck.reason).toBeDefined();

            // 验证 execute 拒绝执行危险命令
            const result = await executor.execute(workspaceDir, dangerousCommand);
            expect(result.error).toBe('command_blocked');
          } finally {
            await rm(workspaceDir, { recursive: true, force: true });
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property 6: 命令执行超时
   * *For any* 执行时间超过超时限制的命令，run_command 应在超时后终止命令并返回超时错误
   *
   * **Validates: Requirements 10.4, 10.6**
   */
  test('Property 6: 命令执行超时', async () => {
    await fc.assert(
      fc.asyncProperty(
        // 生成超时时间（200-500ms 之间，保持测试快速）
        fc.integer({ min: 200, max: 500 }),
        async (timeoutMs) => {
          const workspaceDir = path.resolve(
            process.cwd(),
            `test/.tmp/pbt_cmd_timeout_${Date.now()}_${Math.random().toString(36).slice(2)}`
          );
          await rm(workspaceDir, { recursive: true, force: true });
          await mkdir(workspaceDir, { recursive: true });

          try {
            const executor = new CommandExecutor({ defaultTimeoutMs: timeoutMs });
            const sleepCommand = 'sleep 60';

            const startTime = Date.now();
            const result = await executor.execute(workspaceDir, sleepCommand);
            const elapsed = Date.now() - startTime;

            // 验证返回超时错误
            expect(result.error).toBe('command_timeout');
            expect(result.timedOut).toBe(true);
            expect(result.timeoutMs).toBe(timeoutMs);

            // 验证实际执行时间接近超时时间（允许 1000ms 误差）
            expect(elapsed).toBeLessThan(timeoutMs + 1000);
          } finally {
            // 等待一小段时间让进程完全终止，避免 EBUSY 错误
            await new Promise((resolve) => setTimeout(resolve, 250));
            try {
              await rm(workspaceDir, { recursive: true, force: true });
            } catch {
              // 忽略清理错误
            }
          }
        }
      ),
      { numRuns: 10 } // 减少迭代次数，因为每次迭代都需要等待超时
    );
  }, 30000); // 增加测试超时时间到30秒

  /**
   * Property 7: 命令结果完整性
   * *For any* 成功执行的命令，run_command 返回的结果应包含 stdout、stderr 和 exitCode 三个字段
   *
   * **Validates: Requirements 10.3**
   */
  test('Property 7: 命令结果完整性', async () => {
    await fc.assert(
      fc.asyncProperty(
        // 生成简单的安全命令
        fc.oneof(
          // echo 命令
          fc
            .string({ minLength: 0, maxLength: 50 })
            .filter(
              (s) =>
                !s.includes('sudo') &&
                !s.includes('rm -rf') &&
                !s.includes('`') &&
                !s.includes('$') &&
                !s.includes(';') &&
                !s.includes('&') &&
                !s.includes('|') &&
                !s.includes('>') &&
                !s.includes('<') &&
                !s.includes('~') &&
                !s.includes('*') &&
                !s.includes('?') &&
                !s.includes('[') &&
                !s.includes(']') &&
                !s.includes('{') &&
                !s.includes('}')
            )
            .map((s) => {
              const isWindows = process.platform === 'win32';
              // 转义引号
              const escaped = s.replace(/"/g, '\\"');
              return isWindows ? `echo "${escaped}"` : `echo "${escaped}"`;
            }),
          // 其他简单命令
          fc.constantFrom(
            process.platform === 'win32' ? 'dir' : 'ls',
            process.platform === 'win32' ? 'echo hello' : 'echo hello',
            process.platform === 'win32' ? 'type nul' : 'true'
          )
        ),
        async (safeCommand) => {
          const workspaceDir = path.resolve(
            process.cwd(),
            `test/.tmp/pbt_cmd_result_${Date.now()}_${Math.random().toString(36).slice(2)}`
          );
          await rm(workspaceDir, { recursive: true, force: true });
          await mkdir(workspaceDir, { recursive: true });

          try {
            const executor = new CommandExecutor({ defaultTimeoutMs: 5000 });

            const result = await executor.execute(workspaceDir, safeCommand);

            // 验证结果包含所有必需字段
            expect(result.error).toBeUndefined();
            expect(typeof result.stdout).toBe('string');
            expect(typeof result.stderr).toBe('string');
            expect(typeof result.exitCode).toBe('number');
          } finally {
            await rm(workspaceDir, { recursive: true, force: true });
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  // 基础单元测试
  test('execute runs command in correct working directory', async () => {
    const workspaceDir = path.resolve(process.cwd(), 'test/.tmp/cmd_cwd_test');
    await rm(workspaceDir, { recursive: true, force: true });
    await mkdir(workspaceDir, { recursive: true });

    // 创建一个测试文件
    await writeFile(path.join(workspaceDir, 'test.txt'), 'hello world', 'utf8');

    try {
      const executor = new CommandExecutor();
      const isWindows = process.platform === 'win32';
      const command = isWindows ? 'type test.txt' : 'cat test.txt';

      const result = await executor.execute(workspaceDir, command);

      expect(result.error).toBeUndefined();
      expect(result.stdout).toContain('hello world');
      expect(result.exitCode).toBe(0);
    } finally {
      await rm(workspaceDir, { recursive: true, force: true });
    }
  });

  test('_checkCommandSafety allows safe commands', () => {
    const executor = new CommandExecutor();

    const safeCommands = ['ls -la', 'echo hello', 'cat file.txt', 'pwd', 'sleep 1'];

    for (const cmd of safeCommands) {
      const result = executor._checkCommandSafety(cmd);
      expect(result.blocked).toBe(false);
    }
  });

  test('execute returns stderr for failed commands', async () => {
    const workspaceDir = path.resolve(process.cwd(), 'test/.tmp/cmd_stderr_test');
    await rm(workspaceDir, { recursive: true, force: true });
    await mkdir(workspaceDir, { recursive: true });

    try {
      const executor = new CommandExecutor();
      const isWindows = process.platform === 'win32';
      // 尝试读取不存在的文件
      const command = isWindows ? 'type nonexistent_file.txt' : 'cat nonexistent_file.txt';

      const result = await executor.execute(workspaceDir, command);

      expect(result.error).toBeUndefined();
      expect(result.exitCode).not.toBe(0);
      // stderr 或 stdout 应该包含错误信息
      expect(result.stderr.length + result.stdout.length).toBeGreaterThan(0);
    } finally {
      await rm(workspaceDir, { recursive: true, force: true });
    }
  });

  test('execute rejects cwd outside workspace', async () => {
    const workspaceDir = path.resolve(process.cwd(), 'test/.tmp/cmd_cwd_escape_test');
    await rm(workspaceDir, { recursive: true, force: true });
    await mkdir(workspaceDir, { recursive: true });

    try {
      const executor = new CommandExecutor();
      const result = await executor.execute(workspaceDir, 'pwd', { cwd: '..' });

      expect(result.error).toBe('path_traversal_blocked');
      expect(result.stderr).toContain('Invalid cwd');
    } finally {
      await rm(workspaceDir, { recursive: true, force: true });
    }
  });

  test('execute rejects path traversal command arguments', async () => {
    const workspaceDir = path.resolve(process.cwd(), 'test/.tmp/cmd_arg_escape_test');
    await rm(workspaceDir, { recursive: true, force: true });
    await mkdir(workspaceDir, { recursive: true });

    try {
      const executor = new CommandExecutor();
      const result = await executor.execute(workspaceDir, 'cat ../secret.txt');

      expect(result.error).toBe('command_blocked');
      expect(result.stderr).toContain('path_traversal_blocked');
    } finally {
      await rm(workspaceDir, { recursive: true, force: true });
    }
  });

  test('execute rejects cd-based workspace escape chains', async () => {
    const rootDir = path.resolve(process.cwd(), 'test/.tmp/cmd_cd_escape_test');
    const taskA = path.join(rootDir, 'task-A');
    const taskB = path.join(rootDir, 'task-B');
    await rm(rootDir, { recursive: true, force: true });
    await mkdir(taskA, { recursive: true });
    await mkdir(taskB, { recursive: true });
    await writeFile(path.join(taskB, 'secret.txt'), 'SECRET', 'utf8');

    try {
      const executor = new CommandExecutor();
      const result = await executor.execute(taskA, 'cd .. && cat task-B/secret.txt');

      expect(result.error).toBe('command_blocked');
      expect(result.stderr).toContain('dangerous_pattern');
      expect(result.stdout).not.toContain('SECRET');
    } finally {
      await rm(rootDir, { recursive: true, force: true });
    }
  });

  test('execute rejects shell redirection outside workspace', async () => {
    const workspaceDir = path.resolve(process.cwd(), 'test/.tmp/cmd_redirect_workspace');
    const outsideFile = path.resolve(process.cwd(), 'test/.tmp/cmd_redirect_outside.txt');
    await rm(workspaceDir, { recursive: true, force: true });
    await rm(outsideFile, { force: true });
    await mkdir(workspaceDir, { recursive: true });

    try {
      const executor = new CommandExecutor();
      const result = await executor.execute(workspaceDir, `echo SECRET > ${outsideFile}`);

      expect(result.error).toBe('command_blocked');
      expect(result.stderr).toContain('dangerous_pattern');
    } finally {
      await rm(workspaceDir, { recursive: true, force: true });
      await rm(outsideFile, { force: true });
    }
  });

  test('execute rejects interpreter inline filesystem escape', async () => {
    const rootDir = path.resolve(process.cwd(), 'test/.tmp/cmd_interpreter_escape_test');
    const taskA = path.join(rootDir, 'task-A');
    const taskB = path.join(rootDir, 'task-B');
    await rm(rootDir, { recursive: true, force: true });
    await mkdir(taskA, { recursive: true });
    await mkdir(taskB, { recursive: true });
    await writeFile(path.join(taskB, 'secret.txt'), 'SECRET', 'utf8');

    try {
      const executor = new CommandExecutor();
      const result = await executor.execute(
        taskA,
        "node -e \"console.log(require('fs').readFileSync('../task-B/secret.txt','utf8'))\""
      );

      expect(result.error).toBe('command_blocked');
      expect(result.stderr).toContain('not_allowed:node');
      expect(result.stdout).not.toContain('SECRET');
    } finally {
      await rm(rootDir, { recursive: true, force: true });
    }
  });

  test('execute rejects shell quote concatenation path escape', async () => {
    const workspaceDir = path.resolve(process.cwd(), 'test/.tmp/cmd_quote_concat_workspace');
    const outsideFile = path.resolve(process.cwd(), 'test/.tmp/cmd_quote_concat_outside.txt');
    await rm(workspaceDir, { recursive: true, force: true });
    await rm(outsideFile, { force: true });
    await mkdir(workspaceDir, { recursive: true });
    await writeFile(outsideFile, 'OUTSIDE_SECRET', 'utf8');

    try {
      const executor = new CommandExecutor();
      const result = await executor.execute(workspaceDir, `cat ''${outsideFile}`);

      expect(result.error).toBe('command_blocked');
      expect(result.stderr).toContain('absolute_path_blocked');
      expect(result.stdout).not.toContain('OUTSIDE_SECRET');
    } finally {
      await rm(workspaceDir, { recursive: true, force: true });
      await rm(outsideFile, { force: true });
    }
  });

  test('execute rejects sort and uniq path escapes', async () => {
    const rootDir = path.resolve(process.cwd(), 'test/.tmp/cmd_sort_uniq_escape_test');
    const taskA = path.join(rootDir, 'task-A');
    const taskB = path.join(rootDir, 'task-B');
    const outsideFile = path.join(rootDir, 'outside.txt');
    await rm(rootDir, { recursive: true, force: true });
    await mkdir(taskA, { recursive: true });
    await mkdir(taskB, { recursive: true });
    await writeFile(path.join(taskA, 'input.txt'), 'b\na\n', 'utf8');
    await writeFile(path.join(taskB, 'secret.txt'), 'SECRET\n', 'utf8');

    try {
      const executor = new CommandExecutor();

      const sortRead = await executor.execute(taskA, 'sort ../task-B/secret.txt');
      expect(sortRead.error).toBe('command_blocked');
      expect(sortRead.stderr).toContain('path_traversal_blocked');
      expect(sortRead.stdout).not.toContain('SECRET');

      const uniqRead = await executor.execute(taskA, 'uniq ../task-B/secret.txt');
      expect(uniqRead.error).toBe('command_blocked');
      expect(uniqRead.stderr).toContain('path_traversal_blocked');
      expect(uniqRead.stdout).not.toContain('SECRET');

      const sortWrite = await executor.execute(taskA, `sort input.txt -o ${outsideFile}`);
      expect(sortWrite.error).toBe('command_blocked');
      expect(sortWrite.stderr).toContain('absolute_path_blocked');
    } finally {
      await rm(rootDir, { recursive: true, force: true });
    }
  });
});
