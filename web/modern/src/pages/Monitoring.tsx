import { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  HardDrive,
  Network,
  RefreshCw,
  Timer,
} from 'lucide-react';
import { ResourceCard } from '../components/monitoring/ResourceCard';
import { AreaChart, BarChart } from '../components/charts';
import {
  buildMonitoringViewState,
  formatMetricValue,
  useRuntimeHealth,
} from '../hooks/useMetrics';
import type { RuntimeFailure, RuntimeHealthSummary } from '../hooks/useMetrics';

const statusLabels = {
  healthy: '健康',
  degraded: '降级',
  unavailable: '不可用',
};

function valueOrZero(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function statusClass(status: string) {
  if (status === 'healthy' || status === 'available') {
    return 'bg-green-50 text-green-700 border-green-200';
  }
  if (status === 'missing' || status === 'degraded') {
    return 'bg-yellow-50 text-yellow-800 border-yellow-200';
  }
  return 'bg-red-50 text-red-700 border-red-200';
}

function MetricTile({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return (
    <div className="border border-gray-200 rounded-md bg-white p-4">
      <div className="text-sm text-gray-500">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-gray-900">{value}</div>
      <div className="mt-1 text-xs text-gray-500">{note}</div>
    </div>
  );
}

function FailureList({ failures }: { failures: RuntimeFailure[] }) {
  if (failures.length === 0) {
    return (
      <div className="border border-gray-200 rounded-md bg-white p-6 text-center text-sm text-gray-500">
        暂无最近失败
      </div>
    );
  }

  return (
    <div className="border border-gray-200 rounded-md bg-white divide-y divide-gray-100">
      {failures.map(failure => (
        <div key={failure.id} className="p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-gray-900">
              {failure.source}
            </span>
            <span className="text-xs text-gray-500">{failure.timestamp}</span>
          </div>
          <p className="mt-1 text-sm text-gray-700">
            {failure.summary || '无安全摘要'}
          </p>
        </div>
      ))}
    </div>
  );
}

function BaselinePanel({ summary }: { summary: RuntimeHealthSummary }) {
  const baseline = summary.baseline;
  const report = baseline.report;
  const latency = report?.metrics?.latency;
  const throughput = report?.metrics?.throughput;
  const concurrency = report?.metrics?.concurrency;

  return (
    <div className="border border-gray-200 rounded-md bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-900">测试基线指标</h2>
        <span
          className={`border rounded-full px-3 py-1 text-xs ${statusClass(baseline.status)}`}
        >
          {baseline.status === 'available'
            ? '已读取'
            : baseline.status === 'missing'
              ? '缺失'
              : '不可用'}
        </span>
      </div>
      {report ? (
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
          <MetricTile
            label="基线延迟"
            value={formatMetricValue(latency?.averageMs, 'ms')}
            note={`阈值 ${formatMetricValue(report.thresholds?.maxAverageLatencyMs, 'ms')}`}
          />
          <MetricTile
            label="基线吞吐"
            value={formatMetricValue(throughput?.messagesPerSecond, ' msg/s')}
            note={`阈值 ${formatMetricValue(report.thresholds?.minThroughputMessagesPerSecond, ' msg/s')}`}
          />
          <MetricTile
            label="并发智能体"
            value={formatMetricValue(concurrency?.agentCount)}
            note={
              report.passed
                ? '最近基线通过'
                : `失败 ${report.failures?.length || 0} 项`
            }
          />
        </div>
      ) : (
        <p className="mt-4 text-sm text-gray-600">
          {baseline.message || '暂无性能基线报告。'}
        </p>
      )}
    </div>
  );
}

export function Monitoring() {
  const [autoRefresh, setAutoRefresh] = useState(true);
  const refreshMs = autoRefresh ? 5000 : false;
  const { data, error, isLoading, isFetching, refetch } = useRuntimeHealth(
    refreshMs || 0
  );
  const viewState = buildMonitoringViewState(isLoading, error, data);

  const throughputData = useMemo(() => {
    if (!data) {
      return [{ time: '当前', messages: 0, errors: 0 }];
    }
    return [
      {
        time: '当前',
        messages: data.messages.throughputPerSecond,
        errors: data.performance.errorCount,
      },
    ];
  }, [data]);

  const latencyData = useMemo(() => {
    if (!data) {
      return [
        { range: '运行态', latency: 0 },
        { range: '测试基线', latency: 0 },
      ];
    }
    return [
      { range: '运行态', latency: valueOrZero(data.messages.averageLatencyMs) },
      {
        range: '测试基线',
        latency: valueOrZero(data.baseline.report?.metrics?.latency?.averageMs),
      },
    ];
  }, [data]);

  const statusText =
    viewState === 'error'
      ? '采样失败'
      : viewState === 'loading'
        ? '加载中'
        : data
          ? statusLabels[data.status]
          : '无数据';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center space-x-3">
          <Activity className="w-6 h-6 text-blue-600" />
          <div>
            <h1 className="text-2xl font-bold text-gray-900">监控分析</h1>
            <p className="text-sm text-gray-500">
              当前运行态指标和测试基线分开展示，缺失指标会显示明确状态。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`border rounded-full px-3 py-1 text-sm ${statusClass(data?.status || viewState)}`}
          >
            {statusText}
          </span>
          <label className="flex items-center space-x-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={e => setAutoRefresh(e.target.checked)}
              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <span>自动刷新</span>
          </label>
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            {isFetching ? '刷新中' : '刷新'}
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-red-200 bg-red-50 rounded-md p-4 text-sm text-red-700">
          健康摘要接口请求失败:{' '}
          {error instanceof Error ? error.message : String(error)}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <ResourceCard
              title="CPU 使用率"
              value={valueOrZero(data.resources.cpu.usage)}
              icon={<Cpu className="w-5 h-5" />}
              unit="%"
              color={data.resources.cpu.usage === null ? 'orange' : 'blue'}
            />
            <ResourceCard
              title="内存使用率"
              value={valueOrZero(data.resources.memory.usage)}
              icon={<Activity className="w-5 h-5" />}
              unit="%"
              color={data.resources.memory.usage === null ? 'orange' : 'green'}
            />
            <ResourceCard
              title="磁盘使用率"
              value={valueOrZero(data.resources.disk.usage)}
              icon={<HardDrive className="w-5 h-5" />}
              unit="%"
              color={data.resources.disk.usage === null ? 'orange' : 'yellow'}
            />
            <ResourceCard
              title="网络延迟"
              value={valueOrZero(data.resources.network.latencyMs)}
              icon={<Network className="w-5 h-5" />}
              unit="ms"
              color={
                data.resources.network.latencyMs === null ? 'orange' : 'purple'
              }
            />
          </div>

          {data.resources.status !== 'available' && (
            <div className="border border-yellow-200 bg-yellow-50 rounded-md p-4 text-sm text-yellow-800">
              资源采样缺失：runtime 暂未暴露 ResourceMonitor 历史采样。
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <MetricTile
              label="消息总量"
              value={formatMetricValue(data.messages.total)}
              note="runtime 已观测消息"
            />
            <MetricTile
              label="消息吞吐"
              value={formatMetricValue(
                data.messages.throughputPerSecond,
                ' msg/s'
              )}
              note={
                data.performance.status === 'available'
                  ? '运行态 HTTP/APM 采样'
                  : '采样缺失'
              }
            />
            <MetricTile
              label="平均延迟"
              value={formatMetricValue(data.messages.averageLatencyMs, 'ms')}
              note="当前运行态指标"
            />
            <MetricTile
              label="错误计数"
              value={formatMetricValue(data.errors.total)}
              note="错误事件 + 失败任务"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-md shadow-sm border border-gray-200 p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">
                消息吞吐与错误
              </h3>
              <AreaChart
                data={throughputData}
                areas={[
                  { dataKey: 'messages', name: 'msg/s', color: '#10b981' },
                  { dataKey: 'errors', name: '错误数', color: '#ef4444' },
                ]}
                xAxisKey="time"
                height={280}
              />
            </div>
            <div className="bg-white rounded-md shadow-sm border border-gray-200 p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">
                运行态延迟与测试基线
              </h3>
              <BarChart
                data={latencyData}
                bars={[
                  { dataKey: 'latency', name: '平均延迟 ms', color: '#3b82f6' },
                ]}
                xAxisKey="range"
                height={280}
              />
            </div>
          </div>

          <BaselinePanel summary={data} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
                <AlertCircle className="w-5 h-5 mr-2 text-orange-600" />
                最近失败
              </h2>
              <FailureList failures={data.errors.recent} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
                <CheckCircle2 className="w-5 h-5 mr-2 text-green-600" />
                任务可用性
              </h2>
              <div className="grid grid-cols-2 gap-4">
                <MetricTile
                  label="任务总数"
                  value={formatMetricValue(data.tasks.total)}
                  note="TaskStateManager"
                />
                <MetricTile
                  label="进行中"
                  value={formatMetricValue(data.tasks.active)}
                  note="pending/running/paused"
                />
                <MetricTile
                  label="已完成"
                  value={formatMetricValue(data.tasks.completed)}
                  note="completed"
                />
                <MetricTile
                  label="成功率"
                  value={formatMetricValue(data.tasks.successRate, '%')}
                  note="completed / terminal"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-gray-500">
            <Timer className="w-4 h-4" />
            采样时间: {data.generatedAt}
          </div>
        </>
      )}

      {!data && !error && !isLoading && (
        <div className="border border-gray-200 rounded-md bg-white p-8 text-center text-gray-500">
          暂无监控数据
        </div>
      )}
    </div>
  );
}
