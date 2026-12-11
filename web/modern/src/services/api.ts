// API service layer for communicating with backend
import type {
  AgentSessionLogDetail,
  AgentSessionLogsPayload,
  AgentSessionLogSummary,
  CompressionSummary,
  StructuredContextRecord,
  StructuredConversationTurn,
  StructuredMessagesPayload,
  Task,
  Message,
} from '../types';
import type { Agent } from '../types/agent';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

type RawRecord = Record<string, unknown>;

export interface AgentsApiPayload {
  agents: Agent[];
  count: number;
}

export interface TasksApiPayload {
  tasks: Task[];
}

export interface TaskSubmissionPayload {
  text: string;
  workspacePath?: string;
  dataDirId?: string;
}

export interface TaskSubmissionResult {
  ok?: boolean;
  taskId: string;
  taskDirName?: string;
  workspacePath?: string;
  dataDirId?: string;
  task?: Task;
}

export interface TaskControlResult {
  ok?: boolean;
  success?: boolean;
  taskId: string;
  action: 'cancel' | 'pause' | 'resume' | 'retry';
  previousStatus?: string;
  status?: Task['status'];
  message?: string;
  task?: Task;
  allowedActions?: string[];
}

export interface MessageSendResult {
  ok?: boolean;
  messageId: string;
  taskId?: string;
  to: string;
}

export interface AgentControlResult {
  ok?: boolean;
  success?: boolean;
  agentId: string;
  action: 'pause' | 'resume' | 'terminate';
  previousStatus?: string;
  status?: string;
  computeStatus?: string;
  message?: string;
  allowedActions?: string[];
  unavailableReasons?: Record<string, string>;
}

export interface AgentContextPanelPayload {
  ok?: boolean;
  agentId: string;
  context: {
    usedTokens: number;
    maxTokens: number;
    usagePercent: number;
    usagePercentDisplay: number;
    status: 'normal' | 'warning' | 'critical' | 'exceeded';
    recommendCompression: boolean;
    thresholds: {
      warning: number;
      critical: number;
      hardLimit: number;
    };
    tokenUsage: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      updatedAt: number | null;
    } | null;
  };
  history: {
    messageCount: number;
    messagesByRole: Record<string, number>;
    hasToolCalls: boolean;
    firstMessageTime: string | null;
    lastMessageTime: string | null;
    summaries: Array<{
      index: number;
      role: string;
      contentLength: number;
      timestamp: string | null;
      hasToolCalls: boolean;
      hasToolResponse: boolean;
    }>;
  };
  memory: {
    available: boolean;
    entries: Array<{
      id: string;
      title: string;
      filename: string;
      size: number;
      updatedAt: string;
    }>;
    error?: string;
  };
}

export interface AgentContextCompressionResult {
  ok?: boolean;
  agentId: string;
  compressed: boolean;
  originalCount: number | null;
  newCount: number | null;
  keepRecentCount: number;
  message: string;
  before?: AgentContextPanelPayload['context'];
  after?: AgentContextPanelPayload['context'] | null;
  history?: AgentContextPanelPayload['history'] | null;
}

export interface LlmServiceConfig {
  id: string;
  name: string;
  transport?:
    | 'openai-compatible'
    | 'codex-app-server'
    | 'grok-acp'
    | 'claude-acp'
    | 'dsh-acp';
  baseURL: string;
  model: string;
  apiKey: string;
  weight?: number;
  maxTokens?: number;
  maxConcurrentRequests?: number;
  capabilityTags?: string[];
  capabilities?: {
    input: string[];
    output: string[];
  };
  description?: string;
  executable?: string;
  args?: string[];
  profile?: string;
  sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
  approvalPolicy?: 'untrusted' | 'on-request' | 'never';
  reasoningEffort?: string;
  fallbackServiceId?: string;
  cliVersion?: string;
  authenticated?: boolean;
  runtimeHealth?: {
    status: string;
    transport: string;
    serviceId: string;
    pid?: number;
    cliVersion?: string;
    activeSessions: number;
    activeTurns: number;
    restartCount?: number;
    uptimeMs?: number;
    authenticated?: boolean;
    accountType?: string;
    lastError?: string;
  };
}

export type AgentLoopId = 'provider' | 'codex' | 'grok' | 'claude' | 'dsh';
export type RootAgentLoopId = 'codex' | 'grok' | 'claude' | 'dsh';

export interface AgentLoopModelOption {
  /** 模型服务 id；DSH 里每个模型服务就是一个独立 Agent。 */
  id: string;
  name: string;
  model: string;
  /** 该 Agent 的备注：特点、能力等。 */
  description: string;
  enabled: boolean;
}

export interface AgentLoopConfigPayload {
  agentLoops: {
    root: RootAgentLoopId;
    services: {
      codex: string | null;
      grok: string | null;
      claude: string | null;
      dsh: string | null;
    };
  };
  loops: Array<{
    id: AgentLoopId;
    name: string;
    rootAllowed: boolean;
    transport: string;
    /** true 表示该 Loop 按模型细分，每个模型服务都是一个可选 Agent。 */
    serviceSelectable: boolean;
    serviceId: string | null;
    available: boolean;
    modelOptions: AgentLoopModelOption[];
    runtimeHealth?: LlmServiceConfig['runtimeHealth'];
  }>;
}

