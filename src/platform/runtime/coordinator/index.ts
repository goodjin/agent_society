/**
 * 智能体协调器模块
 *
 * 本模块提供负载均衡、任务调度、扩缩容和故障转移功能。
 *
 * @module runtime/coordinator
 */

export { LoadBalancer } from './load_balancer.js';
export type {
  LoadBalancingStrategy,
  LoadBalancingStrategyType,
  SelectionContext,
  AgentLoadInfo,
  LoadBalancerConfig
} from './load_balancer.js';

export { LoadMonitor } from './load_monitor.js';

export { TaskScheduler, TaskPriority, TaskStatus } from './task_scheduler.js';
export type { Task, TaskSchedulerConfig, TaskEventListener } from './task_scheduler.js';

export { ScalingManager, ScalingAction } from './scaling_manager.js';
export type { ScalingPolicyType, ScalingManagerConfig, ScalingEvent } from './scaling_manager.js';

export { FailoverManager, AgentHealthStatus, IsolationLevel } from './failover_manager.js';
export type { FailoverManagerConfig, AgentHealthInfo, FailoverEvent } from './failover_manager.js';

export { HealthChecker, HealthStatus } from './health_checker.js';
export type { HealthCheckResult, HealthMetrics, HealthCheckerConfig } from './health_checker.js';

export {
  CircuitBreaker,
  CircuitBreakerManager,
  CircuitBreakerState,
  CircuitBreakerOpenError
} from './circuit_breaker.js';
export type {
  CircuitBreakerConfig,
  CircuitBreakerEvent,
  ExecutionResult
} from './circuit_breaker.js';

export { RoundRobinStrategy } from './strategy/round_robin_strategy.js';
export { LeastConnectionsStrategy } from './strategy/least_connections_strategy.js';
export { WeightedRoundRobinStrategy } from './strategy/weighted_round_robin_strategy.js';
export { ConsistentHashStrategy } from './strategy/consistent_hash_strategy.js';

// Collaboration modes
export { CollaborationManager } from './collaboration/manager.js';
export { CollaborationModeRegistry } from './collaboration/mode_registry.js';
export { CollaborationModeSelector } from './collaboration/mode_selector.js';
export { CollaborationProtocol } from './collaboration/protocol.js';
export { MasterSlaveMode } from './collaboration/master_slave.js';
export { PeerToPeerMode } from './collaboration/peer_to_peer.js';
export { HierarchicalMode } from './collaboration/hierarchical.js';

export type {
  // Types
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
} from './collaboration/types.js';

export type {
  // Master-slave config
  MasterSlaveConfig
} from './collaboration/master_slave.js';

export type {
  // Peer-to-peer config
  PeerToPeerConfig
} from './collaboration/peer_to_peer.js';

export type {
  // Hierarchical config
  HierarchicalConfig
} from './collaboration/hierarchical.js';

export type {
  // Protocol
  MessagePriority,
  MessageStatus,
  ProtocolErrorType,
  MessageRoute,
  ValidationRule,
  ConflictResolutionStrategy
} from './collaboration/protocol.js';

export type {
  // Manager
  CollaborationManagerConfig
} from './collaboration/manager.js';

export { ProtocolError } from './collaboration/protocol.js';
