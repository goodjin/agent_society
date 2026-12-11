/**
 * 帧账本（ledger）
 *
 * 每个会话一个目录，两件东西：
 * - ledger.jsonl：每帧一行，只追加，从不重写；
 * - snapshot.json：状态快照（序号空间、缺口、游标基线）。
 *
 * 序号规则（这是账本最容易出错的地方）：
 * - 序号从 1 开始，稠密，就是读者的游标；拉取时的“从哪之后开始”是排他的。
 * - 新帧的序号 = 全账本最大值 + 1，不是末行 + 1。末行未必是最大值
 *   （重开过的会话会出现更小的序号），按末行推会让新帧落到读者游标之下。
 * - 小块文字在 200 毫秒内合并后再落盘。
 * - 有裁剪：裁剪后保留末行作为基线，并在事件里声明“缺口起点”，读者据此重建续传。
 */

import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  fromLedgerEntry,
  makeFrame,
  toLedgerEntry,
  type AgentFrame,
  type LedgerEntry,
} from './frames.js';

export const DEFAULT_COALESCE_MS = 200;

export interface LedgerSnapshot {
  sessionId: string;
  /** 全账本见过的最大序号（新帧 = 它 + 1）。 */
  maxSeq: number;
  /** 当前账本里实际存在的最大序号。 */
  lastSeq: number;
  /** 当前账本里最小的序号（= 基线行）。 */
  baselineSeq: number;
  /** 缺口起点：被裁掉的最小序号；没有缺口时为 null。 */
  gapStart: number | null;
  updatedAt: string;
}

export interface LedgerPull {
  entries: LedgerEntry[];
  /** 拉取后的游标（= 本次返回的最大序号；没有新帧时原样返回）。 */
  cursor: number;
  /** 读者落后于缺口时，这里给出缺口起点，读者据此重建续传。 */
  gapStart?: number | null;
  /** 基线序号：基线之前的都已不在账本里。 */
  baselineSeq: number;
  /** 账本当前最大序号，读者可据此判断自己是否还追得上。 */
  lastSeq: number;
}

export interface SessionLedgerOptions {
  sessionId: string;
  dir: string;
  coalesceMs?: number;
  logger?: any;
}

type WriteOp = () => Promise<void>;

export class SessionLedger {
  readonly sessionId: string;
  readonly dir: string;
  readonly ledgerPath: string;
  readonly snapshotPath: string;
  private readonly coalesceMs: number;
  private readonly log: any;
  private entries: LedgerEntry[] = [];
  private maxSeq = 0;
  private gapStart: number | null = null;
  private loaded = false;
  private writeQueue: Promise<void> = Promise.resolve();
  private coalesceBuffer: AgentFrame[] = [];
  private coalesceTimer: ReturnType<typeof setTimeout> | null = null;
  private coalesceSeq: number | null = null;

  constructor(options: SessionLedgerOptions) {
    if (!options?.sessionId) {
      throw new Error('SessionLedger requires sessionId');
    }
    if (!options?.dir) {
      throw new Error('SessionLedger requires dir');
    }
    this.sessionId = options.sessionId;
    this.dir = path.resolve(options.dir);
    this.ledgerPath = path.join(this.dir, 'ledger.jsonl');
    this.snapshotPath = path.join(this.dir, 'snapshot.json');
    this.coalesceMs = options.coalesceMs ?? DEFAULT_COALESCE_MS;
    this.log = options.logger;
  }