/**
 * 设置界面里的一个 Agent。
 * 一个 Agent 就等于一个模型服务：API 服务各算一个，Codex / Grok / Claude 各自那个 CLI 服务算一个，
 * DSH 里的每个模型各算一个（同一个 dsh 进程，按会话切换模型）。
 */
export interface AgentRow {
  /** Agent 标识，等于它背后的模型服务 id。 */
  agentId: string;
  name: string;
  loopId: AgentLoopId;
  transport: string;
  serviceId: string;
  model: string | null;
  /** DSH 模型所属提供方（如 zai-coding-cn），其他接入方式为 null。 */
  provider: string | null;
  /** 能力说明：在 Agent 列表里编辑，角色与 Root 选择时展示。 */
  description: string;
  capabilityTags: string[];
  /** 沿用模型服务的 weight：0 表示禁用。 */
  enabled: boolean;
  /** 由本地 CLI 进程承载（API 服务为 false）。 */
  cli: boolean;
  /** 同一提供方共用一个进程，这里给出分组键。 */
  backendKey: string;
  isRoot: boolean;
  runtimeHealth?: LlmServiceConfig['runtimeHealth'] | null;
}

export interface AgentsPayload {
  /** Root 当前选中的 Agent；未选择时为 null。 */
  rootAgentId: string | null;
  agents: AgentRow[];
}

export interface DshModelOption {
  value: string;
  provider: string;
  model: string;
  name: string;
  description: string;
}

export interface RoleConfig {
  id: string;
  name: string;
  rolePrompt: string;
  roleType?: string;
  createdBy: string | null;
  createdAt: string | null;
  agentCount: number;
  /** 角色绑定的 Agent（一个模型服务）。 */
  agentId?: string | null;
  agentLoopId: AgentLoopId | null;
  llmServiceId: string | null;
  toolGroups: string[] | null;
}

export interface ExternalModelCandidate {
  source: 'codex' | 'grok' | 'claude-acp' | 'claude-code' | 'opencode' | 'dsh';
  sourceLabel: string;
  configPath: string;
  id: string;
  name: string;
  provider?: string;
  transport?:
    | 'openai-compatible'
    | 'codex-app-server'
    | 'grok-acp'
    | 'claude-acp'
    | 'dsh-acp';
  executable?: string;
  cliVersion?: string;
  authenticated?: boolean;
  authStatus?: string;
  baseURL?: string;
  model: string;
  /** 来源自带的备注（DSH 模型的能力说明），导入后可以继续编辑。 */
  description: string;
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
  errors: Array<{
    id: string;
    source: string;
    message: string;
    details?: unknown;
  }>;
  scanErrors?: string[];
}

export interface ExternalModelCopyConfigResult {
  ok: boolean;
  config: {
    version: string;
    services: LlmServiceConfig[];
  };
  errors: Array<{
    id: string;
    source: string;
    message: string;
    details?: unknown;
  }>;
  scanErrors?: string[];
}

const isRecord = (value: unknown): value is RawRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' && value.trim() ? value : fallback;

const asOptionalString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const normalizeDateString = (
  value: unknown,
  fallback = new Date(0).toISOString()
): string => {
  if (
    typeof value === 'string' ||
    value instanceof Date ||
    typeof value === 'number'
  ) {
    const time = new Date(value).getTime();
    if (Number.isFinite(time)) {
      return new Date(time).toISOString();
    }
  }
  return fallback;
};

const normalizeOptionalDateString = (value: unknown): string =>
  normalizeDateString(value, '');

export const normalizeAgentStatus = (status: unknown): Agent['status'] => {
  switch (status) {
    case 'active':
    case 'busy':
    case 'running':
    case 'waiting_llm':
    case 'processing':
      return 'active';
    case 'idle':
    case 'inactive':
      return 'idle';
    case 'error':
    case 'failed':
      return 'error';
    case 'offline':
    case 'terminated':
    case 'cancelled':
      return 'offline';
    default:
      return 'idle';
  }
};

