/**
 * Plugin Communication Types
 * Defines all types for inter-plugin communication
 */

/**
 * Plugin event type
 */
export interface PluginEvent {
  /** Event type identifier */
  type: string;
  /** Source plugin ID */
  source: string;
  /** Event data payload */
  data: unknown;
  /** Event timestamp */
  timestamp: number;
  /** Event ID for tracking */
  id: string;
  /** Optional target plugin (null for broadcast) */
  target?: string | null;
}

/**
 * Event handler function type
 */
export type EventHandler = (event: PluginEvent) => void | Promise<void>;

/**
 * Event filter function type
 */
export type EventFilter = (event: PluginEvent) => boolean;

/**
 * Plugin message channel type
 */
export enum ChannelType {
  /** Broadcast to all subscribers */
  BROADCAST = 'broadcast',
  /** Point-to-point messaging */
  DIRECT = 'direct',
  /** Request-response pattern */
  REQUEST = 'request',
  /** Stream of events */
  STREAM = 'stream'
}

/**
 * Message channel configuration
 */
export interface ChannelConfig {
  /** Channel type */
  type: ChannelType;
  /** Channel name/identifier */
  name: string;
  /** Buffer size for stream channels */
  bufferSize?: number;
  /** Timeout for request channels */
  timeout?: number;
}

/**
 * Service definition
 */
export interface ServiceDefinition {
  /** Service name */
  name: string;
  /** Service version */
  version: string;
  /** Service description */
  description?: string;
  /** Service methods */
  methods: Record<string, ServiceMethod>;
  /** Plugin providing the service */
  pluginId: string;
}

/**
 * Service method definition
 */
export interface ServiceMethod {
  /** Method description */
  description?: string;
  /** Parameter schema */
  parameters?: unknown;
  /** Return type schema */
  returns?: unknown;
}

/**
 * Service registration options
 */
export interface ServiceRegistrationOptions {
  /** Service priority for discovery */
  priority?: number;
  /** Whether service is singleton */
  singleton?: boolean;
  /** Health check interval */
  healthCheckInterval?: number;
}

/**
 * Service call options
 */
export interface ServiceCallOptions {
  /** Call timeout */
  timeout?: number;
  /** Retry attempts */
  retry?: number;
  /** Call context */
  context?: Record<string, unknown>;
}

/**
 * Service call result
 */
export interface ServiceCallResult<T = unknown> {
  /** Success status */
  success: boolean;
  /** Result data */
  data?: T;
  /** Error message */
  error?: string;
  /** Error code */
  code?: string;
}

/**
 * Data store entry
 */
export interface DataStoreEntry {
  /** Data key */
  key: string;
  /** Data value */
  value: unknown;
  /** Owner plugin ID */
  owner: string;
  /** Read/write permissions */
  permissions: DataPermissions;
  /** Last modified timestamp */
  modifiedAt: number;
  /** Data version for conflict resolution */
  version: number;
}

/**
 * Data permissions
 */
export interface DataPermissions {
  /** Plugins that can read (empty = all) */
  read: string[];
  /** Plugins that can write (empty = owner only) */
  write: string[];
}

/**
 * Data change event
 */
export interface DataChangeEvent {
  /** Change type */
  type: 'create' | 'update' | 'delete';
  /** Data key */
  key: string;
  /** Old value */
  oldValue?: unknown;
  /** New value */
  newValue?: unknown;
  /** Plugin that made the change */
  source: string;
  /** Timestamp */
  timestamp: number;
}

/**
 * Protocol version
 */
export interface ProtocolVersion {
  /** Major version */
  major: number;
  /** Minor version */
  minor: number;
  /** Patch version */
  patch: number;
}

/**
 * Serialized message
 */
export interface SerializedMessage {
  /** Protocol version */
  protocol: ProtocolVersion;
  /** Message type */
  type: string;
  /** Serialized payload */
  payload: string;
  /** Compression type */
  compression?: 'none' | 'gzip' | 'brotli';
  /** Encoding type */
  encoding?: 'json' | 'msgpack' | 'cbor';
}

/**
 * Security policy
 */
export interface SecurityPolicy {
  /** Maximum message size */
  maxMessageSize: number;
  /** Maximum event rate per plugin */
  maxEventRate: number;
  /** Allowed event types */
  allowedEventTypes: string[];
  /** Blocked plugins */
  blockedPlugins: string[];
}

/**
 * Resource limits
 */
export interface ResourceLimits {
  /** Maximum memory usage */
  maxMemory: number;
  /** Maximum CPU time percentage */
  maxCpuPercent: number;
  /** Maximum concurrent operations */
  maxConcurrentOps: number;
}

/**
 * Security audit entry
 */
export interface AuditEntry {
  /** Timestamp */
  timestamp: number;
  /** Plugin ID */
  pluginId: string;
  /** Action type */
  action: string;
  /** Action target */
  target: string;
  /** Result */
  result: 'success' | 'failure' | 'blocked';
  /** Details */
  details?: Record<string, unknown>;
}
