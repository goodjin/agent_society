import React from 'react';
import {
  LineChart as RechartsLineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { useChartTheme } from '../../hooks/useChartTheme';
import { getChartColors } from './chartColors';

interface DataPoint {
  [key: string]: string | number | undefined;
}

interface LineChartProps {
  data: DataPoint[];
  lines: {
    dataKey: string;
    name: string;
    color?: string;
    strokeWidth?: number;
  }[];
  xAxisKey: string;
  width?: string | number;
  height?: number;
  showGrid?: boolean;
  showLegend?: boolean;
  showTooltip?: boolean;
  className?: string;
}

// Move colors outside component to avoid recreation on every render
const getDefaultColors = () => getChartColors(false);

const LineChart: React.FC<LineChartProps> = ({
  data,
  lines,
  xAxisKey,
  width = '100%',
  height,
  showGrid = true,
  showLegend = true,
  showTooltip = true,
  className = '',
}) => {
  const chartTheme = useChartTheme();
  const defaultColors = getDefaultColors();

  const containerHeight = height || 300;
  const containerStyle: React.CSSProperties = {
    width: typeof width === 'number' ? `${width}px` : width,
    height: typeof containerHeight === 'number' ? `${containerHeight}px` : containerHeight,
    position: 'relative',
  };

  return (
    <div className={className} style={containerStyle}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsLineChart data={data}>
          {showGrid && <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.gridColor} />}
          <XAxis
            dataKey={xAxisKey}
            stroke={chartTheme.axisColor}
            tick={{ fill: chartTheme.axisColor }}
          />
          <YAxis stroke={chartTheme.axisColor} tick={{ fill: chartTheme.axisColor }} />
          {showTooltip && (
            <Tooltip
              contentStyle={{
                backgroundColor: chartTheme.tooltipBg,
                border: `1px solid ${chartTheme.tooltipBorder}`,
                borderRadius: 'var(--radius-lg)',
              }}
              itemStyle={{ color: chartTheme.tooltipText }}
            />
          )}
          {showLegend && (
            <Legend wrapperStyle={{ color: chartTheme.legendColor }} />
          )}
          {lines.map((line, index) => (
            <Line
              key={line.dataKey}
              type="monotone"
              dataKey={line.dataKey}
              name={line.name}
              stroke={line.color || defaultColors[index % defaultColors.length]}
              strokeWidth={line.strokeWidth || 2}
              dot={{ fill: line.color || defaultColors[index % defaultColors.length], r: 4 }}
              activeDot={{ r: 6 }}
            />
          ))}
        </RechartsLineChart>
      </ResponsiveContainer>
    </div>
  );
};

export default LineChart;
