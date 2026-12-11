import React from 'react';
import {
  BarChart as RechartsBarChart,
  Bar,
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

interface BarChartProps {
  data: DataPoint[];
  bars: {
    dataKey: string;
    name: string;
    color?: string;
  }[];
  xAxisKey: string;
  width?: string | number;
  height?: number;
  showGrid?: boolean;
  showLegend?: boolean;
  showTooltip?: boolean;
  layout?: 'vertical' | 'horizontal';
  className?: string;
}

// Move colors outside component to avoid recreation on every render
const getDefaultColors = () => getChartColors(false);

const BarChart: React.FC<BarChartProps> = ({
  data,
  bars,
  xAxisKey,
  width = '100%',
  height,
  showGrid = true,
  showLegend = true,
  showTooltip = true,
  layout = 'horizontal',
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
        <RechartsBarChart
          data={data}
          layout={layout === 'vertical' ? 'vertical' : 'horizontal'}
        >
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
          {bars.map((bar, index) => (
            <Bar
              key={bar.dataKey}
              dataKey={bar.dataKey}
              name={bar.name}
              fill={bar.color || defaultColors[index % defaultColors.length]}
              radius={[4, 4, 0, 0]}
            />
          ))}
        </RechartsBarChart>
      </ResponsiveContainer>
    </div>
  );
};

export default BarChart;
