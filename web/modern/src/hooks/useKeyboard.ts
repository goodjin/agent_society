/**
 * useKeyboard Hook
 * Handle keyboard shortcuts and hotkeys
 */

import { useEffect, useRef, useCallback } from 'react';

export interface KeyboardShortcut {
  /**
   * Key combination (e.g., 'ctrl+k', 'cmd+n', 'shift+/', 'mod+s')
   * 'mod' automatically maps to 'ctrl' on Windows/Linux and 'cmd' on Mac
   */
  key: string;

  /**
   * Callback function when shortcut is triggered
   */
  handler: (event: KeyboardEvent) => void;

  /**
   * Description of the shortcut for display in help panels
   */
  description?: string;

  /**
   * Disable this shortcut
   * @default false
   */
  disabled?: boolean;

  /**
   * Prevent default browser behavior
   * @default true
   */
  preventDefault?: boolean;

  /**
   * Stop event propagation
   * @default false
   */
  stopPropagation?: boolean;
}

export interface UseKeyboardOptions {
  /**
   * Enable keyboard shortcuts
   * @default true
   */
  enabled?: boolean;

  /**
   * Only trigger when input elements are not focused
   * @default true
   */
  ignoreInputs?: boolean;

  /**
   * Additional condition to check before triggering
   */
  condition?: () => boolean;
}

/**
 * Normalize key combination string
 */
function normalizeKeyCombo(keyCombo: string): {
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
} {
  const parts = keyCombo.toLowerCase().split('+');
  const result = {
    ctrl: false,
    meta: false,
    shift: false,
    alt: false,
    key: '',
  };

  for (const part of parts) {
    switch (part) {
      case 'ctrl':
      case 'control':
        result.ctrl = true;
        break;
      case 'cmd':
      case 'meta':
      case 'mod':
        // 'mod' is automatically handled based on platform
        result.meta = true;
        break;
      case 'shift':
        result.shift = true;
        break;
      case 'alt':
      case 'option':
        result.alt = true;
        break;
      default:
        result.key = part;
    }
  }

  return result;
}

/**
 * Check if event matches key combination
 */
function matchesEvent(
  normalized: ReturnType<typeof normalizeKeyCombo>,
  event: KeyboardEvent
): boolean {
  // Handle 'mod' key - maps to Command on Mac, Control on other platforms
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const hasMod = isMac ? event.metaKey : event.ctrlKey;

  // Check modifier keys
  const ctrlMatches = normalized.ctrl ? event.ctrlKey : !event.ctrlKey;
  const metaMatches = normalized.meta ? hasMod : !hasMod;
  const shiftMatches = normalized.shift ? event.shiftKey : !event.shiftKey;
  const altMatches = normalized.alt ? event.altKey : !event.altKey;

  // Check main key
  const keyMatches = event.key.toLowerCase() === normalized.key;

  return ctrlMatches && metaMatches && shiftMatches && altMatches && keyMatches;
}

/**
 * Check if event target is an input element
 */
function isInputFocused(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement;
  if (!target) return false;

  const tagName = target.tagName.toLowerCase();
  const isInput =
    tagName === 'input' ||
    tagName === 'textarea' ||
    tagName === 'select' ||
    target.isContentEditable;

  return isInput;
}

/**
 * Main hook for keyboard shortcuts
 */
export function useKeyboard(
  shortcuts: KeyboardShortcut[],
  options: UseKeyboardOptions = {}
) {
  const {
    enabled = true,
    ignoreInputs = true,
    condition,
  } = options;

  // Use ref to avoid re-attaching listeners when shortcuts change
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (!enabled) return;

      // Check if should ignore inputs
      if (ignoreInputs && isInputFocused(event)) return;

      // Check custom condition
      if (condition && !condition()) return;

      // Find matching shortcut
      for (const shortcut of shortcutsRef.current) {
        if (shortcut.disabled) continue;

        const normalized = normalizeKeyCombo(shortcut.key);
        if (matchesEvent(normalized, event)) {
          if (shortcut.preventDefault !== false) {
            event.preventDefault();
          }
          if (shortcut.stopPropagation) {
            event.stopPropagation();
          }
          shortcut.handler(event);
          break; // Only trigger first matching shortcut
        }
      }
    },
    [enabled, ignoreInputs, condition]
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);
}

/**
 * Hook for a single keyboard shortcut
 */
