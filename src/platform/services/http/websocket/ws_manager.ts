// @ts-nocheck
/**
 * WebSocket 房间和频道管理
 * @module services/http/websocket/ws_manager
 */

import type {
  WSConnection,
  WSRoom,
  WSChannel,
  WSMessage,
} from './types.js';

/**
 * 房间管理器配置
 */
interface RoomManagerConfig {
  maxRooms: number;
  maxChannels: number;
  messageHistorySize: number;
}

/**
 * 房间管理器类
 */
export class RoomManager {
  private config: RoomManagerConfig;
  private rooms: Map<string, WSRoom> = new Map();
  private channels: Map<string, WSChannel> = new Map();
  private connectionRooms: Map<string, Set<string>> = new Map(); // connectionId -> roomIds
  private connectionChannels: Map<string, Set<string>> = new Map(); // connectionId -> channelIds
  private server?: any; // WSServer instance

  constructor(config: RoomManagerConfig) {
    this.config = config;
  }

  /**
   * 设置服务器实例
   */
  setServer(server: any): void {
    this.server = server;
  }

  /**
   * 创建房间
   */
  createRoom(
    id: string,
    name: string,
    options?: {
      maxConnections?: number;
      isPrivate?: boolean;
      permissions?: WSRoom['permissions'];
      metadata?: Record<string, any>;
    }
  ): WSRoom {
    // 检查房间数限制
    if (this.rooms.size >= this.config.maxRooms) {
      throw new Error('Maximum rooms limit reached');
    }

    // 检查房间是否已存在
    if (this.rooms.has(id)) {
      throw new Error(`Room ${id} already exists`);
    }

    const room: WSRoom = {
      id,
      name,
      createdAt: Date.now(),
      connections: new Set(),
      maxConnections: options?.maxConnections,
      isPrivate: options?.isPrivate || false,
      permissions: options?.permissions,
      metadata: options?.metadata,
    };

    this.rooms.set(id, room);
    console.log('Room created', { id, name });
    return room;
  }

  /**
   * 获取房间
   */
  getRoom(id: string): WSRoom | undefined {
    return this.rooms.get(id);
  }

  /**
   * 获取所有房间
   */
  getAllRooms(): WSRoom[] {
    return Array.from(this.rooms.values());
  }

  /**
   * 删除房间
   */
  deleteRoom(id: string): boolean {
    const room = this.rooms.get(id);
    if (!room) {
      return false;
    }

    // 移除所有连接
    for (const connectionId of room.connections) {
      this.leaveRoom(connectionId, id);
    }

    this.rooms.delete(id);
    console.log('Room deleted', { id });
    return true;
  }

  /**
   * 处理加入房间
   */
  async handleJoinRoom(connection: WSConnection, roomId: string): Promise<void> {
    try {
      const room = this.rooms.get(roomId);

      if (!room) {
        // 房间不存在，自动创建
        this.createRoom(roomId, roomId);
      }

      await this.joinRoom(connection.id, roomId);
    } catch (error) {
      console.error('Failed to join room', { connectionId: connection.id, roomId, error });
    }
  }

  /**
   * 加入房间
   */
  async joinRoom(connectionId: string, roomId: string): Promise<void> {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new Error(`Room ${roomId} not found`);
    }

    // 检查房间是否已满
    if (room.maxConnections && room.connections.size >= room.maxConnections) {
      throw new Error('Room is full');
    }

    // 检查是否已在房间中
    if (room.connections.has(connectionId)) {
      return;
    }

    // 添加到房间
    room.connections.add(connectionId);

    // 更新连接的房间列表
    let rooms = this.connectionRooms.get(connectionId);
    if (!rooms) {
      rooms = new Set();
      this.connectionRooms.set(connectionId, rooms);
    }
    rooms.add(roomId);

    // 更新连接对象
    if (this.server) {
      const connection = this.server.getConnection(connectionId);
      if (connection) {
        (connection as any).joinRoom(roomId);

        // 通知房间内其他连接
        const joinMessage = {
          type: 'join',
          id: `join-${Date.now()}`,
          timestamp: Date.now(),
          payload: {
            connectionId,
            roomId,
          },
          room: roomId,
        };

        this.broadcastToRoom(roomId, joinMessage, connectionId);
      }
    }