  /** 启动时扫一遍账本：末行未必是最大值，所以按全账本取最大序号。 */
  async load(): Promise<LedgerSnapshot> {
    if (this.loaded) {
      return this.snapshot();
    }
    this.entries = [];
    this.maxSeq = 0;
    this.gapStart = null;
    try {
      const raw = await readFile(this.ledgerPath, 'utf8');
      for (const line of raw.split('\n')) {
        if (!line.trim()) {
          continue;
        }
        try {
          const entry = JSON.parse(line) as LedgerEntry;
          if (typeof entry?.seq !== 'number') {
            continue;
          }
          this.entries.push(entry);
          this.maxSeq = Math.max(this.maxSeq, entry.seq);
        } catch {
          void this.log?.warn?.('账本行无法解析，已跳过', { sessionId: this.sessionId });
        }
      }
      this.entries.sort((a, b) => a.seq - b.seq);
    } catch (error: any) {
      if (error?.code !== 'ENOENT') {
        void this.log?.warn?.('账本读取失败，按空账本继续', {
          sessionId: this.sessionId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    try {
      const snapshot = JSON.parse(await readFile(this.snapshotPath, 'utf8')) as LedgerSnapshot;
      if (typeof snapshot?.gapStart === 'number') {
        this.gapStart = snapshot.gapStart;
      }
    } catch {
      // 快照缺失不影响账本本身。
    }
    this.loaded = true;
    return this.snapshot();
  }

  get maxSequence(): number {
    return this.maxSeq;
  }

  snapshot(): LedgerSnapshot {
    return {
      sessionId: this.sessionId,
      maxSeq: this.maxSeq,
      lastSeq: this.entries.length ? this.entries[this.entries.length - 1].seq : 0,
      baselineSeq: this.entries.length ? this.entries[0].seq : 0,
      gapStart: this.gapStart,
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * 一帧入账本。序号取全账本最大值 + 1（不是末行 + 1）。
   * 小块文字按 200 毫秒窗口合并后再落盘；其他帧立即按序落盘。
   */
  append(frame: AgentFrame): LedgerEntry {
    if (!this.loaded) {
      throw new Error(`SessionLedger ${this.sessionId} not loaded`);
    }
    if (frame.textChunk && this.coalesceMs > 0) {
      // 同一时间窗内的小块文字共用一个序号：只在窗口开头占号，其余并入同一行。
      if (this.coalesceSeq === null) {
        this.coalesceSeq = this.reserveSeq();
        this.coalesceTimer = setTimeout(() => {
          this.coalesceTimer = null;
          this.flushCoalesced();
        }, this.coalesceMs);
      }
      this.coalesceBuffer.push(frame);
      return toLedgerEntry(frame, this.coalesceSeq);
    }
    this.flushCoalesced();
    return this.appendNow(frame);
  }

  /** 立刻把合并缓冲里的小块文字落盘（顺序敏感处主动调用）。 */
  async flush(): Promise<void> {
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }
    this.flushCoalesced();
    await this.writeQueue;
  }

  /**
   * 游标式增量拉取：返回游标之后的帧，排他（cursor=5 从 6 开始）。
   * 读者落后于缺口起点时，把缺口起点一起给出去，读者据此重建续传。
   */
  pull(cursor = 0, limit = 500): LedgerPull {
    const since = Number.isFinite(cursor) ? Math.max(0, Math.floor(cursor)) : 0;
    const entries = this.entries.filter((entry) => entry.seq > since).slice(0, limit);
    const newCursor = entries.length ? entries[entries.length - 1].seq : since;
    const baselineSeq = this.entries.length ? this.entries[0].seq : 0;
    return {
      entries,
      cursor: newCursor,
      gapStart: this.gapStart,
      baselineSeq,
      lastSeq: this.entries.length ? this.entries[this.entries.length - 1].seq : 0,
    };
  }

  /**
   * 裁剪：只保留末尾 keepTail 行。末行永远保留（它是新序号的基线），
   * 并在快照里声明缺口起点。
   */
  async prune(keepTail = 200): Promise<{ removed: number; gapStart: number | null }> {
    await this.flush();
    const keep = Math.max(1, Math.floor(keepTail));
    if (this.entries.length <= keep) {
      return { removed: 0, gapStart: this.gapStart };
    }
    const removedEntries = this.entries.slice(0, this.entries.length - keep);
    const removedMinSeq = removedEntries[0].seq;
    this.entries = this.entries.slice(this.entries.length - keep);
    this.gapStart = this.gapStart === null ? removedMinSeq : Math.min(this.gapStart, removedMinSeq);
    await this.persistAll();
    return { removed: removedEntries.length, gapStart: this.gapStart };
  }

  async destroy(): Promise<void> {
    await this.flush();
    await unlink(this.ledgerPath).catch(() => undefined);
    await unlink(this.snapshotPath).catch(() => undefined);
    this.entries = [];
    this.maxSeq = 0;
    this.gapStart = null;
  }

  private reserveSeq(): number {
    // 新帧的序号取全账本最大值 + 1，不是末行 + 1。
    this.maxSeq += 1;
    return this.maxSeq;
  }

  private appendNow(frame: AgentFrame, merged = 1): LedgerEntry {
    const seq = this.coalesceSeq !== null ? this.coalesceSeq : this.reserveSeq();
    if (this.coalesceSeq !== null) {
      this.coalesceSeq = null;
    }
    const entry = toLedgerEntry(frame, seq);
    if (merged > 1) {
      entry.merged = merged;
    }
    // 内存里按序插入：重开过的会话会出现更小的序号，不能盲追尾部。
    const at = this.entries.findIndex((item) => item.seq > entry.seq);
    if (at === -1) {
      this.entries.push(entry);
    } else {
      this.entries.splice(at, 0, entry);
    }
    this.maxSeq = Math.max(this.maxSeq, entry.seq);
    this.enqueueWrite(async () => {
      await mkdir(this.dir, { recursive: true });
      await writeFile(this.ledgerPath, `${JSON.stringify(entry)}\n`, {
        encoding: 'utf8',
        flag: 'a',
      });
    });
    return entry;
  }

  private flushCoalesced(): void {
    if (!this.coalesceBuffer.length) {
      return;
    }
    const buffered = this.coalesceBuffer;
    this.coalesceBuffer = [];
    const text = buffered
      .map((frame) => extractText(frame))
      .filter((part) => typeof part === 'string' && part.length > 0)
      .join('');
    const mergedFrame = makeFrame({
      direction: buffered[0].direction,
      kind: buffered[0].kind,
      method: buffered[0].method,
      requestId: buffered[0].requestId,
      sessionId: buffered[0].sessionId,
      textChunk: true,
      params: text ? { text } : buffered[buffered.length - 1].params,
      at: buffered[buffered.length - 1].at,
    });
    this.appendNow(mergedFrame, buffered.length);
  }

  private enqueueWrite(op: WriteOp): void {
    this.writeQueue = this.writeQueue.then(op).catch((error) => {
      void this.log?.warn?.('账本写入失败', {
        sessionId: this.sessionId,
        error: error instanceof Error ? error.message : String(error),
      });
    });
  }

  /** 裁剪后整账重写一次（裁剪本身就是重写；追加路径仍然只追加）。 */
  private async persistAll(): Promise<void> {
    const body = this.entries.map((entry) => JSON.stringify(entry)).join('\n');
    await mkdir(this.dir, { recursive: true });
    const tempPath = `${this.ledgerPath}.tmp-${process.pid}`;
    await writeFile(tempPath, body ? `${body}\n` : '', 'utf8');
    await rename(tempPath, this.ledgerPath);
    await writeFile(this.snapshotPath, `${JSON.stringify(this.snapshot(), null, 2)}\n`, 'utf8');
  }
}

function extractText(frame: AgentFrame): string {
  const params = frame.params as any;
  if (typeof params?.text === 'string') {
    return params.text;
  }
  if (typeof params?.delta === 'string') {
    return params.delta;
  }
  if (typeof params?.content?.text === 'string') {
    return params.content.text;
  }
  const update = params?.update;
  if (typeof update?.content?.text === 'string') {
    return update.content.text;
  }
  return '';
}

export function entryToFrame(entry: LedgerEntry): AgentFrame {
  return fromLedgerEntry(entry);
}
