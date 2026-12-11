/**
 * 通道状态：一个会话与 Agent 之间的“通路”现在是什么样。
 *
 * 四态，语义严格区分：
 * - establishing：正在建立（还没做过一次真实往返）。
 * - open：一次真实的往返刚成功过。
 * - reconnecting：宿主根本没回答（超时、连接中途断）——不知道是死是活。
 * - disconnected：宿主回答了“没有这个会话”，或连接确实断了。
 *
 * 硬规矩：持久化的状态是缓存，不是事实。进程启动时不可能存在任何活通道，
 * 所以所有自称“已开”的会话一律降级为断开，强制走一次真实的挂接。
 */

export type ChannelState = 'establishing' | 'open' | 'reconnecting' | 'disconnected';

export const CHANNEL_STATES: readonly ChannelState[] = [
  'establishing',
  'open',
  'reconnecting',
  'disconnected',
];

/** 会把通道推进“已开”的唯一事件：一次真实的往返成功。 */
export type ChannelEvent =
  | 'attach_started' // 开始建立
  | 'round_trip_ok' // 一次真实的往返成功
  | 'no_answer' // 宿主没有回答（超时、连接中途断）
  | 'proven_gone'; // 明确的“没有这个会话”或连接确实断了

const TRANSITIONS: Readonly<Record<ChannelEvent, ChannelState>> = Object.freeze({
  attach_started: 'establishing',
  round_trip_ok: 'open',
  no_answer: 'reconnecting',
  proven_gone: 'disconnected',
});

export function isChannelState(value: unknown): value is ChannelState {
  return typeof value === 'string' && (CHANNEL_STATES as readonly string[]).includes(value);
}

/** 只有真实的事件能推进通道状态；没有“顺手置为已开”这种写法。 */
export function applyChannelEvent(current: ChannelState, event: ChannelEvent): ChannelState {
  const next = TRANSITIONS[event];
  // 断开是终点事实，只有重新挂接才能离开；重连中可以被一次真实往返拉起。
  if (current === 'disconnected' && event !== 'attach_started' && event !== 'round_trip_ok') {
    return current;
  }
  return next;
}

/**
 * 进程启动时的降级：缓存不是事实。
 * 自称“已开”的 → 断开（刚启动时不可能有活通道），
 * 建立中的、重连中的同样降级（那次连接已随进程消失），强制走一次真实的挂接。
 */
export function downgradeOnStartup(state: ChannelState): ChannelState {
  return state === 'disconnected' ? state : 'disconnected';
}

/** 界面呈现按回合结果，不按通道状态；这里只回答“能不能直接发提示”。 */
export function canAcceptPrompt(state: ChannelState): boolean {
  return state === 'open' || state === 'establishing';
}
