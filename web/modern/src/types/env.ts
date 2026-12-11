/**
 * 环境变量类型定义
 * 所有环境变量必须在 .env.example 中声明
 */

interface ImportMetaEnv {
  // API Configuration
  readonly VITE_API_BASE_URL: string
  readonly VITE_API_TIMEOUT?: string
  readonly VITE_API_VERSION?: string

  // WebSocket Configuration
  readonly VITE_WEBSOCKET_URL?: string
  readonly VITE_WEBSOCKET_RECONNECT_INTERVAL?: string
  readonly VITE_WEBSOCKET_MAX_RETRIES?: string

  // Feature Flags
  readonly VITE_ENABLE_WEBSOCKET: string
  readonly VITE_ENABLE_ANALYTICS: string
  readonly VITE_ENABLE_MONITORING?: string
  readonly VITE_ENABLE_DEBUG_MODE?: string

  // Application Settings
  readonly VITE_APP_TITLE?: string
  readonly VITE_APP_DESCRIPTION?: string
  readonly VITE_APP_VERSION?: string

  // Authentication
  readonly VITE_AUTH_TOKEN_KEY?: string
  readonly VITE_AUTH_REFRESH_TOKEN_KEY?: string
  readonly VITE_AUTH_TOKEN_EXPIRY?: string

  // Storage
  readonly VITE_STORAGE_PREFIX?: string
  readonly VITE_STORAGE_TYPE?: string

  // Monitoring & Analytics
  readonly VITE_ANALYTICS_ID?: string
  readonly VITE_SENTRY_DSN?: string
  readonly VITE_LOG_LEVEL?: string

  // Rate Limiting
  readonly VITE_RATE_LIMIT_MAX_REQUESTS?: string
  readonly VITE_RATE_LIMIT_WINDOW_MS?: string

  // Pagination
  readonly VITE_DEFAULT_PAGE_SIZE?: string
  readonly VITE_MAX_PAGE_SIZE?: string

  // Upload Settings
  readonly VITE_MAX_FILE_SIZE?: string
  readonly VITE_ALLOWED_FILE_TYPES?: string

  // Cache Settings
  readonly VITE_CACHE_ENABLED?: string
  readonly VITE_CACHE_TTL?: string

  // Theme
  readonly VITE_DEFAULT_THEME?: 'light' | 'dark' | 'system'
  readonly VITE_THEME_STORAGE_KEY?: string
}

// 环境变量访问器
const getEnv = (key: keyof ImportMetaEnv, fallback?: string): string => {
  const value = import.meta.env[key]
  return value || fallback || ''
}

// 导出类型化的环境变量访问函数
export const config = {
  // API
  apiBaseUrl: getEnv('VITE_API_BASE_URL'),
  apiTimeout: parseInt(getEnv('VITE_API_TIMEOUT', '30000')),
  apiVersion: getEnv('VITE_API_VERSION', 'v1'),

  // WebSocket
  websocketUrl: getEnv('VITE_WEBSOCKET_URL', '').replace('${VITE_API_BASE_URL}', getEnv('VITE_API_BASE_URL')),
  websocketReconnectInterval: parseInt(getEnv('VITE_WEBSOCKET_RECONNECT_INTERVAL', '5000')),
  websocketMaxRetries: parseInt(getEnv('VITE_WEBSOCKET_MAX_RETRIES', '3')),

  // Feature Flags
  enableWebSocket: getEnv('VITE_ENABLE_WEBSOCKET') === 'true',
  enableAnalytics: getEnv('VITE_ENABLE_ANALYTICS') === 'true',
  enableMonitoring: getEnv('VITE_ENABLE_MONITORING', 'true') === 'true',
  enableDebugMode: getEnv('VITE_ENABLE_DEBUG_MODE', 'false') === 'true',

  // Application
  appTitle: getEnv('VITE_APP_TITLE', 'Agent Society'),
  appDescription: getEnv('VITE_APP_DESCRIPTION', 'Multi-Agent System Management Platform'),
  appVersion: getEnv('VITE_APP_VERSION', '1.0.0'),

  // Authentication
  authTokenKey: getEnv('VITE_AUTH_TOKEN_KEY', 'auth_token'),
  authRefreshTokenKey: getEnv('VITE_AUTH_REFRESH_TOKEN_KEY', 'refresh_token'),
  authTokenExpiry: parseInt(getEnv('VITE_AUTH_TOKEN_EXPIRY', '3600')),

  // Storage
  storagePrefix: getEnv('VITE_STORAGE_PREFIX', 'agent_society_'),
  storageType: getEnv('VITE_STORAGE_TYPE', 'localStorage') as 'localStorage' | 'sessionStorage',

  // Monitoring & Analytics
  analyticsId: getEnv('VITE_ANALYTICS_ID', ''),
  sentryDsn: getEnv('VITE_SENTRY_DSN', ''),
  logLevel: getEnv('VITE_LOG_LEVEL', 'info') as 'debug' | 'info' | 'warn' | 'error',

  // Rate Limiting
  rateLimitMaxRequests: parseInt(getEnv('VITE_RATE_LIMIT_MAX_REQUESTS', '100')),
  rateLimitWindowMs: parseInt(getEnv('VITE_RATE_LIMIT_WINDOW_MS', '60000')),

  // Pagination
  defaultPageSize: parseInt(getEnv('VITE_DEFAULT_PAGE_SIZE', '20')),
  maxPageSize: parseInt(getEnv('VITE_MAX_PAGE_SIZE', '100')),

  // Upload
  maxFileSize: parseInt(getEnv('VITE_MAX_FILE_SIZE', '10485760')), // 10MB default
  allowedFileTypes: getEnv('VITE_ALLOWED_FILE_TYPES', 'image/*,application/pdf,.doc,.docx,.txt'),

  // Cache
  cacheEnabled: getEnv('VITE_CACHE_ENABLED', 'true') === 'true',
  cacheTTL: parseInt(getEnv('VITE_CACHE_TTL', '300000')), // 5 minutes default

  // Theme
  defaultTheme: getEnv('VITE_DEFAULT_THEME', 'system') as 'light' | 'dark' | 'system',
  themeStorageKey: getEnv('VITE_THEME_STORAGE_KEY', 'theme'),
}

export default config
