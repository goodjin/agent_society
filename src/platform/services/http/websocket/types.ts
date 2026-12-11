/**
 * WebSocket 模块类型定义
 * @module services/http/websocket/types
 */

/**
 * WebSocket 连接状态
 */
export type WSConnectionState =
  | 'connecting'    // 连接中
  | 'connected'     // 已连接
  | 'authenticating' // 认证中
  | 'authenticated'  // 已认证
  | 'disconnected';  // 已断开

/**
 * WebSocket 消息类型
 */
export type WSMessageType =
  | 'auth'          // 认证消息
  | 'heartbeat'     // 心跳消息
  | 'data'          // 数据消息
  | 'error'         // 错误消息
  | 'join'          // 加入房间
  | 'leave'         // 离开房间
  | 'broadcast'     // 广播消息
  | 'subscribe'     // 订阅频道
  | 'unsubscribe';  // 取消订阅

/**
 * WebSocket 消息接口
 */
export interface WSMessage {
  /** 消息类型 */
  type: WSMessageType;
  /** 消息 ID */
  id: string;
  /** 时间戳 */
  timestamp: number;
  /** 消息载荷 */
  payload: any;
  /** 目标房间（可选） */
  room?: string;
  /** 目标频道（可选） */
  channel?: string;
  /** 消息序号（用于顺序保证） */
  sequence?: number;
  /** 是否分片 */
  fragmented?: boolean;
  /** 分片索引 */
  fragmentIndex?: number;
  /** 分片总数 */
  fragmentTotal?: number;
  /** 原始消息 ID（用于重组） */
  originalMessageId?: string;
}

/**
 * WebSocket 连接接口
 */
export interface WSConnection {
  /** 连接 ID */
  id: string;
  /** 用户 ID */
  userId?: string;
  /** 连接状态 */
  state: WSConnectionState;
  /** 连接时间 */
  connectedAt: number;
  /** 最后活跃时间 */
  lastActivityAt: number;
  /** 认证信息 */
  auth?: {
    token: string;
    user: any;
    permissions: string[];
    roles: string[];
  };
  /** 所属房间 */
  rooms: Set<string>;
  /** 订阅的频道 */
  channels: Set<string>;
  /** 远程地址 */
  remoteAddress?: string;
  /** User Agent */
  userAgent?: string;
  /** 发送消息 */
  send(message: WSMessage): Promise<void>;
  /** 关闭连接 */
  close(code?: number, reason?: string): void;
  /** 是否已连接 */
  isConnected(): boolean;
  /** 是否已认证 */
  isAuthenticated(): boolean;
}

/**
 * 房间信息接口
 */
export interface WSRoom {
  /** 房间 ID */
  id: string;
  /** 房间名称 */
  name: string;
  /** 创建时间 */
  createdAt: number;
  /** 连接列表 */
  connections: Set<string>;
  /** 最大连接数 */
  maxConnections?: number;
  /** 是否为私有房间 */
  isPrivate?: boolean;
  /** 房间权限 */
  permissions?: {
    join?: string[];
    speak?: string[];
    moderate?: string[];
  };
  /** 房间元数据 */
  metadata?: Record<string, any>;
}

/**
 * 频道信息接口
 */
export interface WSChannel {
  /** 频道 ID */
  id: string;
  /** 频道名称 */
  name: string;
  /** 创建时间 */
  createdAt: number;
  /** 订阅者列表 */
  subscribers: Set<string>;
  /** 消息历史 */
  history: WSMessage[];
  /** 最大历史记录数 */
  maxHistorySize: number;
  /** 是否持久化 */
  persistent?: boolean;
  /** 频道元数据 */
  metadata?: Record<string, any>;
}

/**
 * WebSocket 服务器配置接口
 */
