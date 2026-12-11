import { describe, expect, test } from 'bun:test';
import {
  comparableRecordText,
  countWindowRecords,
  estimateTurnHeight,
  extractRecordDisplayText,
  mergeSummaries,
  mergeTurnsById,
  resolveHasMoreTurns,
} from '../../web/modern/src/utils/turnWindow.ts';
import {
  loadSendShortcutMode,
  resolveSendIntent,
  SEND_SHORTCUT_STORAGE_KEY,
  saveSendShortcutMode,
  type SendShortcutMode,
} from '../../web/modern/src/utils/sendShortcut.ts';

const makeTurn = (id: string, startedAt: string, records = 1) => ({
  id,
  agentId: 'root',
  taskId: null,
  startedAt,
  records: Array.from({ length: records }, (_, index) => ({
    id: `${id}-r${index}`,
    turnId: id,
    agentId: 'root',
    taskId: null,
    kind: 'user_input',
    role: 'user',
    source: {},
    sequence: index,
    content: '内容',
    metadata: {},
    references: {},
  })),
});

describe('turn window utils', () => {
  test('mergeTurnsById dedupes and keeps chronological order', () => {
    const older = [makeTurn('t1', '2026-01-01T00:00:00Z')];
    const newer = [
      makeTurn('t3', '2026-01-03T00:00:00Z'),
      makeTurn('t2', '2026-01-02T00:00:00Z'),
      makeTurn('t1', '2026-01-01T00:00:00Z'), // 重复
    ];

    const merged = mergeTurnsById(older, newer);
    expect(merged.map((turn) => turn.id)).toEqual(['t1', 't2', 't3']);
  });

  test('resolveHasMoreTurns prefers server pagination, falls back to heuristic', () => {
    expect(
      resolveHasMoreTurns({ total: 30, limit: 20, offset: 0, hasMore: true }, 20, 20)
    ).toBe(true);
    expect(
      resolveHasMoreTurns({ total: 30, limit: 20, offset: 10, hasMore: false }, 20, 20)
    ).toBe(false);
    // 服务端未开启分页：本批拉满则认为可能还有
    expect(resolveHasMoreTurns(undefined, 20, 20)).toBe(true);
    expect(resolveHasMoreTurns(undefined, 7, 20)).toBe(false);
  });

  test('estimateTurnHeight grows with record count', () => {
    expect(estimateTurnHeight(makeTurn('t', '2026-01-01T00:00:00Z', 1))).toBeLessThan(
      estimateTurnHeight(makeTurn('t', '2026-01-01T00:00:00Z', 6))
    );
  });

  test('countWindowRecords sums records across turns', () => {
    expect(
      countWindowRecords([
        makeTurn('t1', '2026-01-01T00:00:00Z', 2),
        makeTurn('t2', '2026-01-02T00:00:00Z', 3),
      ])
    ).toBe(5);
  });

  test('mergeSummaries dedupes by id', () => {
    const merged = mergeSummaries(
      [{ id: 's1', agentId: 'root', content: 'a' }],
      [
        { id: 's1', agentId: 'root', content: 'a2' },
        { id: 's2', agentId: 'root', content: 'b' },
      ]
    );
    expect(merged.map((summary) => summary.id)).toEqual(['s1', 's2']);
    expect(merged[0].content).toBe('a2');
  });

  test('extractRecordDisplayText strips the root envelope and keeps the payload', () => {
    const envelope = 'from=user\nto=root\ntaskId=40a6b17e\npayload=你在吗？';
    expect(extractRecordDisplayText(envelope)).toBe('你在吗？');
    // payload 本身可以是多行内容
    const multiline = 'from=a\nto=root\ntaskId=t1\npayload=第一行\n第二行';
    expect(extractRecordDisplayText(multiline)).toBe('第一行\n第二行');
    // 非信封格式原样保留
    expect(extractRecordDisplayText('普通回复正文')).toBe('普通回复正文');
  });

  test('extractRecordDisplayText strips the user-message header for non-root agents', () => {
    expect(extractRecordDisplayText('【来自用户的消息】\n帮我查一下')).toBe('帮我查一下');
    // 其他智能体的来源表头保留（属于内容信息）
    expect(extractRecordDisplayText('【来自 分析师（a1）的消息】\n报告已好')).toBe(
      '【来自 分析师（a1）的消息】\n报告已好'
    );
  });

  test('comparableRecordText normalizes envelope and plain text to the same form', () => {
    expect(comparableRecordText('from=user\nto=root\ntaskId=t\npayload=你在吗？')).toBe('你在吗？');
    expect(comparableRecordText('  你在吗？\n')).toBe('你在吗？');
  });
});

describe('send shortcut utils', () => {
  const key = (overrides: Partial<KeyboardEvent> = {}) =>
    ({
      key: 'Enter',
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      ...overrides,
    }) as KeyboardEvent;

  test('enter mode sends on plain Enter and newlines on Shift+Enter', () => {
    expect(resolveSendIntent(key(), 'enter')).toBe('send');
    expect(resolveSendIntent(key({ shiftKey: true }), 'enter')).toBe('newline');
    expect(resolveSendIntent(key({ key: 'a' }), 'enter')).toBe('none');
  });

  test('ctrl-enter mode sends only with ctrl/meta, plain Enter inserts newline', () => {
    expect(resolveSendIntent(key({ ctrlKey: true }), 'ctrl-enter')).toBe('send');
    expect(resolveSendIntent(key({ metaKey: true }), 'ctrl-enter')).toBe('send');
    expect(resolveSendIntent(key(), 'ctrl-enter')).toBe('newline');
    expect(resolveSendIntent(key({ shiftKey: true, ctrlKey: true }), 'ctrl-enter')).toBe('send');
  });

  test('mode persists to localStorage and falls back to enter', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => {
        store.set(name, value);
      },
    };
    (globalThis as { window?: unknown }).window = { localStorage: storage };

    expect(loadSendShortcutMode()).toBe('enter');
    saveSendShortcutMode('ctrl-enter' as SendShortcutMode);
    expect(store.get(SEND_SHORTCUT_STORAGE_KEY)).toBe('ctrl-enter');
    expect(loadSendShortcutMode()).toBe('ctrl-enter');

    store.set(SEND_SHORTCUT_STORAGE_KEY, 'bogus');
    expect(loadSendShortcutMode()).toBe('enter');

    delete (globalThis as { window?: unknown }).window;
  });
});
