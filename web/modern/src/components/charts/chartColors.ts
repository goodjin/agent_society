/**
 * Unified chart colors
 * Used across all chart components (LineChart, BarChart, PieChart, AreaChart)
 */

import { LIGHT_THEME, DARK_THEME } from '../../constants/theme';

/**
 * Default chart colors for light mode
 */
export const CHART_COLORS = [
  LIGHT_THEME.primary[500],  // #3b82f6 - blue
  '#22c55e',                  // green
  '#f59e0b',                  // orange/yellow
  '#ef4444',                  // red
  '#8b5cf6',                  // purple
  '#ec4899',                  // pink
  '#06b6d4',                  // cyan
  '#f97316',                  // orange
] as const;

/**
 * Chart colors for dark mode
 */
export const CHART_COLORS_DARK = [
  DARK_THEME.primary[500],    // #2563eb - blue (darker for dark mode)
  '#4ade80',                  // green (lighter for dark mode)
  '#fbbf24',                  // yellow (lighter for dark mode)
  '#f87171',                  // red (lighter for dark mode)
  '#a78bfa',                  // purple (lighter for dark mode)
  '#f472b6',                  // pink (lighter for dark mode)
  '#22d3ee',                  // cyan (lighter for dark mode)
  '#fb923c',                  // orange (lighter for dark mode)
] as const;

/**
 * Get chart colors based on theme
 */
export const getChartColors = (isDark: boolean): readonly string[] => {
  return isDark ? CHART_COLORS_DARK : CHART_COLORS;
};

/**
 * Chart color for single metric (primary color based on theme)
 */
export const getPrimaryChartColor = (isDark: boolean): string => {
  return isDark ? DARK_THEME.primary[500] : LIGHT_THEME.primary[500];
};