export const normalizeAgent = (raw: unknown): Agent => {
  const agent = isRecord(raw) ? raw : {};
  const id = asString(agent.id, 'unknown-agent');
  const roleId = asOptionalString(agent.roleId);
  const roleName = asOptionalString(agent.roleName);
  const agentName = asOptionalString(agent.agentName);
  const customName = asOptionalString(agent.customName);
  const createdAt = normalizeOptionalDateString(agent.createdAt);
  const lastActiveTime = normalizeOptionalDateString(
    agent.lastActiveAt ??
      agent.lastActiveTime ??
      agent.updatedAt ??
      agent.createdAt
  );

  // 角色仅作辅助信息，姓名缺失时也不能用角色冒充姓名。
  const ownName =
    customName || agentName || (id === 'root' || id === 'user' ? id : `未命名智能体 · ${id.slice(0, 8)}`);

  return {
    ...(agent as unknown as Agent),
    id,
    name: ownName,
    role: roleName || roleId || 'unknown',
    status: normalizeAgentStatus(agent.status),
    messageCount: asNumber(agent.messageCount, 0),
    lastActiveTime,
    capabilities: Array.isArray(agent.capabilities)
      ? agent.capabilities.filter(
          (item): item is string => typeof item === 'string'
        )
      : [],
    createdAt,
    roleId,
    roleName,
    parentAgentId:
      typeof agent.parentAgentId === 'string' ? agent.parentAgentId : null,
    agentName: agentName ?? null,
    customName: customName ?? null,
    lifecycleStatus: asOptionalString(agent.lifecycleStatus),
    computeStatus: asOptionalString(agent.computeStatus),
    loaded: typeof agent.loaded === 'boolean' ? agent.loaded : undefined,
    recoverable:
      typeof agent.recoverable === 'boolean' ? agent.recoverable : undefined,
    recoveryStatus: asOptionalString(agent.recoveryStatus),
    lastLoadedAt: asOptionalString(agent.lastLoadedAt),
    lastUnloadedAt: asOptionalString(agent.lastUnloadedAt),
    lastRecoveredAt: asOptionalString(agent.lastRecoveredAt),
    availableActions: Array.isArray(agent.availableActions)
      ? agent.availableActions.filter(
          (item): item is string => typeof item === 'string'
        )
      : [],
    unavailableReasons: isRecord(agent.unavailableReasons)
      ? (agent.unavailableReasons as Record<string, string>)
      : {},
  };
};

export const normalizeAgentsPayload = (raw: unknown): AgentsApiPayload => {
  const source = isRecord(raw) ? raw : {};
  const rawAgents = Array.isArray(source.agents)
    ? source.agents
    : Array.isArray(raw)
      ? raw
      : [];
  const agents = rawAgents.map(normalizeAgent);
  return {
    agents,
    count: asNumber(source.count, agents.length),
  };
};

export const normalizeTaskStatus = (status: unknown): Task['status'] => {
  return status === 'running'
    ? 'active'
    : (asString(status, 'pending') as Task['status']);
};

export const taskMatchesStatus = (
  task: Pick<Task, 'status'>,
  selectedStatus: string
): boolean => {
  if (selectedStatus === 'all') {
    return true;
  }
  if (selectedStatus === 'running') {
    return task.status === 'running' || task.status === 'active';
  }
  return task.status === selectedStatus;
};

export const normalizeTask = (raw: unknown): Task => {
  const task = isRecord(raw) ? raw : {};
  const id = asString(task.id, 'unknown-task');
  const objective = asOptionalString(task.objective);
  const name = asString(task.name, objective || `任务 ${id.substring(0, 8)}`);
  const createdAt = normalizeDateString(task.createdAt);
  const updatedAt = normalizeDateString(task.updatedAt ?? task.createdAt);

  return {
    ...(task as unknown as Task),
    id,
    name,
    description: asString(task.description, objective || ''),
    objective,
    status: normalizeTaskStatus(task.status),
    createdAt,
    updatedAt,
    completedAt: task.completedAt
      ? normalizeDateString(task.completedAt)
      : undefined,
    artifactsCount: asNumber(
      task.artifactsCount,
      Array.isArray(task.artifacts) ? task.artifacts.length : 0
    ),
    messages: Array.isArray(task.messages)
      ? (task.messages as Task['messages'])
      : undefined,
    ownerChain: Array.isArray(task.ownerChain)
      ? (task.ownerChain as Task['ownerChain'])
      : undefined,
    resultSummary:
      typeof task.resultSummary === 'string' ? task.resultSummary : null,
    availableActions: Array.isArray(task.availableActions)
      ? task.availableActions.filter(
          (item): item is string => typeof item === 'string'
        )
      : [],
  };
};

export const normalizeMessage = (raw: unknown): Message => {
  const message = isRecord(raw) ? raw : {};
  const payload = isRecord(message.payload) ? message.payload : {};
  const from = asOptionalString(message.from ?? message.agentId);
  const to = asOptionalString(message.to);
  const timestamp = normalizeDateString(
    message.timestamp ?? message.createdAt ?? message.deliveredAt
  );
  const rawType = asString(message.type, 'agent');
  const type = (
    ['user', 'agent', 'system', 'tool', 'error'].includes(rawType)
      ? rawType
      : rawType === 'tool_call'
        ? 'tool'
        : 'agent'
  ) as Message['type'];
  const content =
    asOptionalString(message.content) ||
    asOptionalString(message.contentPreview) ||
    asOptionalString(payload.text) ||
    asOptionalString(payload.content) ||
    asOptionalString(payload.message) ||
    '';
  const safeMessage = { ...message };
  delete safeMessage.payload;

  return {
    ...(safeMessage as unknown as Message),
    id: asString(message.id, `message-${timestamp}`),
    agentId: asString(message.agentId, from || to || 'unknown'),
    from: from || null,
    to: to || null,
    content,
    contentPreview: asOptionalString(message.contentPreview) || content,
    timestamp: new Date(timestamp),
    type,
    taskId: asOptionalString(message.taskId ?? payload.taskId),
    artifactReferences: Array.isArray(message.artifactReferences)
      ? (message.artifactReferences as Message['artifactReferences'])
      : [],
  };
};

