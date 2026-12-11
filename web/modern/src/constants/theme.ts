/**
 * Theme-related constants
 */

/**
 * Available themes
 */
export type ThemeType = 'light' | 'dark' | 'system';

/**
 * Theme modes
 */
export const THEMES: ThemeType[] = ['light', 'dark', 'system'];

/**
 * Light theme colors
 */
export const LIGHT_THEME = {
  primary: {
    50: '#eff6ff',
    100: '#dbeafe',
    200: '#bfdbfe',
    300: '#93c5fd',
    400: '#60a5fa',
    500: '#3b82f6',
    600: '#2563eb',
    700: '#1d4ed8',
    800: '#1e40af',
    900: '#1e3a8a',
  },
  gray: {
    50: '#f9fafb',
    100: '#f3f4f6',
    200: '#e5e7eb',
    300: '#d1d5db',
    400: '#9ca3af',
    500: '#6b7280',
    600: '#4b5563',
    700: '#374151',
    800: '#1f2937',
    900: '#111827',
  },
  success: {
    100: '#d1fae5',
    500: '#10b981',
    900: '#059669',
  },
  warning: {
    100: '#fef3c7',
    500: '#f59e0b',
    900: '#d97706',
  },
  error: {
    100: '#fee2e2',
    500: '#ef4444',
    900: '#dc2626',
  },
  info: {
    100: '#dbeafe',
    500: '#3b82f6',
    900: '#2563eb',
  },
  background: {
    default: '#ffffff',
    paper: '#f9fafb',
    elevated: '#ffffff',
  },
  text: {
    primary: '#111827',
    secondary: '#6b7280',
    disabled: '#9ca3af',
    hint: '#9ca3af',
  },
  divider: '#e5e7eb',
  border: '#e5e7eb',
} as const;

/**
 * Dark theme colors
 */
export const DARK_THEME = {
  primary: {
    50: '#dbeafe',   // Lightest - fixed (was dark)
    100: '#bfdbfe',
    200: '#93c5fd',
    300: '#60a5fa',
    400: '#3b82f6',
    500: '#2563eb',  // Primary - fixed (was #60a5fa)
    600: '#1d4ed8',
    700: '#1e40af',
    800: '#1e3a8a',
    900: '#172554',  // Darkest - fixed (was light)
  },
  gray: {
    50: '#f9fafb',
    100: '#f3f4f6',
    200: '#e5e7eb',
    300: '#d1d5db',
    400: '#9ca3af',
    500: '#6b7280',
    600: '#4b5563',
    700: '#374151',
    800: '#1f2937',
    900: '#111827',
  },
  success: {
    100: '#064e3b',
    500: '#10b981',
    900: '#d1fae5',
  },
  warning: {
    100: '#78350f',
    500: '#f59e0b',
    900: '#fef3c7',
  },
  error: {
    100: '#7f1d1d',
    500: '#ef4444',
    900: '#fee2e2',
  },
  info: {
    100: '#1e3a8a',
    500: '#60a5fa',
    900: '#dbeafe',
  },
  background: {
    default: '#111827',
    paper: '#1f2937',
    elevated: '#374151',
  },
  text: {
    primary: '#f9fafb',
    secondary: '#d1d5db',
    disabled: '#6b7280',
    hint: '#9ca3af',
  },
  divider: '#374151',
  border: '#374151',
} as const;

/**
 * Shadow levels
 * Using modern rgb() syntax to match index.css
 * Per design spec: BASE shadow is 0 1px 3px rgba(0,0,0,0.1)
 */
export const SHADOWS = {
  NONE: 'none',
  BASE: '0 1px 3px rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',  // Matches index.css
  SM: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  MD: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  LG: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  XL: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
  '2XL': '0 25px 50px -12px rgb(0 0 0 / 0.25)',
} as const;

/**
 * Border radius values
 */
export const RADIUS = {
  NONE: '0',
  XS: '0.125rem',   // 2px
  SM: '0.25rem',    // 4px - fixed
  MD: '0.375rem',   // 6px - fixed
  LG: '0.5rem',     // 8px
  XL: '0.75rem',    // 12px
  '2XL': '1rem',    // 16px
  '3XL': '1.5rem',  // 24px - new
  FULL: '9999px',
} as const;

/**
 * Typography variants
 */
export const TYPOGRAPHY = {
  fontFamily: {
    sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
    mono: ['Fira Code', 'Monaco', 'Consolas', 'monospace'],
  },
  fontSize: {
    xs: '0.75rem',
    sm: '0.875rem',
    md: '1rem',
    lg: '1.125rem',
    xl: '1.25rem',
    '2xl': '1.5rem',
    '3xl': '1.875rem',
    '4xl': '2.25rem',
  },
  fontWeight: {
    light: 300,
    normal: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
  },
  lineHeight: {
    tight: 1.25,
    normal: 1.5,
    relaxed: 1.75,
  },
} as const;

/**
 * Color palette aliases
 */
export const COLORS = {
  primary: LIGHT_THEME.primary[500],
  primaryHover: LIGHT_THEME.primary[600],
  primaryLight: LIGHT_THEME.primary[100],
  secondary: LIGHT_THEME.gray[500],
  success: LIGHT_THEME.success[500],
  warning: LIGHT_THEME.warning[500],
  error: LIGHT_THEME.error[500],
  info: LIGHT_THEME.info[500],
} as const;

/**
 * Theme transition settings
 */
export const THEME_TRANSITIONS = {
  duration: {
    shortest: 150,
    shorter: 200,
    short: 250,
    standard: 300,
    complex: 375,
    enteringScreen: 225,
    leavingScreen: 195,
  },
  easing: {
    easeInOut: 'cubic-bezier(0.4, 0, 0.2, 1)',
    easeOut: 'cubic-bezier(0.0, 0, 0.2, 1)',
    easeIn: 'cubic-bezier(0.4, 0, 1, 1)',
    sharp: 'cubic-bezier(0.4, 0, 0.6, 1)',
  },
} as const;

/**
 * Overlay colors
 */
export const OVERLAY = {
  LIGHT: 'rgba(255, 255, 255, 0.8)',
  DARK: 'rgba(0, 0, 0, 0.8)',
} as const;
