import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createNoopModuleLogger } from '../../../utils/logger/logger.js';

type SpawnFn = typeof nodeSpawn;

export class ProviderProcessSupervisor extends EventEmitter {
  readonly serviceId: string;
  readonly command: string;
  readonly args: string[];
  private readonly cwd?: string;
  private readonly env: Record<string, string | undefined>;
  private readonly log: any;
  private readonly spawnFn: SpawnFn;
  private readonly autoRestart: boolean;
  private readonly restartBaseDelayMs: number;
  private readonly restartMaxDelayMs: number;
  private readonly maxRestarts: number;
  private readonly stopTimeoutMs: number;
  private process: ChildProcessWithoutNullStreams | null = null;
  private startPromise: Promise<ChildProcessWithoutNullStreams> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private stopping = false;
  private startedAt: number | null = null;
  private lastError: string | null = null;
  restartCount = 0;

  constructor(options: {
    serviceId: string;
    command: string;
    args?: string[];
    cwd?: string;
    env?: Record<string, string | undefined>;
    logger?: any;
    spawnFn?: SpawnFn;
    autoRestart?: boolean;
    restartBaseDelayMs?: number;
    restartMaxDelayMs?: number;
    maxRestarts?: number;
    stopTimeoutMs?: number;
  }) {
    super();
    if (!options?.serviceId) {
      throw new Error('ProviderProcessSupervisor requires serviceId');
    }
    if (!options?.command || typeof options.command !== 'string') {
      throw new Error('ProviderProcessSupervisor requires a command');
    }
    if (options.args && !Array.isArray(options.args)) {
      throw new Error('Provider process args must be an array');
    }
    this.serviceId = options.serviceId;
    this.command = options.command;
    this.args = [...(options.args ?? [])];
    this.cwd = options.cwd;
    this.env = { ...process.env, ...(options.env ?? {}) };
    this.log = options.logger ?? createNoopModuleLogger();
    this.spawnFn = options.spawnFn ?? nodeSpawn;
    this.autoRestart = options.autoRestart ?? true;
    this.restartBaseDelayMs = options.restartBaseDelayMs ?? 250;
    this.restartMaxDelayMs = options.restartMaxDelayMs ?? 10_000;
    this.maxRestarts = options.maxRestarts ?? 8;
    this.stopTimeoutMs = options.stopTimeoutMs ?? 3_000;
  }

  get child(): ChildProcessWithoutNullStreams | null {
    return this.process;
  }

  get pid(): number | undefined {
    return this.process?.pid;
  }

  get running(): boolean {
    return Boolean(this.process?.exitCode === null && !this.process.killed);
  }

  start(): Promise<ChildProcessWithoutNullStreams> {
    if (this.running && this.process) {
      return Promise.resolve(this.process);
    }
    if (this.startPromise !== null) {
      return this.startPromise;
    }
    this.stopping = false;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    this.startPromise = new Promise<ChildProcessWithoutNullStreams>((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams;
      try {
        child = this.spawnFn(this.command, this.args, {
          cwd: this.cwd,
          env: this.env,
          shell: false,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch (error) {
        reject(error);
        return;
      }

      let settled = false;
      const failStart = (error: Error) => {
        this.lastError = error.message;
        if (!settled) {
          settled = true;
          reject(error);
        }
      };
      child.once('error', failStart);
      child.once('spawn', () => {
        if (settled) {
          return;
        }
        settled = true;
        this.process = child;
        this.startedAt = Date.now();
        this.lastError = null;
        child.off('error', failStart);
        child.on('error', (error) => {
          this.lastError = error.message;
          this.emit('processError', error);
        });
        child.stderr.on('data', (chunk) => this.emit('stderr', String(chunk)));
        child.once('exit', (code, signal) => this.handleExit(child, code, signal));
        void this.log.info?.('CLI provider process started', {
          serviceId: this.serviceId,
          pid: child.pid,
          command: this.command,
        });
        this.emit('started', child);
        resolve(child);
      });
    }).finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  ensureStarted(): Promise<ChildProcessWithoutNullStreams> {
    return this.start();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.startPromise !== null) {
      await this.startPromise.catch(() => null);
    }
    const child = this.process;
    if (child?.exitCode !== null) {
      this.process = null;
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(forceTimer);
        child.off('exit', finish);
        resolve();
      };
      const forceTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // The process may already have exited between the timeout and kill attempt.
        }
        finish();
      }, this.stopTimeoutMs);
      forceTimer.unref?.();
      child.once('exit', finish);
      try {
        child.kill('SIGTERM');
      } catch {
        finish();
      }
    });
    if (this.process === child) {
      this.process = null;
    }
  }

  getStats() {
    return {
      serviceId: this.serviceId,
      pid: this.pid,
      running: this.running,
      restartCount: this.restartCount,
      uptimeMs: this.startedAt && this.running ? Date.now() - this.startedAt : 0,
      lastError: this.lastError,
    };
  }

  private handleExit(
    child: ChildProcessWithoutNullStreams,
    code: number | null,
    signal: string | null
  ): void {
    if (this.process === child) {
      this.process = null;
    }
    this.emit('exit', { code, signal, expected: this.stopping });
    void this.log.warn?.('CLI provider process exited', {
      serviceId: this.serviceId,
      pid: child.pid,
      code,
      signal,
      expected: this.stopping,
    });
    if (!this.stopping && this.autoRestart && this.restartCount < this.maxRestarts) {
      this.scheduleRestart();
    }
  }

  private scheduleRestart(): void {
    if (this.restartTimer) {
      return;
    }
    const attempt = this.restartCount + 1;
    const delayMs = Math.min(
      this.restartMaxDelayMs,
      this.restartBaseDelayMs * Math.pow(2, Math.max(0, attempt - 1))
    );
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.restartCount = attempt;
      void this.start().catch((error) => {
        this.lastError = error instanceof Error ? error.message : String(error);
        this.emit('restartFailed', { attempt, error });
        if (!this.stopping && this.restartCount < this.maxRestarts) {
          this.scheduleRestart();
        }
      });
    }, delayMs);
    this.restartTimer.unref?.();
    this.emit('restartScheduled', { attempt, delayMs });
  }
}