const normalizeStructuredRecord = (raw: unknown): StructuredContextRecord => {
  const record = isRecord(raw) ? raw : {};
  return {
    ...(record as unknown as StructuredContextRecord),
    id: asString(record.id, `record-${record.sequence ?? Date.now()}`),
    turnId: asOptionalString(record.turnId) || null,
    agentId: asOptionalString(record.agentId) || null,
    taskId: asOptionalString(record.taskId) || null,
    kind: asString(record.kind, 'context_status'),
    role: asString(record.role, 'user'),
    source: isRecord(record.source)
      ? record.source
      : { type: 'runtime', id: null },
    sequence: asNumber(record.sequence, asNumber(record.turnSequence, 0)),
    turnSequence: asNumber(record.turnSequence, asNumber(record.sequence, 0)),
    content: asOptionalString(record.content) || '',
    semanticDescription: asOptionalString(record.semanticDescription) || '',
    payload: record.payload,
    raw: record.raw ?? raw,
    metadata: isRecord(record.metadata) ? record.metadata : {},
    references: isRecord(record.references) ? record.references : {},
    createdAt: asOptionalString(record.createdAt),
  };
};

const normalizeStructuredTurn = (raw: unknown): StructuredConversationTurn => {
  const turn = isRecord(raw) ? raw : {};
  const records = Array.isArray(turn.records)
    ? turn.records.map(normalizeStructuredRecord)
    : [];

  return {
    ...(turn as unknown as StructuredConversationTurn),
    id: asString(turn.id, `turn-${turn.startedAt ?? Date.now()}`),
    agentId: asOptionalString(turn.agentId) || null,
    taskId: asOptionalString(turn.taskId) || null,
    startedAt: asOptionalString(turn.startedAt),
    endedAt: asOptionalString(turn.endedAt),
    outcome: asOptionalString(turn.outcome),
    trigger: isRecord(turn.trigger)
      ? (turn.trigger as StructuredConversationTurn['trigger'])
      : undefined,
    recordIds: Array.isArray(turn.recordIds)
      ? turn.recordIds.filter(
          (item): item is string => typeof item === 'string'
        )
      : [],
    recordCount: asNumber(turn.recordCount, records.length),
    records,
    metadata: isRecord(turn.metadata) ? turn.metadata : {},
  };
};

const normalizeCompressionSummary = (raw: unknown): CompressionSummary => {
  const summary = isRecord(raw) ? raw : {};
  return {
    ...(summary as unknown as CompressionSummary),
    id: asString(summary.id, `summary-${summary.createdAt ?? Date.now()}`),
    agentId: asString(summary.agentId, 'unknown'),
    rangeKey: asOptionalString(summary.rangeKey),
    range: isRecord(summary.range)
      ? (summary.range as CompressionSummary['range'])
      : undefined,
    content: asOptionalString(summary.content) || '',
    createdAt: asOptionalString(summary.createdAt),
    metadata: isRecord(summary.metadata) ? summary.metadata : {},
  };
};

const normalizeAgentSessionLogSummary = (
  raw: unknown
): AgentSessionLogSummary => {
  const session = isRecord(raw) ? raw : {};
  return {
    ...(session as unknown as AgentSessionLogSummary),
    sessionId: asString(
      session.sessionId,
      asString(session.agentId, 'unknown')
    ),
    agentId: asString(session.agentId, 'unknown'),
    taskId: asOptionalString(session.taskId) || null,
    firstTurnSequence:
      typeof session.firstTurnSequence === 'number'
        ? session.firstTurnSequence
        : null,
    lastTurnSequence:
      typeof session.lastTurnSequence === 'number'
        ? session.lastTurnSequence
        : null,
    turnCount: asNumber(session.turnCount, 0),
    recordCount: asNumber(session.recordCount, 0),
    compressionSummaryCount: asNumber(session.compressionSummaryCount, 0),
    startedAt: asOptionalString(session.startedAt) || null,
    updatedAt: asOptionalString(session.updatedAt) || null,
    lastOutcome: asOptionalString(session.lastOutcome) || null,
  };
};

export const normalizeAgentSessionLogsPayload = (
  raw: unknown
): AgentSessionLogsPayload => {
  const source = isRecord(raw) ? raw : {};
  const sessions = Array.isArray(source.sessions)
    ? source.sessions.map(normalizeAgentSessionLogSummary)
    : [];
  return {
    sessions,
    count: asNumber(source.count, sessions.length),
    total: asNumber(source.total, sessions.length),
    structured: isRecord(source.structured)
      ? (source.structured as AgentSessionLogsPayload['structured'])
      : undefined,
    pagination: isRecord(source.pagination)
      ? (source.pagination as AgentSessionLogsPayload['pagination'])
      : undefined,
  };
};

export const normalizeAgentSessionLogDetail = (
  raw: unknown
): AgentSessionLogDetail => {
  const source = isRecord(raw) ? raw : {};
  return {
    session: normalizeAgentSessionLogSummary(source.session),
    turns: Array.isArray(source.turns)
      ? source.turns.map(normalizeStructuredTurn)
      : [],
    records: Array.isArray(source.records)
      ? source.records.map(normalizeStructuredRecord)
      : [],
    compressionSummaries: Array.isArray(source.compressionSummaries)
      ? source.compressionSummaries.map(normalizeCompressionSummary)
      : [],
    count: asNumber(source.count, 0),
    total: asNumber(source.total, 0),
  };
};