export interface WSServerConfig {
  /** 服务器端口 */
  port?: number;
  /** 服务器主机 */
  host?: string;
  /** 认证超时时间（毫秒） */
  authTimeout?: number;
  /** 心跳间隔（毫秒） */
  heartbeatInterval?: number;
  /** 心跳超时（毫秒） */
  heartbeatTimeout?: number;
  /** 消息压缩 */
  compression?: boolean;
  /** 消息分片大小（字节） */
  fragmentSize?: number;
  /** 最大连接数 */
  maxConnections?: number;
  /** 最大房间数 */
  maxRooms?: number;
  /** 最大频道数 */
  maxChannels?: number;
  /** 消息历史大小 */
  messageHistorySize?: number;
  /** 是否启用认证 */
  enableAuth?: boolean;
  /** 是否启用房间管理 */
  enableRooms?: boolean;
  /** 是否启用频道管理 */
  enableChannels?: boolean;
  /** 日志记录器 */
  logger?: any;
}

/**
 * WebSocket 认证配置接口
 */
export interface WSAuthConfig {
  /** 是否启用认证 */
  enabled: boolean;
  /** 认证超时（毫秒） */
  timeout: number;
  /** 认证失败最大重试次数 */
  maxRetries: number;
  /** Token 刷新阈值（毫秒） */
  refreshThreshold: number;
  /** 权限检查函数 */
  permissionChecker?: (user: any, permission: string) => boolean | Promise<boolean>;
}

/**
 * 心跳配置接口
 */
export interface WSHeartbeatConfig {
  /** 是否启用心跳 */
  enabled: boolean;
  /** 心跳间隔（毫秒） */
  interval: number;
  /** 心跳超时（毫秒） */
  timeout: number;
  /** 最大丢失心跳次数 */
  maxMissed: number;
}

/**
 * 消息协议配置接口
 */
export interface WSProtocolConfig {
  /** 是否启用压缩 */
  compression: boolean;
  /** 压缩阈值（字节） */
  compressionThreshold: number;
  /** 是否启用分片 */
  fragmentation: boolean;
  /** 分片大小（字节） */
  fragmentSize: number;
  /** 是否保证顺序 */
  ordered: boolean;
  /** 是否重传丢失消息 */
  retransmission: boolean;
  /** 重传超时（毫秒） */
  retransmissionTimeout: number;
  /** 最大重传次数 */
  maxRetransmissions: number;
}

/**
 * WebSocket 事件类型
 */
export type WSEventType =
  | 'connection'     // 新连接
  | 'disconnection'  // 断开连接
  | 'authenticated'  // 已认证
  | 'message'        // 收到消息
  | 'error'          // 错误
  | 'join'           // 加入房间
  | 'leave'          // 离开房间
  | 'subscribe'      // 订阅频道
  | 'unsubscribe';   // 取消订阅

/**
 * WebSocket 事件监听器
 */
export type WSEventListener = (data: any) => void | Promise<void>;

/**
 * WebSocket 事件处理器
 */
export interface WSEventHandlers {
  onConnection?: (connection: WSConnection) => void | Promise<void>;
  onDisconnection?: (connection: WSConnection, code: number, reason: string) => void | Promise<void>;
  onAuthenticated?: (connection: WSConnection, user: any) => void | Promise<void>;
  onMessage?: (connection: WSConnection, message: WSMessage) => void | Promise<void>;
  onError?: (connection: WSConnection, error: Error) => void | Promise<void>;
  onJoin?: (connection: WSConnection, room: string) => void | Promise<void>;
  onLeave?: (connection: WSConnection, room: string) => void | Promise<void>;
  onSubscribe?: (connection: WSConnection, channel: string) => void | Promise<void>;
  onUnsubscribe?: (connection: WSConnection, channel: string) => void | Promise<void>;
}

/**
 * 统计信息接口
 */
export interface WSStatistics {
  /** 总连接数 */
  totalConnections: number;
  /** 当前连接数 */
  activeConnections: number;
  /** 已认证连接数 */
  authenticatedConnections: number;
  /** 房间数 */
  roomCount: number;
  /** 频道数 */
  channelCount: number;
  /** 发送消息数 */
  messagesSent: number;
  /** 接收消息数 */
  messagesReceived: number;
  /** 错误数 */
  errorCount: number;
  /** 平均延迟（毫秒） */
  averageLatency: number;
}