export function useKeyboardShortcut(
  keyCombo: string,
  handler: (event: KeyboardEvent) => void,
  options: Omit<UseKeyboardOptions, 'condition'> & {
    disabled?: boolean;
    condition?: () => boolean;
    preventDefault?: boolean;
    stopPropagation?: boolean;
  } = {}
) {
  const {
    disabled = false,
    preventDefault = true,
    stopPropagation = false,
    ...keyboardOptions
  } = options;

  useKeyboard(
    [
      {
        key: keyCombo,
        handler,
        disabled,
        preventDefault,
        stopPropagation,
      },
    ],
    keyboardOptions
  );
}

/**
 * Predefined keyboard shortcuts for common actions
 */
export const SHORTCUTS = {
  // Navigation
  SEARCH: { key: 'mod+k', description: '快速搜索' },
  NEW_TASK: { key: 'mod+n', description: '新建任务' },
  SHORTCUTS: { key: 'mod+/', description: '打开快捷键面板' },

  // Actions
  SAVE: { key: 'mod+s', description: '保存' },
  UNDO: { key: 'mod+z', description: '撤销' },
  REDO: { key: 'mod+shift+z', description: '重做' },

  // Navigation
  HOME: { key: 'mod+shift+h', description: '返回首页' },
  BACK: { key: 'mod+[[', description: '返回' },
  FORWARD: { key: 'mod+]]', description: '前进' },

  // View
  TOGGLE_SIDEBAR: { key: 'mod+\\', description: '切换侧边栏' },
  TOGGLE_DARK_MODE: { key: 'mod+shift+d', description: '切换深色模式' },
  FULLSCREEN: { key: 'f11', description: '全屏' },

  // Task management
  PAUSE: { key: 'space', description: '暂停/继续' },
  STOP: { key: 'escape', description: '停止' },
  DELETE: { key: 'backspace', description: '删除' },

  // Editor
  BOLD: { key: 'mod+b', description: '粗体' },
  ITALIC: { key: 'mod+i', description: '斜体' },
  CODE: { key: 'mod+e', description: '代码' },
} as const;

/**
 * Hook for all predefined shortcuts
 */
interface UseCommonShortcutsCallbacks {
  onSearch?: () => void;
  onNewTask?: () => void;
  onShortcuts?: () => void;
  onSave?: () => void;
  onToggleSidebar?: () => void;
  onToggleDarkMode?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

export function useCommonShortcuts(callbacks: UseCommonShortcutsCallbacks = {}) {
  useKeyboard(
    [
      {
        key: SHORTCUTS.SEARCH.key,
        handler: () => callbacks.onSearch?.(),
        description: SHORTCUTS.SEARCH.description,
      },
      {
        key: SHORTCUTS.NEW_TASK.key,
        handler: () => callbacks.onNewTask?.(),
        description: SHORTCUTS.NEW_TASK.description,
      },
      {
        key: SHORTCUTS.SHORTCUTS.key,
        handler: () => callbacks.onShortcuts?.(),
        description: SHORTCUTS.SHORTCUTS.description,
      },
      {
        key: SHORTCUTS.SAVE.key,
        handler: () => callbacks.onSave?.(),
        description: SHORTCUTS.SAVE.description,
      },
      {
        key: SHORTCUTS.TOGGLE_SIDEBAR.key,
        handler: () => callbacks.onToggleSidebar?.(),
        description: SHORTCUTS.TOGGLE_SIDEBAR.description,
      },
      {
        key: SHORTCUTS.TOGGLE_DARK_MODE.key,
        handler: () => callbacks.onToggleDarkMode?.(),
        description: SHORTCUTS.TOGGLE_DARK_MODE.description,
      },
      {
        key: SHORTCUTS.UNDO.key,
        handler: () => callbacks.onUndo?.(),
        description: SHORTCUTS.UNDO.description,
      },
      {
        key: SHORTCUTS.REDO.key,
        handler: () => callbacks.onRedo?.(),
        description: SHORTCUTS.REDO.description,
      },
    ],
    {
      ignoreInputs: true,
    }
  );
}

/**
 * Format key combination for display
 */
export function formatKeyCombo(keyCombo: string): string {
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;

  const replacements: Record<string, string> = {
    mod: isMac ? '⌘' : 'Ctrl',
    ctrl: 'Ctrl',
    cmd: '⌘',
    meta: '⌘',
    shift: '⇧',
    alt: isMac ? '⌥' : 'Alt',
    option: '⌥',
    control: 'Ctrl',
  };

  return keyCombo
    .toLowerCase()
    .split('+')
    .map((key) => replacements[key] || key.toUpperCase())
    .join(isMac ? '' : '+');
}

export default useKeyboard;