export const normalizeStructuredMessagesPayload = (
  raw: unknown
): StructuredMessagesPayload => {
  const source = isRecord(raw) ? raw : {};
  const rawMessages = Array.isArray(source.messages)
    ? source.messages
    : Array.isArray(raw)
      ? raw
      : [];

  return {
    messages: rawMessages.map(normalizeMessage),
    turns: Array.isArray(source.turns)
      ? source.turns.map(normalizeStructuredTurn)
      : [],
    records: Array.isArray(source.records)
      ? source.records.map(normalizeStructuredRecord)
      : [],
    compressionSummaries: Array.isArray(source.compressionSummaries)
      ? source.compressionSummaries.map(normalizeCompressionSummary)
      : [],
    structured: isRecord(source.structured)
      ? (source.structured as StructuredMessagesPayload['structured'])
      : undefined,
    turnPagination: isRecord(source.turnPagination)
      ? (source.turnPagination as unknown as StructuredMessagesPayload['turnPagination'])
      : undefined,
    messagesPagination: isRecord(source.pagination)
      ? (source.pagination as unknown as StructuredMessagesPayload['messagesPagination'])
      : undefined,
    messagesTotal: asNumber(
      source.total,
      Array.isArray(source.messages) ? source.messages.length : 0
    ),
  };
};

const buildQuery = (params: Record<string, string | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `?${query}` : '';
};

export const normalizeTasksPayload = (raw: unknown): TasksApiPayload => {
  const source = isRecord(raw) ? raw : {};
  const rawTasks = Array.isArray(source.tasks)
    ? source.tasks
    : Array.isArray(raw)
      ? raw
      : [];
  return {
    tasks: rawTasks.map(normalizeTask),
  };
};

/**
 * Generic API request handler
 */
