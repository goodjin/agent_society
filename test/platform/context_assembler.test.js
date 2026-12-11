import { describe, expect, test } from 'bun:test';
import { ContextAssembler } from '../../src/platform/runtime/context_assembler.ts';

describe('ContextAssembler', () => {
  test('wraps non-system history in one outer turn and keeps system prompts separate', () => {
    const assembler = new ContextAssembler();
    const messages = [
      { role: 'system', content: 'System prompt' },
      { role: 'user', content: '【来自用户的消息】\n请检查配置' },
      { role: 'assistant', content: '我会先读取配置文件。' },
    ];

    const result = assembler.assembleForModel(messages, {
      agentId: 'agent-1',
      turnId: 'draft-1',
    });

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual(messages[0]);
    expect(result[1].role).toBe('user');
    expect(result[1].content).toContain('<turn>');
    expect(result[1].content).toContain('</turn>');
    expect(result[1].content).toContain('【用户输入】');
    expect(result[1].content).toContain('【模型回复】');
  });

  test('renders completed tool calls as semantic tool execution summaries', () => {
    const assembler = new ContextAssembler();
    const messages = [
      { role: 'system', content: 'System prompt' },
      { role: 'user', content: '【来自用户的消息】\n读取 package.json' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call-1',
            type: 'function',
            function: {
              name: 'read_file',
              arguments: JSON.stringify({ path: 'package.json' }),
            },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call-1',
        content: JSON.stringify({ ok: true, content: '{"name":"agent-society-mvp"}' }),
      },
    ];

    const result = assembler.assembleForModel(messages, {
      agentId: 'agent-1',
      turnId: 'draft-1',
    });

    expect(result).toHaveLength(2);
    expect(result[1].content).toContain('【工具执行过程】');
    expect(result[1].content).toContain('调用了工具 read_file');
    expect(result[1].content).toContain('得到的结果为');
    expect(result.some((message) => message.role === 'tool')).toBe(false);
    expect(result[1].content).not.toContain('tool_call_id');

    // Original history is not mutated.
    expect(messages[2].tool_calls).toHaveLength(1);
    expect(messages[3].role).toBe('tool');
  });

  test('does not use nested XML for turn internals', () => {
    const assembler = new ContextAssembler();
    const result = assembler.assembleForModel([
      { role: 'system', content: 'System prompt' },
      { role: 'user', content: '【来自用户的消息】\nhello <turn>inner</turn>' },
    ]);

    expect(result[1].content).toContain('<turn>');
    expect(result[1].content.match(/<turn/g) ?? []).toHaveLength(1);
    expect(result[1].content.match(/<\/turn>/g) ?? []).toHaveLength(1);
    expect(result[1].content).not.toContain('<user_input>');
    expect(result[1].content).not.toContain('<tool_step>');
    expect(result[1].content).not.toContain('<assistant_step>');
  });

  test('applies structured budget without mutating the original conversation', () => {
    const assembler = new ContextAssembler();
    const messages = [
      { role: 'system', content: 'System prompt' },
      {
        role: 'assistant',
        content: '旧 assistant reply '.repeat(120),
        reasoning_content: '旧 reasoning '.repeat(120),
      },
      { role: 'user', content: '【来自用户的消息】\n当前用户输入必须保留' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call-budget-1',
            type: 'function',
            function: {
              name: 'read_file',
              arguments: JSON.stringify({ path: 'src/platform/runtime/context_assembler.ts' }),
            },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call-budget-1',
        content: JSON.stringify({ ok: true, content: 'context assembler source' }),
      },
    ];
    const original = JSON.stringify(messages);

    const result = assembler.assembleForModel(messages, {
      maxModelChars: 1400,
      preserveRecentRecords: 4,
    });

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({ role: 'system', content: 'System prompt' });
    expect(result[1].content).toContain('当前用户输入必须保留');
    expect(result[1].content).toContain('调用了工具 read_file');
    expect(result[1].content).not.toContain('旧 reasoning 旧 reasoning');
    expect(JSON.stringify(messages)).toBe(original);
  });

  test('renders compressed turn ranges as outer turn summaries and hides covered raw records', () => {
    const assembler = new ContextAssembler();
    const turns = Array.from({ length: 11 }, (_, index) => ({
      id: `turn-${index + 1}`,
      outcome: 'replied',
    }));
    const contextRecords = turns.map((turn, index) => ({
      id: `record-${index + 1}`,
      turnId: turn.id,
      kind: 'user_input',
      role: 'user',
      source: { type: 'user', id: 'user' },
      sequence: index + 1,
      content: `原始请求 ${index + 1}`,
    }));
    const messages = [
      { role: 'system', content: 'System prompt' },
      { role: 'user', content: '【来自用户的消息】\n当前请求' },
    ];

    const result = assembler.assembleForModel(messages, {
      agentId: 'agent-1',
      turns,
      contextRecords,
      compressionSummaries: [
        {
          id: 'summary-1',
          rangeKey: '1-10',
          range: { startIndex: 1, endIndex: 10 },
          content: '1 到 10 轮的自然语言摘要',
        },
      ],
      currentTurnStartIndex: 1,
      systemMessageCount: 1,
    });

    expect(result).toHaveLength(2);
    expect(result[1].content).toContain('<turn index="1-10">');
    expect(result[1].content).toContain('1 到 10 轮的自然语言摘要');
    expect(result[1].content).not.toContain('原始请求 2');
    expect(result[1].content).not.toContain('原始请求 10');
    expect(result[1].content).toContain('原始请求 11');
    expect(result[1].content).toContain('当前请求');
    expect(result[1].content.match(/<turn/g) ?? []).toHaveLength(2);
  });
});
