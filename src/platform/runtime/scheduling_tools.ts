// @ts-nocheck
/**
 * 定时任务工具接口
 *
 * 暴露给 root 智能体的定时任务管理工具
 */

/**
 * 创建定时任务
 */
export async function schedule_task(args, runtime) {
  const { targetAgentId, cronExpression, name, message } = args;

  if (!targetAgentId || !cronExpression || !message) {
    return '❌ 参数不完整：需要 targetAgentId, cronExpression, message';
  }

  try {
    const service = runtime.scheduledTaskService;
    if (!service) {
      return '❌ 定时任务服务未启用';
    }

    // 确保 messageBus 已设置
    if (!service.messageBus) {
      service.setMessageBus(runtime.bus);
    }

    const taskId = `${targetAgentId}-${Date.now()}`;

    const result = await service.addTask({
      id: taskId,
      cronExpression,
      message,
      targetAgentId,
      name: name || `Task-${taskId}`
    });

    if (result.success) {
      return `✅ 定时任务创建成功！

任务ID: ${taskId}
目标智能体: ${targetAgentId}
Cron表达式: ${cronExpression}
${name ? `任务名称: ${name}` : ''}

任务已调度，将按 cron 表达式自动执行。`;
    } else {
      return `❌ 创建失败: ${result.error || '未知错误'}`;
    }
  } catch (err) {
    return `❌ 创建定时任务时发生错误: ${err.message}`;
  }
}

/**
 * 列出所有定时任务
 */
export async function list_scheduled_tasks(args, runtime) {
  try {
    const service = runtime.scheduledTaskService;
    if (!service) {
      return '❌ 定时任务服务未启用';
    }

    const tasks = service.listTasks();

    if (tasks.length === 0) {
      return '📋 当前没有定时任务。';
    }

    let output = `📋 定时任务列表 (共 ${tasks.length} 个)\n\n`;

    for (const task of tasks) {
      const statusIcon = task.enabled ? '✅' : '⏸️';
      const statusText = task.enabled ? '已启用' : '已禁用';
      output += `${statusIcon} **${task.name || task.id}**\n`;
      output += `- ID: ${task.id}\n`;
      output += `- 目标: ${task.targetAgentId}\n`;
      output += `- Cron: ${task.cronExpression}\n`;
      output += `- 状态: ${statusText}\n`;
      output += '\n';
    }

    return output;
  } catch (err) {
    return `❌ 查看任务列表时发生错误: ${err.message}`;
  }
}

/**
 * 取消定时任务
 */
export async function cancel_scheduled_task(args, runtime) {
  const { taskId } = args;

  if (!taskId) {
    return '❌ 缺少 taskId 参数';
  }

  try {
    const service = runtime.scheduledTaskService;
    if (!service) {
      return '❌ 定时任务服务未启用';
    }

    await service.removeTask(taskId);

    return `✅ 定时任务已删除: ${taskId}`;
  } catch (err) {
    return `❌ 删除任务时发生错误: ${err.message}`;
  }
}

/**
 * 启用/禁用定时任务
 */
export async function toggle_scheduled_task(args, runtime) {
  const { taskId, enabled } = args;

  if (!taskId) {
    return '❌ 缺少 taskId 参数';
  }
  if (enabled === undefined) {
    return '❌ 缺少 enabled 参数（true=启用, false=禁用）';
  }

  try {
    const service = runtime.scheduledTaskService;
    if (!service) {
      return '❌ 定时任务服务未启用';
    }

    const result = await service.toggleTask(taskId, enabled);

    if (result.success) {
      const action = enabled ? '启用' : '禁用';
      return `✅ 定时任务已${action}: ${taskId}`;
    } else {
      return `❌ 操作失败: ${result.error || '未知错误'}`;
    }
  } catch (err) {
    return `❌ 切换任务状态时发生错误: ${err.message}`;
  }
}

/**
 * 创建延迟任务（一次性，不持久化）
 */
