import { describe, expect, test } from 'bun:test';
import React from '../../web/modern/node_modules/react/index.js';
import { renderToStaticMarkup } from '../../web/modern/node_modules/react-dom/server.node.js';
import { presentMessage } from '../../web/modern/src/utils/messagePresentation';
import { MessageItem } from '../../web/modern/src/components/messages/MessageItem';
import {
  BubbleDetail,
  MessageBubble,
} from '../../web/modern/src/components/messages/MessageBubble';
import { getRecordDisplayContent } from '../../web/modern/src/components/messages/StructuredConversationHistory';

const status = {
  deliverable: 'research/smart-glasses/续作-进展.md',
  incident: '批次 A 崩了一个实例，已重派，结果不受影响',
  message_type: 'incident',
  summary: '批次 A 已重派。\n\n正在核查最新数据。',
  task: '智能眼镜行业调研续作：v1.2 → v1.3',
  type: 'status',
};
const failure = {
  kind: 'error',
  errorType: 'llm_call_failed',
  message:
    'CLI Agent 调用失败: session_restore_failed: 挂接失败：Invalid params: session is already active: provider-session-id',
  agentId: 'agent-id',
  taskId: 'task-id',
  originalError: 'session is already active: provider-session-id',
};

describe('conversation message presentation', () => {
  test('extracts the supplied incident summary, including paragraphs', () => {
    expect(presentMessage(JSON.stringify(status))).toEqual({
      content: status.summary,
      reasoning: '',
      isError: false,
    });
    expect(presentMessage('```json\n' + JSON.stringify(status) + '\n```').content).toBe(
      status.summary
    );
    expect(
      getRecordDisplayContent({
        kind: 'agent_input',
        content: 'from=analyst\nto=root\ntaskId=t\npayload=' + JSON.stringify(status),
      } as any)
    ).toBe(status.summary);
  });

  test('preserves the original failure text including provider diagnostics', () => {
    const result = presentMessage(JSON.stringify(failure));
    expect(result.isError).toBe(true);
    expect(result.content).toBe(failure.message);
    expect(presentMessage(JSON.stringify({ kind: 'error', message: '文件不存在' })).content).toBe(
      '文件不存在'
    );
  });

  test('preserves ordinary text, JSON results, code examples and malformed JSON', () => {
    for (const text of [
      '第一段\n\n第二段',
      '{"sales":123,"summary":"统计结果"}',
      '{"type":"status",',
      '示例：`<think>推理</think>`',
      '```xml\n<think>标签示例</think>\n```',
    ])
      expect(presentMessage(text).content).toBe(text);
  });

  test('separates embedded, multiple and unfinished thinking blocks', () => {
    expect(presentMessage('<think>先核查</think>正文')).toEqual({
      content: '正文',
      reasoning: '先核查',
      isError: false,
    });
    expect(presentMessage('<thinking>A</thinking>正文<analysis>B</analysis>').reasoning).toBe(
      'A\n\nB'
    );
    expect(presentMessage('<think>仍在思考')).toEqual({
      content: '',
      reasoning: '仍在思考',
      isError: false,
    });
    expect(presentMessage(JSON.stringify({ content: '答案', reasoning_content: '推理' }))).toEqual({
      content: '答案',
      reasoning: '推理',
      isError: false,
    });
    expect(presentMessage('<think>先核查</think>' + JSON.stringify(status))).toEqual({
      content: status.summary,
      reasoning: '先核查',
      isError: false,
    });
    expect(
      presentMessage(JSON.stringify({ from: 'agent', payload: { text: '答案' } })).content
    ).toBe('答案');
  });

  test('flat messages display the summary and error styling, keeping raw content in the detail source', () => {
    const render = (payload: unknown, type = 'agent') =>
      renderToStaticMarkup(
        React.createElement(MessageItem, {
          message: {
            id: 'm',
            agentId: 'a',
            timestamp: new Date(),
            type,
            content: JSON.stringify(payload),
          } as any,
        })
      );
    const html = render(status);
    expect(html).toContain(status.summary);
    expect(html).not.toContain('deliverable');
    const errorHtml = render(failure);
    expect(errorHtml).toContain('data-bubble-tone="error"');
    expect(errorHtml).not.toContain('originalError');
    // A user's JSON is an input, not an agent response envelope.
    expect(render(status, 'user')).toContain('deliverable');
    const detail = renderToStaticMarkup(
      React.createElement(BubbleDetail, {
        title: '消息详情',
        fields: [],
        raw: status,
      })
    );
    expect(detail).toContain('deliverable');
    expect(detail).toContain(status.deliverable);
  });

  test('thinking renders as its own collapsed bubble above the answer bubble', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        content: '答案',
        reasoning: '推理内容',
      })
    );
    // 思考是独立气泡（ws-reasoning-bubble），默认收起
    expect(html).toMatch(
      /<details[^>]*class="ws-reasoning-bubble"[^>]*data-testid="message-reasoning"[^>]*>/
    );
    expect(html).not.toMatch(/<details[^>]*\sopen(?:[\s=>])/);
    expect(html).toContain('思考过程（点击展开）');
    expect(html).toMatch(/<details[\s\S]*推理内容[\s\S]*<\/details>/);
    // 答案在思考气泡之外，始终直接可见
    expect(html).toMatch(/data-testid="bubble-content">答案/);
    const reasoningEnd = html.indexOf('</details>');
    const contentStart = html.indexOf('data-testid="bubble-content"');
    expect(reasoningEnd).toBeGreaterThan(-1);
    expect(contentStart).toBeGreaterThan(reasoningEnd);
  });

  test('the detail toggle renders nothing until clicked and no modal overlay exists', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        content: '答案',
        detailFields: [{ label: '类型', value: '模型回复' }],
        detailRaw: { id: 'r1' },
      })
    );
    // 默认不渲染详情内容
    expect(html).not.toContain('data-testid="bubble-detail"');
    expect(html).not.toContain('模型回复');
    // 详情按钮以展开状态标记，供再次点击收起
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-action="detail"');
  });
});
