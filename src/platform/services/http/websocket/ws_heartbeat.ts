// @ts-nocheck
/**
 * WebSocket 心跳保活管理
 * @module services/http/websocket/ws_heartbeat
 */

import type { WSConnection, WSHeartbeatConfig } from './types.js';

/**
 * 心跳状态
 */
interface HeartbeatState {
  connectionId: string;
  lastHeartbeat: number;
  missedCount: number;
  timeoutId?: NodeJS.Timeout;
}

/**
 * 心跳管理器类
 */
export class HeartbeatManager {
  private config: WSHeartbeatConfig;
  private server?: any; // WSServer instance
  private heartbeatStates: Map<string, HeartbeatState> = new Map();
  private heartbeatInterval?: NodeJS.Timeout;
  private isRunning: boolean = false;

  constructor(config: WSHeartbeatConfig) {
    this.config = config;
  }

  /**
   * 启动心跳管理器
   */
  async start(server: any): Promise<void> {
    if (this.isRunning) {
      return;
    }

    this.server = server;
    this.isRunning = true;

    // 定期发送心跳
    this.heartbeatInterval = setInterval(() => {
      this.sendHeartbeats();
    }, this.config.interval);

    console.log('Heartbeat manager started');
  }

  /**
   * 停止心跳管理器
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    this.isRunning = false;

    // 清理定时器
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = undefined;
    }

    // 清理所有超时
    for (const state of this.heartbeatStates.values()) {
      if (state.timeoutId) {
        clearTimeout(state.timeoutId);
      }
    }
    this.heartbeatStates.clear();

    console.log('Heartbeat manager stopped');
  }

  /**
   * 发送心跳到所有连接
   */
  private sendHeartbeats(): void {
    if (!this.server) {
      return;
    }

    const connections = this.server.getAllConnections();
    const now = Date.now();

    for (const connection of connections) {
      if (!connection.isAuthenticated()) {
        continue;
      }

      const state = this.heartbeatStates.get(connection.id);

      if (!state) {
        // 首次心跳，初始化状态
        this.initHeartbeatState(connection.id);
      } else {
        // 检查是否超时
        if (now - state.lastHeartbeat > this.config.timeout) {
          state.missedCount++;

          if (state.missedCount > this.config.maxMissed) {
            // 超过最大丢失次数，关闭连接
            console.warn('Connection heartbeat timeout', {
              connectionId: connection.id,
              missedCount: state.missedCount,
            });
            connection.close(1001, 'Heartbeat timeout');
            this.removeHeartbeatState(connection.id);
            continue;
          }
        }
      }

      // 发送心跳消息
      this.sendHeartbeat(connection);
    }
  }

  /**
   * 发送心跳到单个连接
   */
  private async sendHeartbeat(connection: WSConnection): Promise<void> {
    try {
      const heartbeatMessage = {
        type: 'heartbeat',
        id: `heartbeat-${Date.now()}`,
        timestamp: Date.now(),
        payload: {
          timestamp: Date.now(),
        },
      };

      await connection.send(heartbeatMessage);
    } catch (error) {
      console.error('Failed to send heartbeat', {
        connectionId: connection.id,
        error,
      });
    }
  }

  /**
   * 初始化心跳状态
   */
  private initHeartbeatState(connectionId: string): void {
    const state: HeartbeatState = {
      connectionId,
      lastHeartbeat: Date.now(),
      missedCount: 0,
    };

    this.heartbeatStates.set(connectionId, state);
  }

  /**
   * 移除心跳状态
   */
  private removeHeartbeatState(connectionId: string): void {
    const state = this.heartbeatStates.get(connectionId);
    if (state && state.timeoutId) {
      clearTimeout(state.timeoutId);
    }
    this.heartbeatStates.delete(connectionId);
  }

  /**
   * 记录心跳响应
   */
  recordHeartbeat(connectionId: string): void {
    const state = this.heartbeatStates.get(connectionId);
    if (state) {
      state.lastHeartbeat = Date.now();
      state.missedCount = 0;

      // 更新超时定时器
      if (state.timeoutId) {
        clearTimeout(state.timeoutId);
      }

      state.timeoutId = setTimeout(() => {
        // 超时未收到心跳
        if (this.server) {
          const connection = this.server.getConnection(connectionId);
          if (connection) {
            console.warn('Heartbeat timeout', { connectionId });
            connection.close(1001, 'Heartbeat timeout');
          }
        }
        this.removeHeartbeatState(connectionId);
      }, this.config.timeout);
    }
  }

  /**
   * 处理网络波动
   */
  async handleNetworkFluctuation(connectionId: string): Promise<void> {
    const state = this.heartbeatStates.get(connectionId);
    if (!state) {
      return;
    }

    // 网络波动时重置丢失计数
    state.missedCount = 0;
    state.lastHeartbeat = Date.now();

    // 可以在这里实现自动重连逻辑
    // 例如发送重连请求或通知客户端
  }

  /**
   * 获取心跳状态
   */
  getHeartbeatState(connectionId: string): HeartbeatState | undefined {
    return this.heartbeatStates.get(connectionId);
  }

  /**
   * 获取所有心跳状态
   */
  getAllHeartbeatStates(): HeartbeatState[] {
    return Array.from(this.heartbeatStates.values());
  }

  /**
   * 检查连接是否存活
   */
  isConnectionAlive(connectionId: string): boolean {
    const state = this.heartbeatStates.get(connectionId);
    if (!state) {
      return false;
    }

    return state.missedCount <= this.config.maxMissed;
  }

  /**
   * 清理资源
   */
  destroy(): void {
    this.stop();
  }
}

/**
 * 创建心跳管理器
 */
export function createHeartbeatManager(config: WSHeartbeatConfig): HeartbeatManager {
  return new HeartbeatManager(config);
}