export async function scheduleDelayedTask(args, runtime) {
  const { targetAgentId, delayMs, executeAt, message, autoDelete = true } = args;

  if (!targetAgentId || !message) {
    return '❌ 参数不完整：需要 targetAgentId 和 message';
  }

  if (!delayMs && !executeAt) {
    return '❌ 必须指定 delayMs 或 executeAt 其中之一';
  }

  try {
    const service = runtime.scheduledTaskService;
    if (!service) {
      return '❌ 定时任务服务未启用';
    }

    // 确保 messageBus 已设置
    if (!service.messageBus) {
      service.setMessageBus(runtime.bus);
    }

    const result = service.scheduleDelayedTask({
      targetAgentId,
      delayMs,
      executeAt,
      message,
      autoDelete
    });

    if (result.success) {
      return `✅ 延迟任务创建成功！

调度ID: ${result.scheduleId}
目标智能体: ${targetAgentId}
执行时间: ${result.executeAt}
${delayMs ? `延迟: ${delayMs}ms` : ''}
${autoDelete ? '执行后将自动删除' : '执行后保留'}

任务将在指定时间自动发送消息给目标智能体。`;
    } else {
      return `❌ 创建失败: ${result.error || '未知错误'}`;
    }
  } catch (err) {
    return `❌ 创建延迟任务时发生错误: ${err.message}`;
  }
}

// 工具定义
// 工具处理器映射（用于tool_executor.js执行）
export const toolHandlers = {
  schedule_task,
  list_scheduled_tasks,
  cancel_scheduled_task,
  toggle_scheduled_task,
  scheduleDelayedTask
};

export const schedulingTools = [
  {
    type: 'function',
    function: {
      name: 'schedule_task',
      description: '为智能体分配定时任务。支持 cron 表达式，如 "0 8 * * *" 表示每天早上8点。常用于周期性任务、定期提醒、自动化工作等。',
      parameters: {
        type: 'object',
        properties: {
          targetAgentId: {
            type: 'string',
            description: '目标智能体 ID（必需）'
          },
          cronExpression: {
            type: 'string',
            description: 'Cron 表达式（必需），如 "0 8 * * *"=每天早上8点，"0 */6 * * *"=每6小时，"0 0 * * 1"=每周一凌晨'
          },
          name: {
            type: 'string',
            description: '任务名称（可选）'
          },
          message: {
            description: '任务内容（必需），会作为消息发送给目标智能体。可以是任意 JSON 对象。',
            type: 'object'
          }
        },
        required: ['targetAgentId', 'cronExpression', 'message']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_scheduled_tasks',
      description: '查看所有定时任务',
      parameters: {
        type: 'object',
        properties: {}
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'cancel_scheduled_task',
      description: '删除指定的定时任务。删除后任务不再执行，无法恢复。',
      parameters: {
        type: 'object',
        properties: {
          taskId: {
            type: 'string',
            description: '任务 ID（必需）'
          }
        },
        required: ['taskId']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'toggle_scheduled_task',
      description: '启用或禁用定时任务。禁用的任务不会执行，但可以重新启用。',
      parameters: {
        type: 'object',
        properties: {
          taskId: {
            type: 'string',
            description: '任务 ID（必需）'
          },
          enabled: {
            type: 'boolean',
            description: 'true=启用任务, false=禁用任务（必需）'
          }
        },
        required: ['taskId', 'enabled']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'scheduleDelayedTask',
      description: '创建延迟执行的任务（一次性，不持久化）。支持相对时间延迟或绝对时间执行。适用于超时检测、延迟重试、定时提醒等场景。',
      parameters: {
        type: 'object',
        properties: {
          targetAgentId: {
            type: 'string',
            description: '目标智能体ID（必需）'
          },
          delayMs: {
            type: 'number',
            description: '相对时间延迟（毫秒），与executeAt二选一。例如1000表示1秒后执行，60000表示1分钟后执行'
          },
          executeAt: {
            type: 'string',
            description: '绝对执行时间（ISO 8601格式），与delayMs二选一。例如"2026-01-30T15:30:00Z"'
          },
          message: {
            type: 'object',
            description: '任务消息内容（必需），会作为消息发送给目标智能体'
          },
          autoDelete: {
            type: 'boolean',
            description: '执行后是否自动删除（默认true）'
          }
        },
        required: ['targetAgentId', 'message']
      }
    }
  }
];
