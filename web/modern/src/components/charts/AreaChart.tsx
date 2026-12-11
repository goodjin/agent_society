import React from 'react';
import {
  AreaChart as RechartsAreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { useChartTheme } from '../../hooks/useChartTheme';

interface DataPoint {
  [key: string]: string | number | undefined;
}

interface AreaChartProps {
  data: DataPoint[];
  areas: {
    dataKey: string;
    name: string;
    color?: string;
    fillOpacity?: number;
    strokeWidth?: number;
  }[];
  xAxisKey: string;
  width?: string | number;
  height?: number;
  showGrid?: boolean;
  showLegend?: boolean;
  showTooltip?: boolean;
  stackId?: string;
  className?: string;
}

const AreaChart: React.FC<AreaChartProps> = ({
  data,
  areas,
  xAxisKey,
  width = '100%',
  height = 300,
  showGrid = true,
  showLegend = true,
  showTooltip = true,
  stackId,
  className = '',
}) => {
  const chartTheme = useChartTheme();
  const defaultColors = [
    '#3b82f6',
    '#10b981',
    '#f59e0b',
    '#ef4444',
    '#8b5cf6',
    '#ec4899',
  ];

  // 计算容器样式，确保 ResponsiveContainer 不会溢出
  const containerStyle: React.CSSProperties = {
    width: typeof width === 'number' ? `${width}px` : width,
    height: typeof height === 'number' ? `${height}px` : height,
    position: 'relative',
  };

  return (
    <div className={className} style={containerStyle}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsAreaChart data={data}>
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
                borderRadius: '12px',
              }}
              itemStyle={{ color: chartTheme.tooltipText }}
            />
          )}
          {showLegend && (
            <Legend wrapperStyle={{ color: chartTheme.legendColor }} />
          )}
          {areas.map((area, index) => (
            <Area
              key={area.dataKey}
              type="monotone"
              dataKey={area.dataKey}
              name={area.name}
              stroke={area.color || defaultColors[index % defaultColors.length]}
              fill={area.color || defaultColors[index % defaultColors.length]}
              fillOpacity={area.fillOpacity || 0.3}
              strokeWidth={area.strokeWidth || 2}
              stackId={stackId}
            />
          ))}
        </RechartsAreaChart>
      </ResponsiveContainer>
    </div>
  );
};

export default AreaChart;
