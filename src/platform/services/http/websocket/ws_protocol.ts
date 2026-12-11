// @ts-nocheck
/**
 * WebSocket 消息协议实现
 * @module services/http/websocket/ws_protocol
 */

import type { WSMessage, WSProtocolConfig } from './types.js';
import { gzip, gunzip } from 'node:zlib';
import { promisify } from 'node:util';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

/**
 * 消息序列化器
 */
export class MessageSerializer {
  private config: WSProtocolConfig;
  private messageSequence: Map<string, number> = new Map();

  constructor(config: WSProtocolConfig) {
    this.config = config;
  }

  /**
   * 序列化消息
   */
  async serialize(message: WSMessage): Promise<Buffer> {
    try {
      // 设置时间戳
      if (!message.timestamp) {
        message.timestamp = Date.now();
      }

      // 设置消息序号（如果启用顺序保证）
      if (this.config.ordered && !message.sequence) {
        const seq = this.messageSequence.get(message.id) || 0;
        message.sequence = seq;
        this.messageSequence.set(message.id, seq + 1);
      }

      // JSON 序列化
      let json = JSON.stringify(message);
      let buffer = Buffer.from(json, 'utf-8');

      // 压缩（如果启用且超过阈值）
      if (this.config.compression && buffer.length > this.config.compressionThreshold) {
        try {
          buffer = await gzipAsync(buffer);
          // 在 payload 中标记为压缩
          if (!message.payload) {
            message.payload = {};
          }
          message.payload._compressed = true;
        } catch (error) {
          // 压缩失败，使用未压缩的数据
          console.warn('Message compression failed:', error);
        }
      }

      // 分片处理（如果启用且超过分片大小）
      if (this.config.fragmentation && buffer.length > this.config.fragmentSize) {
        return await this.fragmentMessage(message, buffer);
      }

      return buffer;
    } catch (error) {
      throw new Error(`Message serialization failed: ${error}`);
    }
  }

  /**
   * 反序列化消息
   */
  async deserialize(data: Buffer | string): Promise<WSMessage> {
    try {
      let buffer = typeof data === 'string' ? Buffer.from(data, 'utf-8') : data;

      // 尝试解压缩
      try {
        const tempMessage = JSON.parse(buffer.toString('utf-8')) as WSMessage;
        if (tempMessage.payload?._compressed) {
          buffer = await gunzipAsync(buffer);
          delete tempMessage.payload._compressed;
        }
      } catch {
        // 不是压缩数据或解压失败，继续处理
      }

      // 解析 JSON
      const message: WSMessage = JSON.parse(buffer.toString('utf-8'));

      return message;
    } catch (error) {
      throw new Error(`Message deserialization failed: ${error}`);
    }
  }

  /**
   * 分片消息
   */
  private async fragmentMessage(message: WSMessage, buffer: Buffer): Promise<Buffer> {
    const fragmentSize = this.config.fragmentSize;
    const totalFragments = Math.ceil(buffer.length / fragmentSize);

    message.fragmented = true;
    message.fragmentTotal = totalFragments;

    const fragments: Buffer[] = [];

    for (let i = 0; i < totalFragments; i++) {
      const start = i * fragmentSize;
      const end = Math.min(start + fragmentSize, buffer.length);
      const fragmentData = buffer.subarray(start, end);

      const fragmentMessage: WSMessage = {
        ...message,
        fragmentIndex: i,
        originalMessageId: message.id,
        id: `${message.id}-${i}`,
      };

      const fragmentBuffer = Buffer.from(JSON.stringify(fragmentMessage), 'utf-8');
      fragments.push(fragmentBuffer);
    }

    // 返回第一个分片
    return fragments[0];
  }

  /**
   * 重组分片消息
   */
  private fragmentBuffer = new Map<string, Map<number, Buffer>>();
  private fragmentTimeouts = new Map<string, NodeJS.Timeout>();

  async reassembleFragment(fragment: WSMessage, data: Buffer): Promise<WSMessage | null> {
    const originalId = fragment.originalMessageId;
    if (!originalId) {
      return null;
    }

    // 获取或创建分片缓冲区
    let fragments = this.fragmentBuffer.get(originalId);
    if (!fragments) {
      fragments = new Map();
      this.fragmentBuffer.set(originalId, fragments);

      // 设置超时清理
      const timeout = setTimeout(() => {
        this.fragmentBuffer.delete(originalId);
      }, 30000); // 30 秒超时
      this.fragmentTimeouts.set(originalId, timeout);
    }

    // 存储分片
    fragments.set(fragment.fragmentIndex!, data);

    // 检查是否收集完所有分片
    if (fragments.size === fragment.fragmentTotal) {
      // 清理超时
      const timeout = this.fragmentTimeouts.get(originalId);
      if (timeout) {
        clearTimeout(timeout);
        this.fragmentTimeouts.delete(originalId);
      }

      // 重组消息
      const sortedFragments = Array.from(fragments.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([_, data]) => data);

      const combined = Buffer.concat(sortedFragments);

      // 清理缓冲区
      this.fragmentBuffer.delete(originalId);

      // 反序列化重组后的消息
      return await this.deserialize(combined);
    }

    return null;
  }

  /**
   * 创建消息
   */
  createMessage(
    type: WSMessage['type'],
    payload: any,
    options?: {
      room?: string;
      channel?: string;
    }
  ): WSMessage {
    return {
      type,
      id: this.generateMessageId(),
      timestamp: Date.now(),
      payload,
      room: options?.room,
      channel: options?.channel,
    };
  }

  /**
   * 创建错误消息
   */
  createError(error: Error | string, code?: string): WSMessage {
    return this.createMessage('error', {
      message: typeof error === 'string' ? error : error.message,
      code,
    });
  }

  /**
   * 创建认证消息
   */
  createAuthMessage(token: string): WSMessage {
    return this.createMessage('auth', { token });
  }

  /**
   * 创建心跳消息
   */
  createHeartbeat(): WSMessage {
    return this.createMessage('heartbeat', { timestamp: Date.now() });
  }

  /**
   * 创建加入房间消息
   */
  createJoinMessage(room: string): WSMessage {
    return this.createMessage('join', { room });
  }

  /**
   * 创建离开房间消息
   */
  createLeaveMessage(room: string): WSMessage {
    return this.createMessage('leave', { room });
  }

  /**
   * 创建订阅频道消息
   */
  createSubscribeMessage(channel: string): WSMessage {
    return this.createMessage('subscribe', { channel });
  }

  /**
   * 创建取消订阅消息
   */
  createUnsubscribeMessage(channel: string): WSMessage {
    return this.createMessage('unsubscribe', { channel });
  }

  /**
   * 生成消息 ID
   */
  private generateMessageId(): string {
    return `${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
  }

  /**
   * 清理资源
   */
  destroy(): void {
    // 清理分片超时
    for (const timeout of this.fragmentTimeouts.values()) {
      clearTimeout(timeout);
    }
    this.fragmentBuffer.clear();
    this.fragmentTimeouts.clear();
    this.messageSequence.clear();
  }
}

/**
 * 创建消息序列化器
 */
export function createMessageSerializer(config: WSProtocolConfig): MessageSerializer {
  return new MessageSerializer(config);
}