export async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs = 0
): Promise<ApiResponse<T>> {
  const controller = new AbortController();
  const timer =
    timeoutMs > 0
      ? setTimeout(
          () =>
            controller.abort(
              new Error(
                `request_timeout: ${options.method || 'GET'} ${endpoint} exceeded ${timeoutMs} ms`
              )
            ),
          timeoutMs
        )
      : undefined;
  try {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      signal: options.signal
        ? AbortSignal.any([options.signal, controller.signal])
        : controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    // Keep plain-text proxy/provider errors instead of replacing them with a JSON parse error.
    const rawError =
      !response.ok && response.clone ? await response.clone().text() : '';
    let data;
    try {
      data = await response.json();
    } catch (error) {
      if (rawError) return { success: false, error: rawError };
      throw error;
    }

    if (!response.ok) {
      return {
        success: false,
        error:
          typeof data?.message === 'string'
            ? data.message
            : typeof data?.error === 'string'
              ? data.error
              : rawError || `HTTP ${response.status}`,
        data,
      };
    }

    return {
      success: true,
      data,
    };
  } catch (error) {
    return {
      success: false,
      error: controller.signal.aborted
        ? controller.signal.reason.message
        : error instanceof Error
          ? error.message
          : String(error),
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Message API endpoints
 */
export const messagesApi = {
  /**
   * 获取所有消息列表
   */
  getAll: async (filters?: {
    taskId?: string;
    agentId?: string;
    type?: string;
  }) => {
    const response = await request<unknown>(
      `/messages${buildQuery(filters || {})}`
    );
    if (!response.success) {
      return response as ApiResponse<Message[]>;
    }
    const source = isRecord(response.data) ? response.data : {};
    const rawMessages = Array.isArray(source.messages)
      ? source.messages
      : Array.isArray(response.data)
        ? response.data
        : [];
    return {
      ...response,
      data: rawMessages.map(normalizeMessage),
    } as ApiResponse<Message[]>;
  },

  getStructured: async (filters?: {
    taskId?: string;
    agentId?: string;
    type?: string;
    /** 会话级分页：每批轮数（从最新一端向前取） */
    turnLimit?: number;
    /** 会话级分页：从最新端向更早方向跳过的轮数 */
    turnOffset?: number;
    /** 平铺消息分页：单批条数 */
    limit?: number;
    /** 平铺消息分页：起始偏移 */
    offset?: number;
  }) => {
    const { turnLimit, turnOffset, limit, offset, ...rest } = filters || {};
    const response = await request<unknown>(
      `/messages${buildQuery({
        ...rest,
        view: 'structured',
        turnLimit: turnLimit ? String(turnLimit) : undefined,
        turnOffset: turnOffset ? String(turnOffset) : undefined,
        limit: limit ? String(limit) : undefined,
        offset: offset ? String(offset) : undefined,
      })}`,
      {},
      15_000
    );
    return response.success
      ? { ...response, data: normalizeStructuredMessagesPayload(response.data) }
      : (response as ApiResponse<StructuredMessagesPayload>);
  },

  /**
   * 获取指定任务的消息
   */
  getByTaskId: (taskId: string) => messagesApi.getAll({ taskId }),

  /**
   * 获取指定智能体的消息
   */
  getByAgentId: (agentId: string) => messagesApi.getAll({ agentId }),

  /**
   * 发送消息
   */
  send: (message: { content: string; to: string; taskId?: string }) =>
    request<MessageSendResult>(
      '/send',
      {
        method: 'POST',
        body: JSON.stringify({
          agentId: message.to,
          text: message.content,
          taskId: message.taskId,
        }),
      },
      15_000
    ),
};

export const logsApi = {
  getAgentSessions: async (filters?: {
    agentId?: string;
    taskId?: string;
    search?: string;
    limit?: string;
    offset?: string;
  }) => {
    const response = await request<unknown>(
      `/logs/agent-sessions${buildQuery(filters || {})}`
    );
    return response.success
      ? { ...response, data: normalizeAgentSessionLogsPayload(response.data) }
      : (response as ApiResponse<AgentSessionLogsPayload>);
  },

  getAgentSessionDetail: async (
    sessionId: string,
    filters?: {
      kind?: string;
      turnId?: string;
      limit?: string;
      offset?: string;
    }
  ) => {
    const response = await request<unknown>(
      `/logs/agent-sessions/${encodeURIComponent(sessionId)}${buildQuery(filters || {})}`
    );
    return response.success
      ? { ...response, data: normalizeAgentSessionLogDetail(response.data) }
      : (response as ApiResponse<AgentSessionLogDetail>);
  },
};

/**
 * Tasks API endpoints
 */
export const tasksApi = {
  /**
   * 获取所有任务列表
   */
  getAll: async () => {
    const response = await request<unknown>('/tasks');
    return response.success
      ? { ...response, data: normalizeTasksPayload(response.data) }
      : (response as ApiResponse<TasksApiPayload>);
  },

  /**
   * 获取任务详情
   */
  getById: async (taskId: string) => {
    const response = await request<unknown>(`/tasks/${taskId}`);
    return response.success
      ? { ...response, data: normalizeTask(response.data) }
      : (response as ApiResponse<Task>);
  },

  /**
   * 提交需求并创建可追踪任务
   */
  create: async (payload: TaskSubmissionPayload) => {
    const response = await request<unknown>('/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!response.success) {
      return response as ApiResponse<TaskSubmissionResult>;
    }
    const data = isRecord(response.data) ? response.data : {};
    const result: TaskSubmissionResult = {
      taskId: asString(data.taskId),
      taskDirName: asOptionalString(data.taskDirName),
      workspacePath: asOptionalString(data.workspacePath),
      dataDirId: asOptionalString(data.dataDirId),
      ok: data.ok === true,
      task: data.task ? normalizeTask(data.task) : undefined,
    };
    return {
      ...response,
      data: result,
    } as ApiResponse<TaskSubmissionResult>;
  },

  /**
   * 重新发送任务
   */
  resend: (taskId: string, additionalPrompt?: string) =>
    request<{ success: boolean; messageId?: string; message: string }>(
      `/tasks/${taskId}/resend`,
      {
        method: 'POST',
        body: JSON.stringify(additionalPrompt ? { additionalPrompt } : {}),
      }
    ),

  /**
   * 取消任务
   */
  cancel: (taskId: string) =>
    request<TaskControlResult>(`/tasks/${taskId}/cancel`, {
      method: 'POST',
    }),

  pause: (taskId: string) =>
    request<TaskControlResult>(`/tasks/${taskId}/pause`, {
      method: 'POST',
    }),

  resume: (taskId: string) =>
    request<TaskControlResult>(`/tasks/${taskId}/resume`, {
      method: 'POST',
    }),

  retry: (taskId: string) =>
    request<TaskControlResult>(`/tasks/${taskId}/retry`, {
      method: 'POST',
    }),

  /**
   * 获取可用的 dataDir 列表
   */
  getDataDirs: () =>
    request<{
      dataDirs: Array<{
        id: string;
        name: string;
        description?: string;
        path: string;
      }>;
    }>('/config/datadirs'),
};

/**
 * Agents API endpoints
 */
export const agentsApi = {
  /**
   * 获取所有智能体列表
   */
  getAll: async () => {
    const response = await request<unknown>('/agents', {}, 15_000);
    return response.success
      ? { ...response, data: normalizeAgentsPayload(response.data) }
      : (response as ApiResponse<AgentsApiPayload>);
  },

  pause: (agentId: string) =>
    request<AgentControlResult>(`/agent/${encodeURIComponent(agentId)}/pause`, {
      method: 'POST',
    }),

  resume: (agentId: string) =>
    request<AgentControlResult>(
      `/agent/${encodeURIComponent(agentId)}/resume`,
      {
        method: 'POST',
      }
    ),

  terminate: (agentId: string) =>
    request<AgentControlResult>(
      `/agent/${encodeURIComponent(agentId)}/terminate`,
      {
        method: 'POST',
      }
    ),

  getContextPanel: (agentId: string) =>
    request<AgentContextPanelPayload>(
      `/agent/${encodeURIComponent(agentId)}/context`
    ),

  compressContext: (
    agentId: string,
    payload: { summary: string; keepRecentCount?: number }
  ) =>
    request<AgentContextCompressionResult>(
      `/agent/${encodeURIComponent(agentId)}/context/compress`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
};

/** 一个会话槽位的呈现状态：回合状态是事实，通道状态只是缓存。 */
export interface AgentHostSessionState {
  sessionId: string;
  agentId: string;
  serviceId: string;
  providerSessionId?: string | null;
  bound?: boolean;
  /** 通道状态（建立中/已开/重连中/断开）：只作信息，不用于报警。 */
  channel?: string;
  /** 回合阶段（prompting / awaiting_reply / idle …）：界面据此呈现。 */
  phase?: string;
  pendingRequests?: number;
  lastOutcome?: 'completed' | 'interrupted' | 'failed' | null;
  lastError?: string | null;
  lastErrorDetails?: Record<string, unknown> | null;
  updatedAt?: number | string;
}

export interface AgentHostStatusPayload {
  hosts: Array<Record<string, unknown>>;
  sessions: AgentHostSessionState[];
}

export interface AgentHostEventsPayload {
  entries: Array<{ seq: number; method: string; [key: string]: unknown }>;
  cursor: number;
  gapStart: number | null;
  baselineSeq: number;
  lastSeq: number;
}

export const agentHostApi = {
  /** 宿主与会话清单：界面按回合结果呈现，不按通道状态报警。 */
  getStatus: () =>
    request<AgentHostStatusPayload>('/agent-host/status', {}, 15_000),

  /** 事件的增量拉取：游标式，无长轮询等待，节奏由调用方承担。 */
  pullEvents: (sessionId: string, cursor = 0, limit = 200) =>
    request<AgentHostEventsPayload>(
      `/agent-host/sessions/${encodeURIComponent(sessionId)}/events?cursor=${cursor}&limit=${limit}`
    ),

  release: (sessionId: string) =>
    request<Record<string, unknown>>(
      `/agent-host/sessions/${encodeURIComponent(sessionId)}/release`,
      { method: 'POST' }
    ),

  restart: (sessionId: string) =>
    request<Record<string, unknown>>(
      `/agent-host/sessions/${encodeURIComponent(sessionId)}/restart`,
      { method: 'POST' }
    ),

  adopt: (sessionId: string, payload: { contextSummary: string }) =>
    request<Record<string, unknown>>(
      `/agent-host/sessions/${encodeURIComponent(sessionId)}/adopt`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  answerPermission: (
    sessionId: string,
    payload: { requestId: number; response?: unknown }
  ) =>
    request<Record<string, unknown>>(
      `/agent-host/sessions/${encodeURIComponent(sessionId)}/permission`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
};

export interface ConcurrencySettingsPayload {
  concurrency: { maxActiveChildrenPerAgent: number };
  source: 'local' | 'default';
  limits: { min: number; max: number; default: number };
}

export const concurrencyApi = {
  get: () => request<ConcurrencySettingsPayload>('/config/concurrency'),
  save: (maxActiveChildrenPerAgent: number) =>
    request<{
      ok: boolean;
      concurrency: ConcurrencySettingsPayload['concurrency'];
    }>('/config/concurrency', {
      method: 'POST',
      body: JSON.stringify({ maxActiveChildrenPerAgent }),
    }),
};

/**
 * Agent 列表 API（设置界面）。一个 Agent 就等于一个模型服务，
 * 所以启用状态沿用服务的 weight、能力说明沿用服务的 description。
 */
export const configAgentsApi = {
  /** 列出全部 Agent（含被禁用的）与 Root 当前选中项。 */
  get: async () => {
    const response = await request<Partial<AgentsPayload>>('/config/agents');
    if (!response.success) {
      return {
        success: false,
        error: response.error,
      } as ApiResponse<AgentsPayload>;
    }
    return {
      ...response,
      data: {
        rootAgentId: response.data?.rootAgentId ?? null,
        agents: response.data?.agents ?? [],
      },
    } as ApiResponse<AgentsPayload>;
  },

  /** 单独改一项：启用/禁用、能力说明。 */
  update: (patch: {
    agentId: string;
    enabled?: boolean;
    description?: string;
    capabilityTags?: string[];
  }) =>
    request<{ ok: boolean; agent: AgentRow }>('/config/agents', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  /** 选定 Root 使用的 Agent；传空字符串或 null 表示取消选择。 */
  saveRoot: (agentId: string | null) =>
    request<{
      ok: boolean;
      agents: { root: string | null };
      binding: { agentLoopId: AgentLoopId; serviceId: string } | null;
    }>('/config/agents/root', {
      method: 'POST',
      body: JSON.stringify({ agentId: agentId ?? '' }),
    }),
};

export const agentLoopsApi = {
  getConfig: () => request<AgentLoopConfigPayload>('/config/agent-loops'),
  /**
   * 保存 Root 的 Agent Loop。DSH 按模型细分，需要同时传入选中的模型服务 id，
   * 每个 DSH 模型服务即一个可选 Agent。
   */
  saveRoot: (agentLoopId: RootAgentLoopId, serviceId?: string | null) =>
    request<{
      ok: boolean;
      agentLoops: AgentLoopConfigPayload['agentLoops'];
      binding: { agentLoopId: RootAgentLoopId; serviceId: string };
    }>('/config/agent-loops/root', {
      method: 'POST',
      body: JSON.stringify({
        agentLoopId,
        ...(serviceId ? { serviceId } : {}),
      }),
    }),
};

export const rolesApi = {
  getAll: async () => {
    const response = await request<{ roles: RoleConfig[]; count: number }>(
      '/roles'
    );
    return response;
  },
  create: (role: {
    name: string;
    rolePrompt: string;
    roleType?: string;
    /** 首选写法：直接选一个 Agent。 */
    agentId?: string | null;
    /** 旧写法仍兼容，但已不是首选。 */
    agentLoopId?: AgentLoopId;
    llmServiceId?: string | null;
  }) =>
    request<{ ok: boolean; role: RoleConfig }>('/roles', {
      method: 'POST',
      body: JSON.stringify(role),
    }),
  /** 更新角色绑定的 Agent。后端这条路由只接受 POST（路径为 /role/:roleId/agent-loop）。 */
  updateAgentLoop: (
    roleId: string,
    binding: {
      agentId?: string | null;
      agentLoopId?: AgentLoopId;
      llmServiceId?: string | null;
    }
  ) =>
    request<{ ok: boolean; role: RoleConfig }>(
      `/role/${encodeURIComponent(roleId)}/agent-loop`,
      { method: 'POST', body: JSON.stringify(binding) }
    ),
  updatePrompt: (roleId: string, rolePrompt: string) =>
    request<{ ok: boolean; role: RoleConfig }>(
      `/role/${encodeURIComponent(roleId)}/prompt`,
      { method: 'POST', body: JSON.stringify({ rolePrompt }) }
    ),
  delete: (roleId: string) =>
    request<{ ok: boolean }>(`/role/${encodeURIComponent(roleId)}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason: '设置界面删除', deletedBy: 'root' }),
    }),
};

export const configApi = {
  getLlmServices: async () => {
    const response = await request<{ services: LlmServiceConfig[] }>(
      '/config/llm-services'
    );
    if (!response.success) {
      return {
        success: false,
        error: response.error,
      } as ApiResponse<LlmServiceConfig[]>;
    }
    return { ...response, data: response.data?.services || [] };
  },
  /** 读取 DSH 当前真实可用的模型；每个模型都是一个可选 Agent。 */
  getDshModels: (options?: { refresh?: boolean }) =>
    request<{
      available: boolean;
      executable: string | null;
      models: DshModelOption[];
      error: string | null;
      probedAt: string | null;
    }>(`/config/dsh-models${options?.refresh ? '?refresh=1' : ''}`),

  addLlmService: (
    service: Omit<LlmServiceConfig, 'apiKey'> & { apiKey?: string }
  ) =>
    request<{ ok: boolean; service: LlmServiceConfig }>(
      '/config/llm-services',
      {
        method: 'POST',
        body: JSON.stringify(service),
      }
    ),

  updateLlmService: (
    serviceId: string,
    service: Omit<LlmServiceConfig, 'apiKey'> & { apiKey?: string }
  ) =>
    request<{ ok: boolean; service: LlmServiceConfig }>(
      `/config/llm-services/${encodeURIComponent(serviceId)}`,
      {
        method: 'POST',
        body: JSON.stringify(service),
      }
    ),

  deleteLlmService: (serviceId: string) =>
    request<{ ok: boolean; deletedId: string }>(
      `/config/llm-services/${encodeURIComponent(serviceId)}`,
      {
        method: 'DELETE',
      }
    ),

  startCliService: (serviceId: string) =>
    request<{
      ok: boolean;
      serviceId: string;
      runtimeHealth: NonNullable<LlmServiceConfig['runtimeHealth']>;
    }>(`/config/llm-services/${encodeURIComponent(serviceId)}/start`, {
      method: 'POST',
    }),

  stopCliService: (serviceId: string) =>
    request<{
      ok: boolean;
      serviceId: string;
      runtimeHealth: NonNullable<LlmServiceConfig['runtimeHealth']>;
    }>(`/config/llm-services/${encodeURIComponent(serviceId)}/stop`, {
      method: 'POST',
    }),

  scanExternalModelConfigs: async () => {
    const response = await request<{
      candidates: ExternalModelCandidate[];
      errors: string[];
    }>('/config/external-models/scan');
    return response.success
      ? {
          ...response,
          data: {
            candidates: response.data?.candidates || [],
            errors: response.data?.errors || [],
          },
        }
      : (response as ApiResponse<{
          candidates: ExternalModelCandidate[];
          errors: string[];
        }>);
  },

  importExternalModelConfigs: (
    candidates: Array<Pick<ExternalModelCandidate, 'source' | 'id'>>
  ) =>
    request<ExternalModelImportResult>('/config/external-models/import', {
      method: 'POST',
      body: JSON.stringify({ candidates }),
    }),

  copyExternalModelConfigs: (
    candidates: Array<Pick<ExternalModelCandidate, 'source' | 'id'>>
  ) =>
    request<ExternalModelCopyConfigResult>(
      '/config/external-models/copy-config',
      {
        method: 'POST',
        body: JSON.stringify({ candidates }),
      }
    ),
};

/**
 * API service object
 */
export const api = {
  get: <T>(endpoint: string) => request<T>(endpoint),
  post: <T>(endpoint: string, body: unknown) =>
    request<T>(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  put: <T>(endpoint: string, body: unknown) =>
    request<T>(endpoint, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  delete: <T>(endpoint: string) =>
    request<T>(endpoint, {
      method: 'DELETE',
    }),
};
