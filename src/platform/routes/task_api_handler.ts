// @ts-nocheck
/**
 * 任务管理 API 处理器
 * 提供任务列表、详情、重新发送等接口
 */

export const TASK_API_STATUS_MAP = Object.freeze({
  pending: 'pending',
  running: 'active',
  waiting: 'waiting',
  paused: 'paused',
  completed: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
  timeout: 'timeout',
});

const TASK_RUNTIME_STATUS_MAP = Object.freeze({
  active: 'running',
  running: 'running',
  pending: 'pending',
  waiting: 'waiting',
  paused: 'paused',
  completed: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
  timeout: 'timeout',
  terminated: 'cancelled',
});

const TASK_ACTIONS = Object.freeze({
  cancel: {
    nextStatus: 'cancelled',
    allowed: ['pending', 'running', 'waiting', 'paused'],
    terminalError: 'task_not_cancellable',
    defaultReason: '用户取消',
  },
  pause: {
    nextStatus: 'paused',
    allowed: ['pending', 'running', 'waiting'],
    terminalError: 'task_not_pausable',
    defaultReason: '用户暂停',
  },
  resume: {
    nextStatus: 'running',
    allowed: ['paused', 'waiting', 'pending'],
    terminalError: 'task_not_resumable',
    defaultReason: '用户恢复',
  },
  retry: {
    nextStatus: 'running',
    allowed: ['failed', 'timeout', 'cancelled'],
    terminalError: 'task_not_retryable',
    defaultReason: '用户重试',
  },
});

export class TaskAPIHandler {
  constructor(runtime, httpServer) {
    this.society = runtime?.runtime ? runtime : null;
    this.runtime = runtime?.runtime || runtime;
    this.httpServer = httpServer;
  }

  _getTaskState(taskId) {
    return this.runtime.taskStateManager?.getTask(taskId) || null;
  }

  _getTaskInfo(taskId) {
    return this.runtime._rootTaskAgentByTaskId?.get(taskId) || null;
  }

  _toRuntimeStatus(status) {
    return TASK_RUNTIME_STATUS_MAP[status] || status || 'pending';
  }

  _getAllowedTaskActions(taskState) {
    const status = this._toRuntimeStatus(taskState?.status);
    return Object.entries(TASK_ACTIONS)
      .filter(([, contract]) => contract.allowed.includes(status))
      .map(([action]) => action);
  }

