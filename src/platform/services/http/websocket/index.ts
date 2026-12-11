/**
 * WebSocket 模块入口
 * @module services/http/websocket
 */

// 类型定义
export * from './types.js';

// WebSocket 服务器
export * from './ws_server.js';

// 消息协议
export * from './ws_protocol.js';

// 认证授权
export * from './ws_auth.js';

// 心跳保活
export * from './ws_heartbeat.js';

// 房间和频道管理
export * from './ws_manager.js';

// 便捷创建函数
export {
  createWSServer,
  WSServer,
} from './ws_server.js';

export {
  createMessageSerializer,
  MessageSerializer,
} from './ws_protocol.js';

export {
  createAuthManager,
  AuthManager,
} from './ws_auth.js';

export {
  createHeartbeatManager,
  HeartbeatManager,
} from './ws_heartbeat.js';

export {
  createRoomManager,
  RoomManager,
} from './ws_manager.js';
