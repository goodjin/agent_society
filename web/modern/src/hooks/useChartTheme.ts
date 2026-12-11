import { useTheme } from './useTheme';

/**
 * Chart theme colors based on current light/dark mode
 * Used by Recharts components (LineChart, BarChart, PieChart, AreaChart)
 */
export const useChartTheme = () => {
  const { isDark } = useTheme();

  return {
    // Grid and axis colors
    gridColor: isDark ? '#374151' : '#e5e7eb',
    axisColor: isDark ? '#9ca3af' : '#6b7280',

    // Tooltip colors
    tooltipBg: isDark ? '#1f2937' : '#ffffff',
    tooltipBorder: isDark ? '#374151' : '#e5e7eb',
    tooltipText: isDark ? '#f3f4f6' : '#1f2937',

    // Legend color
    legendColor: isDark ? '#f3f4f6' : '#1f2937',
  };
};
