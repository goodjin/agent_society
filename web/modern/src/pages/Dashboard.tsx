import React from 'react';
import type { DashboardStats, ActivityEvent } from '../types/agent';
import { Card } from '../components/common/Card';
import {
  LineChart,
  BarChart,
  PieChart,
  AreaChart,
  MetricCard,
} from '../components/charts';
import { Activity, Users, CheckCircle, Clock } from 'lucide-react';
import { formatRelativeTime } from '../utils/format';

export const Dashboard: React.FC = () => {
  // 模拟数据 - 后续从API获取
  const stats: DashboardStats = {
    totalAgents: 24,
    activeAgents: 18,
    totalTasks: 156,
    completedTasks: 142,
    successRate: 91.0,
    avgResponseTime: 2.3,
  };

  // 任务完成率趋势数据
  const taskCompletionTrend = [
    { date: '01-25', completed: 12, total: 15 },
    { date: '01-26', completed: 18, total: 20 },
    { date: '01-27', completed: 15, total: 18 },
    { date: '01-28', completed: 22, total: 25 },
    { date: '01-29', completed: 19, total: 22 },
    { date: '01-30', completed: 25, total: 28 },
    { date: '01-31', completed: 31, total: 34 },
  ];

  // 智能体活跃度数据
  const agentActivityData = [
    { name: 'Agent-001', tasks: 45, hours: 8.5 },
    { name: 'Agent-002', tasks: 38, hours: 7.2 },
    { name: 'Agent-003', tasks: 52, hours: 9.1 },
    { name: 'Agent-004', tasks: 29, hours: 5.8 },
    { name: 'Agent-005', tasks: 41, hours: 7.9 },
    { name: 'Agent-006', tasks: 35, hours: 6.5 },
  ];

  // 系统资源使用率数据
  const resourceUsageData = [
    { time: '00:00', cpu: 35, memory: 42 },
    { time: '04:00', cpu: 28, memory: 38 },
    { time: '08:00', cpu: 52, memory: 55 },
    { time: '12:00', cpu: 68, memory: 62 },
    { time: '16:00', cpu: 75, memory: 58 },
    { time: '20:00', cpu: 45, memory: 48 },
    { time: '24:00', cpu: 32, memory: 40 },
  ];

  // 智能体状态分布
  const agentStatusData = [
    { name: '活跃中', value: 18, color: '#10b981' },
    { name: '空闲', value: 4, color: '#3b82f6' },
    { name: '离线', value: 2, color: '#9ca3af' },
  ];

  const activities: ActivityEvent[] = [
    {
      id: '1',
      type: 'task_completed',
      message: '智能体 Agent-001 完成了代码审查任务',
      timestamp: new Date(Date.now() - 300000).toISOString(),
      agentId: 'agent-001',
    },
    {
      id: '2',
      type: 'agent_created',
      message: '新智能体 Agent-025 已创建并上线',
      timestamp: new Date(Date.now() - 900000).toISOString(),
    },
    {
      id: '3',
      type: 'error',
      message: '智能体 Agent-003 遇到网络错误',
      timestamp: new Date(Date.now() - 1800000).toISOString(),
      agentId: 'agent-003',
    },
    {
      id: '4',
      type: 'system_update',
      message: '系统完成了安全更新',
      timestamp: new Date(Date.now() - 3600000).toISOString(),
    },
  ];

  const getEventIcon = (type: ActivityEvent['type']) => {
    const icons = {
      agent_created: '🎉',
      task_completed: '✅',
      error: '❌',
      system_update: '🔄',
    };
    return icons[type];
  };

  const getEventColor = (type: ActivityEvent['type']) => {
    const colors = {
      agent_created:
        'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300',
      task_completed:
        'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300',
      error: 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300',
      system_update:
        'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300',
    };
    return colors[type];
  };

  return (
    <div className="space-y-6">
      {/* 页面标题 */}
      <div>
        <h1 className="text-3xl font-bold text-gray-800 dark:text-white">
          仪表盘
        </h1>
        <p className="text-gray-600 dark:text-gray-400 mt-1">
          系统概览和实时监控
        </p>
      </div>

      {/* 指标卡片 */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="智能体总数"
          value={stats.totalAgents}
          unit="个"
          trend={{ value: 8.5, label: '较上周' }}
          icon={<Users className="w-6 h-6 text-blue-500" />}
        />
        <MetricCard
          title="任务完成率"
          value={stats.successRate}
          unit="%"
          trend={{ value: 3.2, label: '较上周' }}
          icon={
            <CheckCircle className="w-6 h-6 text-green-600 dark:text-green-400" />
          }
        />
        <MetricCard
          title="平均响应时间"
          value={stats.avgResponseTime}
          unit="秒"
          trend={{ value: -12.5, label: '较上周' }}
          icon={<Clock className="w-6 h-6 text-orange-500" />}
        />
        <MetricCard
          title="今日活跃"
          value={stats.activeAgents}
          unit="个"
          trend={{ value: 5.0, label: '较昨日' }}
          icon={<Activity className="w-6 h-6 text-purple-500" />}
        />
      </div>

      {/* 图表区域 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title="任务完成率趋势">
          <AreaChart
            data={taskCompletionTrend}
            areas={[
              { dataKey: 'completed', name: '已完成任务', color: '#10b981' },
              { dataKey: 'total', name: '总任务数', color: '#3b82f6' },
            ]}
            xAxisKey="date"
            height={300}
          />
        </Card>

        <Card title="智能体状态分布">
          <PieChart
            data={agentStatusData}
            height={300}
            innerRadius={60}
            outerRadius={100}
          />
        </Card>
      </div>

      {/* 第二行图表 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title="智能体活跃度排行">
          <BarChart
            data={agentActivityData}
            bars={[{ dataKey: 'tasks', name: '完成任务数', color: '#8b5cf6' }]}
            xAxisKey="name"
            height={300}
          />
        </Card>

        <Card title="系统资源使用率">
          <LineChart
            data={resourceUsageData}
            lines={[
              { dataKey: 'cpu', name: 'CPU使用率', color: '#ef4444' },
              { dataKey: 'memory', name: '内存使用率', color: '#3b82f6' },
            ]}
            xAxisKey="time"
            height={300}
          />
        </Card>
      </div>

      {/* 最近活动 */}
      <Card title="最近活动">
        <div className="space-y-4">
          {activities.map(activity => (
            <div
              key={activity.id}
              className="flex items-start gap-3 p-3 hover:bg-gray-50 dark:hover:bg-gray-700 rounded-lg transition-colors"
            >
              <div className="flex-shrink-0 w-10 h-10 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-lg">
                {getEventIcon(activity.type)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-medium ${getEventColor(activity.type)}`}
                  >
                    {activity.type.replace('_', ' ')}
                  </span>
                  <span className="text-sm text-gray-500 dark:text-gray-400">
                    {formatRelativeTime(activity.timestamp)}
                  </span>
                </div>
                <p className="text-gray-700 dark:text-gray-300">
                  {activity.message}
                </p>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* 快速操作 */}
      <Card title="快速操作">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <button className="flex flex-col items-center gap-2 p-4 bg-blue-50 dark:bg-blue-900/20 hover:bg-blue-100 dark:hover:bg-blue-900/30 rounded-lg transition-colors">
            <div className="text-2xl">➕</div>
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              创建智能体
            </span>
          </button>
          <button className="flex flex-col items-center gap-2 p-4 bg-green-50 dark:bg-green-900/20 hover:bg-green-100 dark:hover:bg-green-900/30 rounded-lg transition-colors">
            <div className="text-2xl">📝</div>
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              新建任务
            </span>
          </button>
          <button className="flex flex-col items-center gap-2 p-4 bg-purple-50 dark:bg-purple-900/20 hover:bg-purple-100 dark:hover:bg-purple-900/30 rounded-lg transition-colors">
            <div className="text-2xl">📊</div>
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              查看报告
            </span>
          </button>
          <button className="flex flex-col items-center gap-2 p-4 bg-orange-50 dark:bg-orange-900/20 hover:bg-orange-100 dark:hover:bg-orange-900/30 rounded-lg transition-colors">
            <div className="text-2xl">⚙️</div>
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
              系统设置
            </span>
          </button>
        </div>
      </Card>
    </div>
  );
};
