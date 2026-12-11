import { describe, expect, test } from 'bun:test';
import { ContextBudget } from '../../src/platform/runtime/context_budget.ts';
import { createContextRecord } from '../../src/platform/runtime/context_records.ts';

function record(kind, content, sequence) {
  return createContextRecord({
    id: `${kind}-${sequence}`,
    kind,
    role: kind.startsWith('assistant') ? 'assistant' : 'user',
    sequence,
    content,
  });
}

describe('ContextBudget', () => {
  test('keeps current user input and recent tool execution chain under a long history budget', () => {
    const budget = new ContextBudget({ maxModelChars: 1600 });
    const oldReply = 'old assistant reply '.repeat(200);
    const records = [
      record('user_input', '旧需求 A', 0),
      record('assistant_reply', oldReply, 1),
      record('assistant_reasoning', 'old reasoning '.repeat(200), 2),
      record('user_input', '当前用户输入：请修复 token budget，并保留工具链', 3),
      record(
        'tool_execution_summary',
        '调用了工具 read_file，参数为 context_assembler.ts。得到的结果为：包含预算入口。',
        4
      ),
      record(
        'tool_execution_summary',
        '调用了工具 bun_test，得到的结果为：context_assembler.test.js passed。',
        5
      ),
    ];

    const result = budget.apply(records);
    const text = result.records.map((item) => item.content).join('\n');

    expect(result.budgeted).toBe(true);
    expect(text).toContain('当前用户输入');
    expect(text).toContain('read_file');
    expect(text).toContain('bun_test');
    expect(text).not.toContain('old assistant reply old assistant reply');
    expect(result.removed.map((item) => item.kind)).toContain('assistant_reasoning');
  });

  test('drops old assistant reasoning or reply before protected runtime and task records', () => {
    const budget = new ContextBudget({ maxModelChars: 1300 });
    const records = [
      record('assistant_reply', '低相关旧回复 '.repeat(160), 0),
      record('assistant_reasoning', '低相关旧推理 '.repeat(160), 1),
      record('history_summary', '历史摘要：用户已经要求保持任务边界。', 2),
      record('runtime_guardrail', '【系统提示】不要描述工具调用，必须实际调用。', 3),
      record('context_status', '【上下文状态】当前任务仍在执行。', 4),
      record('user_input', '当前输入：继续完成 sch-002。', 5),
    ];

    const result = budget.apply(records);
    const keptKinds = result.records.map((item) => item.kind);

    expect(keptKinds).toContain('runtime_guardrail');
    expect(keptKinds).toContain('context_status');
    expect(keptKinds).toContain('user_input');
    expect(keptKinds).not.toContain('assistant_reasoning');
    expect(result.removed.map((item) => item.kind)).toContain('assistant_reply');
  });

  test('keeps the highest-priority record even when the budget is extremely small', () => {
    const budget = new ContextBudget({ maxModelChars: 16 });
    const records = [
      record('assistant_reply', '旧回复 '.repeat(100), 0),
      record('user_input', '当前输入必须保留，即使预算极小。', 1),
    ];

    const result = budget.apply(records);

    expect(result.records).toHaveLength(1);
    expect(result.records[0].kind).toBe('user_input');
    expect(result.records[0].content).toContain('当前输入必须保留');
    expect(result.removed.map((item) => item.kind)).toContain('assistant_reply');
  });

  test('keeps standalone tool results as tool execution context', () => {
    const budget = new ContextBudget({ maxModelChars: 500 });
    const records = [
      record('assistant_reply', '旧回复 '.repeat(120), 0),
      record('tool_execution_summary', '工具返回了结果：{"ok":true,"value":"artifact-ready"}', 1),
    ];

    const result = budget.apply(records);
    const text = result.records.map((item) => item.content).join('\n');

    expect(text).toContain('artifact-ready');
    expect(result.removed.map((item) => item.kind)).toContain('assistant_reply');
  });

  test('preserves task state and history summary ahead of old assistant content', () => {
    const budget = new ContextBudget({ maxModelChars: 1200 });
    const records = [
      record('assistant_reply', '旧回复 '.repeat(120), 0),
      record('assistant_reasoning', '旧推理 '.repeat(120), 1),
      record('history_summary', '历史摘要：用户要求不要进入 sch-003 压缩。', 2),
      record('task_state', '当前任务：审查 sch-002 并更新 audit_status。', 3),
      record('user_input', '当前输入：继续审查。', 4),
    ];

    const result = budget.apply(records);
    const keptKinds = result.records.map((item) => item.kind);

    expect(keptKinds).toContain('history_summary');
    expect(keptKinds).toContain('task_state');
    expect(keptKinds).toContain('user_input');
    expect(keptKinds).not.toContain('assistant_reasoning');
  });
});
