/**
 * 会话发送快捷键
 *
 * 默认 Enter 发送、Shift+Enter 换行；可切换为 Ctrl/Cmd+Enter 发送、Enter 换行。
 * 选择结果持久化在 localStorage，刷新后保留。
 */

export type SendShortcutMode = 'enter' | 'ctrl-enter';

export const SEND_SHORTCUT_STORAGE_KEY = 'agent-society.send-shortcut';

export const SEND_SHORTCUT_LABELS: Record<SendShortcutMode, string> = {
  enter: 'Enter 发送',
  'ctrl-enter': 'Ctrl + Enter 发送',
};

export const isSendShortcutMode = (value: unknown): value is SendShortcutMode =>
  value === 'enter' || value === 'ctrl-enter';

/** 读取持久化的快捷键设置，缺省为 Enter 发送 */
export const loadSendShortcutMode = (): SendShortcutMode => {
  try {
    const raw = window.localStorage?.getItem(SEND_SHORTCUT_STORAGE_KEY);
    return isSendShortcutMode(raw) ? raw : 'enter';
  } catch {
    return 'enter';
  }
};

/** 持久化快捷键设置；存储不可用时静默忽略 */
export const saveSendShortcutMode = (mode: SendShortcutMode): void => {
  try {
    window.localStorage?.setItem(SEND_SHORTCUT_STORAGE_KEY, mode);
  } catch {
    // localStorage 不可用（隐私模式等）时忽略
  }
};

export interface ShortcutKeyEventLike {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey?: boolean;
}

export type SendIntent = 'send' | 'newline' | 'none';

/**
 * 根据当前模式解析键盘事件意图。
 * - enter 模式：Enter 发送（修饰键按下也发送），Shift+Enter 换行
 * - ctrl-enter 模式：Ctrl/Cmd+Enter 发送，Enter 换行
 */
export const resolveSendIntent = (
  event: ShortcutKeyEventLike,
  mode: SendShortcutMode
): SendIntent => {
  if (event.key !== 'Enter' || event.altKey) {
    return 'none';
  }
  if (mode === 'ctrl-enter') {
    return event.ctrlKey || event.metaKey ? 'send' : 'newline';
  }
  return event.shiftKey ? 'newline' : 'send';
};
