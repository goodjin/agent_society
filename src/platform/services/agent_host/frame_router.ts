/**
 * 帧归属（frame routing）
 *
 * 一帧进入宿主后依次判断，命中即止：
 * 1. 带请求号（对某个请求的回复），且有槽位在等这个号 → 归该槽位（请求的回复）。
 * 2. 帧里写了会话号，且我们认这个号 → 归持有该号的槽位（可以多于一个，子会话场景）。
 * 3. 帧里写了会话号，但不属于我们任何一个 → 丢弃，并记一行诊断。
 *    Agent 自己会开会话（它派出的子任务、后台任务），那些帧不属于本机任何会话，
 *    不进任何账本。
 * 4. 帧里根本没写会话号 → 广播给所有槽位。
 *
 * 连接自身发出的请求（握手）不属于任何会话，永不写入账本。
 */

import type { AgentFrame } from './frames.js';

export interface FrameOwner {
  sessionId: string;
  isBoundTo?: (_providerSessionId: string) => boolean;
  acceptsFrame?: (_frame: AgentFrame) => boolean;
}

export type RouteKind = 'reply' | 'session' | 'dropped' | 'broadcast' | 'handshake';

export interface RouteResult {
  kind: RouteKind;
  owners: FrameOwner[];
  reason: string;
}

export interface RouterDiagnostics {
  routed: number;
  broadcast: number;
  dropped: number;
  handshakes: number;
  lastDropped?: { method: string; sessionId: string | null; at: string };
}

export class FrameRouter {
  private readonly owners = new Map<string, FrameOwner>();
  /** 出向请求的等待表：请求号 → 等这个号的槽位。 */
  private readonly outboundWaiters = new Map<number, string>();
  readonly diagnostics: RouterDiagnostics = {
    routed: 0,
    broadcast: 0,
    dropped: 0,
    handshakes: 0,
  };

  register(owner: FrameOwner): void {
    this.owners.set(owner.sessionId, owner);
  }

  unregister(sessionId: string): void {
    this.owners.delete(sessionId);
    for (const [requestId, ownerSessionId] of this.outboundWaiters) {
      if (ownerSessionId === sessionId) {
        this.outboundWaiters.delete(requestId);
      }
    }
  }

  /** 记一笔出向请求：这个号的回复归这个槽位。 */
  expectReply(requestId: number, sessionId: string): void {
    this.outboundWaiters.set(requestId, sessionId);
  }

  takeReplyOwner(requestId: number): string | null {
    const sessionId = this.outboundWaiters.get(requestId) ?? null;
    if (sessionId !== null) {
      this.outboundWaiters.delete(requestId);
    }
    return sessionId;
  }

  ownersOfProviderSession(providerSessionId: string): FrameOwner[] {
    return [...this.owners.values()].filter(
      (owner) => owner.isBoundTo?.(providerSessionId) ?? false
    );
  }

  listOwners(): FrameOwner[] {
    return [...this.owners.values()];
  }

  route(frame: AgentFrame): RouteResult {
    if (frame.handshake) {
      // 握手不属于任何会话，永不写入账本。
      this.diagnostics.handshakes += 1;
      return { kind: 'handshake', owners: [], reason: 'handshake_frame' };
    }

    // 1. 带请求号（这是对某个请求的回复），且有槽位在等这个号。
    if (frame.kind === 'response' && frame.requestId !== undefined) {
      const waitingSessionId = this.outboundWaiters.get(frame.requestId);
      if (waitingSessionId !== undefined) {
        const owner = this.owners.get(waitingSessionId);
        if (owner) {
          this.outboundWaiters.delete(frame.requestId);
          this.diagnostics.routed += 1;
          return { kind: 'reply', owners: [owner], reason: 'pending_request' };
        }
      }
    }

    // 2. 帧里写了会话号，且我们认这个号。
    if (frame.sessionId) {
      const owners = this.ownersOfProviderSession(frame.sessionId);
      if (owners.length > 0) {
        this.diagnostics.routed += 1;
        return { kind: 'session', owners, reason: 'known_session' };
      }
      // 3. 写了会话号但不属于我们任何一个：丢弃 + 一行诊断。
      this.diagnostics.dropped += 1;
      this.diagnostics.lastDropped = {
        method: frame.method,
        sessionId: frame.sessionId,
        at: frame.iso,
      };
      return { kind: 'dropped', owners: [], reason: 'unowned_session' };
    }

    // 4. 没写会话号：广播给所有槽位。
    this.diagnostics.broadcast += 1;
    return {
      kind: 'broadcast',
      owners: this.listOwners(),
      reason: 'no_session_id',
    };
  }
}
