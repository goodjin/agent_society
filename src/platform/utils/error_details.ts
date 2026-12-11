/** JSON-safe diagnostics shared by provider, host, history and model notifications. */
export type ErrorDetails = Record<string, unknown>;

export function serializeErrorDetails(
  error: unknown,
  context?: Record<string, unknown>
): ErrorDetails {
  const ancestors = new WeakSet<object>();
  const visit = (value: unknown, depth = 0): unknown => {
    if (typeof value === 'bigint') return value.toString();
    if (value === null || typeof value !== 'object') {
      return typeof value === 'function' || typeof value === 'symbol' ? String(value) : value;
    }
    if (ancestors.has(value)) return '[Circular]';
    if (depth > 16) return '[Maximum diagnostic depth reached]';
    ancestors.add(value);
    try {
      if (Array.isArray(value)) return value.map(item => visit(item, depth + 1));
      const source = value as Record<string, unknown>;
      const keys = value instanceof Error
        ? [...new Set(['name', 'message', 'stack', 'cause', ...Object.keys(value)])]
        : Object.keys(value);
      const result: Record<string, unknown> = {};
      for (const key of keys) {
        if (source[key] === undefined) continue;
        // Error data may contain HTTP headers; credentials are not diagnostic evidence.
        result[key] = /^(authorization|proxy-authorization|cookie|set-cookie|api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)$/i.test(key)
          ? '[redacted]'
          : visit(source[key], depth + 1);
      }
      return result;
    } finally {
      ancestors.delete(value);
    }
  };
  const serialized = visit(error);
  const details = serialized && typeof serialized === 'object' && !Array.isArray(serialized)
    ? serialized as ErrorDetails
    : { message: typeof error === 'string' ? error : String(error), value: serialized };
  return context ? { ...details, context: visit(context) } : details;
}

export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return JSON.stringify(serializeErrorDetails(error));
}

/** Normalize at the boundary so Error's non-enumerable fields survive the message bus. */
export function normalizeErrorNotification(info: Record<string, unknown>): Record<string, unknown> {
  const { error, ...fields } = info;
  return {
    ...fields,
    errorDetails: serializeErrorDetails(error ?? fields.errorDetails ?? fields.originalError ?? fields.message),
  };
}