  _readBody(req) {
    return new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        if (!body) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(err);
        }
      });
      req.on?.('error', reject);
    });
  }

  _sendActionError(res, statusCode, error, message, details = {}) {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(
      JSON.stringify(
        {
          ok: false,
          success: false,
          error,
          message,
          ...details,
        },
        null,
        2
      )
    );
  }

  _getTaskBrief(taskId, taskInfo, taskState) {
    if (taskInfo?.id) {
      const agentBrief = this.runtime._agentTaskBriefs?.get(taskInfo.id);
      if (agentBrief) {
        return agentBrief;
      }
    }

    return (
      taskState?.metadata?.taskBrief || {
        objective: taskState?.objective || '',
        constraints: ['Root 智能体接收需求后会按当前运行时能力委派负责人。'],
        inputs: taskState?.objective || '',
        outputs: '执行结果、消息记录和工件引用会在任务完成后补充。',
        completion_criteria:
          '任务进入 completed/failed/cancelled/timeout 等终态，或产生可观察结果摘要。',
      }
    );
  }

  _normalizeMessages(taskId, taskInfo) {
    const byTask = this.httpServer?.getMessagesByTaskId?.(taskId) || [];
    const byAgent =
      taskInfo?.id && this.runtime._conversationManager
        ? this.runtime._conversationManager.getConversation(taskInfo.id) || []
        : [];
    const messages = [...byTask, ...byAgent];
    const seen = new Set();
    return messages
      .filter((message) => {
        const key = message.id || `${message.from}-${message.to}-${message.createdAt}`;
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      })
      .slice(-20)
      .map((message, index) => ({
        id: message.id || `${taskId}-message-${index}`,
        agentId: message.from || message.agentId || message.to || 'unknown',
        content:
          message.content ||
          message.payload?.text ||
          message.payload?.task ||
          message.payload?.message ||
          JSON.stringify(message.payload || {}),
        timestamp: message.createdAt || message.timestamp || new Date().toISOString(),
        type: message.from === 'user' ? 'user' : 'agent',
        taskId,
      }));
  }

  _buildResultSummary(taskState, artifacts) {
    if (taskState?.result) {
      if (typeof taskState.result === 'string') {
        return taskState.result;
      }
      return (
        taskState.result.summary || taskState.result.message || JSON.stringify(taskState.result)
      );
    }
    if (taskState?.error?.message) {
      return taskState.error.message;
    }
    if (artifacts.length > 0) {
      return `已生成 ${artifacts.length} 个工件引用`;
    }
    if (taskState?.progress?.currentItem) {
      return taskState.progress.currentItem;
    }
    return null;
  }

  _buildOwnerChain(taskState, taskInfo, agentInfo) {
    const chain = [
      {
        agentId: taskState?.entryAgentId || 'root',
        roleId: taskState?.entryAgentRoleId || 'root',
        roleName: 'Root',
        strategy: 'entry',
      },
    ];

    const ownerAgentId = taskState?.ownerAgentId || taskInfo?.id || agentInfo?.id;
    if (ownerAgentId && ownerAgentId !== chain[0].agentId) {
      chain.push({
        agentId: ownerAgentId,
        roleId: taskState?.ownerRoleId || taskInfo?.roleId || agentInfo?.roleId || null,
        roleName: taskInfo?.roleName || agentInfo?.roleName || null,
        strategy: taskState?.ownerStrategy || 'auto',
      });
    }

    return chain;
  }

  async _serializeTask(taskId, taskState = null) {
    const taskInfo = this._getTaskInfo(taskId);
    const state = taskState || this._getTaskState(taskId);

    const artifacts = this.runtime.artifacts
      ? await this.runtime.artifacts.listArtifacts({ taskId })
      : [];

    const systemAgentIds = new Set([
      'eventBus',
      'ContextCoordinator',
      'ContextRecoveryManager',
      'PluginEventBus',
      'AgentStateManager',
      'AgentRegistrar',
    ]);

    const agentId =
      state?.activeAgentId || state?.ownerAgentId || taskInfo?.id || state?.entryAgentId;
    let agentInfo = null;
    if (agentId && this.runtime._agents && !systemAgentIds.has(agentId)) {
      const agent = this.runtime._agents.get(agentId);
      if (agent) {
        const orgMeta = this.runtime.org?.getAgent(agentId);
        agentInfo = {
          id: agentId,
          agentName: agent.agentName,
          roleName: agent.roleName,
          roleId: state?.ownerRoleId || taskInfo?.roleId || agent.roleId,
          customName: this.httpServer ? this.httpServer.getCustomName(agentId) : null,
          status: orgMeta?.status,
        };
      }
    }

    const taskBrief = this._getTaskBrief(taskId, taskInfo, state);
    const createdAt =
      state?.createdAt ||
      this.runtime._agentLastActivityTime?.get(taskInfo?.id) ||
      new Date().toISOString();
    const updatedAt = state?.updatedAt || createdAt;
    const status = state
      ? TASK_API_STATUS_MAP[state.status] || state.status
      : agentInfo?.status || 'active';

    return {
      id: taskId,
      name: taskBrief?.objective || state?.objective || `任务 ${taskId.substring(0, 8)}`,
      description: taskBrief?.objective || state?.objective || '',
      objective: state?.objective || taskBrief?.objective,
      status,
      subStatus: state?.subStatus,
      createdAt,
      updatedAt,
      completedAt: state?.status === 'completed' ? updatedAt : null,
      agentId: agentInfo?.id || taskInfo?.id || null,
      agentName:
        agentInfo?.customName ||
        agentInfo?.agentName ||
        agentInfo?.roleName ||
        taskInfo?.agentName ||
        taskInfo?.roleName ||
        null,
      customName: agentInfo?.customName || null,
      roleId: agentInfo?.roleId || taskInfo?.roleId || null,
      roleName: agentInfo?.roleName || taskInfo?.roleName || null,
      artifactsCount: artifacts.length,
      artifacts,
      messages: this._normalizeMessages(taskId, taskInfo),
      messageCount: this._normalizeMessages(taskId, taskInfo).length,
      progress: state?.progress,
      workspacePath: state?.workspacePath || this.runtime._taskWorkspaces?.get(taskId) || null,
      dataDirId: state?.dataDirId || null,
      dataDirPath: state?.dataDirPath || null,
      checkpoint: state?.checkpoint || null,
      taskBrief,
      resultSummary: this._buildResultSummary(state, artifacts),
      ownerAgentId: state?.ownerAgentId || taskInfo?.id || null,
      ownerRoleId: state?.ownerRoleId || taskInfo?.roleId || null,
      ownerStrategy: state?.ownerStrategy || null,
      ownerChain: this._buildOwnerChain(state, taskInfo, agentInfo),
      availableActions: this._getAllowedTaskActions(state),
    };
  }

  /**
   * 处理 GET /api/tasks 请求
   */
  async getTasks(req, res) {
    try {
      const tasks = [];
      const taskIdsSeen = new Set(); // 用于去重

      // 1. 优先从 taskStateManager 获取任务
      if (this.runtime.taskStateManager) {
        const taskStates = this.runtime.taskStateManager.getAllTasks();

        for (const taskState of taskStates) {
          taskIdsSeen.add(taskState.id);
          tasks.push(await this._serializeTask(taskState.id, taskState));
        }
      }

      // 2. 回退到旧的映射方式（向后兼容）
      if (this.runtime._rootTaskAgentByTaskId) {
        for (const [taskId, agentInfo] of this.runtime._rootTaskAgentByTaskId.entries()) {
          if (taskIdsSeen.has(taskId)) {
            continue;
          } // 跳过已处理的任务
          taskIdsSeen.add(taskId);
          // 过滤掉系统伪智能体
          const systemAgentIds = new Set([
            'eventBus',
            'ContextCoordinator',
            'ContextRecoveryManager',
            'PluginEventBus',
            'AgentStateManager',
            'AgentRegistrar',
          ]);

          if (systemAgentIds.has(agentInfo.id)) {
            // 这是系统组件，跳过
            continue;
          }

          const agent = this.runtime._agents.get(agentInfo.id);
          const taskBrief = agent ? this.runtime._agentTaskBriefs.get(agentInfo.id) : null;

          // 获取任务的工件
          const artifacts = this.runtime.artifacts
            ? await this.runtime.artifacts.listArtifacts({ taskId })
            : [];

          // 获取任务相关的对话消息数量
          const messageCount = agent
            ? this.runtime._conversationManager.getConversationLength(agentInfo.id)
            : 0;

          // 判断任务状态
          const orgMeta = this.runtime.org.getAgent(agentInfo.id);
          const status =
            orgMeta?.status === 'terminated'
              ? 'terminated'
              : messageCount > 0
                ? 'completed'
                : 'active';

          // 获取活动时间
          const lastActivity = this.runtime._agentLastActivityTime.get(agentInfo.id);

          // 获取自定义名称（优先级最高）
          const customName = this.httpServer ? this.httpServer.getCustomName(agentInfo.id) : null;
          const agentName =
            customName || agentInfo.agentName || agent?.agentName || agentInfo.roleName;

          tasks.push({
            id: taskId,
            name: taskBrief?.objective || `任务 ${taskId.substring(0, 8)}`,
            description: taskBrief?.objective || '',
            objective: taskBrief?.objective,
            status: status,
            createdAt: lastActivity || new Date().toISOString(),
            completedAt: status === 'completed' ? lastActivity : null,
            agentId: agentInfo.id,
            agentName: agentName,
            customName: customName,
            roleId: agentInfo.roleId,
            roleName: agentInfo.roleName,
            artifactsCount: artifacts.length,
            artifacts: artifacts,
            messageCount: messageCount,
            taskBrief: taskBrief,
          });
        }
      }

      // 3. 从工件文件中提取历史任务（新功能）
      try {
        const fs = await import('node:fs');
        const path = await import('node:path');

        // 尝试从多个可能的位置获取工件目录
        let artifactsDir = this.runtime.config?.artifactsDir;
        if (!artifactsDir) {
          // 尝试从 HTTP 服务器获取
          artifactsDir = this.httpServer?._artifactsDir;
        }
        if (!artifactsDir) {
          // 使用默认路径
          const os = await import('node:os');
          artifactsDir = path.join(os.homedir(), 'agent-society-data', 'artifacts');
        }

        if (artifactsDir && fs.existsSync(artifactsDir)) {
          const artifactFiles = fs.readdirSync(artifactsDir).filter((f) => f.endsWith('.json'));

          for (const filename of artifactFiles) {
            try {
              const filepath = path.join(artifactsDir, filename);
              const content = fs.readFileSync(filepath, 'utf-8');
              const artifactData = JSON.parse(content);

              // 检查是否包含任务完成信息
              if (artifactData.tasks_completed && Array.isArray(artifactData.tasks_completed)) {
                const fileStats = fs.statSync(filepath);
                const createdAt = new Date(fileStats.birthtime).toISOString();

                for (const taskCompleted of artifactData.tasks_completed) {
                  const taskId = taskCompleted.task_id;
                  if (taskIdsSeen.has(taskId)) {
                    continue;
                  } // 跳过已处理的任务
                  taskIdsSeen.add(taskId);

                  tasks.push({
                    id: taskId,
                    name: taskCompleted.name || `任务 ${taskId}`,
                    description: taskCompleted.name || '',
                    objective: taskCompleted.name,
                    status: 'completed', // 工件中的任务都是已完成状态
                    createdAt: createdAt,
                    updatedAt: createdAt,
                    completedAt: createdAt,
                    agentId: null, // 工件中的任务可能没有关联的智能体
                    agentName: '历史任务',
                    roleName: null,
                    artifactsCount: 1, // 这个工件本身
                    // 额外的工件特有信息
                    features_implemented: taskCompleted.features_implemented || [],
                    files: taskCompleted.files || [],
                    test_results: taskCompleted.test_results || null,
                    estimated_lines: taskCompleted.estimated_lines || null,
                    artifactFile: filename,
                    artifactSummary: artifactData.summary || null,
                  });
                }
              }
            } catch (err) {
              // 忽略单个文件解析错误，继续处理其他文件
              console.warn(`解析工件文件失败 ${filename}:`, err.message);
            }
          }
        }
      } catch (err) {
        console.warn('从工件读取历史任务失败:', err.message);
      }

      // 按更新时间降序排序（最新的在前）
      tasks.sort((a, b) => {
        const timeA = new Date(a.updatedAt || a.createdAt).getTime();
        const timeB = new Date(b.updatedAt || b.createdAt).getTime();
        return timeB - timeA;
      });

      this.sendJSON(res, { tasks });
    } catch (error) {
      console.error('获取任务列表失败:', error);
      this.sendError(res, 500, '获取任务列表失败', error.message);
    }
  }

  /**
   * 处理 GET /api/tasks/:taskId 请求
   */
  async getTaskDetail(req, res) {
    try {
      const urlParts = req.url.split('/').filter(Boolean);
      const taskId = urlParts[urlParts.indexOf('tasks') + 1];

      const taskInfo = this._getTaskInfo(taskId);
      const taskState = this._getTaskState(taskId);

      if (!taskInfo && !taskState) {
        return this.sendError(res, 404, '任务不存在');
      }

      this.sendJSON(res, await this._serializeTask(taskId, taskState));
    } catch (error) {
      console.error('获取任务详情失败:', error);
      this.sendError(res, 500, '获取任务详情失败', error.message);
    }
  }

  /**
   * 处理 POST /api/tasks 请求
   */
  createTask(req, res) {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', async () => {
      try {
        const payload = body ? JSON.parse(body) : {};
        const text =
          payload.text ?? payload.requirement ?? payload.description ?? payload.objective;
        if (!text || typeof text !== 'string') {
          return this.sendError(res, 400, '请求体必须包含 text 字段');
        }

        const submitter = this.society || this.runtime;
        if (typeof submitter.submitRequirement !== 'function') {
          return this.sendError(res, 500, 'submitRequirement 不可用');
        }

        const result = await submitter.submitRequirement(text, {
          workspacePath: payload.workspacePath,
          dataDirId: payload.dataDirId,
        });
        if (result.error) {
          return this.sendError(res, 400, result.error);
        }

        const task = await this._serializeTask(result.taskId, this._getTaskState(result.taskId));
        this.sendJSON(res, {
          ok: true,
          taskId: result.taskId,
          taskDirName: result.taskDirName,
          workspacePath: result.workspacePath || task.workspacePath,
          dataDirId: result.dataDirId || task.dataDirId,
          task,
        });
      } catch (error) {
        console.error('创建任务失败:', error);
        this.sendError(res, 400, '请求数据格式错误', error.message);
      }
    });
  }

  /**
   * 处理 POST /api/tasks/:taskId/resend 请求
   */
  resendTask(req, res) {
    try {
      const urlParts = req.url.split('/').filter(Boolean);
      const taskId = urlParts[urlParts.indexOf('tasks') + 1];

      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          const { additionalPrompt } = JSON.parse(body) || {};

          const taskInfo = this.runtime._rootTaskAgentByTaskId.get(taskId);
          if (!taskInfo) {
            return this.sendError(res, 404, '任务不存在');
          }

          // 构建消息内容
          let messageContent = `请重新处理以下任务：\n\n`;

          // 添加原始任务信息
          const taskBrief = this.runtime._agentTaskBriefs.get(taskInfo.id);
          if (taskBrief) {
            messageContent += `任务目标：${taskBrief.objective}\n`;
            if (taskBrief.constraints && taskBrief.constraints.length > 0) {
              messageContent += `约束条件：\n${taskBrief.constraints.map((c) => `- ${c}`).join('\n')}\n`;
            }
            messageContent += `\n输入：${taskBrief.inputs || '未指定'}\n`;
            messageContent += `输出：${taskBrief.outputs || '未指定'}\n`;
            messageContent += `完成标准：${taskBrief.completion_criteria || '未指定'}\n`;
          }

          // 添加额外提示词
          if (additionalPrompt) {
            messageContent += `\n\n=== 额外要求 ===\n${additionalPrompt}\n`;
          }

          messageContent += `\n\n请开始处理任务。`;

          // 发送消息给智能体
          const sendResult = this.runtime.bus.send({
            to: taskInfo.id,
            from: 'user',
            taskId: taskId,
            payload: {
              type: 'task_resend',
              message_type: 'task_assignment',
              task: messageContent,
            },
          });

          this.sendJSON(res, {
            success: true,
            messageId: sendResult.messageId,
            message: '任务已重新发送',
          });
        } catch (parseError) {
          console.error('解析请求体失败:', parseError);
          this.sendError(res, 400, '请求数据格式错误');
        }
      });
    } catch (error) {
      console.error('重新发送任务失败:', error);
      this.sendError(res, 500, '重新发送任务失败', error.message);
    }
  }

  /**
   * 处理 POST /api/tasks/:taskId/:action 请求
   */
  async controlTask(req, res, actionName) {
    try {
      const urlParts = req.url.split('/').filter(Boolean);
      const taskId = urlParts[urlParts.indexOf('tasks') + 1];
      const action = TASK_ACTIONS[actionName];

      if (!action) {
        return this._sendActionError(res, 404, 'unknown_task_action', '未知任务操作');
      }

      let body = {};
      try {
        body = await this._readBody(req);
      } catch (parseError) {
        return this._sendActionError(res, 400, 'invalid_json', '请求数据格式错误', {
          detail: parseError.message,
        });
      }

      const taskState = this._getTaskState(taskId);
      const taskInfo = this._getTaskInfo(taskId);

      if (!taskState && !taskInfo) {
        return this._sendActionError(res, 404, 'task_not_found', '任务不存在');
      }

      if (!taskState) {
        return this._sendActionError(
          res,
          409,
          'task_state_unavailable',
          '任务缺少可管理状态，无法执行控制动作',
          { taskId, action: actionName }
        );
      }

      const currentStatus = this._toRuntimeStatus(taskState.status);
      const allowedActions = this._getAllowedTaskActions(taskState);
      if (!action.allowed.includes(currentStatus)) {
        return this._sendActionError(
          res,
          409,
          action.terminalError,
          `任务当前状态 ${currentStatus} 不允许执行 ${actionName}`,
          { taskId, action: actionName, currentStatus, allowedActions }
        );
      }

      const reason =
        typeof body?.reason === 'string' && body.reason.trim()
          ? body.reason.trim()
          : action.defaultReason;
      const now = new Date().toISOString();
      const history = Array.isArray(taskState.controlHistory) ? taskState.controlHistory : [];
      const updates = {
        status: action.nextStatus,
        progress: {
          ...(taskState.progress || {}),
          currentItem:
            actionName === 'retry'
              ? `重试中: ${reason}`
              : actionName === 'resume'
                ? `已恢复: ${reason}`
                : actionName === 'pause'
                  ? `已暂停: ${reason}`
                  : `已取消: ${reason}`,
        },
        controlHistory: [
          ...history,
          {
            action: actionName,
            fromStatus: currentStatus,
            toStatus: action.nextStatus,
            reason,
            requestedBy: body?.requestedBy || 'user',
            at: now,
          },
        ],
      };

      if (actionName === 'cancel') {
        updates.checkpoint = null;
        updates.pendingMessageCount = 0;
        const ownerAgentId = taskState.ownerAgentId || taskInfo?.id;
        if (ownerAgentId) {
          this.runtime.abortAgentLlmCall?.(ownerAgentId);
          this.runtime.bus?.clearQueue?.(ownerAgentId);
        }
      }

      if (actionName === 'retry') {
        updates.error = null;
        updates.checkpoint = null;
        updates.pendingMessageCount = 1;
      }

      const updated = this.runtime.taskStateManager.updateTask(taskId, updates);
      const ownerAgentId = updated?.ownerAgentId || taskInfo?.id || updated?.entryAgentId;

      if (ownerAgentId && ['resume', 'retry'].includes(actionName)) {
        this.runtime.bus?.send?.({
          to: ownerAgentId,
          from: 'user',
          taskId,
          payload: {
            type: 'task_control',
            message_type: 'task_control',
            action: actionName,
            task_id: taskId,
            task: updated.objective,
            reason,
            text:
              actionName === 'retry'
                ? `请重试此任务：${updated.objective}\n\n原因：${reason}`
                : `请继续处理此任务：${updated.objective}\n\n原因：${reason}`,
          },
        });
      }

      this.sendJSON(res, {
        ok: true,
        success: true,
        action: actionName,
        taskId,
        previousStatus: currentStatus,
        status: TASK_API_STATUS_MAP[updated.status] || updated.status,
        message: `任务已${actionName === 'cancel' ? '取消' : actionName === 'pause' ? '暂停' : actionName === 'resume' ? '恢复' : '重试'}`,
        task: await this._serializeTask(taskId, updated),
      });
    } catch (error) {
      console.error('任务控制动作失败:', error);
      this._sendActionError(res, 500, 'task_action_failed', '任务控制动作失败', {
        detail: error.message,
      });
    }
  }

  cancelTask(req, res) {
    return this.controlTask(req, res, 'cancel');
  }

  pauseTask(req, res) {
    return this.controlTask(req, res, 'pause');
  }

  resumeTask(req, res) {
    return this.controlTask(req, res, 'resume');
  }

  retryTask(req, res) {
    return this.controlTask(req, res, 'retry');
  }

  /**
   * 处理 GET /api/config/datadirs 请求
   * 获取可用的 dataDir 列表
   */
  getDataDirs(req, res) {
    try {
      const dataDirs = this.runtime._getAllDataDirConfigs();

      this.sendJSON(res, {
        dataDirs: dataDirs.map((d) => ({
          id: d.id,
          name: d.name,
          description: d.description,
          path: d.absolutePath,
        })),
      });
    } catch (error) {
      console.error('获取 dataDir 列表失败:', error);
      this.sendError(res, 500, '获取 dataDir 列表失败', error.message);
    }
  }

  /**
   * 处理 GET /api/tasks/recovery/status 请求
   * 获取任务恢复服务状态
   */
  getRecoveryStatus(req, res) {
    try {
      if (!this.runtime.taskRecoveryService) {
        return this.sendError(res, 503, '任务恢复服务未启用');
      }

      const status = this.runtime.taskRecoveryService.getStatus();

      this.sendJSON(res, {
        service: {
          isRunning: status.isRunning,
          incompleteTaskCount: status.incompleteTaskCount,
          notifiedTaskCount: status.notifiedTaskCount,
          autoExecutableCount: status.autoExecutableCount,
          waitingCount: status.waitingCount,
          pausedCount: status.pausedCount,
          blockedCount: status.blockedCount,
          needsDecisionCount: status.needsDecisionCount,
        },
        tasks: status.tasks,
      });
    } catch (error) {
      console.error('获取任务恢复状态失败:', error);
      this.sendError(res, 500, '获取任务恢复状态失败', error.message);
    }
  }

  /**
   * 发送 JSON 响应
   */
  sendJSON(res, data) {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify(data, null, 2));
  }

  /**
   * 发送错误响应
   */
  sendError(res, statusCode, message, detail = null) {
    const errorData = {
      error: message,
    };
    if (detail) {
      errorData.detail = detail;
    }

    res.writeHead(statusCode, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify(errorData, null, 2));
  }
}
