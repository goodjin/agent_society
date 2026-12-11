import { useState, useEffect } from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { getPrimaryChartColor } from '../charts/chartColors';

interface DataPoint {
  timestamp: number;
  value: number;
}

interface MetricChartProps {
  title: string;
  metricType: 'cpu' | 'memory' | 'disk' | 'network';
  height?: number;
}

export function MetricChart({ title, metricType, height = 200 }: MetricChartProps) {
  const [data, setData] = useState<DataPoint[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // 模拟获取历史数据
  useEffect(() => {
    const fetchHistoricalData = async () => {
      try {
        setIsLoading(true);
        // TODO: 替换为实际的 API 调用
        // const response = await fetch(`/api/monitoring/history/${metricType}`);
        // const result = await response.json();

        // 模拟历史数据
        const now = Date.now();
        const mockData: DataPoint[] = Array.from({ length: 20 }, (_, i) => ({
          timestamp: now - (20 - i) * 60000, // 每 60 秒一个数据点
          value: Math.random() * 100,
        }));
        setData(mockData);
      } catch (error) {
        console.error(`Failed to fetch ${metricType} history:`, error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchHistoricalData();
  }, [metricType]);

  // 计算趋势
  const calculateTrend = () => {
    if (data.length < 2) return null;
    const recent = data.slice(-5);
    const avgRecent = recent.reduce((sum, d) => sum + d.value, 0) / recent.length;
    const avgPrevious = data.slice(-10, -5).reduce((sum, d) => sum + d.value, 0) / 5;
    return avgRecent > avgPrevious ? 'up' : 'down';
  };

  const trend = calculateTrend();
  const currentValue = data.length > 0 ? data[data.length - 1].value : 0;

  // 简单的 SVG 图表渲染
  const renderChart = () => {
    if (data.length === 0) return null;

    const width = 600;
    const chartHeight = height - 40; // 留出空间给标签
    const padding = 10;
    const maxValue = Math.max(...data.map((d) => d.value), 100);

    // Use CSS variables for theme-aware colors
    const gridColor = 'var(--color-gray-200)';
    const lineColor = getPrimaryChartColor(false); // Will be updated to use theme

    const points = data
      .map((point, index) => {
        const x = (index / (data.length - 1)) * (width - 2 * padding) + padding;
        const y = chartHeight - (point.value / maxValue) * (chartHeight - 2 * padding) - padding;
        return `${x},${y}`;
      })
      .join(' ');

    return (
      <svg width="100%" height={chartHeight} viewBox={`0 0 ${width} ${chartHeight}`}>
        {/* 网格线 */}
        {[0, 25, 50, 75, 100].map((level) => (
          <line
            key={level}
            x1="0"
            y1={chartHeight - (level / 100) * (chartHeight - 2 * padding) - padding}
            x2={width}
            y2={chartHeight - (level / 100) * (chartHeight - 2 * padding) - padding}
            stroke={gridColor}
            strokeWidth="1"
          />
        ))}
        {/* 数据线 */}
        <polyline
          points={points}
          fill="none"
          stroke={lineColor}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* 数据点 */}
        {data.map((point, index) => {
          const x = (index / (data.length - 1)) * (width - 2 * padding) + padding;
          const y = chartHeight - (point.value / maxValue) * (chartHeight - 2 * padding) - padding;
          return (
            <circle
              key={index}
              cx={x}
              cy={y}
              r="3"
              fill={lineColor}
              className="hover:r-5 transition-all"
            />
          );
        })}
      </svg>
    );
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-md shadow-sm border border-gray-200 dark:border-gray-700 p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
        <div className="flex items-center space-x-2">
          {trend === 'up' ? (
            <TrendingUp className="w-4 h-4 text-green-600" />
          ) : trend === 'down' ? (
            <TrendingDown className="w-4 h-4 text-green-600" />
          ) : null}
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
            {currentValue.toFixed(1)}%
          </span>
        </div>
      </div>
      {isLoading ? (
        <div className="flex items-center justify-center" style={{ height }}>
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
        </div>
      ) : (
        <div>{renderChart()}</div>
      )}
      <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400 mt-2">
        <span>20 分钟前</span>
        <span>现在</span>
      </div>
    </div>
  );
}
