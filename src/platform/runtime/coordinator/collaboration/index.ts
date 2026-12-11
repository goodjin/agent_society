/**
 * 协作模式模块导出
 *
 * 本模块提供智能体协作的各种模式和管理功能。
 *
 * @module runtime/coordinator/collaboration
 */

export type {
  CollaborationModeType,
  CollaborationConfig,
  AssignmentResult,
  CollaborationTask,
  NodeInfo,
  NodeStatus,
  CollaborationMessageType,
  CollaborationMessage,
  CollaborationEvent,
  CollaborationEventListener,
  ICollaborationMode,
  CollaborationStatus
} from './types.js';

export { CollaborationModeRegistry } from './mode_registry.js';
export { CollaborationModeSelector, ModeSelectionStrategy } from './mode_selector.js';
export { CollaborationProtocol, MessagePriority, MessageStatus, ProtocolErrorType, ConflictResolutionStrategy } from './protocol.js';
export { ProtocolError } from './protocol.js';
export { MasterSlaveMode } from './master_slave.js';
export { PeerToPeerMode } from './peer_to_peer.js';
export { HierarchicalMode } from './hierarchical.js';
export { CollaborationManager } from './manager.js';

export type { MasterSlaveConfig } from './master_slave.js';
export type { PeerToPeerConfig } from './peer_to_peer.js';
export type { HierarchicalConfig } from './hierarchical.js';
export type { CollaborationManagerConfig } from './manager.js';
export type { MessageRoute, ValidationRule } from './protocol.js';
