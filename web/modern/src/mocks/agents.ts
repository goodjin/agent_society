import type { Agent } from '../types';

/**
 * Mock agent data for development and testing
 */
export const mockAgents: Agent[] = [
  {
    id: 'agent-001',
    name: 'Coordinator',
    role: 'coordinator',
    status: 'active',
    capabilities: ['task-distribution', 'agent-management', 'monitoring'],
    createdAt: new Date('2024-01-15T10:00:00Z'),
    updatedAt: new Date('2024-02-01T08:30:00Z'),
  },
  {
    id: 'agent-002',
    name: 'Research Assistant',
    role: 'researcher',
    status: 'active',
    capabilities: ['web-search', 'data-analysis', 'report-generation'],
    createdAt: new Date('2024-01-16T14:20:00Z'),
    updatedAt: new Date('2024-02-01T09:15:00Z'),
  },
  {
    id: 'agent-003',
    name: 'Code Generator',
    role: 'developer',
    status: 'busy',
    capabilities: ['code-generation', 'code-review', 'debugging'],
    createdAt: new Date('2024-01-17T11:30:00Z'),
    updatedAt: new Date('2024-02-01T10:45:00Z'),
  },
  {
    id: 'agent-004',
    name: 'Data Analyst',
    role: 'analyst',
    status: 'active',
    capabilities: ['data-processing', 'visualization', 'statistical-analysis'],
    createdAt: new Date('2024-01-18T16:00:00Z'),
    updatedAt: new Date('2024-02-01T11:20:00Z'),
  },
  {
    id: 'agent-005',
    name: 'Content Writer',
    role: 'writer',
    status: 'inactive',
    capabilities: ['content-generation', 'editing', 'translation'],
    createdAt: new Date('2024-01-19T09:00:00Z'),
    updatedAt: new Date('2024-01-31T18:00:00Z'),
  },
  {
    id: 'agent-006',
    name: 'Test Runner',
    role: 'tester',
    status: 'active',
    capabilities: ['test-execution', 'test-generation', 'bug-detection'],
    createdAt: new Date('2024-01-20T13:15:00Z'),
    updatedAt: new Date('2024-02-01T12:00:00Z'),
  },
  {
    id: 'agent-007',
    name: 'Security Scanner',
    role: 'security',
    status: 'error',
    capabilities: ['vulnerability-scan', 'security-audit', 'compliance-check'],
    createdAt: new Date('2024-01-21T10:30:00Z'),
    updatedAt: new Date('2024-02-01T07:30:00Z'),
  },
  {
    id: 'agent-008',
    name: 'DevOps Helper',
    role: 'devops',
    status: 'active',
    capabilities: ['deployment', 'monitoring', 'log-analysis'],
    createdAt: new Date('2024-01-22T15:45:00Z'),
    updatedAt: new Date('2024-02-01T13:15:00Z'),
  },
];

export const mockAgentStats = {
  total: 8,
  active: 5,
  busy: 1,
  inactive: 1,
  error: 1,
  byRole: {
    coordinator: 1,
    researcher: 1,
    developer: 1,
    analyst: 1,
    writer: 1,
    tester: 1,
    security: 1,
    devops: 1,
  },
};
