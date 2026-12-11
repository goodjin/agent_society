import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

const workspacePath = 'web/modern/src/pages/Workspace.tsx';
const bubblePath = 'web/modern/src/components/messages/MessageBubble.tsx';
const virtualPath = 'web/modern/src/components/messages/VirtualItemWindow.tsx';
const historyPath =
  'web/modern/src/components/messages/StructuredConversationHistory.tsx';
const listPath = 'web/modern/src/components/messages/MessageList.tsx';
const hookPath = 'web/modern/src/hooks/useStickToBottom.ts';
const cssPath = 'web/modern/src/index.css';

describe('chat ui behaviors contract', () => {
  test('workspace sticks to bottom and lets the user break away', async () => {
    const source = await readFile(workspacePath, 'utf8');

    // 滚动跟随由页面统一持有
    expect(source).toContain('useStickToBottom');
    expect(source).toContain('data-testid="conversation-history"');
    expect(source).toContain('stick.snapToBottom');
    // 停止跟随时提供回到底部/新消息提示
    expect(source).toContain('data-testid="jump-to-bottom"');
    expect(source).toContain('stick.newCount');
  });

  test('workspace loads limited history and exposes load-more', async () => {
    const source = await readFile(workspacePath, 'utf8');

    expect(source).toContain('turnLimit: TURN_BATCH');
    expect(source).toContain('loadMoreTurns');
    expect(source).toContain('hasMoreTurns');
    expect(source).toContain('onLoadMore');
  });

  test('workspace defaults to Enter sending and offers ctrl+enter switch', async () => {
    const source = await readFile(workspacePath, 'utf8');

    expect(source).toContain('resolveSendIntent(event, sendMode)');
    expect(source).toContain('loadSendShortcutMode');
    expect(source).toContain('saveSendShortcutMode');
    expect(source).toContain('data-testid="send-shortcut-toggle"');
    expect(source).toContain('data-mode="enter"');
    expect(source).toContain('data-mode="ctrl-enter"');
  });

  test('bubbles render content only and toggle meta inline via the detail button', async () => {
    const source = await readFile(bubblePath, 'utf8');
    const css = await readFile(cssPath, 'utf8');

    // 悬浮操作按钮：复制 + 查看详情（气泡内切换，不再是弹层）
    expect(source).toContain('data-action="copy"');
    expect(source).toContain('data-action="detail"');
    expect(source).toContain('aria-expanded={showDetail}');
    expect(source).toContain('data-testid="bubble-detail"');
    expect(source).toContain('detailFields');
    // 模态框实现必须移除
    expect(source).not.toContain('ws-modal-overlay');
    expect(source).not.toContain('bubble-detail-modal');
    // 气泡内容高度上限为 5 屏
    const contentBlock = css.slice(
      css.indexOf('.ws-bubble-content {'),
      css.indexOf('.ws-bubble-user')
    );
    expect(contentBlock).toContain('max-height: 500vh');
  });

  test('thinking renders in its own collapsed bubble, separate from the answer', async () => {
    const source = await readFile(bubblePath, 'utf8');

    // 思考过程是独立气泡（ws-reasoning-bubble），在正文气泡之外，默认收起
    expect(source).toContain('ws-reasoning-bubble');
    expect(source).toContain('data-testid="message-reasoning"');
    expect(source).toContain('思考过程（点击展开）');
    // 不允许默认展开（不能带 open 属性）
    expect(source).not.toMatch(/<details[^>]*\sopen[\s=>]/);
  });

  test('structured history renders turn records through the shared bubble', async () => {
    const source = await readFile(historyPath, 'utf8');

    expect(source).toContain('MessageBubble');
    expect(source).toContain('buildRecordDetailFields');
    // 顶部加载更多按钮
    expect(source).toContain('LoadMoreTurnsButton');
    // 视口外条目走虚拟占位
    expect(source).toContain('VirtualItemWindow');
  });

  test('virtual window keeps placeholders instead of rendering far-away items', async () => {
    const source = await readFile(virtualPath, 'utf8');

    expect(source).toContain('IntersectionObserver');
    expect(source).toContain('virtual-spacer');
    expect(source).toContain('rootMargin');
  });

  test('stick-to-bottom hook stops following when the user scrolls away', async () => {
    const source = await readFile(hookPath, 'utf8');

    expect(source).toContain('BOTTOM_THRESHOLD_PX');
    expect(source).toContain('snapToBottom');
    expect(source).toContain('newCount');
  });

  test('sending a message re-engages following and scrolls to bottom', async () => {
    const source = await readFile(workspacePath, 'utf8');

    // 发送路径里显式恢复贴底跟随（用户可能正翻在历史里）
    const sendHandler = source.slice(
      source.indexOf('const handleSendMessage'),
      source.indexOf('await deliverPending(pending)')
    );
    expect(sendHandler).toContain('stick.snapToBottom()');
    // 跟随键包含待发送占位与等待指示，占位上屏即触发贴底
    expect(source).toContain('visiblePending.length');
    expect(source).toContain("showWaiting ? 'waiting' : 'idle'");
  });

  test('stick hook re-glues when mounted content changes height', async () => {
    const source = await readFile(hookPath, 'utf8');

    // 虚拟条目挂载测高等高度变化不改变 contentKey，靠 ResizeObserver 兜底贴底
    expect(source).toContain('ResizeObserver');
    expect(source).toContain('glueToBottom');
  });

  test('send button declares both enabled and disabled colors in plain css', async () => {
    const css = await readFile(cssPath, 'utf8');
    const sendBlock = css.slice(
      css.indexOf('.ws-send-btn {'),
      css.indexOf('/* 快捷键切换 */')
    );

    // 未分层 CSS 优先级高于工具类，启用/禁用两态必须显式声明，
    // 否则禁用态会蓝底灰字（disabled:bg-* / disabled:text-* 不生效）
    expect(sendBlock).toContain('color: #fff');
    expect(sendBlock).toContain('.ws-send-btn:disabled');
    expect(sendBlock).not.toContain('#3b82f6 0%');
  });

  test('bubbles hug the panel edges instead of a centered width cap', async () => {
    const bubble = await readFile(bubblePath, 'utf8');
    const history = await readFile(historyPath, 'utf8');
    const list = await readFile(listPath, 'utf8');

    // 气泡放宽到 92%/56rem，去掉列表层的居中限宽（max-w-4xl），左右只留紧凑内边距
    expect(bubble).toContain('max-w-[min(92%,56rem)]');
    expect(history).not.toContain('mx-auto max-w-4xl');
    expect(list).not.toContain('mx-auto max-w-4xl');
    expect(history).toContain('className="px-4 py-3"');
  });

  test('structured history shows conversation content and folds process records', async () => {
    const source = await readFile(historyPath, 'utf8');

    // 默认只渲染输入与回复（含历史摘要）
    expect(source).toContain('CONTENT_RECORD_KINDS');
    for (const kind of ['user_input', 'agent_input', 'assistant_reply']) {
      expect(source).toContain(`'${kind}'`);
    }
    // 过程记录（工具调用/推理/系统上下文）收进折叠开关，可展开查看
    expect(source).toContain('ws-process-toggle');
    expect(source).toContain('data-testid="process-records"');
    // 高度估算与折叠后的展示一致
    expect(source).toContain('splitTurnRecords');
    // 记录存的是模型上下文格式（root 带 from/to/taskId 信封），展示层只取正文
    expect(source).toContain('extractRecordDisplayText');
  });

  test('pending placeholders are absorbed by message id first, count fallback second', async () => {
    const source = await readFile(workspacePath, 'utf8');

    // 占位吸收是乐观上屏的去重半程：真实记录进历史后移除占位，避免重复显示。
    // 首选按发送接口返回的消息 id 精确匹配（轮次 trigger.messageId / 平铺消息 id），
    // 拿不到 id 时退回“同文本条数超过发送时基线”的兜底。
    expect(source).toContain('makeHistoryHasMessageId');
    expect(source).toContain('turn.trigger?.messageId');
    expect(source).toContain('messageId: response.data?.messageId');
    expect(source).toContain('countMatchingInputs');
    // 双信号：id 命中或条数超过基线，任一成立即吸收（互为保险）
    expect(source).toContain('matchedById || arrivedByCount');
    // 旧的子串匹配判定必须移除
    expect(source).not.toContain('text.includes(content)');
  });

  test('failed turns surface their full failure reason', async () => {
    const source = await readFile(historyPath, 'utf8');
    const css = await readFile(cssPath, 'utf8');

    // 失败轮次：红色结果标记 + 完整原因（metadata 的 errorType/errorMessage/reason）
    expect(source).toContain('getTurnFailureReason');
    expect(source).toContain('data-testid="turn-failure"');
    expect(source).toContain('is-failed');
    expect(source).toContain('已回复');
    expect(css).toContain('.ws-turn-failure');
    expect(css).toContain('.ws-turn-outcome.is-failed');
  });

  test('agent list uses personal names with roles as secondary text', async () => {
    const source = await readFile(workspacePath, 'utf8');
    const apiSource = await readFile('web/modern/src/services/api.ts', 'utf8');

    // 列表项：标题是智能体“本身的名称”，副标题不再拼 id
    expect(source).toContain('data-agent-id={agent.id}');
    expect(source).not.toContain('{agent.id} · {agent.role}');
    // 角色名放辅助位：小字号灰色（不带选中态的蓝色变体），与标题重复时不显示
    expect(source).toContain('mt-1 truncate text-xs text-gray-500 dark:text-gray-400');
    expect(source).not.toContain('text-blue-700 dark:text-blue-200');
    // 缺失姓名时明确显示未命名，不允许回退为角色名称。
    expect(apiSource).toContain('customName || agentName');
    expect(apiSource).toContain('未命名智能体');
    // id 收口到右侧顶栏
    expect(source).toContain('data-testid="chat-header-agent-id"');
    expect(source).toContain('ID: {selectedAgentId}');
    expect(source).toContain('data-testid="chat-header-name"');
    // 其余可见文案用展示名而非 id
    expect(source).toContain('selectedAgent?.name ?? selectedAgentId');
    expect(source).not.toContain('向 {selectedAgentId} 发送消息');
  });

  test('user endpoint is hidden from the chat agent list', async () => {
    const source = await readFile(workspacePath, 'utf8');

    // 「用户」是收件箱视角而非可对话智能体，列表里屏蔽
    expect(source).toContain("agent.id !== 'user'");
    expect(source).toContain('收件箱视角');
  });

  test('conversation area enters at the bottom and keeps position only for manual scrolls', async () => {
    const source = await readFile(workspacePath, 'utf8');
    const hookSource = await readFile(hookPath, 'utf8');

    // 进入会话（切换/首屏内容上屏）一律贴底：切换会话即恢复贴底跟随
    expect(source).toContain('useStickToBottom');
    expect(source).toContain('stick.snapToBottom()');
    expect(hookSource).toContain('snapToBottom');
    // 只有手动向上拉动才脱离底部；脱离后新内容只计数，不拉拽滚动位置
    expect(hookSource).toContain('BOTTOM_THRESHOLD_PX');
    expect(source).toContain('data-testid="jump-to-bottom"');
    expect(source).toContain('stick.newCount');
    // 跨刷新的阅读位置记忆已移除：不得再按存储的锚点恢复位置
    expect(source).not.toContain('loadChatScrollPosition');
    expect(hookSource).not.toContain('restorePosition');
    await expect(
      readFile('web/modern/src/utils/chatScrollMemory.ts', 'utf8')
    ).rejects.toThrow();
  });
});
