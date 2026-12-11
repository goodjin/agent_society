import { createNoopModuleLogger } from '../../../utils/logger/logger.js';

export const SOCIETY_CONTROL_TOOLS = Object.freeze([
  'find_role_by_name',
  'create_role',
  'update_role',
  'spawn_agent_with_task',
  'terminate_agent',
  'send_message',
  'query_agent_status',
  'inspect_agent',
  'request_cross_task_permission',
  'approve_cross_task_permission',
  'revoke_cross_task_permission',
  'list_cross_task_permissions',
]);

type RuntimeLike = {
  getToolDefinitionsForAgent: (_agentId: string) => unknown[];
  isToolAvailableForAgent: (_agentId: string, _toolName: string) => Promise<boolean>;
  executeToolCall: (
    _ctx: any,
    _toolName: string,
    _args: Record<string, unknown>
  ) => Promise<unknown>;
  _agents?: Map<string, any>;
  _getAgentTaskId?: (_agentId: string) => string | null;
  _contextBuilder?: { buildAgentContext: (_message: unknown) => any };
};

type BoundContext = { ctx?: any; taskId?: string | null };

const IDENTITY_OVERRIDE_FIELDS = new Set([
  'from',
  'senderId',
  'callerAgentId',
  'creatorId',
  'parentAgentId',
  '_agentId',
]);
const SENSITIVE_KEY =
  /(api[-_]?key|authorization|cookie|credential|password|secret|(^|[-_])token([-_]?value)?$|(access|refresh|auth|session)Token$)/iu;

export class SocietyToolDispatcher {
  private readonly runtime: RuntimeLike;
  private readonly allowedTools: Set<string>;
  private readonly log: any;
  private readonly contexts = new Map<string, BoundContext>();

  constructor(options: { runtime: RuntimeLike; allowedTools?: string[]; logger?: any }) {
    if (!options?.runtime) {
      throw new Error('SocietyToolDispatcher requires runtime');
    }
    this.runtime = options.runtime;
    const controlTools = new Set<string>(SOCIETY_CONTROL_TOOLS);
    this.allowedTools = new Set(
      (options.allowedTools ?? SOCIETY_CONTROL_TOOLS).filter((toolName) =>
        controlTools.has(toolName)
      )
    );
    this.log = options.logger ?? createNoopModuleLogger();
  }

  bindAgent(agentId: string, binding: BoundContext = {}): () => void {
    this.assertKnownAgent(agentId);
    if (binding.ctx?.agent?.id && binding.ctx.agent.id !== agentId) {
      throw new Error('Cannot bind a Society tool context for a different agent');
    }
    this.contexts.set(agentId, binding);
    return () => {
      if (this.contexts.get(agentId) === binding) {
        this.contexts.delete(agentId);
      }
    };
  }

  getToolDefinitions(agentId: string): RpcToolDefinition[] {
    this.assertKnownAgent(agentId);
    const definitions = this.runtime.getToolDefinitionsForAgent(agentId) ?? [];
    return definitions
      .map(normalizeToolDefinition)
      .filter((definition): definition is RpcToolDefinition => Boolean(definition))
      .filter((definition) => this.allowedTools.has(definition.name));
  }

  getCodexDynamicTools(agentId: string): Record<string, unknown>[] {
    return this.getToolDefinitions(agentId).map((definition) => ({
      type: 'function',
      name: definition.name,
      description: definition.description,
      inputSchema: definition.inputSchema,
    }));
  }

  getMcpTools(agentId: string): Record<string, unknown>[] {
    return this.getToolDefinitions(agentId).map((definition) => ({
      name: definition.name,
      description: definition.description,
      inputSchema: definition.inputSchema,
    }));
  }

  async execute(agentId: string, toolName: string, args: unknown): Promise<unknown> {
    this.assertKnownAgent(agentId);
    if (!toolName || typeof toolName !== 'string') {
      throw new Error('Society tool dispatch requires toolName');
    }
    if (!this.allowedTools.has(toolName)) {
      throw new Error(`Society control tool is not allowed: ${toolName}`);
    }
    const definition = this.getToolDefinitions(agentId).find((tool) => tool.name === toolName);
    if (!definition || !(await this.runtime.isToolAvailableForAgent(agentId, toolName))) {
      throw new Error(`Agent ${agentId} is not authorized to use Society tool ${toolName}`);
    }
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      throw new Error(`Arguments for ${toolName} must be an object`);
    }
    for (const field of IDENTITY_OVERRIDE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(args, field)) {
        throw new Error(`Identity override is not allowed in Society tool arguments: ${field}`);
      }
    }
    const contextBinding = this.contexts.get(agentId);
    const baseContext = contextBinding?.ctx ?? this.buildContext(agentId);
    const ctx = { ...baseContext, agent: baseContext?.agent };
    if (ctx?.agent?.id !== agentId) {
      throw new Error('Resolved Society tool context has an invalid agent identity');
    }
    const taskId = contextBinding?.taskId ?? this.runtime._getAgentTaskId?.(agentId) ?? null;
    if (taskId) {
      ctx.taskId = taskId;
      ctx.currentTaskId = taskId;
      ctx.currentMessage = { ...(baseContext?.currentMessage ?? {}), taskId };
    }
    void this.log.debug?.('Dispatching Society control tool', { agentId, toolName });
    const result = await this.runtime.executeToolCall(
      ctx,
      toolName,
      args as Record<string, unknown>
    );
    return sanitizeForProvider(result);
  }

  private buildContext(agentId: string): any {
    const agent = this.runtime._agents?.get(agentId);
    if (!agent) {
      throw new Error(`Society agent does not exist: ${agentId}`);
    }
    const ctx = this.runtime._contextBuilder?.buildAgentContext(null) ?? {};
    ctx.agent = agent;
    return ctx;
  }

  private assertAgentId(agentId: string): void {
    if (!agentId || typeof agentId !== 'string') {
      throw new Error('Society tool dispatch requires agentId');
    }
  }

  private assertKnownAgent(agentId: string): void {
    this.assertAgentId(agentId);
    if (this.runtime._agents && !this.runtime._agents.has(agentId)) {
      throw new Error(`Society agent does not exist: ${agentId}`);
    }
  }
}

type RpcToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

function normalizeToolDefinition(raw: any): RpcToolDefinition | null {
  const fn = raw?.function;
  if (raw?.type !== 'function' || typeof fn?.name !== 'string') {
    return null;
  }
  return {
    name: fn.name,
    description: typeof fn.description === 'string' ? fn.description : '',
    inputSchema:
      fn.parameters && typeof fn.parameters === 'object'
        ? JSON.parse(JSON.stringify(fn.parameters))
        : { type: 'object', properties: {} },
  };
}

export function sanitizeForProvider(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>()
): unknown {
  if (depth > 12) {
    return '[truncated]';
  }
  if (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value !== 'object') {
    return String(value);
  }
  if (seen.has(value)) {
    return '[circular]';
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.slice(0, 1000).map((item) => sanitizeForProvider(item, depth + 1, seen));
  }
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, 1000)) {
    output[key] = SENSITIVE_KEY.test(key)
      ? '[redacted]'
      : sanitizeForProvider(item, depth + 1, seen);
  }
  return output;
}
