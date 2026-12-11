// @ts-nocheck
/**
 * Business Metrics Collector
 *
 * Collects and aggregates business metrics including:
 * - Agent counts (total, active, idle)
 * - Task completion rates
 * - Tool execution statistics
 */

import type { BusinessMetricsData } from './types.js';
import type { ModuleLogger } from '../../utils/logger/logger.js';

/**
 * Agent state
 */
type AgentState = 'active' | 'idle' | 'error';

/**
 * Agent record
 */
interface AgentRecord {
  id: string;
  state: AgentState;
  lastActivity: number;
}

/**
 * Task state
 */
type TaskState = 'pending' | 'in_progress' | 'completed' | 'failed';

/**
 * Task record
 */
interface TaskRecord {
  id: string;
  state: TaskState;
  startTime: number;
  endTime?: number;
  agentId?: string;
}

/**
 * Tool execution record
 */
interface ToolExecutionRecord {
  toolName: string;
  timestamp: number;
  duration: number;
  success: boolean;
  agentId: string;
}

/**
 * Business Metrics Collector
 */
export class BusinessMetricsCollector {
  /** @type {ModuleLogger} */
  private log;

  /** @type {Map<string, AgentRecord>} */
  private agents = new Map<string, AgentRecord>();

  /** @type {Map<string, TaskRecord>} */
  private tasks = new Map<string, TaskRecord>();

  /** @type {ToolExecutionRecord[]} */
  private toolExecutions: ToolExecutionRecord[] = [];

  /** @type {number} */
  private maxToolExecutions;

  /** @type {number} */
  private taskTimeout;

  /** @type {NodeJS.Timeout | null} */
  private cleanupInterval: NodeJS.Timeout | null = null;

  /**
   * @param {{logger?: ModuleLogger, maxToolExecutions?: number, taskTimeout?: number}} options
   */
  constructor(options = {}) {
    this.log = options.logger || console;
    this.maxToolExecutions = options.maxToolExecutions || 10000;
    this.taskTimeout = options.taskTimeout || 3600000; // 1 hour
  }

  /**
   * Start the business metrics collector
   * @param {number} cleanupInterval - Interval in ms for cleanup
   */
  start(cleanupInterval = 60000): void {
    if (this.cleanupInterval) {
      void this.log?.warn?.('Business metrics collector already started');
      return;
    }

    this.cleanupInterval = setInterval(() => {
      this._cleanup();
    }, cleanupInterval);

    void this.log?.info?.('Business metrics collector started');
  }

