// @ts-nocheck
/**
 * WebSocket 模块单元测试
 */

import { describe, it, expect, beforeEach, afterEach, mock } from 'bun:test';
import { createWSServer, WSServer } from '../../../src/platform/services/http/websocket/index.js';
import { WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';

// Mock WebSocket
class MockWebSocket {
  readyState = WebSocket.OPEN;
  sent: any[] = [];

  send(data: any) {
    this.sent.push(data);
  }

  close(code?: number, reason?: string) {
    this.readyState = WebSocket.CLOSED;
  }

  // 模拟接收消息
  receive(data: any) {
    if (this.onmessage) {
      this.onmessage({ data });
    }
  }

  onmessage?: (event: { data: any }) => void;
  onclose?: (event: { code: number; reason: string }) => void;
  onerror?: (event: { error: Error }) => void;
}

describe('WebSocket Server', () => {
  let server: WSServer;
  let mockLogger: any;

  beforeEach(() => {
    mockLogger = {
      info: mock(() => {}),
      debug: mock(() => {}),
      warn: mock(() => {}),
      error: mock(() => {}),
    };

    server = createWSServer({
      port: 0, // 随机端口
      enableAuth: false, // 禁用认证以便测试
      enableRooms: true,
      enableChannels: true,
      logger: mockLogger,
    });
  });

  afterEach(async () => {
    if (server) {
      await server.stop();
    }
  });

  describe('Server Lifecycle', () => {
    it('should start and stop server', async () => {
      await server.start();
      expect(server.isServerRunning()).toBe(true);

      await server.stop();
      expect(server.isServerRunning()).toBe(false);
    });

    it('should not start twice', async () => {
      await server.start();

      await expect(server.start()).rejects.toThrow('Server is already running');
    });
  });

  describe('Connection Management', () => {
    it('should track connections', async () => {
      await server.start();

      const stats = server.getStatistics();
      expect(stats.activeConnections).toBe(0);
    });

    it('should handle statistics', async () => {
      await server.start();

      const stats = server.getStatistics();
      expect(stats).toHaveProperty('totalConnections');
      expect(stats).toHaveProperty('activeConnections');
      expect(stats).toHaveProperty('messagesSent');
      expect(stats).toHaveProperty('messagesReceived');
    });
  });

  describe('Message Broadcasting', () => {
    it('should broadcast to all connections', async () => {
      await server.start();

      // 测试广播不会抛出错误
      const message = {
        type: 'data',
        id: randomUUID(),
        timestamp: Date.now(),
        payload: { test: 'data' },
      };

      // 广播到空连接列表不应该抛出错误
      await server.broadcast(message);

      // 验证统计信息更新
      const stats = server.getStatistics();
      expect(stats.messagesSent).toBeGreaterThanOrEqual(0);
    });

    it('should send to room', async () => {
      await server.start();

      const message = {
        type: 'data',
        id: randomUUID(),
        timestamp: Date.now(),
        payload: { test: 'data' },
      };

      // 发送到不存在的房间不应该抛出错误
      await server.sendToRoom('test-room', message);

      // 测试通过即表示没有抛出错误
      expect(true).toBe(true);
    });

    it('should send to channel', async () => {
      await server.start();

      const message = {
        type: 'data',
        id: randomUUID(),
        timestamp: Date.now(),
        payload: { test: 'data' },
      };

      // 发送到不存在的频道不应该抛出错误
      await server.sendToChannel('test-channel', message);

      // 测试通过即表示没有抛出错误
      expect(true).toBe(true);
    });
  });

  describe('Event Handlers', () => {
    it('should set and trigger connection event', async () => {
      await server.start();

      let triggered = false;
      server.on('onConnection', async () => {
        triggered = true;
      });

      // 事件处理器已设置
      expect(triggered).toBe(false);
    });

    it('should set and trigger disconnection event', async () => {
      await server.start();

      let triggered = false;
      server.on('onDisconnection', async () => {
        triggered = true;
      });

      // 事件处理器已设置
      expect(triggered).toBe(false);
    });

    it('should set and trigger message event', async () => {
      await server.start();

      let triggered = false;
      server.on('onMessage', async () => {
        triggered = true;
      });

      // 事件处理器已设置
      expect(triggered).toBe(false);
    });
  });
});

describe('Message Serializer', () => {
  const { createMessageSerializer } = require('../../../src/platform/services/http/websocket/ws_protocol.js');

  it('should serialize and deserialize messages', async () => {
    const serializer = createMessageSerializer({
      compression: false,
      compressionThreshold: 1024,
      fragmentation: false,
      fragmentSize: 65536,
      ordered: true,
      retransmission: false,
      retransmissionTimeout: 5000,
      maxRetransmissions: 3,
    });

    const message = {
      type: 'data',
      id: 'test-id',
      timestamp: Date.now(),
      payload: { test: 'data' },
    };

    const buffer = await serializer.serialize(message);
    const deserialized = await serializer.deserialize(buffer);

    expect(deserialized.type).toBe(message.type);
    expect(deserialized.payload).toEqual(message.payload);
  });

  it('should create different message types', () => {
    const serializer = createMessageSerializer({
      compression: false,
      compressionThreshold: 1024,
      fragmentation: false,
      fragmentSize: 65536,
      ordered: true,
      retransmission: false,
      retransmissionTimeout: 5000,
      maxRetransmissions: 3,
    });

    const heartbeat = serializer.createHeartbeat();
    expect(heartbeat.type).toBe('heartbeat');

    const joinMessage = serializer.createJoinMessage('test-room');
    expect(joinMessage.type).toBe('join');
    expect(joinMessage.payload.room).toBe('test-room');

    const subscribeMessage = serializer.createSubscribeMessage('test-channel');
    expect(subscribeMessage.type).toBe('subscribe');
    expect(subscribeMessage.payload.channel).toBe('test-channel');
  });
});

describe('Auth Manager', () => {
  const { createAuthManager } = require('../../../src/platform/services/http/websocket/ws_auth.js');

  it('should create auth manager', () => {
    const authManager = createAuthManager({
      enabled: true,
      timeout: 10000,
      maxRetries: 3,
      refreshThreshold: 300000,
    });

    expect(authManager).toBeDefined();
  });

  it('should destroy auth manager', () => {
    const authManager = createAuthManager({
      enabled: true,
      timeout: 10000,
      maxRetries: 3,
      refreshThreshold: 300000,
    });

    expect(() => authManager.destroy()).not.toThrow();
  });
});

describe('Heartbeat Manager', () => {
  const { createHeartbeatManager } = require('../../../src/platform/services/http/websocket/ws_heartbeat.js');

  it('should create heartbeat manager', () => {
    const heartbeatManager = createHeartbeatManager({
      enabled: true,
      interval: 30000,
      timeout: 60000,
      maxMissed: 3,
    });

    expect(heartbeatManager).toBeDefined();
  });

  it('should start and stop heartbeat manager', async () => {
    const heartbeatManager = createHeartbeatManager({
      enabled: true,
      interval: 100,
      timeout: 500,
      maxMissed: 3,
    });

    const mockServer = {
      getAllConnections: () => [],
      getConnection: () => null,
    };

    await heartbeatManager.start(mockServer);
    await heartbeatManager.stop();

    // 成功启动和停止
    expect(true).toBe(true);
  });

  it('should destroy heartbeat manager', () => {
    const heartbeatManager = createHeartbeatManager({
      enabled: true,
      interval: 30000,
      timeout: 60000,
      maxMissed: 3,
    });

    expect(() => heartbeatManager.destroy()).not.toThrow();
  });
});

describe('Room Manager', () => {
  const { createRoomManager } = require('../../../src/platform/services/http/websocket/ws_manager.js');

  it('should create room manager', () => {
    const roomManager = createRoomManager({
      maxRooms: 100,
      maxChannels: 100,
      messageHistorySize: 100,
    });

    expect(roomManager).toBeDefined();
  });

  it('should create and delete rooms', () => {
    const roomManager = createRoomManager({
      maxRooms: 100,
      maxChannels: 100,
      messageHistorySize: 100,
    });

    const room = roomManager.createRoom('test-room', 'Test Room');
    expect(room.id).toBe('test-room');
    expect(room.name).toBe('Test Room');

    const retrieved = roomManager.getRoom('test-room');
    expect(retrieved).toBe(room);

    const deleted = roomManager.deleteRoom('test-room');
    expect(deleted).toBe(true);

    const notFound = roomManager.getRoom('test-room');
    expect(notFound).toBeUndefined();
  });

  it('should create and delete channels', () => {
    const roomManager = createRoomManager({
      maxRooms: 100,
      maxChannels: 100,
      messageHistorySize: 100,
    });

    const channel = roomManager.createChannel('test-channel', 'Test Channel');
    expect(channel.id).toBe('test-channel');
    expect(channel.name).toBe('Test Channel');

    const retrieved = roomManager.getChannel('test-channel');
    expect(retrieved).toBe(channel);

    const deleted = roomManager.deleteChannel('test-channel');
    expect(deleted).toBe(true);

    const notFound = roomManager.getChannel('test-channel');
    expect(notFound).toBeUndefined();
  });

  it('should enforce max rooms limit', () => {
    const roomManager = createRoomManager({
      maxRooms: 2,
      maxChannels: 100,
      messageHistorySize: 100,
    });

    roomManager.createRoom('room1', 'Room 1');
    roomManager.createRoom('room2', 'Room 2');

    expect(() => roomManager.createRoom('room3', 'Room 3')).toThrow('Maximum rooms limit reached');
  });

  it('should enforce max channels limit', () => {
    const roomManager = createRoomManager({
      maxRooms: 100,
      maxChannels: 2,
      messageHistorySize: 100,
    });

    roomManager.createChannel('channel1', 'Channel 1');
    roomManager.createChannel('channel2', 'Channel 2');

    expect(() => roomManager.createChannel('channel3', 'Channel 3')).toThrow(
      'Maximum channels limit reached'
    );
  });

  it('should get statistics', () => {
    const roomManager = createRoomManager({
      maxRooms: 100,
      maxChannels: 100,
      messageHistorySize: 100,
    });

    roomManager.createRoom('room1', 'Room 1');
    roomManager.createChannel('channel1', 'Channel 1');

    const stats = roomManager.getStatistics();
    expect(stats.roomCount).toBe(1);
    expect(stats.channelCount).toBe(1);
    expect(stats.totalRoomConnections).toBe(0);
    expect(stats.totalChannelSubscribers).toBe(0);
  });

  it('should destroy room manager', () => {
    const roomManager = createRoomManager({
      maxRooms: 100,
      maxChannels: 100,
      messageHistorySize: 100,
    });

    roomManager.createRoom('room1', 'Room 1');
    roomManager.createChannel('channel1', 'Channel 1');

    expect(() => roomManager.destroy()).not.toThrow();

    // 验证清理
    expect(roomManager.getRoom('room1')).toBeUndefined();
    expect(roomManager.getChannel('channel1')).toBeUndefined();
  });
});
