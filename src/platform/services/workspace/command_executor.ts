// @ts-nocheck
/* eslint-disable */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createNoopModuleLogger } from '../../utils/logger/logger.js';

const WINDOWS_ABSOLUTE_PATH_RE = /^(?:[a-zA-Z]:[\\/]|\\)/;

/**
 * 命令执行选项
 * @typedef {Object} ExecOptions
 * @property {string|undefined} cwd - 工作目录
 * @property {Record<string, string>|undefined} env - 环境变量
 * @property {number|undefined} timeout - 超时时间（毫秒）
 * @property {number|undefined} maxBuffer - 最大缓冲区大小
 * @property {BufferEncoding|undefined} encoding - 编码
 */

/**
 * 命令执行结果
 * @typedef {Object} CommandResult
 * @property {number} exitCode - 退出码
 * @property {string} stdout - 标准输出
 * @property {string} stderr - 标准错误
 * @property {NodeJS.Signals|undefined} signal - 信号
 * @property {boolean|undefined} timedOut - 是否超时
 */

/**
 * 命令验证结果
 * @typedef {Object} CommandValidationResult
 * @property {boolean} valid - 是否有效
 * @property {string|undefined} reason - 原因
 */

/**
 * 命令执行器
 * 在工作空间内安全执行终端命令
 */
export class CommandExecutor {
  /**
   * @param {{logger?: {trace:(m:string,d?:any)=>Promise<void>, debug:(m:string,d?:any)=>Promise<void>, info:(m:string,d?:any)=>Promise<void>, warn:(m:string,d?:any)=>Promise<void>, error:(m:string,d?:any)=>Promise<void>}, defaultTimeoutMs?: number, workspaceManager?: any, sandbox?: any}} options
   */
  constructor(options = {}) {
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 60000;
    this.log = options.logger ?? createNoopModuleLogger();
    this.workspaceManager = options.workspaceManager;
    this.sandbox = options.sandbox;

    // 危险命令列表
    this._blockedCommands = [
      'rm -rf /',
      'rm -rf /*',
      'rm -rf \\',
      'sudo',
      'su ',
      'chmod 777',
      'mkfs',
      'dd if=',
      '> /dev/',
      'shutdown',
      'reboot',
      'init 0',
      'init 6',
      ':(){ :|:& };:',
      'format c:',
      'del /f /s /q c:',
      'chmod -R 777',
      'chown',
      'usermod',
      'userdel',
      'useradd',
      'passwd',
      'curl',
      'wget',
      'nc ',
      'netcat',
    ];

    // 允许的命令列表
    this._allowedCommands = [
      'ls',
      'pwd',
      'cat',
      'head',
      'tail',
      'wc',
      'grep',
      'find',
      'sort',
      'uniq',
      'mkdir',
      'rm',
      'cp',
      'mv',
      'touch',
      'echo',
      'printf',
      'date',
      'uptime',
      'sleep',
      'true',
    ];

    this._pathConstrainedCommands = [
      'ls',
      'cat',
      'head',
      'tail',
      'wc',
      'grep',
      'find',
      'sort',
      'uniq',
      'mkdir',
      'rm',
      'cp',
      'mv',
      'touch',
    ];
  }

