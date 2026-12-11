export interface MessagePresentation {
  content: string;
  reasoning: string;
  isError: boolean;
}

const bodyKeys = [
  'text',
  'content',
  'message',
  'summary',
  'result',
  'answer',
] as const;

/** Only unwrap message envelopes; arbitrary JSON/code remains user-visible. */
export function presentMessage(text: string, depth = 0): MessagePresentation {
  if (depth > 8) return { content: text, reasoning: '', isError: false };
  let value: unknown;
  const candidate = text
    .trim()
    .replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1');
  try {
    value = JSON.parse(candidate);
  } catch {
    // Plain prose, including inline thinking blocks, is handled below.
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const isError = record.kind === 'error' || record.type === 'error';
    if (isError) {
      // Diagnostics are displayed verbatim, including IDs and provider codes.
      const error = record.message ?? record.originalError ?? record.error;
      return {
        content: typeof error === 'string' ? error : text,
        reasoning: '',
        isError: true,
      };
    }
    const isEnvelope =
      [
        'status',
        'result',
        'response',
        'message',
        'agent_message',
        'user_message',
      ].includes(String(record.type ?? record.kind)) ||
      typeof record.message_type === 'string' ||
      typeof record.reasoning_content === 'string' ||
      (Object.keys(record).length === 1 &&
        bodyKeys.some(key => typeof record[key] === 'string')) ||
      ('payload' in record && ('from' in record || 'to' in record));
    if (isEnvelope) {
      const body = bodyKeys
        .map(key => record[key])
        .find(item => typeof item === 'string' && item.trim());
      const payload = body ?? record.payload;
      if (
        payload !== undefined ||
        typeof record.reasoning_content === 'string'
      ) {
        const inner = presentMessage(
          typeof payload === 'string'
            ? payload
            : payload === undefined
              ? ''
              : JSON.stringify(payload),
          depth + 1
        );
        return {
          content: inner.content,
          reasoning: [record.reasoning_content, inner.reasoning]
            .filter(item => typeof item === 'string' && item.trim())
            .join('\n\n'),
          isError: inner.isError,
        };
      }
    }
  }
  // Skip fenced and inline code so examples containing <think> stay intact.
  const reasoning: string[] = [];
  const content = text.replace(
    /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)|<(think|thinking|analysis)>([\s\S]*?)(?:<\/\2>|$)/gi,
    (match, code: string | undefined, _tag: string, thought: string) => {
      if (code) return match;
      if (thought.trim()) reasoning.push(thought.trim());
      return '';
    }
  );
  if (reasoning.length) {
    // Models can prefix a structured response with an inline thinking block.
    const reply = presentMessage(content.trim(), depth + 1);
    return {
      ...reply,
      reasoning: [...reasoning, reply.reasoning].filter(Boolean).join('\n\n'),
    };
  }
  return { content, reasoning: '', isError: false };
}

/** Never paraphrase or truncate a failure/timeout returned by the backend. */
export function presentError(message: string): string {
  return message || '本次响应失败，请查看详情。';
}
