// @ts-nocheck
/**
 * Distributed Tracer
 *
 * Implements distributed tracing for request tracking across services.
 * Provides trace context propagation and span management.
 */

import type {
  TraceContext,
  Span,
  SpanAttributes,
  SpanEvent,
  SpanStatus,
  SpanKind,
  Trace
} from './types.js';
import type { ModuleLogger } from '../../utils/logger/logger.js';

/**
 * Tracer class for distributed tracing
 */
export class Tracer {
  /** @type {ModuleLogger} */
  private log;

  /** @type {Map<string, Trace>} */
  private activeTraces = new Map<string, Trace>();

  /** @type {Map<string, Span>} */
  private activeSpans = new Map<string, Span>();

  /** @type {number} */
  private sampleRate;

  /**
   * @param {{logger?: ModuleLogger, sampleRate?: number}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.sampleRate = options.sampleRate ?? 1.0; // Default to 100% sampling
  }

  /**
   * Start a new root span
   * @param {string} name
   * @param {{kind?: SpanKind, attributes?: SpanAttributes}} options
   * @returns {Span}
   */
  startRootSpan(name: string, options = {}): Span {
    if (Math.random() > this.sampleRate) {
      // Create a no-op span for non-sampled traces
      return this._createNoOpSpan(name);
    }

    const traceId = this._generateTraceId();
    const spanId = this._generateSpanId();

    const span: Span = {
      traceId,
      spanId,
      name,
      kind: options.kind || 'internal',
      startTime: Date.now(),
      status: 'ok',
      attributes: options.attributes || {},
      events: [],
      children: []
    };

    // Create trace
    const trace: Trace = {
      traceId,
      rootSpan: span,
      spans: new Map([[spanId, span]]),
      startTime: span.startTime
    };

    this.activeTraces.set(traceId, trace);
    this.activeSpans.set(spanId, span);

    void this.log?.debug?.('Root span started', {
      traceId,
      spanId,
      name
    });

    return span;
  }

  /**
   * Start a child span
   * @param {string} name
   * @param {Span} parentSpan
   * @param {{kind?: SpanKind, attributes?: SpanAttributes}} options
   * @returns {Span}
   */
  startChildSpan(name: string, parentSpan: Span, options = {}): Span {
    if (this._isNoOpSpan(parentSpan)) {
      return this._createNoOpSpan(name);
    }

    const spanId = this._generateSpanId();

    const span: Span = {
      traceId: parentSpan.traceId,
      spanId,
      parentSpanId: parentSpan.spanId,
      name,
      kind: options.kind || 'internal',
      startTime: Date.now(),
      status: 'ok',
      attributes: options.attributes || {},
      events: [],
      children: []
    };

    // Add to parent's children
    if (!parentSpan.children) {
      parentSpan.children = [];
    }
    parentSpan.children.push(span);

    // Add to trace
    const trace = this.activeTraces.get(parentSpan.traceId);
    if (trace) {
      trace.spans.set(spanId, span);
    }

    this.activeSpans.set(spanId, span);

    void this.log?.debug?.('Child span started', {
      traceId: span.traceId,
      spanId,
      parentSpanId: parentSpan.spanId,
      name
    });

    return span;
  }

  /**
   * Start a span from trace context (for distributed context propagation)
   * @param {string} name
   * @param {TraceContext} context
   * @param {{kind?: SpanKind, attributes?: SpanAttributes}} options
   * @returns {Span}
   */
  startSpanFromContext(name: string, context: TraceContext, options = {}): Span {
    const trace = this.activeTraces.get(context.traceId);

    if (!trace) {
      // This is a new trace for this service, create root span
      return this.startRootSpan(name, {
        ...options,
        attributes: {
          ...options.attributes,
          propagated: true,
          parentTraceId: context.traceId
        }
      });
    }

    // Find parent span
    const parentSpan = context.parentSpanId
      ? trace.spans.get(context.parentSpanId)
      : trace.rootSpan;

    if (!parentSpan) {
      return this.startRootSpan(name, options);
    }

    return this.startChildSpan(name, parentSpan, options);
  }

  /**
   * Finish a span
   * @param {Span} span
   * @param {{status?: SpanStatus, attributes?: SpanAttributes}} options
   */
  finishSpan(span: Span, options = {}): void {
    if (this._isNoOpSpan(span)) {
      return;
    }

    const endTime = Date.now();
    span.endTime = endTime;
    span.duration = endTime - span.startTime;
    span.status = options.status || span.status;

    // Merge final attributes
    if (options.attributes) {
      Object.assign(span.attributes, options.attributes);
    }

    // Remove from active spans
    this.activeSpans.delete(span.spanId);

    // Check if trace is complete
    const trace = this.activeTraces.get(span.traceId);
    if (trace && this._isTraceComplete(trace)) {
      this._finalizeTrace(trace);
    }

    void this.log?.debug?.('Span finished', {
      traceId: span.traceId,
      spanId: span.spanId,
      name: span.name,
      duration: span.duration
    });
  }

  /**
   * Add an event to a span
   * @param {Span} span
   * @param {string} name
   * @param {SpanAttributes} attributes
   */
  addEvent(span: Span, name: string, attributes = {}): void {
    if (this._isNoOpSpan(span)) {
      return;
    }

    const event: SpanEvent = {
      name,
      timestamp: Date.now(),
      attributes
    };

    span.events.push(event);
  }

