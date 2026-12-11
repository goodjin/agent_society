import type { Artifact } from '../types';

/**
 * Mock artifact data for development and testing
 */
export const mockArtifacts: Artifact[] = [
  {
    id: 'artifact-001',
    name: 'system-design.pdf',
    type: 'document',
    content: 'System design document with architecture diagrams',
    size: 2048576,
    createdAt: new Date('2024-01-28T10:00:00Z'),
  },
  {
    id: 'artifact-002',
    name: 'api-spec.yaml',
    type: 'config',
    content: 'OpenAPI specification for REST API',
    size: 16384,
    createdAt: new Date('2024-01-29T14:30:00Z'),
  },
  {
    id: 'artifact-003',
    name: 'performance-report.html',
    type: 'report',
    content: 'Performance analysis report with charts',
    size: 524288,
    createdAt: new Date('2024-01-30T11:00:00Z'),
  },
  {
    id: 'artifact-004',
    name: 'test-results.json',
    type: 'data',
    content: 'JSON test results with coverage metrics',
    size: 8192,
    createdAt: new Date('2024-01-31T09:15:00Z'),
  },
  {
    id: 'artifact-005',
    name: 'security-scan.txt',
    type: 'log',
    content: 'Security vulnerability scan results',
    size: 4096,
    createdAt: new Date('2024-02-01T08:00:00Z'),
  },
  {
    id: 'artifact-006',
    name: 'deployment-config.yml',
    type: 'config',
    content: 'Kubernetes deployment configuration',
    size: 2048,
    createdAt: new Date('2024-02-01T10:30:00Z'),
  },
  {
    id: 'artifact-007',
    name: 'user-manual.docx',
    type: 'document',
    content: 'User manual with step-by-step instructions',
    size: 1048576,
    createdAt: new Date('2024-02-01T12:00:00Z'),
  },
  {
    id: 'artifact-008',
    name: 'code-review.md',
    type: 'document',
    content: 'Code review comments and suggestions',
    size: 12288,
    createdAt: new Date('2024-01-30T16:00:00Z'),
  },
  {
    id: 'artifact-009',
    name: 'database-schema.sql',
    type: 'code',
    content: 'SQL database schema definition',
    size: 32768,
    createdAt: new Date('2024-01-29T13:00:00Z'),
  },
  {
    id: 'artifact-010',
    name: 'metrics-dashboard.png',
    type: 'image',
    content: 'Screenshot of metrics dashboard',
    size: 524288,
    createdAt: new Date('2024-02-01T14:00:00Z'),
  },
  {
    id: 'artifact-011',
    name: 'research-paper.pdf',
    type: 'document',
    content: 'AI research paper with findings',
    size: 3145728,
    createdAt: new Date('2024-01-31T15:00:00Z'),
  },
  {
    id: 'artifact-012',
    name: 'docker-compose.yml',
    type: 'config',
    content: 'Docker compose configuration',
    size: 1024,
    createdAt: new Date('2024-02-01T11:00:00Z'),
  },
];

export const mockArtifactTypes = [
  'document',
  'config',
  'code',
  'data',
  'report',
  'log',
  'image',
  'video',
  'audio',
];

export const mockArtifactStats = {
  total: 12,
  byType: {
    document: 4,
    config: 3,
    code: 1,
    data: 1,
    report: 1,
    log: 1,
    image: 1,
  },
  totalSize: 7434240, // ~7.1 MB
  averageSize: 619520,
};
