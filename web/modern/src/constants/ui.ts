/**
 * UI-related constants
 */

/**
 * Animation durations (in milliseconds)
 */
export const ANIMATION_DURATION = {
  FAST: 150,
  NORMAL: 300,
  SLOW: 500,
  VERY_SLOW: 1000,
} as const;

/**
 * Transition types
 */
export const TRANSITION = {
  EASE: 'cubic-bezier(0.4, 0, 0.2, 1)',
  EASE_IN: 'cubic-bezier(0.4, 0, 1, 1)',
  EASE_OUT: 'cubic-bezier(0, 0, 0.2, 1)',
  EASE_IN_OUT: 'cubic-bezier(0.4, 0, 0.6, 1)',
} as const;

/**
 * Breakpoints for responsive design
 */
export const BREAKPOINTS = {
  XS: 320,
  SM: 640,
  MD: 768,
  LG: 1024,
  XL: 1280,
  '2XL': 1536,
} as const;

/**
 * Breakpoint query strings
 */
export const BREAKPOINT_QUERIES = {
  XS: '(min-width: 320px)',
  SM: '(min-width: 640px)',
  MD: '(min-width: 768px)',
  LG: '(min-width: 1024px)',
  XL: '(min-width: 1280px)',
  '2XL': '(min-width: 1536px)',
} as const;

/**
 * Z-index layers
 */
export const Z_INDEX = {
  BASE: 0,
  DROPDOWN: 1000,
  STICKY: 1100,
  FIXED: 1200,
  MODAL_BACKDROP: 1300,
  MODAL: 1400,
  POPOVER: 1500,
  TOOLTIP: 1600,
  NOTIFICATION: 1700,
  MAXIMUM: 9999,
} as const;

/**
 * Layout constants
 */
export const LAYOUT = {
  HEADER_HEIGHT: 64,
  SIDEBAR_WIDTH: 256,
  SIDEBAR_COLLAPSED_WIDTH: 64,
  FOOTER_HEIGHT: 48,
  CONTENT_MAX_WIDTH: 1200,
} as const;

/**
 * Spacing scale (in pixels)
 */
export const SPACING = {
  XS: 4,
  SM: 8,
  MD: 16,
  LG: 24,
  XL: 32,
  '2XL': 48,
  '3XL': 64,
} as const;

/**
 * Border radius (4px base unit system)
 * Per design spec: 8px for small cards, 12px for modals
 */
export const BORDER_RADIUS = {
  NONE: 0,
  SM: 4,      // 1x base unit
  MD: 8,      // 2x base unit (small cards per spec)
  LG: 12,     // 3x base unit (modals per spec)
  XL: 16,     // 4x base unit
  '2XL': 24,  // 6x base unit
  FULL: 9999,
} as const;

/**
 * Font sizes (in pixels)
 */
export const FONT_SIZE = {
  XS: 12,
  SM: 14,
  MD: 16,
  LG: 18,
  XL: 20,
  '2XL': 24,
  '3XL': 30,
  '4XL': 36,
} as const;

/**
 * Font weights
 */
export const FONT_WEIGHT = {
  NORMAL: 400,
  MEDIUM: 500,
  SEMIBOLD: 600,
  BOLD: 700,
} as const;

/**
 * Icon sizes
 */
export const ICON_SIZE = {
  XS: 16,
  SM: 20,
  MD: 24,
  LG: 32,
  XL: 40,
  '2XL': 48,
} as const;

/**
 * Avatar sizes
 */
export const AVATAR_SIZE = {
  XS: 24,
  SM: 32,
  MD: 40,
  LG: 48,
  XL: 64,
  '2XL': 80,
} as const;

/**
 * Debounce and throttle delays (in milliseconds)
 */
export const DELAY = {
  DEBOUNCE: 300,
  THROTTLE: 200,
  TYPING: 500,
  SEARCH: 300,
} as const;

/**
 * Toast notification durations
 */
export const TOAST_DURATION = {
  SHORT: 3000,
  NORMAL: 5000,
  LONG: 10000,
} as const;

/**
 * Modal sizes
 */
export const MODAL_SIZE = {
  SM: 400,
  MD: 600,
  LG: 800,
  XL: 1000,
  FULL: '100%',
} as const;

/**
 * Table settings
 */
export const TABLE = {
  DEFAULT_PAGE_SIZE: 20,
  PAGE_SIZE_OPTIONS: [10, 20, 50, 100],
} as const;

/**
 * Infinite scroll settings
 */
export const INFINITE_SCROLL = {
  INITIAL_LOAD: 20,
  LOAD_MORE: 20,
  THRESHOLD: 200, // Distance from bottom to trigger load more (pixels)
} as const;

/**
 * File size limits (in bytes)
 */
export const FILE_SIZE = {
  MAX_UPLOAD: 10 * 1024 * 1024, // 10MB
  MAX_IMAGE: 5 * 1024 * 1024, // 5MB
  MAX_VIDEO: 50 * 1024 * 1024, // 50MB
} as const;

/**
 * Supported file types
 */
export const FILE_TYPES = {
  IMAGES: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
  DOCUMENTS: [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  VIDEOS: ['video/mp4', 'video/webm', 'video/ogg'],
  AUDIOS: ['audio/mp3', 'audio/wav', 'audio/ogg'],
} as const;
