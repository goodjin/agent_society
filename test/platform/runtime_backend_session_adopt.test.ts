import { describe, expect, it } from 'vitest';
import { RuntimeLlm } from '../../src/platform/runtime/runtime_llm.ts';

/**
 * 后端会话恢复失败后的“采纳”路径。
 *
 * 背景：对端把上次会话标成“仍在进行”（例如宿主进程被杀后留下的残留状态）时，
 * 挂接会被拒绝。平台的处置是：用自己保存的会话历史生成摘要，
 * 走采纳接管成新会话，并把摘要带给模型——而不是让整轮失败。
 * 这里只测摘要的生成规则（数据源、信封剥离、条数与长度上限、空历史）。
 */

const envelopeText = (taskId: string, payload: string) =>
  `from=user\nto=root\ntaskId=${taskId}\npayload=${payload}`;

function makeRuntime(turns: any[], records: any[]) {
  return {
    _conversationManager: {
      getConversationTurns: () => turns,
      getContextRecords: () => records
    },
    log: {
      warn: async () => undefined,
      info: async () => undefined,
      error: async () => undefined
    }
  };
}

describe('RuntimeLlm 后端会话采纳摘要', () => {
  it('从最近轮次生成摘要：信封只保留 payload，用户与回复都带上', () => {
    const runtime = makeRuntime(
      [{ id: 'turn-1' }, { id: 'turn-2' }],
      [
        { turnId: 'turn-1', kind: 'user_input', content: envelopeText('t1', '你在吗？') },
        { turnId: 'turn-1', kind: 'assistant_reply', content: '在的，请讲。' },
        { turnId: 'turn-2', kind: 'user_input', content: envelopeText('t2', '今天天气如何？') },
        { turnId: 'turn-2', kind: 'assistant_reply', content: '今天晴。' }
      ]
    );
    const summary = new RuntimeLlm(runtime as any)._buildAdoptionContextSummary('root');
    expect(summary).toContain('用户说：你在吗？');
    expect(summary).toContain('root 回复：在的，请讲。');
    expect(summary).toContain('用户说：今天天气如何？');
    // 信封的路由头绝不能漏进摘要
    expect(summary).not.toContain('from=user');
    expect(summary).not.toContain('taskId=');
  });

  it('只取最近 8 轮，更早的内容不进摘要', () => {
    const turns = Array.from({ length: 12 }, (_, i) => ({ id: `turn-${i}` }));
    const records = turns.map((turn, i) => ({
      turnId: turn.id,
      kind: 'user_input',
      content: envelopeText(`task-${i}`, `第${i}条消息`)
    }));
    const summary = new RuntimeLlm(makeRuntime(turns, records) as any)._buildAdoptionContextSummary('root');
    expect(summary).toContain('第4条消息');
    expect(summary).not.toContain('第3条消息');
  });

  it('没有历史或只有过程记录时返回空串（此时仍显式报错，不静默新建）', () => {
    const llm = new RuntimeLlm(makeRuntime([], []) as any);
    expect(llm._buildAdoptionContextSummary('root')).toBe('');

    const onlyProcess = makeRuntime(
      [{ id: 'turn-1' }],
      [{ turnId: 'turn-1', kind: 'tool_observation', content: 'tool output' }]
    );
    expect(new RuntimeLlm(onlyProcess as any)._buildAdoptionContextSummary('root')).toBe('');
  });

  it('恢复失败分支会走采纳而不是抛错（源码契约）', async () => {
    const { readFile } = await import('node:fs/promises');
    const { fileURLToPath } = await import('node:url');
    const sourcePath = fileURLToPath(new URL('../../src/platform/runtime/runtime_llm.ts', import.meta.url));
    const source = await readFile(sourcePath, 'utf8');

    // 恢复失败：能带摘要就走采纳；一点历史都没有才显式报错
    expect(source).toContain('_buildAdoptionContextSummary(agentId)');
    expect(source).toContain('hostService.adopt(opened.sessionId');
    expect(source).toContain('if (!adoptedSummary) {');
    // 采纳后的新会话没有对端上下文：本轮输入前要带摘要
    expect(source).toContain('【会话恢复】');
    expect(source).toContain('【本轮输入】');
  });
});
