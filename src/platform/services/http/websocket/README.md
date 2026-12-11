# WebSocket 模块

为 AI Society 项目提供完整的 WebSocket 实时通信支持。

## 功能特性

- WebSocket 服务器 (T-024-01)
- 认证授权 (T-024-02)
- 消息协议和序列化 (T-024-03)
- 心跳保活机制 (T-024-04)
- 房间和频道管理 (T-024-05)

## 快速开始

### 基本使用

```typescript
import { createWSServer } from './src/platform/services/http/websocket/index.js';

// 创建服务器
const server = createWSServer({
  port: 3001,
  host: '0.0.0.0',
  enableAuth: true,
  enableRooms: true,
  enableChannels: true,
});

// 设置事件处理器
server.on('onConnection', async (connection) => {
  console.log('New connection:', connection.id);
});

server.on('onAuthenticated', async (connection, user) => {
  console.log('User authenticated:', user.id);
});

server.on('onMessage', async (connection, message) => {
  console.log('Received message:', message);
});

// 启动服务器
await server.start();
```

### 使用 JWT 认证

```typescript
import { createJWTAuth } from './src/platform/services/security/auth/index.js';
import { createWSServer } from './src/platform/services/http/websocket/index.js';

// 创建 JWT 认证器
const jwtAuth = createJWTAuth({
  secret: 'your-secret-key',
  algorithm: 'HS256',
  accessTokenExpiration: 3600,
  refreshTokenExpiration: 86400,
  issuer: 'agent-society',
  audience: 'agent-society',
});

// 创建服务器并传入认证配置
const server = createWSServer({
  enableAuth: true,
  authTimeout: 10000,
});

// 配置认证管理器
server.setAuthManager(jwtAuth);
```

### 房间和频道

```typescript
// 加入房间
await server.sendTo(connectionId, {
  type: 'join',
  id: 'msg-1',
  timestamp: Date.now(),
  payload: { room: 'chat-room' },
});

// 发送消息到房间
await server.sendToRoom('chat-room', {
  type: 'data',
  id: 'msg-2',
  timestamp: Date.now(),
  payload: { text: 'Hello!' },
});

// 订阅频道
await server.sendTo(connectionId, {
  type: 'subscribe',
  id: 'msg-3',
  timestamp: Date.now(),
  payload: { channel: 'notifications' },
});

// 发布消息到频道
await server.sendToChannel('notifications', {
  type: 'data',
  id: 'msg-4',
  timestamp: Date.now(),
  payload: { notification: 'New message' },
});
```

## 客户端连接

### JavaScript 客户端

```javascript
// 连接到 WebSocket 服务器
const ws = new WebSocket('ws://localhost:3001');

// 认证
ws.addEventListener('open', () => {
  ws.send(JSON.stringify({
    type: 'auth',
    id: 'auth-1',
    timestamp: Date.now(),
    payload: {
      token: 'your-jwt-token',
    },
  }));
});

// 处理消息
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  console.log('Received:', message);

  // 处理心跳
  if (message.type === 'heartbeat') {
    ws.send(JSON.stringify({
      type: 'heartbeat',
      id: 'heartbeat-1',
      timestamp: Date.now(),
      payload: {},
    }));
  }
});

// 处理错误
ws.addEventListener('error', (error) => {
  console.error('WebSocket error:', error);
});

// 处理关闭
ws.addEventListener('close', (event) => {
  console.log('WebSocket closed:', event.code, event.reason);
});
```

## 消息协议

### 消息类型

- `auth` - 认证消息
- `heartbeat` - 心跳消息
- `data` - 数据消息
- `error` - 错误消息
- `join` - 加入房间
- `leave` - 离开房间
- `broadcast` - 广播消息
- `subscribe` - 订阅频道
- `unsubscribe` - 取消订阅

### 消息格式

```typescript
interface WSMessage {
  type: WSMessageType;
  id: string;
  timestamp: number;
  payload: any;
  room?: string;
  channel?: string;
  sequence?: number;
}
```

## API 文档

### WSServer

#### 方法

- `start()` - 启动服务器
- `stop()` - 停止服务器
- `broadcast(message)` - 广播消息到所有连接
- `sendToRoom(room, message)` - 发送消息到房间
- `sendToChannel(channel, message)` - 发送消息到频道
- `sendTo(connectionId, message)` - 发送消息到指定连接
- `getConnection(id)` - 获取连接
- `getAllConnections()` - 获取所有连接
- `getStatistics()` - 获取统计信息

#### 事件

- `onConnection` - 新连接建立
- `onDisconnection` - 连接断开
- `onAuthenticated` - 用户认证成功
- `onMessage` - 收到消息
- `onError` - 发生错误
- `onJoin` - 加入房间
- `onLeave` - 离开房间
- `onSubscribe` - 订阅频道
- `onUnsubscribe` - 取消订阅

## 配置选项

```typescript
interface WSServerConfig {
  port?: number;                  // 服务器端口 (默认: 3001)
  host?: string;                  // 服务器主机 (默认: '0.0.0.0')
  authTimeout?: number;           // 认证超时 (毫秒, 默认: 10000)
  heartbeatInterval?: number;     // 心跳间隔 (毫秒, 默认: 30000)
  heartbeatTimeout?: number;      // 心跳超时 (毫秒, 默认: 60000)
  compression?: boolean;          // 启用压缩 (默认: true)
  fragmentSize?: number;          // 分片大小 (字节, 默认: 65536)
  maxConnections?: number;        // 最大连接数 (默认: 1000)
  maxRooms?: number;              // 最大房间数 (默认: 100)
  maxChannels?: number;           // 最大频道数 (默认: 100)
  messageHistorySize?: number;    // 消息历史大小 (默认: 100)
  enableAuth?: boolean;           // 启用认证 (默认: true)
  enableRooms?: boolean;          // 启用房间管理 (默认: true)
  enableChannels?: boolean;       // 启用频道管理 (默认: true)
}
```

## 测试

运行单元测试：

```bash
bun test test/unit/http/websocket.test.ts
```

## 文件结构

```
src/platform/services/http/websocket/
├── index.ts           # 模块入口
├── types.ts           # 类型定义
├── ws_server.ts       # WebSocket 服务器
├── ws_protocol.ts     # 消息协议
├── ws_auth.ts         # 认证授权
├── ws_heartbeat.ts    # 心跳保活
├── ws_manager.ts      # 房间和频道管理
└── README.md          # 本文档
```

## 注意事项

1. **连接泄漏**: 确保正确清理断开的连接
2. **消息顺序**: 启用顺序保证来处理消息乱序
3. **内存管理**: 定期清理空闲房间和频道
4. **安全性**: 始终在生产环境中启用认证
5. **性能**: 根据需求调整心跳间隔和超时设置

## 许可证

MIT