  /**
   * 执行命令
   * @param {string} command
   * @param {ExecOptions|undefined} options
   * @returns {Promise<CommandResult>}
   */
  /**
   * 在给定工作目录（绝对路径）下执行命令 —— 供 run_command 工具调用
   * @param {string} workspacePath
   * @param {string} command
   * @param {{ timeoutMs?: number, env?: Record<string, string>, cwd?: string }} [options]
   * @returns {Promise<CommandResult>}
   */
  async execute(workspacePath, command, options = {}) {
    const workspaceRoot =
      workspacePath && typeof workspacePath === 'string' && workspacePath.trim()
        ? path.resolve(workspacePath)
        : process.cwd();
    const cwdResult = this._resolveCwd(workspaceRoot, options.cwd);
    if (!cwdResult.ok) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Invalid cwd: ${cwdResult.error}`,
        error: cwdResult.error,
        timedOut: false,
      };
    }
    if (!existsSync(cwdResult.cwd)) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Invalid cwd: cwd_not_found:${cwdResult.cwd}`,
        error: 'cwd_not_found',
        timedOut: false,
      };
    }
    return await this.exec(command, {
      cwd: cwdResult.cwd,
      timeout: options.timeoutMs ?? this.defaultTimeoutMs,
      env: options.env,
    });
  }

  async exec(command, options) {
    // 验证命令（返回可诊断原因，避免只有 "Invalid command"）
    const validation = this.validateCommand(command);
    if (!validation.valid) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Invalid command: ${validation.reason || 'unknown_reason'}`,
        error: 'command_blocked',
        timedOut: false,
      };
    }

    // 清理命令
    const sanitized = this.sanitizeCommand(command);

    // 设置默认选项
    const execOptions = {
      cwd: options?.cwd || process.cwd(),
      env: options?.env || process.env,
      timeout: options?.timeout || this.defaultTimeoutMs,
      maxBuffer: options?.maxBuffer || 1024 * 1024,
      encoding: options?.encoding || 'utf-8',
    };

    // 执行命令
    return new Promise((resolve) => {
      const startTime = Date.now();
      let timedOut = false;
      let settled = false;
      let child = null;

      const finish = (result) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timeoutId);
        resolve(result);
      };

      // 设置超时
      const timeoutId = setTimeout(() => {
        timedOut = true;
        if (child && child.pid) {
          this._terminateChildProcess(child);
        }
        finish({
          exitCode: 1,
          stdout: '',
          stderr: `Command timed out after ${execOptions.timeout}ms`,
          error: 'command_timeout',
          timeoutMs: execOptions.timeout,
          timedOut: true,
        });
      }, execOptions.timeout);

      // 执行命令
      child = this._executeCommand(sanitized, execOptions, (error, stdout, stderr, signal) => {
        if (settled) {
          return;
        }

        const duration = Date.now() - startTime;

        if (error) {
          void this.log.info('命令执行完成（有错误）', {
            command: sanitized,
            exitCode: error.code || 1,
            duration,
            error: error.message,
          });

          finish({
            exitCode: error.code || 1,
            stdout: stdout || '',
            stderr: stderr || error.message,
            signal: error.signal || signal,
            timedOut,
          });
        } else {
          void this.log.info('命令执行成功', {
            command: sanitized,
            exitCode: 0,
            duration,
          });

          finish({
            exitCode: 0,
            stdout: stdout || '',
            stderr: stderr || '',
            timedOut,
          });
        }
      });
    });
  }

  /**
   * 在工作空间中执行命令
   * @param {string} workspaceId
   * @param {string} command
   * @param {ExecOptions|undefined} options
   * @returns {Promise<CommandResult>}
   */
  async execInWorkspace(workspaceId, command, options) {
    if (!this.workspaceManager || !this.sandbox) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: 'Workspace manager or sandbox not configured',
        timedOut: false,
      };
    }

    // 获取工作空间
    const workspacePath = this.workspaceManager.getWorkspacePath(workspaceId);
    if (!workspacePath) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Workspace not found: ${workspaceId}`,
        timedOut: false,
      };
    }

    // 验证命令
    const validationResult = this.sandbox.validateCommand(workspaceId, command);
    if (!validationResult.valid) {
      void this.log.warn('命令验证失败', { workspaceId, command, reason: validationResult.reason });
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Command validation failed: ${validationResult.reason}`,
        timedOut: false,
      };
    }

    // 设置工作目录为工作空间路径
    const execOptions = {
      ...options,
      cwd: workspacePath,
      timeout: options?.timeout || this.sandbox.getPermissions(workspaceId).maxExecutionTime,
    };

    // 执行命令
    const result = await this.exec(command, execOptions);

    // 更新统计
    const entry = this.workspaceManager._workspaces.get(workspaceId);
    if (entry) {
      entry.commandCount = (entry.commandCount || 0) + 1;
      entry.lastAccessedAt = new Date().toISOString();
    }

    return result;
  }

  /**
   * 验证命令
   * @param {string} command
   * @returns {boolean}
   */
  validateCommand(command) {
    // 检查命令是否为空
    if (!command || command.trim().length === 0) {
      return { valid: false, reason: 'empty_command' };
    }

    // 检查是否包含危险 shell 控制符。run_command 不走 shell，不支持链式命令。
    const dangerousPatterns = [
      /&&/,
      /\|/,
      /;/,
      /\n/,
      /\$\(/,
      /`/,
      /\${/,
      /[<>]/,
      /(^|[^&])&($|[^&])/,
      /(^|\s)~/,
      /[*?\[\]{}]/,
    ];

    for (const pattern of dangerousPatterns) {
      if (pattern.test(command)) {
        void this.log.warn('检测到危险命令模式', { command, pattern: pattern.toString() });
        return { valid: false, reason: `dangerous_pattern:${pattern.toString()}` };
      }
    }

    // 检查是否包含危险命令
    for (const blocked of this._blockedCommands) {
      if (command.toLowerCase().includes(blocked.toLowerCase())) {
        void this.log.warn('检测到禁止命令', { command, blocked });
        return { valid: false, reason: `blocked_command:${blocked}` };
      }
    }

    const parsed = this._parseCommandArgs(command);
    if (!parsed.valid) {
      return { valid: false, reason: parsed.reason };
    }

    const commandName = parsed.argv[0];
    const isAllowed = this._allowedCommands.some((allowed) => commandName === allowed);

    if (!isAllowed) {
      void this.log.warn('命令不在允许列表中', { command, commandName });
      return { valid: false, reason: `not_allowed:${commandName}` };
    }

    if (this._pathConstrainedCommands.includes(commandName)) {
      const pathValidation = this._validateCommandPathTokens(parsed.argv);
      if (!pathValidation.valid) {
        void this.log.warn('检测到越界路径参数', { command, reason: pathValidation.reason });
        return pathValidation;
      }
    }

    return { valid: true };
  }

  /**
   * 清理命令
   * @param {string} command
   * @returns {string}
   */
  sanitizeCommand(command) {
    // 移除危险字符
    let sanitized = command
      .replace(/\|/g, '')
      .replace(/;/g, '')
      .replace(/\n/g, ' ')
      .replace(/\$/g, '')
      .replace(/`/g, '')
      .trim();

    // 限制命令长度
    const maxLength = 1000;
    if (sanitized.length > maxLength) {
      sanitized = sanitized.substring(0, maxLength);
    }

    return sanitized;
  }

  /**
   * 提取命令名称
   * @param {string} command
   * @returns {string}
   * @private
   */
  extractCommandName(command) {
    const parsed = this._parseCommandArgs(command);
    return parsed.valid ? parsed.argv[0] : '';
  }

  /**
   * 解析命令执行 cwd，cwd 只能是 workspaceRoot 内的相对路径。
   * @param {string} workspaceRoot
   * @param {string|undefined} cwd
   * @returns {{ok: true, cwd: string}|{ok: false, error: string}}
   */
  _resolveCwd(workspaceRoot, cwd) {
    const root = path.resolve(workspaceRoot);
    if (cwd === undefined || cwd === null || cwd === '' || cwd === '.') {
      return { ok: true, cwd: root };
    }
    if (typeof cwd !== 'string') {
      return { ok: false, error: 'invalid_cwd' };
    }
    if (path.isAbsolute(cwd) || WINDOWS_ABSOLUTE_PATH_RE.test(cwd)) {
      return { ok: false, error: 'absolute_path_blocked' };
    }
    if (cwd.split(/[\\/]+/).includes('..')) {
      return { ok: false, error: 'path_traversal_blocked' };
    }
    const normalizedCwd = path.normalize(cwd);
    if (
      normalizedCwd === '..' ||
      normalizedCwd.startsWith(`..${path.sep}`) ||
      normalizedCwd.split(/[\\/]+/).includes('..')
    ) {
      return { ok: false, error: 'path_traversal_blocked' };
    }
    const resolvedCwd = path.resolve(root, normalizedCwd);
    const relativeToRoot = path.relative(root, resolvedCwd);
    if (
      relativeToRoot === '..' ||
      relativeToRoot.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeToRoot)
    ) {
      return { ok: false, error: 'cwd_outside_workspace' };
    }
    return { ok: true, cwd: resolvedCwd };
  }

  /**
   * 命令参数中不允许出现绝对路径或路径穿越段。
   * 这是轻量边界校验，不代表容器级沙箱。
   * @param {string|string[]} command
   * @returns {{valid: true}|{valid: false, reason: string}}
   */
  _validateCommandPathTokens(command) {
    const parsed = Array.isArray(command)
      ? { valid: true, argv: command }
      : this._parseCommandArgs(command);
    if (!parsed.valid) {
      return { valid: false, reason: parsed.reason };
    }
    const tokens = parsed.argv.slice(1);

    for (const token of tokens) {
      if (token === '&&' || (token.startsWith('-') && !token.includes('='))) {
        continue;
      }
      const value = token.includes('=') ? token.slice(token.indexOf('=') + 1) : token;
      if (path.isAbsolute(value) || WINDOWS_ABSOLUTE_PATH_RE.test(value)) {
        return { valid: false, reason: `absolute_path_blocked:${token}` };
      }
      if (value.split(/[\\/]+/).includes('..')) {
        return { valid: false, reason: `path_traversal_blocked:${token}` };
      }
    }

    return { valid: true };
  }

  /**
   * 解析简单 argv。只支持空白分隔和完整引号分组，不执行 shell 展开。
   * @param {string} command
   * @returns {{valid: true, argv: string[]}|{valid: false, reason: string}}
   */
  _parseCommandArgs(command) {
    if (!command || typeof command !== 'string') {
      return { valid: false, reason: 'empty_command' };
    }

    const argv = [];
    let token = '';
    let quote = null;
    let tokenStarted = false;

    for (let i = 0; i < command.length; i++) {
      const char = command[i];

      if (quote) {
        if (char === quote) {
          quote = null;
          tokenStarted = true;
        } else if (char === '\\' && command[i + 1] === quote && i + 1 === command.length - 1) {
          token += char;
          quote = null;
          i += 1;
          tokenStarted = true;
        } else if (char === '\\' && i + 1 < command.length) {
          i += 1;
          token += command[i];
          tokenStarted = true;
        } else {
          token += char;
          tokenStarted = true;
        }
        continue;
      }

      if (char === '"' || char === "'") {
        quote = char;
        tokenStarted = true;
        continue;
      }

      if (/\s/.test(char)) {
        if (tokenStarted) {
          argv.push(token);
          token = '';
          tokenStarted = false;
        }
        continue;
      }

      if (char === '\\' && i + 1 < command.length) {
        i += 1;
        token += command[i];
        tokenStarted = true;
        continue;
      }

      token += char;
      tokenStarted = true;
    }

    if (quote) {
      return { valid: false, reason: 'unterminated_quote' };
    }
    if (tokenStarted) {
      argv.push(token);
    }
    if (argv.length === 0 || !argv[0]) {
      return { valid: false, reason: 'empty_command' };
    }

    return { valid: true, argv };
  }

  /**
   * 获取允许的命令列表
   * @returns {string[]}
   */
  getAllowedCommands() {
    return [...this._allowedCommands];
  }

  /**
   * 检查命令是否被禁止
   * @param {string} command
   * @returns {{blocked: boolean, reason?: string}}
   */
  _checkCommandSafety(command) {
    if (!command || typeof command !== 'string') {
      return { blocked: true, reason: 'invalid_command' };
    }

    // 规范化命令
    const normalizedCommand = command.toLowerCase().trim().replace(/\s+/g, ' ');

    for (const blocked of this._blockedCommands) {
      const normalizedBlocked = blocked.toLowerCase().replace(/\s+/g, ' ');
      if (normalizedCommand.includes(normalizedBlocked)) {
        return { blocked: true, reason: `危险命令被禁止: ${blocked}` };
      }
    }

    return { blocked: false };
  }

  /**
   * 执行命令的内部实现
   * @private
   * @param {string} command
   * @param {ExecOptions} options
   * @param {function} callback
   */
  _executeCommand(command, options, callback) {
    const parsed = this._parseCommandArgs(command);
    if (!parsed.valid) {
      callback(new Error(`Invalid command: ${parsed.reason}`), '', '');
      return null;
    }
    const [executable, ...args] = parsed.argv;

    const spawnOptions = {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
      shell: false,
    };

    let child;
    try {
      child = spawn(executable, args, spawnOptions);
    } catch (spawnError) {
      callback(spawnError, '', '');
      return null;
    }

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('error', (err) => {
      callback(err, '', stderr);
    });

    child.on('close', (code, signal) => {
      const error = code !== 0 ? new Error(`Command exited with code ${code}`) : null;
      callback(error, stdout, stderr, signal);
    });

    return child;
  }

  /**
   * 尽量终止 shell 及其子进程，避免超时后遗留进程。
   * @param {import('node:child_process').ChildProcess|null} child
   */
  _terminateChildProcess(child) {
    if (!child || !child.pid) {
      return;
    }

    const kill = (signal) => {
      try {
        if (process.platform === 'win32') {
          child.kill(signal);
        } else {
          process.kill(-child.pid, signal);
        }
      } catch {
        try {
          child.kill(signal);
        } catch {
          // ignore
        }
      }
    };

    kill('SIGTERM');
    setTimeout(() => kill('SIGKILL'), 200).unref?.();
  }
}