  /**
   * Set an attribute on a span
   * @param {Span} span
   * @param {string} key
   * @param {string | number | boolean} value
   */
  setAttribute(span: Span, key: string, value: string | number | boolean): void {
    if (this._isNoOpSpan(span)) {
      return;
    }

    span.attributes[key] = value;
  }

  /**
   * Record an error in a span
   * @param {Span} span
   * @param {Error} error
   */
  recordError(span: Span, error: Error): void {
    if (this._isNoOpSpan(span)) {
      return;
    }

    span.status = 'error';

    this.addEvent(span, 'error', {
      message: error.message,
      name: error.name,
      stack: error.stack
    });
  }

  /**
   * Get trace context from a span
   * @param {Span} span
   * @returns {TraceContext}
   */
  getTraceContext(span: Span): TraceContext {
    return {
      traceId: span.traceId,
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      baggage: new Map(Object.entries(span.attributes))
    };
  }

  /**
   * Serialize trace context for propagation
   * @param {TraceContext} context
   * @returns {string}
   */
  serializeTraceContext(context: TraceContext): string {
    const headers = {
      'trace-id': context.traceId,
      'span-id': context.spanId,
      ...(context.parentSpanId && { 'parent-span-id': context.parentSpanId }),
      ...Object.fromEntries(context.baggage)
    };

    return Buffer.from(JSON.stringify(headers)).toString('base64');
  }

  /**
   * Deserialize trace context from propagated data
   * @param {string} data
   * @returns {TraceContext}
   */
  deserializeTraceContext(data: string): TraceContext {
    try {
      const headers = JSON.parse(Buffer.from(data, 'base64').toString());

      const baggage = new Map<string, string>();
      for (const [key, value] of Object.entries(headers)) {
        if (!['trace-id', 'span-id', 'parent-span-id'].includes(key)) {
          baggage.set(key, value as string);
        }
      }

      return {
        traceId: headers['trace-id'] as string,
        spanId: headers['span-id'] as string,
        parentSpanId: headers['parent-span-id'] as string | undefined,
        baggage
      };
    } catch (err) {
      void this.log?.warn?.('Failed to deserialize trace context', { error: err });
      // Return new context
      return {
        traceId: this._generateTraceId(),
        spanId: this._generateSpanId(),
        baggage: new Map()
      };
    }
  }

  /**
   * Get a trace by ID
   * @param {string} traceId
   * @returns {Trace | undefined}
   */
  getTrace(traceId: string): Trace | undefined {
    return this.activeTraces.get(traceId);
  }

  /**
   * Get all active traces
   * @returns {Trace[]}
   */
  getActiveTraces(): Trace[] {
    return Array.from(this.activeTraces.values());
  }

  /**
   * Generate a trace ID
   * @returns {string}
   * @private
   */
  _generateTraceId(): string {
    return `${Date.now()}-${Math.random().toString(36).substring(2, 16)}`;
  }

  /**
   * Generate a span ID
   * @returns {string}
   * @private
   */
  _generateSpanId(): string {
    return Math.random().toString(36).substring(2, 18);
  }

  /**
   * Check if a span is a no-op span
   * @param {Span} span
   * @returns {boolean}
   * @private
   */
  _isNoOpSpan(span: Span): boolean {
    return span.traceId === 'noop';
  }

  /**
   * Create a no-op span
   * @param {string} name
   * @returns {Span}
   * @private
   */
  _createNoOpSpan(name: string): Span {
    return {
      traceId: 'noop',
      spanId: 'noop',
      name,
      kind: 'internal',
      startTime: Date.now(),
      status: 'ok',
      attributes: {},
      events: []
    };
  }

  /**
   * Check if a trace is complete (all spans finished)
   * @param {Trace} trace
   * @returns {boolean}
   * @private
   */
  _isTraceComplete(trace: Trace): boolean {
    // Check if root span is finished
    if (!trace.rootSpan.endTime) {
      return false;
    }

    // Check if all spans are finished
    for (const span of trace.spans.values()) {
      if (!span.endTime) {
        return false;
      }
    }

    return true;
  }

  /**
   * Finalize a completed trace
   * @param {Trace} trace
   * @private
   */
  _finalizeTrace(trace: Trace): void {
    trace.endTime = trace.rootSpan.endTime!;
    trace.duration = trace.duration!;

    void this.log?.debug?.('Trace finalized', {
      traceId: trace.traceId,
      duration: trace.duration,
      spanCount: trace.spans.size
    });

    // Keep trace in memory for a while for queries
    // In production, this would be exported to a trace storage system
    setTimeout(() => {
      this.activeTraces.delete(trace.traceId);
    }, 60000); // Keep for 1 minute
  }

  /**
   * Export trace data for visualization
   * @param {string} traceId
   * @returns {any}
   */
  exportTrace(traceId: string): any {
    const trace = this.activeTraces.get(traceId);
    if (!trace) {
      return null;
    }

    return {
      traceId: trace.traceId,
      startTime: trace.startTime,
      endTime: trace.endTime,
      duration: trace.duration,
      spans: Array.from(trace.spans.values()).map(span => ({
        traceId: span.traceId,
        spanId: span.spanId,
        parentSpanId: span.parentSpanId,
        name: span.name,
        kind: span.kind,
        startTime: span.startTime,
        endTime: span.endTime,
        duration: span.duration,
        status: span.status,
        attributes: span.attributes,
        events: span.events
      }))
    };
  }
}

/**
 * Create a tracer instance
 * @param {{logger?: ModuleLogger, sampleRate?: number}} options
 * @returns {Tracer}
 */
export function createTracer(options = {}): Tracer {
  return new Tracer(options);
}