    console.log('Connection joined room', { connectionId, roomId });
  }

  /**
   * 处理离开房间
   */
  async handleLeaveRoom(connection: WSConnection, roomId: string): Promise<void> {
    try {
      await this.leaveRoom(connection.id, roomId);
    } catch (error) {
      console.error('Failed to leave room', { connectionId: connection.id, roomId, error });
    }
  }

  /**
   * 离开房间
   */
  async leaveRoom(connectionId: string, roomId: string): Promise<void> {
    const room = this.rooms.get(roomId);
    if (!room) {
      return;
    }

    // 从房间移除
    room.connections.delete(connectionId);

    // 更新连接的房间列表
    const rooms = this.connectionRooms.get(connectionId);
    if (rooms) {
      rooms.delete(roomId);
      if (rooms.size === 0) {
        this.connectionRooms.delete(connectionId);
      }
    }

    // 更新连接对象
    if (this.server) {
      const connection = this.server.getConnection(connectionId);
      if (connection) {
        (connection as any).leaveRoom(roomId);

        // 通知房间内其他连接
        const leaveMessage = {
          type: 'leave',
          id: `leave-${Date.now()}`,
          timestamp: Date.now(),
          payload: {
            connectionId,
            roomId,
          },
          room: roomId,
        };

        this.broadcastToRoom(roomId, leaveMessage, connectionId);
      }
    }

    // 如果房间为空，可以选择删除房间
    if (room.connections.size === 0) {
      // 不自动删除，因为可能需要保留房间配置
      console.log('Room is now empty', { roomId });
    }

    console.log('Connection left room', { connectionId, roomId });
  }

  /**
   * 获取房间内的所有连接
   */
  getConnectionsInRoom(roomId: string): WSConnection[] {
    const room = this.rooms.get(roomId);
    if (!room || !this.server) {
      return [];
    }

    const connections: WSConnection[] = [];
    for (const connectionId of room.connections) {
      const connection = this.server.getConnection(connectionId);
      if (connection) {
        connections.push(connection);
      }
    }

    return connections;
  }

  /**
   * 广播消息到房间（排除指定连接）
   */
  async broadcastToRoom(
    roomId: string,
    message: WSMessage,
    excludeConnectionId?: string
  ): Promise<void> {
    const connections = this.getConnectionsInRoom(roomId);

    const promises = connections
      .filter(conn => conn.id !== excludeConnectionId)
      .map(conn => conn.send(message));

    await Promise.allSettled(promises);
  }

  /**
   * 创建频道
   */
  createChannel(
    id: string,
    name: string,
    options?: {
      persistent?: boolean;
      metadata?: Record<string, any>;
    }
  ): WSChannel {
    // 检查频道数限制
    if (this.channels.size >= this.config.maxChannels) {
      throw new Error('Maximum channels limit reached');
    }

    // 检查频道是否已存在
    if (this.channels.has(id)) {
      throw new Error(`Channel ${id} already exists`);
    }

    const channel: WSChannel = {
      id,
      name,
      createdAt: Date.now(),
      subscribers: new Set(),
      history: [],
      maxHistorySize: this.config.messageHistorySize,
      persistent: options?.persistent || false,
      metadata: options?.metadata,
    };

    this.channels.set(id, channel);
    console.log('Channel created', { id, name });
    return channel;
  }

  /**
   * 获取频道
   */
  getChannel(id: string): WSChannel | undefined {
    return this.channels.get(id);
  }

  /**
   * 获取所有频道
   */
  getAllChannels(): WSChannel[] {
    return Array.from(this.channels.values());
  }

  /**
   * 删除频道
   */
  deleteChannel(id: string): boolean {
    const channel = this.channels.get(id);
    if (!channel) {
      return false;
    }

    // 取消所有订阅
    for (const connectionId of channel.subscribers) {
      this.unsubscribeChannel(connectionId, id);
    }

    this.channels.delete(id);
    console.log('Channel deleted', { id });
    return true;
  }

  /**
   * 处理订阅频道
   */
  async handleSubscribeChannel(connection: WSConnection, channelId: string): Promise<void> {
    try {
      const channel = this.channels.get(channelId);

      if (!channel) {
        // 频道不存在，自动创建
        this.createChannel(channelId, channelId);
      }

      await this.subscribeChannel(connection.id, channelId);
    } catch (error) {
      console.error('Failed to subscribe channel', { connectionId: connection.id, channelId, error });
    }
  }

  /**
   * 订阅频道
   */
  async subscribeChannel(connectionId: string, channelId: string): Promise<void> {
    const channel = this.channels.get(channelId);
    if (!channel) {
      throw new Error(`Channel ${channelId} not found`);
    }

    // 检查是否已订阅
    if (channel.subscribers.has(connectionId)) {
      return;
    }

    // 添加到订阅者
    channel.subscribers.add(connectionId);

    // 更新连接的频道列表
    let channels = this.connectionChannels.get(connectionId);
    if (!channels) {
      channels = new Set();
      this.connectionChannels.set(connectionId, channels);
    }
    channels.add(channelId);

    // 更新连接对象
    if (this.server) {
      const connection = this.server.getConnection(connectionId);
      if (connection) {
        (connection as any).subscribeChannel(channelId);

        // 发送历史消息
        if (channel.history.length > 0) {
          for (const message of channel.history) {
            await connection.send(message);
          }
        }
      }
    }

    console.log('Connection subscribed to channel', { connectionId, channelId });
  }

  /**
   * 处理取消订阅频道
   */
  async handleUnsubscribeChannel(connection: WSConnection, channelId: string): Promise<void> {
    try {
      await this.unsubscribeChannel(connection.id, channelId);
    } catch (error) {
      console.error('Failed to unsubscribe channel', { connectionId: connection.id, channelId, error });
    }
  }

  /**
   * 取消订阅频道
   */
  async unsubscribeChannel(connectionId: string, channelId: string): Promise<void> {
    const channel = this.channels.get(channelId);
    if (!channel) {
      return;
    }

    // 从订阅者移除
    channel.subscribers.delete(connectionId);

    // 更新连接的频道列表
    const channels = this.connectionChannels.get(connectionId);
    if (channels) {
      channels.delete(channelId);
      if (channels.size === 0) {
        this.connectionChannels.delete(connectionId);
      }
    }

    // 更新连接对象
    if (this.server) {
      const connection = this.server.getConnection(connectionId);
      if (connection) {
        (connection as any).unsubscribeChannel(channelId);
      }
    }

    console.log('Connection unsubscribed from channel', { connectionId, channelId });
  }

  /**
   * 获取频道订阅者
   */
  getChannelSubscribers(channelId: string): WSConnection[] {
    const channel = this.channels.get(channelId);
    if (!channel || !this.server) {
      return [];
    }

    const connections: WSConnection[] = [];
    for (const connectionId of channel.subscribers) {
      const connection = this.server.getConnection(connectionId);
      if (connection) {
        connections.push(connection);
      }
    }

    return connections;
  }

  /**
   * 发布消息到频道
   */
  async publishToChannel(channelId: string, message: WSMessage): Promise<void> {
    const channel = this.channels.get(channelId);
    if (!channel) {
      return;
    }

    // 添加到历史记录
    if (channel.persistent) {
      channel.history.push(message);
      // 限制历史记录大小
      if (channel.history.length > channel.maxHistorySize) {
        channel.history.shift();
      }
    }

    // 发送给所有订阅者
    const connections = this.getChannelSubscribers(channelId);
    const promises = connections.map(conn => conn.send(message));

    await Promise.allSettled(promises);
  }

  /**
   * 获取连接所在的所有房间
   */
  getConnectionRooms(connectionId: string): string[] {
    const rooms = this.connectionRooms.get(connectionId);
    return rooms ? Array.from(rooms) : [];
  }

  /**
   * 获取连接订阅的所有频道
   */
  getConnectionChannels(connectionId: string): string[] {
    const channels = this.connectionChannels.get(connectionId);
    return channels ? Array.from(channels) : [];
  }

  /**
   * 移除连接（断开时调用）
   */
  removeConnection(connectionId: string): void {
    // 从所有房间移除
    const rooms = this.connectionRooms.get(connectionId);
    if (rooms) {
      for (const roomId of rooms) {
        const room = this.rooms.get(roomId);
        if (room) {
          room.connections.delete(connectionId);
        }
      }
      this.connectionRooms.delete(connectionId);
    }

    // 从所有频道取消订阅
    const channels = this.connectionChannels.get(connectionId);
    if (channels) {
      for (const channelId of channels) {
        const channel = this.channels.get(channelId);
        if (channel) {
          channel.subscribers.delete(connectionId);
        }
      }
      this.connectionChannels.delete(connectionId);
    }
  }

  /**
   * 获取统计信息
   */
  getStatistics(): {
    roomCount: number;
    channelCount: number;
    totalRoomConnections: number;
    totalChannelSubscribers: number;
  } {
    let totalRoomConnections = 0;
    for (const room of this.rooms.values()) {
      totalRoomConnections += room.connections.size;
    }

    let totalChannelSubscribers = 0;
    for (const channel of this.channels.values()) {
      totalChannelSubscribers += channel.subscribers.size;
    }

    return {
      roomCount: this.rooms.size,
      channelCount: this.channels.size,
      totalRoomConnections,
      totalChannelSubscribers,
    };
  }

  /**
   * 清理资源
   */
  destroy(): void {
    // 清理所有房间
    for (const room of this.rooms.values()) {
      room.connections.clear();
    }
    this.rooms.clear();

    // 清理所有频道
    for (const channel of this.channels.values()) {
      channel.subscribers.clear();
      channel.history = [];
    }
    this.channels.clear();

    // 清理映射
    this.connectionRooms.clear();
    this.connectionChannels.clear();
  }
}

/**
 * 创建房间管理器
 */
export function createRoomManager(config: RoomManagerConfig): RoomManager {
  return new RoomManager(config);
}
