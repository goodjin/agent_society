// @ts-nocheck
/**
 * Configuration-related type definitions
 */

/**
 * Logging configuration
 */
export interface LoggingConfig {
  level?: 'debug' | 'info' | 'warn' | 'error';
  module?: string;
  enableConsole?: boolean;
  enableFile?: boolean;
  maxFiles?: number;
}

/**
 * LLM configuration
 */
export interface LlmConfig {
  baseURL: string;
  model: string;
  apiKey: string;
  groupId?: string;
  serviceId?: string;
  name?: string;
  maxTokens?: number;
  maxConcurrentRequests?: number;
  maxGenerationsPerHour?: number;
  capabilities?: string[];
  timeout?: number;
  retryConfig?: {
    maxRetries: number;
    initialDelayMs: number;
    maxDelayMs: number;
  };
}

/**
 * Context limit configuration
 */
export interface ContextLimitConfig {
  maxTokens: number;
  warningThreshold: number;
  criticalThreshold: number;
  hardLimitThreshold: number;
}

/**
 * Data directory configuration
 */
export interface DataDirConfig {
  id: string;
  name: string;
  description: string;
  path: string;
  absolutePath: string;
}

/**
 * Scheduling configuration
 */
export interface SchedulingConfig {
  enabled: boolean;
  dataDir?: string;
}

/**
 * Agent archive configuration
 */
export interface AgentArchiveConfig {
  enabled?: boolean;
  archiveDir?: string;
  maxAge?: number;
  compressionLevel?: number;
}

/**
 * Agent cleanup configuration
 */
export interface AgentCleanupConfig {
  enabled?: boolean;
  cleanupDelay?: number;
  archiveOnComplete?: boolean;
}

/**
 * Application configuration
 */
export interface AppConfig {
  name?: string;
  version?: string;
  dataDir?: string;
  runtimeDir: string;
  artifactsDir: string;
  promptsDir: string;
  logging?: LoggingConfig;
  llm?: LlmConfig;
  maxSteps?: number;
  maxToolRounds?: number;
  maxContextMessages?: number;
  idleWarningMs?: number;
  contextLimit?: ContextLimitConfig;
  dataDirs?: DataDirConfig[];
  defaultDataDir?: string;
  scheduling?: SchedulingConfig;
  modules?: string[] | Record<string, unknown>;
  agentArchive?: AgentArchiveConfig;
  agentCleanup?: AgentCleanupConfig;
}

/**
 * LLM service configuration
 */
export interface LlmServiceConfig {
  id: string;
  name: string;
  baseURL: string;
  model: string;
  apiKey: string;
  groupId?: string;
  weight: number;
  maxTokens?: number;
  maxConcurrentRequests?: number;
  maxGenerationsPerHour?: number;
  capabilities?: string[];
}

/**
 * Serialization optimization configuration
 */
export interface OptimizationConfig {
  enabled?: boolean;
  maxDepth?: number;
  maxArrayLength?: number;
  maxStringLength?: number;
}

/**
 * Runtime options
 */
export interface RuntimeOptions {
  config?: AppConfig;
  configService?: unknown;
  configPath?: string;
  maxSteps?: number;
  maxToolRounds?: number;
  maxContextMessages?: number;
  idleWarningMs?: number;
  dataDir?: string;
  contextLimit?: number | null;
  optimization?: OptimizationConfig;
}

/**
 * Config service interface
 */
export interface ConfigService {
  configDir: string;
  loadApp(options?: { dataDir?: string }): Promise<AppConfig>;
  loadConfig<T>(filename: string): Promise<T>;
}
