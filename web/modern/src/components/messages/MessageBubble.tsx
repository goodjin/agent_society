/**
 * 会话气泡
 *
 * 气泡本体只展示会话内容，不展示任何元信息；
 * 悬浮时在气泡右上角出现操作按钮：复制、查看详情。
 * - 思考过程是独立气泡，放在正文气泡上方，默认收起；
 * - “查看详情”在气泡内容里切换：点击在气泡内展开元信息与原始数据，再点一次回到原样。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrainCircuit, Check, Clipboard, Info } from 'lucide-react';

export interface BubbleMetaField {
  label: string;
  value: React.ReactNode;
  /** 是否用等宽字体展示（ID、路径等） */
  mono?: boolean;
}

export type BubbleTone =
  | 'user'
  | 'agent'
  | 'system'
  | 'tool'
  | 'error'
  | 'summary';

interface MessageBubbleProps {
  /** 对齐方向：用户输入靠右，其余靠左 */
  align?: 'left' | 'right';
  tone?: BubbleTone;
  /** 会话内容（纯文本，保留换行） */
  content: string;
  /** 思考内容：独立气泡展示，默认收起。 */
  reasoning?: string;
  /** 气泡内嵌详情的标题 */
  detailTitle?: string;
  /** 气泡内嵌详情的元信息字段 */
  detailFields?: BubbleMetaField[];
  /** 气泡内嵌详情的原始 JSON 数据 */
  detailRaw?: unknown;
  /** 附加到内容下方的元素（例如工件引用） */
  footer?: React.ReactNode;
  /** 测试定位标记 */
  testId?: string;
}

const toneBubbleClass: Record<BubbleTone, string> = {
  user: 'ws-bubble ws-bubble-user',
  agent: 'ws-bubble ws-bubble-agent',
  system: 'ws-bubble ws-bubble-system',
  tool: 'ws-bubble ws-bubble-tool',
  error: 'ws-bubble ws-bubble-error',
  summary: 'ws-bubble ws-bubble-summary',
};

const stringifyRaw = (value: unknown): string => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

const useCopyText = () => {
  return useCallback(async (text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // 剪贴板不可用时忽略
    }
  }, []);
};

/** 气泡内嵌详情：元信息字段 + 原始数据，由“查看详情”按钮在气泡内容里切换展示 */
export const BubbleDetail: React.FC<{
  title: string;
  fields: BubbleMetaField[];
  raw?: unknown;
}> = ({ title, fields, raw }) => {
  const rawText = stringifyRaw(raw);
  const copyText = useCopyText();

  return (
    <div className="ws-detail-inline" data-testid="bubble-detail">
      <div className="ws-detail-inline-title">
        <Info size={13} className="shrink-0 text-blue-500" />
        <span className="min-w-0 truncate">{title}</span>
      </div>

      {fields.length > 0 && (
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 text-xs">
          {fields.map(field => (
            <React.Fragment key={field.label}>
              <dt className="shrink-0 font-medium text-gray-500 dark:text-gray-400">
                {field.label}
              </dt>
              <dd
                className={`min-w-0 break-words text-gray-900 dark:text-gray-100 ${
                  field.mono ? 'ws-mono' : ''
                }`}
              >
                {field.value === '' || field.value === undefined
                  ? '-'
                  : field.value}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      )}

      {rawText && (
        <>
          <div className="mb-1 mt-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
              原始数据
            </span>
            <button
              type="button"
              onClick={() => void copyText(rawText)}
              className="ws-action-btn"
              title="复制原始数据"
              aria-label="复制原始数据"
              data-action="copy-detail-raw"
            >
              <Clipboard size={14} />
            </button>
          </div>
          <pre className="ws-detail-raw ws-scroll">{rawText}</pre>
        </>
      )}
    </div>
  );
};

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  align = 'left',
  tone = 'agent',
  content,
  reasoning,
  detailTitle = '消息详情',
  detailFields = [],
  detailRaw,
  footer,
  testId,
}) => {
  const [copied, setCopied] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const copyText = useCopyText();

  useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    },
    []
  );

  const handleCopy = useCallback(() => {
    void copyText(content);
    setCopied(true);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
  }, [content, copyText]);

  const isRight = align === 'right';

  return (
    <div
      className={`ws-msg-row ws-msg-in ${isRight ? 'justify-end' : 'justify-start'}`}
      data-bubble-tone={tone}
      data-testid={testId}
    >
      <div
        className={`flex min-w-0 max-w-[min(92%,56rem)] flex-col ${
          isRight ? 'items-end' : 'items-start'
        }`}
      >
        {/* 思考过程：独立气泡，默认收起，展开也不挤占正文气泡 */}
        {reasoning && (
          <details
            className="ws-reasoning-bubble"
            data-testid="message-reasoning"
          >
            <summary>
              <BrainCircuit size={12} className="shrink-0 opacity-70" />
              思考过程（点击展开）
            </summary>
            <div className="ws-reasoning-body ws-scroll">{reasoning}</div>
          </details>
        )}

        {/* 正文气泡：悬浮操作按钮锚在正文气泡右上角 */}
        <div className="group relative w-full">
          <div className="ws-bubble-actions" data-testid="bubble-actions">
            <button
              type="button"
              onClick={handleCopy}
              className={`ws-action-btn ${copied ? 'ws-action-ok' : ''}`}
              title={copied ? '已复制' : '复制'}
              aria-label={copied ? '已复制' : '复制'}
              data-action="copy"
              tabIndex={0}
            >
              {copied ? <Check size={14} /> : <Clipboard size={14} />}
            </button>
            <button
              type="button"
              onClick={() => setShowDetail(value => !value)}
              className={`ws-action-btn ${showDetail ? 'ws-action-on' : ''}`}
              title={showDetail ? '收起详情' : '查看详情'}
              aria-label={showDetail ? '收起详情' : '查看详情'}
              aria-expanded={showDetail}
              data-action="detail"
              tabIndex={0}
            >
              <Info size={14} />
            </button>
          </div>

          <div className={toneBubbleClass[tone]}>
            {(content || !reasoning) && (
              <div
                className="ws-bubble-content ws-scroll"
                data-testid="bubble-content"
              >
                {content || <span className="text-gray-400">无内容</span>}
              </div>
            )}
            {footer}
            {/* 详情内嵌在气泡内容里：再次点击“查看详情”即回到原样 */}
            {showDetail && (
              <BubbleDetail
                title={detailTitle}
                fields={detailFields}
                raw={detailRaw}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
