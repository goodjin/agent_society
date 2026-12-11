import React from 'react';
import {
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { useChartTheme } from '../../hooks/useChartTheme';
import { getChartColors } from './chartColors';

interface DataPoint {
  name: string;
  value: number;
  color?: string;
}

interface PieChartProps {
  data: DataPoint[];
  width?: string | number;
  height?: number;
  showLegend?: boolean;
  showTooltip?: boolean;
  innerRadius?: number;
  outerRadius?: number;
  className?: string;
  legendHeight?: number;
}

// Move colors outside component to avoid recreation on every render
const getDefaultColors = () => getChartColors(false);

const PieChart: React.FC<PieChartProps> = ({
  data,
  width = '100%',
  height,
  showLegend = true,
  showTooltip = true,
  innerRadius = 0,
  outerRadius = 80,
  className = '',
  legendHeight = 36,
}) => {
  const chartTheme = useChartTheme();
  const defaultColors = getDefaultColors();

  const renderCustomizedLabel = ({
    cx,
    cy,
    midAngle,
    innerRadius,
    outerRadius,
    percent,
  }: any) => {
    const RADIAN = Math.PI / 180;
    const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
    const x = cx + radius * Math.cos(-midAngle * RADIAN);
    const y = cy + radius * Math.sin(-midAngle * RADIAN);

    if (percent < 0.05) return null;

    return (
      <text
        x={x}
        y={y}
        fill="white"
        textAnchor={x > cx ? 'start' : 'end'}
        dominantBaseline="central"
        fontSize={12}
        fontWeight="bold"
        style={{ textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}
      >
        {`${(percent * 100).toFixed(0)}%`}
      </text>
    );
  };

  const containerHeight = height || 300;
  const containerStyle: React.CSSProperties = {
    width: typeof width === 'number' ? `${width}px` : width,
    height: typeof containerHeight === 'number' ? `${containerHeight}px` : containerHeight,
    position: 'relative',
  };

  // Improved radius calculation
  const availableHeight = containerHeight - (showLegend ? legendHeight : 0) - 20;
  const containerWidth = typeof width === 'number' ? width : (width === '100%' ? 400 : 400);
  const availableWidth = containerWidth - 20;

  const calculateRadius = (
    containerW: number,
    containerH: number,
    defaultR: number
  ): number => {
    const maxRadius = Math.min(containerW, containerH) / 2;
    const minRadius = 20;

    if (maxRadius < minRadius) {
      return minRadius;
    }

    if (defaultR > maxRadius) {
      return maxRadius;
    }

    return defaultR;
  };

  const calculatedRadius = calculateRadius(availableWidth, availableHeight, outerRadius);

  return (
    <div className={className} style={containerStyle}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsPieChart>
          <Pie
            data={data}
            cx="50%"
            cy={showLegend ? "45%" : "50%"}
            labelLine={false}
            label={renderCustomizedLabel}
            outerRadius={calculatedRadius}
            innerRadius={innerRadius}
            fill="#8884d8"
            paddingAngle={2}
            dataKey="value"
          >
            {data.map((entry, index) => (
              <Cell
                key={`cell-${index}`}
                fill={
                  entry.color || defaultColors[index % defaultColors.length]
                }
              />
            ))}
          </Pie>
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
            <Legend
              wrapperStyle={{ color: chartTheme.legendColor }}
              verticalAlign="bottom"
              height={legendHeight}
            />
          )}
        </RechartsPieChart>
      </ResponsiveContainer>
    </div>
  );
};

export default PieChart;
