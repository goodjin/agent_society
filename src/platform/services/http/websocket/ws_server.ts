// @ts-nocheck
/**
 * WebSocket 服务器实现
 * @module services/http/websocket/ws_server
 */

import { WebSocketServer as WS, WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';
import type {
  WSConnection,
  WSMessage,
  WSServerConfig,
  WSEventHandlers,
  WSStatistics,
  WSConnectionState,
} from './types.js';
import { createMessageSerializer, MessageSerializer } from './ws_protocol.js';
import { createAuthManager, AuthManager } from './ws_auth.js';
import { createHeartbeatManager, HeartbeatManager } from './ws_heartbeat.js';
import { createRoomManager, RoomManager } from './ws_manager.js';

/**
 * WebSocket 连接包装类
 */
class WSConnectionImpl implements WSConnection {
  id: string;
  userId?: string;
  state: WSConnectionState;
  connectedAt: number;
  lastActivityAt: number;
  auth?: {
    token: string;
    user: any;
    permissions: string[];
    roles: string[];
  };
  rooms: Set<string> = new Set();
  channels: Set<string> = new Set();
  remoteAddress?: string;
  userAgent?: string;

  private ws: WebSocket;
  private serializer: MessageSerializer;
  private logger?: any;
  private messageQueue: WSMessage[] = [];

  constructor(ws: WebSocket, serializer: MessageSerializer, logger?: any) {
    this.id = randomUUID();
    this.ws = ws;
    this.serializer = serializer;
    this.logger = logger;
    this.state = 'connected';
    this.connectedAt = Date.now();
    this.lastActivityAt = this.connectedAt;

    // 获取连接信息
    const req = ws as any;
    if (req.socket) {
      this.remoteAddress = req.socket.remoteAddress;
    }
    if (req.headers) {
      this.userAgent = req.headers['user-agent'];
    }
  }

  /**
   * 发送消息
   */
  async send(message: WSMessage): Promise<void> {
    try {
      if (!this.isConnected()) {
        throw new Error('Connection is not active');
      }

      // 更新活跃时间
      this.lastActivityAt = Date.now();

      // 序列化消息
      const buffer = await this.serializer.serialize(message);

      // 发送
      this.ws.send(buffer);
    } catch (error) {
      this.logger?.error('Failed to send message', { error, connectionId: this.id });
      throw error;
    }
  }

  /**
   * 关闭连接
   */
  close(code?: number, reason?: string): void {
    if (this.isConnected()) {
      this.ws.close(code || 1000, reason || 'Normal closure');
      this.state = 'disconnected';
    }
  }

  /**
   * 是否已连接
   */
  isConnected(): boolean {
    return this.ws.readyState === WebSocket.OPEN && this.state !== 'disconnected';
  }

  /**
   * 是否已认证
   */
  isAuthenticated(): boolean {
    return this.state === 'authenticated' && !!this.auth;
  }

  /**
   * 更新认证信息
   */
  setAuth(token: string, user: any, permissions: string[], roles: string[]): void {
    this.auth = {
      token,
      user,
      permissions,
      roles,
    };
    this.userId = user.id;
    this.state = 'authenticated';
  }

  /**
   * 加入房间
   */
  joinRoom(room: string): void {
    this.rooms.add(room);
  }

  /**
   * 离开房间
   */
  leaveRoom(room: string): void {
    this.rooms.delete(room);
  }

  /**
   * 订阅频道
   */
  subscribeChannel(channel: string): void {
    this.channels.add(channel);
  }

  /**
   * 取消订阅频道
   */
  unsubscribeChannel(channel: string): void {
    this.channels.delete(channel);
  }

  /**
   * 清理资源
   */
  destroy(): void {
    this.rooms.clear();
    this.channels.clear();
    this.messageQueue = [];
    this.auth = undefined;
  }
}

/**
 * WebSocket 服务器类
 */
export class WSServer {
  private config: WSServerConfig;
  private logger?: any;
  private server?: WS;
  private connections: Map<string, WSConnectionImpl> = new Map();
  private serializer: MessageSerializer;
  private authManager?: AuthManager;
  private heartbeatManager?: HeartbeatManager;
  private roomManager?: RoomManager;
  private eventHandlers: WSEventHandlers = {};
  private statistics: WSStatistics = {
    totalConnections: 0,
    activeConnections: 0,
    authenticatedConnections: 0,
    roomCount: 0,
    channelCount: 0,
    messagesSent: 0,
    messagesReceived: 0,
    errorCount: 0,
    averageLatency: 0,
  };
  private latencySum: number = 0;
  private latencyCount: number = 0;
  private isRunning: boolean = false;

  constructor(config: WSServerConfig = {}) {
    this.config = {
      port: 3001,
      host: '0.0.0.0',
      authTimeout: 10000,
      heartbeatInterval: 30000,
      heartbeatTimeout: 60000,
      compression: true,
      fragmentSize: 65536,
      maxConnections: 1000,
      maxRooms: 100,
      maxChannels: 100,
      messageHistorySize: 100,
      enableAuth: true,
      enableRooms: true,
      enableChannels: true,
      ...config,
    };
    this.logger = this.config.logger;

    // 创建消息序列化器
    this.serializer = createMessageSerializer({
      compression: this.config.compression,
      compressionThreshold: 1024,
      fragmentation: true,
      fragmentSize: this.config.fragmentSize,
      ordered: true,
      retransmission: false,
      retransmissionTimeout: 5000,
      maxRetransmissions: 3,
    });
  }

  /**
   * 启动服务器
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      throw new Error('Server is already running');
    }

    try {
      // 创建 WebSocket 服务器
      this.server = new WS({
        host: this.config.host,
        port: this.config.port,
        maxPayload: 10 * 1024 * 1024, // 10MB
      });

      // 设置事件处理
      this.server.on('connection', this.handleConnection.bind(this));
      this.server.on('error', this.handleServerError.bind(this));

      // 创建管理器
      if (this.config.enableAuth) {
        this.authManager = createAuthManager({
          enabled: true,
          timeout: this.config.authTimeout!,
          maxRetries: 3,
          refreshThreshold: 300000,
        });
      }

      this.heartbeatManager = createHeartbeatManager({
        enabled: true,
        interval: this.config.heartbeatInterval!,
        timeout: this.config.heartbeatTimeout!,
        maxMissed: 3,
      });

      if (this.config.enableRooms) {
        this.roomManager = createRoomManager({
          maxRooms: this.config.maxRooms!,
          maxChannels: this.config.maxChannels!,
          messageHistorySize: this.config.messageHistorySize!,
        });
      }

      // 启动心跳管理器
      await this.heartbeatManager.start(this);

      this.isRunning = true;
      this.logger?.info('WebSocket server started', {
        host: this.config.host,
        port: this.config.port,
      });
    } catch (error) {
      this.logger?.error('Failed to start WebSocket server', { error });
      throw error;
    }
  }

  /**
   * 停止服务器
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    try {
      // 停止心跳管理器
      if (this.heartbeatManager) {
        await this.heartbeatManager.stop();
      }

      // 关闭所有连接
      for (const connection of this.connections.values()) {
        connection.close(1001, 'Server shutting down');
      }
      this.connections.clear();

      // 关闭服务器
      if (this.server) {
        this.server.close();
        this.server = undefined;
      }

      // 清理管理器
      this.authManager?.destroy();
      this.heartbeatManager?.destroy();
      this.roomManager?.destroy();
      this.serializer.destroy();

      this.isRunning = false;
      this.logger?.info('WebSocket server stopped');
    } catch (error) {
      this.logger?.error('Error stopping WebSocket server', { error });
      throw error;
    }
  }

  /**
   * 设置事件处理器
   */
  on(event: keyof WSEventHandlers, handler: any): void {
    this.eventHandlers[event] = handler;
  }

  /**
   * 处理新连接
   */
  private async handleConnection(ws: WebSocket): void {
    // 检查连接数限制
    if (this.config.maxConnections && this.connections.size >= this.config.maxConnections) {
      ws.close(1013, 'Server overload');
      return;
    }

    // 创建连接对象
    const connection = new WSConnectionImpl(ws, this.serializer, this.logger);
    this.connections.set(connection.id, connection);

    // 更新统计
    this.statistics.totalConnections++;
    this.statistics.activeConnections = this.connections.size;

    // 触发连接事件
    if (this.eventHandlers.onConnection) {
      await this.eventHandlers.onConnection(connection);
    }

    this.logger?.debug('New connection', { connectionId: connection.id });

    // 设置消息处理
    ws.on('message', async (data: Buffer) => {
      await this.handleMessage(connection, data);
    });

    ws.on('close', async (code: number, reason: Buffer) => {
      await this.handleDisconnection(connection, code, reason.toString());
    });

    ws.on('error', (error: Error) => {
      this.handleConnectionError(connection, error);
    });

    // 如果启用认证，等待认证完成
    if (this.config.enableAuth && this.authManager) {
      connection.state = 'authenticating';
      await this.authManager.authenticateConnection(connection);
    }
  }

  /**
   * 处理消息
   */
  private async handleMessage(connection: WSConnectionImpl, data: Buffer): Promise<void> {
    try {
      // 更新统计
      this.statistics.messagesReceived++;

      // 反序列化消息
      let message: WSMessage;
      try {
        message = await this.serializer.deserialize(data);
      } catch (error) {
        this.logger?.error('Failed to deserialize message', { error, connectionId: connection.id });
        await connection.send(this.serializer.createError(error as Error, 'DESERIALIZE_ERROR'));
        return;
      }

      // 更新活跃时间
      connection.lastActivityAt = Date.now();

      // 计算延迟
      if (message.timestamp) {
        const latency = Date.now() - message.timestamp;
        this.latencySum += latency;
        this.latencyCount++;
        this.statistics.averageLatency = this.latencySum / this.latencyCount;
      }

      // 处理心跳
      if (message.type === 'heartbeat') {
        if (this.heartbeatManager) {
          this.heartbeatManager.recordHeartbeat(connection.id);
        }
        // 回复心跳
        await connection.send(this.serializer.createHeartbeat());
        return;
      }

      // 检查认证
      if (this.config.enableAuth && !connection.isAuthenticated()) {
        this.logger?.warn('Message from unauthenticated connection', {
          connectionId: connection.id,
        });
        await connection.send(this.serializer.createError('Not authenticated', 'NOT_AUTHENTICATED'));
        return;
      }

      // 处理认证
      if (message.type === 'auth') {
        if (this.authManager) {
          await this.authManager.handleAuthMessage(connection, message);
        }
        return;
      }

      // 处理加入房间
      if (message.type === 'join') {
        if (this.roomManager) {
          await this.roomManager.handleJoinRoom(connection, message.payload.room);
        }
        return;
      }

      // 处理离开房间
      if (message.type === 'leave') {
        if (this.roomManager) {
          await this.roomManager.handleLeaveRoom(connection, message.payload.room);
        }
        return;
      }

      // 处理订阅频道
      if (message.type === 'subscribe') {
        if (this.roomManager) {
          await this.roomManager.handleSubscribeChannel(connection, message.payload.channel);
        }
        return;
      }

      // 处理取消订阅
      if (message.type === 'unsubscribe') {
        if (this.roomManager) {
          await this.roomManager.handleUnsubscribeChannel(connection, message.payload.channel);
        }
        return;
      }

      // 触发消息事件
      if (this.eventHandlers.onMessage) {
        await this.eventHandlers.onMessage(connection, message);
      }
    } catch (error) {
      this.statistics.errorCount++;
      this.logger?.error('Error handling message', { error, connectionId: connection.id });
    }
  }

  /**
   * 处理断开连接
   */
  private async handleDisconnection(
    connection: WSConnectionImpl,
    code: number,
    reason: string
  ): Promise<void> {
    // 离开所有房间
    if (this.roomManager) {
      for (const room of connection.rooms) {
        await this.roomManager.handleLeaveRoom(connection, room);
      }
    }

    // 移除连接
    this.connections.delete(connection.id);

    // 更新统计
    this.statistics.activeConnections = this.connections.size;
    if (connection.isAuthenticated()) {
      this.statistics.authenticatedConnections--;
    }

    // 触发断开事件
    if (this.eventHandlers.onDisconnection) {
      await this.eventHandlers.onDisconnection(connection, code, reason);
    }

    // 清理连接
    connection.destroy();

    this.logger?.debug('Connection closed', {
      connectionId: connection.id,
      code,
      reason,
    });
  }

  /**
   * 处理连接错误
   */
  private handleConnectionError(connection: WSConnectionImpl, error: Error): void {
    this.statistics.errorCount++;
    this.logger?.error('Connection error', { error, connectionId: connection.id });

    if (this.eventHandlers.onError) {
      this.eventHandlers.onError(connection, error);
    }
  }

  /**
   * 处理服务器错误
   */
  private handleServerError(error: Error): void {
    this.statistics.errorCount++;
    this.logger?.error('Server error', { error });
  }

  /**
   * 广播消息到所有连接
   */
  async broadcast(message: WSMessage): Promise<void> {
    const promises: Promise<void>[] = [];

    for (const connection of this.connections.values()) {
      if (connection.isAuthenticated()) {
        promises.push(connection.send(message));
      }
    }

    await Promise.allSettled(promises);
    this.statistics.messagesSent += promises.length;
  }

  /**
   * 发送消息到指定房间
   */
  async sendToRoom(room: string, message: WSMessage): Promise<void> {
    if (!this.roomManager) {
      return;
    }

    const connections = this.roomManager.getConnectionsInRoom(room);
    const promises = connections.map(conn => conn.send(message));

    await Promise.allSettled(promises);
    this.statistics.messagesSent += promises.length;
  }

  /**
   * 发送消息到指定频道
   */
  async sendToChannel(channel: string, message: WSMessage): Promise<void> {
    if (!this.roomManager) {
      return;
    }

    const connections = this.roomManager.getChannelSubscribers(channel);
    const promises = connections.map(conn => conn.send(message));

    await Promise.allSettled(promises);
    this.statistics.messagesSent += promises.length;
  }

  /**
   * 发送消息到指定连接
   */
  async sendTo(connectionId: string, message: WSMessage): Promise<void> {
    const connection = this.connections.get(connectionId);
    if (connection) {
      await connection.send(message);
      this.statistics.messagesSent++;
    }
  }

  /**
   * 获取连接
   */
  getConnection(id: string): WSConnection | undefined {
    return this.connections.get(id);
  }

  /**
   * 获取所有连接
   */
  getAllConnections(): WSConnection[] {
    return Array.from(this.connections.values());
  }

  /**
   * 获取统计信息
   */
  getStatistics(): WSStatistics {
    return { ...this.statistics };
  }

  /**
   * 是否运行中
   */
  isServerRunning(): boolean {
    return this.isRunning;
  }
}

/**
 * 创建 WebSocket 服务器
 */
export function createWSServer(config?: WSServerConfig): WSServer {
  return new WSServer(config);
}
