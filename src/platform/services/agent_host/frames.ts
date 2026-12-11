/**
 * 帧信封（frame envelope）
 *
 * Agent 连接上一个 JSON 行就是一个方向的帧。宿主只认这种信封：
 * 方向、id、method、params，外加两个归属性字段（会话号、请求号）。
 *
 * 约定：
 * - 帧是宿主与 Agent 之间发生的事；用户说的话不进帧账本（那是网关侧的对话投影）。
 * - `handshake` 标记的帧是连接自身发出的请求（握手），不属于任何会话，永不进账本。
 */

export type FrameDirection = 'in' | 'out';

export type FrameKind = 'request' | 'response' | 'notification';

export interface AgentFrame {
  /** 帧的方向：'in' 从 Agent 进程来，'out' 发往 Agent 进程。 */
  direction: FrameDirection;
  /** 帧号：宿主内单调递增，仅用于日志与对账，不是账本序号。 */
  frameId: number;
  kind: FrameKind;
  /** 方法名（请求 / 通知）；回复帧为被回复请求的方法名。 */
  method: string;
  /** 请求参数或通知参数；回复帧为结果。 */
  params?: unknown;
  /** 该帧回复的请求号（回复帧）；请求帧为自己的请求号。 */
  requestId?: number;
  /** 帧里写的会话号。没写就是 null。 */
  sessionId?: string | null;
  /** 连接自身产生的帧（握手等）：不属于任何会话，不进账本。 */
  handshake?: boolean;
  /** 小块文字增量：可按时间窗合并后再落盘。 */
  textChunk?: boolean;
  /** 毫秒时间戳与 ISO 时间。 */
  at: number;
  iso: string;
  /** 入账本后由账本分配的序号；未入账本时为 undefined。 */
  seq?: number;
}

export interface FrameInput {
  direction: FrameDirection;
  kind: FrameKind;
  method: string;
  params?: unknown;
  requestId?: number;
  sessionId?: string | null;
  handshake?: boolean;
  textChunk?: boolean;
  at?: number;
}

let frameCounter = 0;

export function makeFrame(input: FrameInput): AgentFrame {
  const at = input.at ?? Date.now();
  return {
    direction: input.direction,
    frameId: ++frameCounter,
    kind: input.kind,
    method: input.method,
    ...(input.params !== undefined ? { params: input.params } : {}),
    ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
    sessionId: input.sessionId ?? null,
    ...(input.handshake ? { handshake: true } : {}),
    ...(input.textChunk ? { textChunk: true } : {}),
    at,
    iso: new Date(at).toISOString(),
  };
}

/** 账本里一行的样子：帧 + 序号。 */
export interface LedgerEntry {
  seq: number;
  at: number;
  iso: string;
  direction: FrameDirection;
  kind: FrameKind;
  method: string;
  requestId?: number;
  sessionId?: string | null;
  /** 合并过的帧会把次数记在这里。 */
  merged?: number;
  params?: unknown;
}

export function toLedgerEntry(frame: AgentFrame, seq: number): LedgerEntry {
  return {
    seq,
    at: frame.at,
    iso: frame.iso,
    direction: frame.direction,
    kind: frame.kind,
    method: frame.method,
    ...(frame.requestId !== undefined ? { requestId: frame.requestId } : {}),
    ...(frame.sessionId !== undefined ? { sessionId: frame.sessionId } : {}),
    ...(frame.params !== undefined ? { params: frame.params } : {}),
  };
}

export function fromLedgerEntry(entry: LedgerEntry): AgentFrame {
  return {
    direction: entry.direction,
    frameId: entry.seq,
    kind: entry.kind,
    method: entry.method,
    ...(entry.params !== undefined ? { params: entry.params } : {}),
    ...(entry.requestId !== undefined ? { requestId: entry.requestId } : {}),
    sessionId: entry.sessionId ?? null,
    ...(entry.merged !== undefined ? { textChunk: true } : {}),
    at: entry.at,
    iso: entry.iso,
    seq: entry.seq,
  };
}
