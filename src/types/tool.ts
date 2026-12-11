// @ts-nocheck
/**
 * Tool-related type definitions
 */

import type { ToolDefinition } from './agent.js';

/**
 * Tool execution context
 */
export interface ToolExecutionContext {
  agentId: string;
  runtime: unknown;
  messageId?: string | null;
  taskId?: string | null;
}

/**
 * Tool execution result
 */
export interface ToolExecutionResult {
  value?: unknown;
  error?: string;
  [key: string]: unknown;
}

/**
 * Tool handler function
 */
export type ToolHandler = (
  ctx: ToolExecutionContext,
  args: Record<string, unknown>
) => Promise<ToolExecutionResult>;

/**
 * Tool definition with handler
 */
export interface ToolWithHandler extends Omit<ToolDefinition, 'description'> {
  handler: ToolHandler;
  permission?: 'public' | 'private' | 'restricted';
  groups?: string[];
  dangerous?: boolean;
  description?: string;  // Make optional
}

/**
 * Tool group definition
 */
export interface ToolGroup {
  id: string;
  name: string;
  description: string;
  tools: string[];
  dangerous?: boolean;
}

/**
 * Tool permission check result
 */
export interface ToolPermissionResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Tool executor options
 */
export interface ToolExecutorOptions {
  logger?: import('./global.js').Logger;
  runtime: unknown;
}

/**
 * Tool group manager options
 */
export interface ToolGroupManagerOptions {
  logger?: import('./global.js').Logger;
  registerBuiltins?: boolean;
}

/**
 * Tool execution statistics
 */
export interface ToolExecutionStats {
  totalCount: number;
  successCount: number;
  failureCount: number;
  byTool: Record<string, number>;
}

/**
 * Built-in tool IDs
 */
export enum BuiltinToolId {
  // Communication tools
  SEND_MESSAGE = 'send_message',
  SPAWN_AGENT = 'spawn_agent',
  SPAWN_AGENT_WITH_TASK = 'spawn_agent_with_task',
  TERMINATE_AGENT = 'terminate_agent',

  // Task management
  CREATE_TASK = 'create_task',
  UPDATE_TASK_BRIEF = 'update_task_brief',
  COMPLETE_TASK = 'complete_task',
  FAIL_TASK = 'fail_task',

  // Context management
  COMPRESS_CONTEXT = 'compress_context',

  // Workspace and file operations
  READ_FILE = 'read_file',
  WRITE_FILE = 'write_file',
  LIST_FILES = 'list_files',
  SEARCH_FILES = 'search_files',

  // Execution tools
  RUN_JAVASCRIPT = 'run_javascript',
  EXECUTE_COMMAND = 'execute_command',

  // Data directory management
  GET_DATA_DIR = 'get_data_dir',
  LIST_DATA_DIRS = 'list_data_dirs',

  // LLM operations
  CALL_LLM = 'call_llm'
}

/**
 * Built-in tool group IDs
 */
export enum BuiltinToolGroupId {
  COMMUNICATION = 'communication',
  TASK_MANAGEMENT = 'task_management',
  CONTEXT_MANAGEMENT = 'context_management',
  FILE_OPERATIONS = 'file_operations',
  EXECUTION = 'execution',
  DATA_MANAGEMENT = 'data_management',
  LLM_OPERATIONS = 'llm_operations',
  WORKSPACE_MANAGEMENT = 'workspace_management',
  BROWSER_AUTOMATION = 'browser_automation'
}

/**
 * JavaScript execution options
 */
export interface JavaScriptExecutionOptions {
  code: string;
  timeout?: number;
  messageId?: string | null;
  agentId?: string | null;
}

/**
 * JavaScript execution result
 */
export interface JavaScriptExecutionResult {
  ok: boolean;
  value?: unknown;
  error?: string;
  executionTime?: number;
  blockedTokens?: string[];
  canvasExports?: Array<{
    format: string;
    data: string;
    filename: string;
  }>;
}

/**
 * Command execution options
 */
export interface CommandExecutionOptions {
  command: string;
  args?: string[];
  cwd?: string;
  timeout?: number;
  env?: Record<string, string>;
}

/**
 * Command execution result
 */
export interface CommandExecutionResult {
  ok: boolean;
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  error?: string;
  executionTime?: number;
}

/**
 * Tool description loader
 */
export interface ToolDescriptionLoader {
  loadDescriptions(): Promise<Record<string, string>>;
  startAutoReload(): void;
  stopAutoReload(): void;
}

/**
 * Tool registry
 */
export interface ToolRegistry {
  register(tool: ToolWithHandler): void;
  unregister(name: string): void;
  get(name: string): ToolWithHandler | undefined;
  getAll(): ToolWithHandler[];
  getByGroup(groupId: string): ToolWithHandler[];
  has(name: string): boolean;
}
