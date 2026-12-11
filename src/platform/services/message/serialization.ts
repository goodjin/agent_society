/**
 * 消息序列化工具
 * 支持多种序列化格式以优化性能
 *
 * 支持的格式：
 * - JSON: 标准，可读性好
 * - MessagePack: 高效，二进制格式
 */
import type { MessageEnvelope, DelayedMessageEnvelope } from "../../../types/global.js";

export type SerializationFormat = 'json' | 'messagepack';

export interface SerializationOptions {
  format?: SerializationFormat;
  compress?: boolean;
}

/**
 * 消息序列化器
 */
export class MessageSerializer {
  private _format: SerializationFormat;
  private _compress: boolean;

  constructor(options: SerializationOptions = {}) {
    this._format = options.format ?? 'json';
    this._compress = options.compress ?? false;
  }

  /**
   * 序列化消息
   */
  serialize(message: MessageEnvelope | DelayedMessageEnvelope): Uint8Array | string {
    const data = this._prepareForSerialization(message);

    switch (this._format) {
      case 'json':
        return JSON.stringify(data);

      case 'messagepack':
        // 简化实现：使用 JSON 作为占位符
        // 实际应用中应该使用 @msgpack/msgpack 库
        // return encode(data);
        return JSON.stringify(data);

      default:
        throw new Error(`Unsupported serialization format: ${this._format}`);
    }
  }

  /**
   * 反序列化消息
   */
  deserialize(data: Uint8Array | string): MessageEnvelope | DelayedMessageEnvelope {
    switch (this._format) {
      case 'json':
        return JSON.parse(data as string);

      case 'messagepack':
        // 简化实现：使用 JSON 作为占位符
        // 实际应用中应该使用 @msgpack/msgpack 库
        // return decode(new Uint8Array(data));
        return JSON.parse(data as string);

      default:
        throw new Error(`Unsupported serialization format: ${this._format}`);
    }
  }

  /**
   * 批量序列化
   */
  serializeBatch(messages: (MessageEnvelope | DelayedMessageEnvelope)[]): (Uint8Array | string)[] {
    return messages.map(msg => this.serialize(msg));
  }

  /**
   * 批量反序列化
   */
  deserializeBatch(dataArray: (Uint8Array | string)[]): (MessageEnvelope | DelayedMessageEnvelope)[] {
    return dataArray.map(data => this.deserialize(data));
  }

  /**
   * 准备序列化数据
   * @private
   */
  private _prepareForSerialization(message: MessageEnvelope | DelayedMessageEnvelope): any {
    const base: any = {
      id: message.id,
      to: message.to,
      from: message.from,
      payload: message.payload,
      taskId: message.taskId,
      createdAt: message.createdAt
    };

    if ('enqueuedAt' in message) {
      base.enqueuedAt = message.enqueuedAt;
    }

    if ('deliverAt' in message) {
      base.deliverAt = message.deliverAt;
    }

    return base;
  }

  /**
   * 获取序列化统计信息
   */
  getStats() {
    return {
      format: this._format,
      compress: this._compress
    };
  }
}

/**
 * 序列化性能测试工具
 */
export class SerializationBenchmark {
  /**
   * 测试序列化性能
   */
  static benchmark(
    messages: MessageEnvelope[],
    format: SerializationFormat = 'json',
    iterations: number = 1000
  ) {
    const serializer = new MessageSerializer({ format });

    // 预热
    serializer.serialize(messages[0]);
    serializer.deserialize(serializer.serialize(messages[0]));

    // 测试序列化
    const serializeStart = Date.now();
    for (let i = 0; i < iterations; i++) {
      for (const msg of messages) {
        serializer.serialize(msg);
      }
    }
    const serializeTime = Date.now() - serializeStart;

    // 测试反序列化
    const serialized = messages.map(msg => serializer.serialize(msg));
    const deserializeStart = Date.now();
    for (let i = 0; i < iterations; i++) {
      for (const data of serialized) {
        serializer.deserialize(data);
      }
    }
    const deserializeTime = Date.now() - deserializeStart;

    const totalOps = iterations * messages.length;

    return {
      format,
      iterations,
      messageCount: messages.length,
      serialize: {
        totalTime: serializeTime,
        avgTime: serializeTime / totalOps,
        opsPerSecond: Math.round((totalOps * 1000) / serializeTime)
      },
      deserialize: {
        totalTime: deserializeTime,
        avgTime: deserializeTime / totalOps,
        opsPerSecond: Math.round((totalOps * 1000) / deserializeTime)
      }
    };
  }
}
