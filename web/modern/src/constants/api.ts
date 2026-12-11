/**
 * API-related constants
 */

/**
 * API base URL
 */
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

/**
 * API endpoints
 */
export const API_ENDPOINTS = {
  // Auth
  AUTH_LOGIN: '/auth/login',
  AUTH_LOGOUT: '/auth/logout',
  AUTH_REGISTER: '/auth/register',
  AUTH_REFRESH: '/auth/refresh',
  AUTH_VERIFY: '/auth/verify',

  // Agents
  AGENTS: '/agents',
  AGENT_DETAIL: (id: string) => `/agents/${id}`,
  AGENT_CREATE: '/agents',
  AGENT_UPDATE: (id: string) => `/agents/${id}`,
  AGENT_DELETE: (id: string) => `/agents/${id}`,
  AGENT_START: (id: string) => `/agents/${id}/start`,
  AGENT_STOP: (id: string) => `/agents/${id}/stop`,
  AGENT_STATUS: (id: string) => `/agents/${id}/status`,

  // Tasks
  TASKS: '/tasks',
  TASK_DETAIL: (id: string) => `/tasks/${id}`,
  TASK_CREATE: '/tasks',
  TASK_UPDATE: (id: string) => `/tasks/${id}`,
  TASK_DELETE: (id: string) => `/tasks/${id}`,
  TASK_CANCEL: (id: string) => `/tasks/${id}/cancel`,
  TASK_PAUSE: (id: string) => `/tasks/${id}/pause`,
  TASK_RESUME: (id: string) => `/tasks/${id}/resume`,
  TASK_MESSAGES: (id: string) => `/tasks/${id}/messages`,
  TASK_SEND_MESSAGE: (id: string) => `/tasks/${id}/messages`,

  // Artifacts
  ARTIFACTS: '/artifacts',
  ARTIFACT_DETAIL: (id: string) => `/artifacts/${id}`,
  ARTIFACT_UPLOAD: '/artifacts/upload',
  ARTIFACT_DOWNLOAD: (id: string) => `/artifacts/${id}/download`,
  ARTIFACT_DELETE: (id: string) => `/artifacts/${id}`,

  // Conversations
  CONVERSATIONS: '/conversations',
  CONVERSATION_DETAIL: (id: string) => `/conversations/${id}`,
  CONVERSATION_CREATE: '/conversations',
  CONVERSATION_DELETE: (id: string) => `/conversations/${id}`,

  // Messages
  MESSAGES: '/messages',
  MESSAGE_DETAIL: (id: string) => `/messages/${id}`,
  MESSAGE_SEND: '/messages/send',

  // WebSocket
  WS_CONNECT: '/ws',

  // Health
  HEALTH: '/health',

  // Metrics
  METRICS: '/metrics',
  METRICS_PERFORMANCE: '/metrics/performance',
} as const;

/**
 * API timeout settings (in milliseconds)
 */
export const API_TIMEOUT = {
  DEFAULT: 30000, // 30 seconds
  SHORT: 10000, // 10 seconds
  LONG: 120000, // 2 minutes
  UPLOAD: 300000, // 5 minutes
  DOWNLOAD: 60000, // 1 minute
} as const;

/**
 * API retry settings
 */
export const API_RETRY = {
  MAX_RETRIES: 3,
  RETRY_DELAY: 1000, // 1 second
  RETRY_BACKOFF: 2, // Exponential backoff multiplier
} as const;

/**
 * HTTP status codes
 */
export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CONFLICT: 409,
  UNPROCESSABLE_ENTITY: 422,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504,
} as const;

/**
 * Pagination defaults
 */
export const PAGINATION = {
  DEFAULT_PAGE: 1,
  DEFAULT_PAGE_SIZE: 20,
  MAX_PAGE_SIZE: 100,
} as const;

/**
 * Request headers
 */
export const REQUEST_HEADERS = {
  CONTENT_TYPE: 'application/json',
  ACCEPT: 'application/json',
  AUTHORIZATION: 'Authorization',
} as const;

/**
 * Cache settings
 */
export const CACHE_SETTINGS = {
  DEFAULT_TTL: 300000, // 5 minutes
  SHORT_TTL: 60000, // 1 minute
  LONG_TTL: 3600000, // 1 hour
} as const;
