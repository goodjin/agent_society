/**
 * Task-related type definitions for frontend
 */

import type { AgentStatus } from '../../types';

/**
 * Task status
 */
export type TaskStatus = 'active' | 'completed' | 'terminated' | 'failed' | 'pending';

/**
 * Artifact reference
 */
export interface ArtifactRef {
  id: string;
  type: string;
  filename?: string;
  size?: number;
  createdAt: string;
}

/**
 * Task information
 */
export interface Task {
  id: string;
  name: string;
  description: string;
  objective?: string;
  status: TaskStatus;
  createdAt: string;
  completedAt: string | null;
  agentId: string;
  agentName: string;
  customName?: string | null;
  roleId: string;
  roleName: string;
  artifactsCount: number;
  artifacts: ArtifactRef[];
  messageCount: number;
  taskBrief?: {
    taskId: string;
    objective: string;
    context?: string;
    constraints?: string[];
    deliverables?: string[];
  } | null;
}

/**
 * Task detail with additional information
 */
export interface TaskDetail extends Task {
  messages: TaskMessage[];
  workspacePath: string | null;
  dataDirId: string | null;
  dataDirPath: string | null;
}

/**
 * Task creation input
 */
export interface CreateTaskInput {
  roleId: string;
  objective: string;
  context?: string;
  constraints?: string[];
  deliverables?: string[];
  dataDirId?: string;
}

/**
 * Task resend input
 */
export interface ResendTaskInput {
  additionalPrompt?: string;
}

/**
 * Message in conversation
 */
export interface TaskMessage {
  id: string;
  from: string;
  to: string;
  payload: unknown;
  taskId?: string | null;
  createdAt: string;
}

/**
 * Task state
 */
export interface TaskState {
  taskId: string;
  status: TaskStatus;
  dataDirId?: string;
  dataDirPath?: string;
  createdAt: string;
  updatedAt: string;
}
