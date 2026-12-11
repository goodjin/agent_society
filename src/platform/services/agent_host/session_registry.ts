/**
 * 会话清单与恢复判定
 *
 * 账本旁边一份全局会话清单：这个会话存在过、它的原生会话号是什么、
 * 账本到哪了。清单是记录，不是绑定的事实——绑定是“Agent 确实知道这个会话”。
 *
 * 打开一个已存在的会话有三种结果，系统明确区分并上报：
 * - resume：进程仍在，槽位可用，直接接上（接着来的）；
 * - rebuild：进程已退出，从磁盘记录恢复绑定（重建的）；
 * - none：磁盘上也没有该会话，视作新会话（没有）。
 *
 * 恢复失败显式报错，不会静默地改成一个新会话——除非调用方提供了一份上下文摘要
 * （采纳：adopt）。
 */

import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ChannelState } from './channel_state.js';
import type { RecoveryOutcome } from './session_slot.js';

const INDEX_VERSION = 1;

export interface SessionRecord {
  sessionId: string;
  agentId: string;
  serviceId: string;
  transport: string;
  /** 原生会话号：只是“Agent 知道这个会话”的一个念头。 */
  providerSessionId: string | null;
  workspacePath: string;
  createdAt: string;
  updatedAt: string;
  lastSeq: number;
  released: boolean;
  /** 通道状态缓存：缓存不是事实，启动时一律降级。 */
  channel?: ChannelState;
}

export interface RecoveryReport {
  outcome: RecoveryOutcome;
  sessionId: string;
  providerSessionId: string | null;
  /** 恢复失败时的显式原因；成功时为 null。 */
  error: string | null;
  errorDetails?: Record<string, unknown>;
}

export class SessionRegistry {
  readonly filePath: string;
  private readonly log: any;
  private readonly records = new Map<string, SessionRecord>();
  private loaded = false;
  private writeQueue: Promise<void> = Promise.resolve();
  private tempCounter = 0;

  constructor(options: { dataDir: string; filePath?: string; logger?: any }) {
    this.filePath = path.resolve(
      options.filePath ?? path.join(options.dataDir, 'agent_host', 'sessions', 'index.json')
    );
    this.log = options.logger;
  }

  async load(): Promise<SessionRecord[]> {
    if (this.loaded) {
      return this.list();
    }
    this.records.clear();
    try {
      const parsed = JSON.parse(await readFile(this.filePath, 'utf8'));
      if (parsed?.version !== INDEX_VERSION || !Array.isArray(parsed.sessions)) {
        throw new Error('Unsupported session index format');
      }
      for (const raw of parsed.sessions as SessionRecord[]) {
        if (typeof raw?.sessionId === 'string' && raw.sessionId) {
          this.records.set(raw.sessionId, { ...raw });
        }
      }
    } catch (error: any) {
      if (error?.code !== 'ENOENT') {
        void this.log?.warn?.('会话清单读取失败，按空清单继续', {
          path: this.filePath,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    this.loaded = true;
    return this.list();
  }

  get(sessionId: string): SessionRecord | null {
    const record = this.records.get(sessionId);
    return record ? { ...record } : null;
  }

  list(): SessionRecord[] {
    return [...this.records.values()].map((record) => ({ ...record }));
  }

  async upsert(record: SessionRecord): Promise<SessionRecord> {
    if (!this.loaded) {
      await this.load();
    }
    const next: SessionRecord = {
      ...record,
      updatedAt: new Date().toISOString(),
    };
    this.records.set(record.sessionId, next);
    await this.persist();
    return { ...next };
  }

  async markReleased(sessionId: string): Promise<void> {
    const record = this.records.get(sessionId);
    if (!record || record.released) {
      return;
    }
    await this.upsert({ ...record, released: true });
  }

  async remove(sessionId: string): Promise<boolean> {
    if (!this.loaded) {
      await this.load();
    }
    const deleted = this.records.delete(sessionId);
    if (deleted) {
      await this.persist();
    }
    return deleted;
  }

  /**
   * 恢复判定：
   * - 进程仍在且 Agent 认这个会话 → resume（接着来的）；
   * - 磁盘有记录、进程已退出 → rebuild（重建的），失败显式报错；
   * - 磁盘上也没有 → none（没有），视作新会话。
   */
  classifyRecovery(
    sessionId: string,
    context: { processAlive: boolean; boundNow: boolean }
  ): RecoveryReport {
    const record = this.get(sessionId);
    if (context.boundNow) {
      return {
        outcome: 'resume',
        sessionId,
        providerSessionId: record?.providerSessionId ?? null,
        error: null,
      };
    }
    if (record && !record.released) {
      return {
        outcome: 'rebuild',
        sessionId,
        providerSessionId: record.providerSessionId,
        error: context.processAlive ? null : 'provider_process_exited',
      };
    }
    return { outcome: 'none', sessionId, providerSessionId: null, error: null };
  }

  private persist(): Promise<void> {
    const operation = async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      const tempPath = `${this.filePath}.tmp-${process.pid}-${++this.tempCounter}`;
      const payload = {
        version: INDEX_VERSION,
        updatedAt: new Date().toISOString(),
        sessions: this.list(),
      };
      try {
        await writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, {
          encoding: 'utf8',
          mode: 0o600,
        });
        await rename(tempPath, this.filePath);
      } catch (error) {
        await unlink(tempPath).catch(() => undefined);
        throw error;
      }
    };
    this.writeQueue = this.writeQueue.then(operation, operation);
    return this.writeQueue;
  }
}
