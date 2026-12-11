/**
 * Configuration-related type definitions for frontend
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
  dataDirs?: DataDirConfig[];
  defaultDataDir?: string;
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
  capabilityTags?: string[];
  capabilities?: {
    input: string[];
    output: string[];
  };
  description?: string;
}

export interface ExternalModelCandidate {
  source: 'codex' | 'claude-code' | 'opencode';
  sourceLabel: string;
  configPath: string;
  id: string;
  name: string;
  provider?: string;
  baseURL?: string;
  model: string;
  hasApiKey: boolean;
  apiKeyPreview?: string;
  capabilityTags: string[];
  capabilities: {
    input: string[];
    output: string[];
  };
  maxTokens?: number;
  maxConcurrentRequests?: number;
  warnings: string[];
  importable: boolean;
  existingServiceId?: string;
}

export interface ExternalModelImportResult {
  ok: boolean;
  imported: LlmServiceConfig[];
  skipped: Array<{ id: string; source: string; reason: string }>;
  errors: Array<{ id: string; source: string; message: string; details?: unknown }>;
  scanErrors?: string[];
}

export interface ExternalModelCopyConfigResult {
  ok: boolean;
  config: {
    version: string;
    services: LlmServiceConfig[];
  };
  errors: Array<{ id: string; source: string; message: string; details?: unknown }>;
  scanErrors?: string[];
}

/**
 * Configuration update input
 */
export interface UpdateConfigInput {
  logging?: LoggingConfig;
  llm?: Partial<LlmConfig>;
  maxSteps?: number;
  maxToolRounds?: number;
  maxContextMessages?: number;
  idleWarningMs?: number;
  defaultDataDir?: string;
}
