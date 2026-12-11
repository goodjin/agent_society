import type { SystemMetrics, PerformanceMetrics, AgentMetrics } from '../hooks/useMetrics';

/**
 * Mock system metrics for development and testing
 */
export const mockSystemMetrics: SystemMetrics = {
  cpu: {
    usage: 45.2,
    cores: 8,
  },
  memory: {
    used: 8.2,
    total: 16,
    percentage: 51.25,
  },
  agents: {
    total: 8,
    active: 5,
    busy: 1,
    inactive: 1,
  },
  tasks: {
    total: 10,
    pending: 3,
    inProgress: 2,
    completed: 3,
    failed: 1,
  },
  messages: {
    total: 15234,
    throughput: 125,
  },
};

/**
 * Mock performance metrics
 */
export const mockPerformanceMetrics: PerformanceMetrics = {
  responseTime: 145,
  throughput: 95,
  errorRate: 0.02,
  uptime: 99.95,
};

/**
 * Mock agent-specific metrics
 */
export const mockAgentMetrics: AgentMetrics[] = [
  {
    agentId: 'agent-001',
    agentName: 'Coordinator',
    tasksCompleted: 245,
    tasksFailed: 3,
    averageResponseTime: 120,
    uptime: 99.8,
    lastActivity: '2024-02-01T14:30:00Z',
  },
  {
    agentId: 'agent-002',
    agentName: 'Research Assistant',
    tasksCompleted: 189,
    tasksFailed: 5,
    averageResponseTime: 350,
    uptime: 98.5,
    lastActivity: '2024-02-01T14:15:00Z',
  },
  {
    agentId: 'agent-003',
    agentName: 'Code Generator',
    tasksCompleted: 312,
    tasksFailed: 8,
    averageResponseTime: 280,
    uptime: 99.2,
    lastActivity: '2024-02-01T14:28:00Z',
  },
  {
    agentId: 'agent-004',
    agentName: 'Data Analyst',
    tasksCompleted: 156,
    tasksFailed: 2,
    averageResponseTime: 420,
    uptime: 99.5,
    lastActivity: '2024-02-01T14:10:00Z',
  },
  {
    agentId: 'agent-005',
    agentName: 'Content Writer',
    tasksCompleted: 98,
    tasksFailed: 1,
    averageResponseTime: 190,
    uptime: 95.2,
    lastActivity: '2024-01-31T18:00:00Z',
  },
  {
    agentId: 'agent-006',
    agentName: 'Test Runner',
    tasksCompleted: 423,
    tasksFailed: 12,
    averageResponseTime: 95,
    uptime: 99.9,
    lastActivity: '2024-02-01T14:25:00Z',
  },
  {
    agentId: 'agent-007',
    agentName: 'Security Scanner',
    tasksCompleted: 67,
    tasksFailed: 0,
    averageResponseTime: 580,
    uptime: 92.1,
    lastActivity: '2024-02-01T07:30:00Z',
  },
  {
    agentId: 'agent-008',
    agentName: 'DevOps Helper',
    tasksCompleted: 201,
    tasksFailed: 4,
    averageResponseTime: 165,
    uptime: 99.7,
    lastActivity: '2024-02-01T14:20:00Z',
  },
];

/**
 * Mock historical metrics data for charts
 */
export const mockHistoricalMetrics = {
  cpu: [
    { timestamp: '2024-02-01T09:00:00Z', value: 35.2 },
    { timestamp: '2024-02-01T10:00:00Z', value: 42.1 },
    { timestamp: '2024-02-01T11:00:00Z', value: 48.5 },
    { timestamp: '2024-02-01T12:00:00Z', value: 52.3 },
    { timestamp: '2024-02-01T13:00:00Z', value: 45.8 },
    { timestamp: '2024-02-01T14:00:00Z', value: 45.2 },
  ],
  memory: [
    { timestamp: '2024-02-01T09:00:00Z', value: 7.8 },
    { timestamp: '2024-02-01T10:00:00Z', value: 8.1 },
    { timestamp: '2024-02-01T11:00:00Z', value: 8.5 },
    { timestamp: '2024-02-01T12:00:00Z', value: 8.3 },
    { timestamp: '2024-02-01T13:00:00Z', value: 8.0 },
    { timestamp: '2024-02-01T14:00:00Z', value: 8.2 },
  ],
  responseTime: [
    { timestamp: '2024-02-01T09:00:00Z', value: 132 },
    { timestamp: '2024-02-01T10:00:00Z', value: 145 },
    { timestamp: '2024-02-01T11:00:00Z', value: 158 },
    { timestamp: '2024-02-01T12:00:00Z', value: 142 },
    { timestamp: '2024-02-01T13:00:00Z', value: 138 },
    { timestamp: '2024-02-01T14:00:00Z', value: 145 },
  ],
  throughput: [
    { timestamp: '2024-02-01T09:00:00Z', value: 88 },
    { timestamp: '2024-02-01T10:00:00Z', value: 92 },
    { timestamp: '2024-02-01T11:00:00Z', value: 98 },
    { timestamp: '2024-02-01T12:00:00Z', value: 95 },
    { timestamp: '2024-02-01T13:00:00Z', value: 93 },
    { timestamp: '2024-02-01T14:00:00Z', value: 95 },
  ],
};