  /**
   * Stop the business metrics collector
   */
  stop(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
      void this.log?.info?.('Business metrics collector stopped');
    }
  }

  /**
   * Register an agent
   * @param {string} agentId
   */
  registerAgent(agentId: string): void {
    this.agents.set(agentId, {
      id: agentId,
      state: 'idle',
      lastActivity: Date.now()
    });

    void this.log?.debug?.('Agent registered', { agentId });
  }

  /**
   * Unregister an agent
   * @param {string} agentId
   */
  unregisterAgent(agentId: string): void {
    this.agents.delete(agentId);
    void this.log?.debug?.('Agent unregistered', { agentId });
  }

  /**
   * Update agent state
   * @param {string} agentId
   * @param {AgentState} state
   */
  updateAgentState(agentId: string, state: AgentState): void {
    const agent = this.agents.get(agentId);
    if (agent) {
      agent.state = state;
      agent.lastActivity = Date.now();
    }
  }

  /**
   * Record agent activity
   * @param {string} agentId
   */
  recordAgentActivity(agentId: string): void {
    const agent = this.agents.get(agentId);
    if (agent) {
      agent.lastActivity = Date.now();
    }
  }

  /**
   * Create a task
   * @param {string} taskId
   * @param {string} agentId
   */
  createTask(taskId: string, agentId?: string): void {
    this.tasks.set(taskId, {
      id: taskId,
      state: 'pending',
      startTime: Date.now(),
      agentId
    });

    void this.log?.debug?.('Task created', { taskId, agentId });
  }

  /**
   * Update task state
   * @param {string} taskId
   * @param {TaskState} state
   */
  updateTaskState(taskId: string, state: TaskState): void {
    const task = this.tasks.get(taskId);
    if (task) {
      task.state = state;

      if (state === 'in_progress' && !task.startTime) {
        task.startTime = Date.now();
      } else if (state === 'completed' || state === 'failed') {
        task.endTime = Date.now();
      }

      void this.log?.debug?.('Task state updated', { taskId, state });
    }
  }

  /**
   * Complete a task
   * @param {string} taskId
   * @param {boolean} success
   */
  completeTask(taskId: string, success: boolean): void {
    const task = this.tasks.get(taskId);
    if (task) {
      task.state = success ? 'completed' : 'failed';
      task.endTime = Date.now();
      void this.log?.debug?.('Task completed', { taskId, success });
    }
  }

  /**
   * Record a tool execution
   * @param {string} toolName
   * @param {string} agentId
   * @param {number} duration
   * @param {boolean} success
   */
  recordToolExecution(toolName: string, agentId: string, duration: number, success: boolean): void {
    const record: ToolExecutionRecord = {
      toolName,
      timestamp: Date.now(),
      duration,
      success,
      agentId
    };

    this.toolExecutions.push(record);

    // Trim if needed
    if (this.toolExecutions.length > this.maxToolExecutions) {
      this.toolExecutions.shift();
    }

    void this.log?.debug?.('Tool execution recorded', {
      toolName,
      agentId,
      duration,
      success
    });
  }

  /**
   * Get current business metrics
   * @returns {BusinessMetricsData}
   */
  getMetrics(): BusinessMetricsData {
    const now = Date.now();
    const activeTimeout = 300000; // 5 minutes

    // Count agents by state
    let activeAgents = 0;
    let idleAgents = 0;

    for (const agent of this.agents.values()) {
      if (agent.state === 'active' && now - agent.lastActivity < activeTimeout) {
        activeAgents++;
      } else {
        idleAgents++;
      }
    }

    // Count tasks by state
    let completedTasks = 0;
    let failedTasks = 0;
    let inProgressTasks = 0;

    for (const task of this.tasks.values()) {
      switch (task.state) {
        case 'completed':
          completedTasks++;
          break;
        case 'failed':
          failedTasks++;
          break;
        case 'in_progress':
          inProgressTasks++;
          break;
      }
    }

    const totalTasks = this.tasks.size;
    const completionRate = totalTasks > 0 ? (completedTasks / totalTasks) * 100 : 0;

    // Calculate tool execution stats
    const recentExecutions = this.toolExecutions.filter(
      e => now - e.timestamp < 3600000 // Last hour
    );

    const totalCalls = recentExecutions.length;
    const successfulCalls = recentExecutions.filter(e => e.success).length;
    const failedCalls = totalCalls - successfulCalls;
    const avgExecutionTime = totalCalls > 0
      ? recentExecutions.reduce((sum, e) => sum + e.duration, 0) / totalCalls
      : 0;

    return {
      type: 'business',
      timestamp: new Date().toISOString(),
      agents: {
        total: this.agents.size,
        active: activeAgents,
        idle: idleAgents
      },
      tasks: {
        total: totalTasks,
        completed: completedTasks,
        failed: failedTasks,
        inProgress: inProgressTasks,
        completionRate
      },
      tools: {
        totalCalls,
        successfulCalls,
        failedCalls,
        avgExecutionTime
      }
    };
  }

  /**
   * Get agent statistics
   * @returns {{total: number, active: number, idle: number}}
   */
  getAgentStats(): { total: number; active: number; idle: number } {
    const metrics = this.getMetrics();
    return metrics.agents;
  }

  /**
   * Get task statistics
   * @returns {{total: number, completed: number, failed: number, inProgress: number, completionRate: number}}
   */
  getTaskStats(): {
    total: number;
    completed: number;
    failed: number;
    inProgress: number;
    completionRate: number;
  } {
    const metrics = this.getMetrics();
    return metrics.tasks;
  }

  /**
   * Get tool execution statistics
   * @param {string} toolName
   * @returns {{totalCalls: number, successfulCalls: number, failedCalls: number, avgExecutionTime: number}}
   */
  getToolStats(toolName?: string): {
    totalCalls: number;
    successfulCalls: number;
    failedCalls: number;
    avgExecutionTime: number;
  } {
    const now = Date.now();
    const executions = this.toolExecutions.filter(e => {
      const matchesTool = !toolName || e.toolName === toolName;
      const isRecent = now - e.timestamp < 3600000; // Last hour
      return matchesTool && isRecent;
    });

    const totalCalls = executions.length;
    const successfulCalls = executions.filter(e => e.success).length;
    const failedCalls = totalCalls - successfulCalls;
    const avgExecutionTime = totalCalls > 0
      ? executions.reduce((sum, e) => sum + e.duration, 0) / totalCalls
      : 0;

    return {
      totalCalls,
      successfulCalls,
      failedCalls,
      avgExecutionTime
    };
  }

  /**
   * Get most used tools
   * @param {number} limit
   * @returns {Array<{toolName: string, callCount: number}>}
   */
  getMostUsedTools(limit = 10): Array<{ toolName: string; callCount: number }> {
    const toolCounts = new Map<string, number>();

    for (const execution of this.toolExecutions) {
      const count = toolCounts.get(execution.toolName) || 0;
      toolCounts.set(execution.toolName, count + 1);
    }

    return Array.from(toolCounts.entries())
      .map(([toolName, callCount]) => ({ toolName, callCount }))
      .sort((a, b) => b.callCount - a.callCount)
      .slice(0, limit);
  }

  /**
   * Cleanup old records
   * @private
   */
  _cleanup(): void {
    const now = Date.now();

    // Cleanup old tasks
    for (const [taskId, task] of this.tasks.entries()) {
      const taskAge = task.endTime ? now - task.endTime : now - task.startTime;
      if (taskAge > this.taskTimeout) {
        this.tasks.delete(taskId);
      }
    }

    // Cleanup old tool executions
    this.toolExecutions = this.toolExecutions.filter(
      e => now - e.timestamp < this.taskTimeout
    );
  }

  /**
   * Get statistics
   * @returns {{agents: number, tasks: number, toolExecutions: number}}
   */
  getStats(): { agents: number; tasks: number; toolExecutions: number } {
    return {
      agents: this.agents.size,
      tasks: this.tasks.size,
      toolExecutions: this.toolExecutions.length
    };
  }

  /**
   * Clear all metrics
   */
  clear(): void {
    this.agents.clear();
    this.tasks.clear();
    this.toolExecutions = [];
    void this.log?.info?.('Business metrics cleared');
  }
}

/**
 * Create a business metrics collector
 * @param {{logger?: ModuleLogger, maxToolExecutions?: number, taskTimeout?: number}} options
 * @returns {BusinessMetricsCollector}
 */
export function createBusinessMetricsCollector(options = {}): BusinessMetricsCollector {
  return new BusinessMetricsCollector(options);
}
