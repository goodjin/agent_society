/**
 * 任务管理模块
 * 负责任务列表的显示、筛选、排序和详情查看
 */

class TaskManager {
  constructor(app) {
    this.app = app;
    this.tasks = new Map(); // taskId -> task info
    this.currentFilter = 'all';
    this.currentSort = 'time';

    // 性能优化
    this.taskListUpdater = null; // 延迟初始化
    this.lastTasksHash = null; // 用于检测任务变化
    this.renderCache = PerformanceUtils.createRenderCache(100);
  }

  /**
   * 初始化任务管理器
   */
  init() {
    // 初始化 DOM 更新器
    this.taskListUpdater = PerformanceUtils.createDOMUpdater('task-list');

    this.loadTasks();
    this.bindEvents();
  }

  /**
   * 从服务器加载任务列表
   */
  async loadTasks() {
    try {
      const response = await fetch('/api/tasks');
      if (!response.ok) {
        throw new Error('获取任务列表失败');
      }

      const data = await response.json();
      this.tasks.clear();

      for (const task of data.tasks || []) {
        this.tasks.set(task.id, task);
      }

      this.renderTaskList();
    } catch (error) {
      console.error('加载任务失败:', error);
      this.showError('加载任务失败: ' + error.message);
    }
  }

  /**
   * 绑定事件处理器
   */
  bindEvents() {
    // 筛选按钮
    document.querySelectorAll('#tasks-view .filter-chips .chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        document.querySelectorAll('#tasks-view .filter-chips .chip').forEach(c =>
          c.classList.remove('active')
        );
        e.target.classList.add('active');
        this.currentFilter = e.target.dataset.filter;
        this.renderTaskList();
      });
    });

    // 排序按钮
    document.querySelectorAll('#tasks-view .sort-controls .sort-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        document.querySelectorAll('#tasks-view .sort-controls .sort-btn').forEach(b =>
          b.classList.remove('active')
        );
        e.target.classList.add('active');
        this.currentSort = e.target.dataset.sort;
        this.renderTaskList();
      });
    });
  }

  /**
   * 渲染任务列表（性能优化版）
   */
  renderTaskList() {
    const container = document.getElementById('task-list');
    if (!container) return;

    let tasks = Array.from(this.tasks.values());

    // 更新任务统计信息
    this.updateTaskStats();

    // 筛选
    tasks = this.filterTasks(tasks);

    // 排序
    tasks = this.sortTasks(tasks);

    // 计算任务列表的哈希，检查是否真的有变化
    const tasksHash = this.calculateTasksHash(tasks);
    if (this.lastTasksHash === tasksHash && container.querySelector('.task-item')) {
      return; // 没有变化，跳过渲染
    }
    this.lastTasksHash = tasksHash;

    if (tasks.length === 0) {
      if (!container.querySelector('.empty-state')) {
        container.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon">📋</div>
            <h2>暂无任务</h2>
            <p>开始一个新的对话来创建任务</p>
          </div>
        `;
      }
      return;
    }

    // 清空容器中的初始状态元素（如 loading-state）
    const loadingState = container.querySelector('.loading-state');
    if (loadingState) {
      loadingState.remove();
    }

    const emptyState = container.querySelector('.empty-state');
    if (emptyState) {
      emptyState.remove();
    }

    // 使用增量更新
    if (this.taskListUpdater) {
      const result = this.taskListUpdater.update(
        tasks,
        (task) => this.renderTaskItem(task),
        (task) => task.id,
        null
      );

      console.log(`🔄 任务列表增量更新: +${result.added} -${result.removed} ~${result.updated}`);
    } else {
      // 降级到传统渲染
      this.renderTaskListLegacy(tasks);
    }

    // 使用事件委托绑定点击事件（只绑定一次）
    if (!container.hasAttribute('data-delegate-bound')) {
      container.addEventListener('click', (e) => {
        // 查看详情按钮
        const detailBtn = e.target.closest('.task-detail-btn');
        if (detailBtn) {
          e.stopPropagation();
          const taskId = detailBtn.dataset.taskId;
          this.showTaskDetail(taskId);
          return;
        }

        // 重新发送按钮
        const resendBtn = e.target.closest('.task-resend-btn');
        if (resendBtn) {
          e.stopPropagation();
          const taskId = resendBtn.dataset.taskId;
          this.resendTask(taskId);
          return;
        }

        // 任务项点击
        const taskItem = e.target.closest('.task-item');
        if (taskItem) {
          const taskId = taskItem.dataset.taskId;
          this.showTaskDetail(taskId);
        }
      });
      container.setAttribute('data-delegate-bound', 'true');
    }
  }

  /**
   * 更新任务统计信息
   */
  updateTaskStats() {
    const tasks = Array.from(this.tasks.values());
    const totalTasks = tasks.length;

    // 计算活跃任务数（包括 pending、running、waiting、paused 状态）
    const activeTasks = tasks.filter(t =>
      t.status === 'active' ||
      t.status === 'running' ||
      t.status === 'pending' ||
      t.status === 'waiting' ||
      t.status === 'paused'
    ).length;

    const totalCount = document.getElementById('total-tasks-count');
    const activeCount = document.getElementById('active-tasks-count');

    if (totalCount) totalCount.textContent = totalTasks;
    if (activeCount) activeCount.textContent = activeTasks;
  }

  /**
   * 计算任务列表的哈希值
   */
  calculateTasksHash(tasks) {
    return tasks.map(task => {
      return `${task.id}-${task.status}-${task.updatedAt || task.createdAt}`;
    }).join('|');
  }

  /**
   * 传统渲染方法（降级使用）
   */
  renderTaskListLegacy(tasks) {
    const container = document.getElementById('task-list');
    container.innerHTML = tasks.map(task => this.renderTaskItem(task)).join('');
  }

  /**
   * 筛选任务
   */
  filterTasks(tasks) {
    switch (this.currentFilter) {
      case 'all':
        return tasks;
      case 'active':
        return tasks.filter(t => t.status === 'active' || t.status === 'running' || t.status === 'pending');
      case 'completed':
        return tasks.filter(t => t.status === 'completed');
      default:
        return tasks;
    }
  }

  /**
   * 排序任务（按活跃时间排序）
   */
  sortTasks(tasks) {
    return tasks.sort((a, b) => {
      switch (this.currentSort) {
        case 'time':
          // 按更新时间降序（最新的在前）
          const timeA = new Date(a.updatedAt || a.createdAt).getTime();
          const timeB = new Date(b.updatedAt || b.createdAt).getTime();
          return timeB - timeA;
        case 'name':
          return (a.name || a.objective || '').localeCompare(b.name || b.objective || '');
        case 'status':
          const statusOrder = { 'active': 1, 'running': 2, 'pending': 3, 'waiting': 4, 'paused': 5, 'completed': 6, 'failed': 7, 'cancelled': 8, 'timeout': 9 };
          const statusA = statusOrder[a.status] || 99;
          const statusB = statusOrder[b.status] || 99;
          return statusA - statusB;
        default:
          return 0;
      }
    });
  }

  /**
   * 渲染单个任务项
   */
  renderTaskItem(task) {
    const statusIcon = this.getStatusIcon(task.status);
    const statusText = this.getStatusText(task.status);
    const timeAgo = this.formatTimeAgo(task.createdAt);

    return `
      <div class="task-item" data-task-id="${task.id}">
        <div class="task-status-indicator status-${task.status}">
          ${statusIcon}
        </div>
        <div class="task-info">
          <div class="task-header">
            <h4 class="task-title">${this.escapeHtml(task.name || task.objective || '未命名任务')}</h4>
            <span class="task-status">${statusText}</span>
          </div>
          <p class="task-description">${this.escapeHtml(task.description || task.objective || '暂无描述')}</p>
          <div class="task-meta">
            <span class="task-time">${timeAgo}</span>
            ${task.agentId ? `<span class="task-agent">🤖 ${task.agentName || task.agentId}</span>` : ''}
            ${task.artifactsCount > 0 ? `<span class="task-artifacts">📎 ${task.artifactsCount} 个工件</span>` : ''}
          </div>
        </div>
        <div class="task-actions">
          <button class="btn-icon task-detail-btn" title="查看详情" data-task-id="${task.id}">
            👁️
          </button>
          ${task.status === 'completed' || task.status === 'terminated' ? `
            <button class="btn-icon task-resend-btn" title="重新发送" data-task-id="${task.id}">
              🔄
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }

  /**
   * 显示任务详情
   */
  async showTaskDetail(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) {
      this.showError('任务不存在');
      return;
    }

    // 加载完整任务详情
    try {
      const response = await fetch(`/api/tasks/${taskId}`);
      if (!response.ok) {
        throw new Error('获取任务详情失败');
      }
      const detail = await response.json();

      // 合并详情信息
      Object.assign(task, detail);
    } catch (error) {
      console.warn('加载任务详情失败，使用缓存信息:', error);
    }

    // 切换到智能体视图（如果需要）
    if (this.app && this.app.switchView) {
      this.app.switchView('agents');
    }

    // 显示任务详情在聊天区域
    const chatArea = document.getElementById('chat-area');
    if (!chatArea) return;

    // 获取负责人信息（优先使用 ownerAgentId）
    const ownerAgentId = task.ownerAgentId || task.agentId;
    const ownerAgentName = task.ownerAgentId ?
      (this.app?.agents?.get(task.ownerAgentId)?.agentName || '任务负责人') :
      (task.agentName || task.agentId || '未知');

    chatArea.innerHTML = `
      <div class="task-detail-view">
        <div class="task-detail-header">
          <div class="task-title-row">
            <h2>📋 ${this.escapeHtml(task.name || task.objective || '未命名任务')}</h2>
            <span class="status-badge status-${task.status}">${this.getStatusText(task.status)}</span>
          </div>
          <p class="task-id">任务 ID: ${task.id.substring(0, 8)}...</p>
        </div>

        <!-- 任务负责人信息 -->
        ${ownerAgentId ? `
          <div class="task-owner-section">
            <h4>👤 任务负责人</h4>
            <div class="owner-info">
              <span class="owner-name">${this.escapeHtml(ownerAgentName)}</span>
              <span class="owner-id">${ownerAgentId.substring(0, 12)}...</span>
            </div>
          </div>
        ` : ''}

        <!-- 基本信息 -->
        <div class="detail-section">
          <h4>📊 基本信息</h4>
          <div class="info-grid">
            <div class="info-item">
              <label>创建时间</label>
              <span>${this.formatDateTime(task.createdAt)}</span>
            </div>
            ${task.completedAt ? `
              <div class="info-item">
                <label>完成时间</label>
                <span>${this.formatDateTime(task.completedAt)}</span>
              </div>
            ` : ''}
            ${task.updatedAt && task.updatedAt !== task.createdAt ? `
              <div class="info-item">
                <label>更新时间</label>
                <span>${this.formatDateTime(task.updatedAt)}</span>
              </div>
            ` : ''}
            ${task.roleId ? `
              <div class="info-item">
                <label>岗位</label>
                <span>${this.escapeHtml(task.roleName || task.roleId)}</span>
              </div>
            ` : ''}
            ${task.workspacePath ? `
              <div class="info-item">
                <label>工作空间</label>
                <span>${this.escapeHtml(task.workspacePath)}</span>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- 任务目标 -->
        ${task.objective || task.taskBrief?.objective ? `
          <div class="detail-section">
            <h4>🎯 任务目标</h4>
            <p class="task-objective">${this.escapeHtml(task.objective || task.taskBrief.objective)}</p>
          </div>
        ` : ''}

        <!-- 任务委托书 -->
        ${task.taskBrief ? `
          <div class="detail-section">
            <h4>📜 任务委托书</h4>
            <div class="task-brief">
              ${task.taskBrief.constraints && task.taskBrief.constraints.length > 0 ? `
                <div class="brief-item">
                  <label>🔒 约束条件：</label>
                  <ul>
                    ${task.taskBrief.constraints.map(c => `<li>${this.escapeHtml(c)}</li>`).join('')}
                  </ul>
                </div>
              ` : ''}
              ${task.taskBrief.inputs ? `
                <div class="brief-item">
                  <label>📥 输入：</label>
                  <p>${this.escapeHtml(task.taskBrief.inputs)}</p>
                </div>
              ` : ''}
              ${task.taskBrief.outputs ? `
                <div class="brief-item">
                  <label>📤 输出：</label>
                  <p>${this.escapeHtml(task.taskBrief.outputs)}</p>
                </div>
              ` : ''}
              ${task.taskBrief.completion_criteria ? `
                <div class="brief-item">
                  <label>✅ 完成标准：</label>
                  <p>${this.escapeHtml(task.taskBrief.completion_criteria)}</p>
                </div>
              ` : ''}
            </div>
          </div>
        ` : ''}

        <!-- 进度信息 -->
        ${task.progress ? `
          <div class="detail-section">
            <h4>📈 进度</h4>
            <div class="progress-info">
              <div class="progress-bar">
                <div class="progress-fill" style="width: ${task.progress.percentage || 0}%"></div>
              </div>
              <div class="progress-text">
                ${task.progress.percentage || 0}%
                ${task.progress.currentItem ? `- ${this.escapeHtml(task.progress.currentItem)}` : ''}
              </div>
              ${task.progress.totalItems ? `
                <div class="progress-meta">
                  ${task.progress.completedItems || 0} / ${task.progress.totalItems} 项已完成
                </div>
              ` : ''}
            </div>
          </div>
        ` : ''}

        <!-- 相关工件 -->
        ${task.artifacts && task.artifacts.length > 0 ? `
          <div class="detail-section">
            <h4>📦 相关工件 (${task.artifacts.length})</h4>
            <div class="artifacts-list">
              ${task.artifacts.map(artifact => `
                <div class="artifact-item clickable" data-artifact-id="${artifact.id}">
                  <div class="artifact-icon">${this.getArtifactIcon(artifact.type)}</div>
                  <div class="artifact-info">
                    <div class="artifact-name">${this.escapeHtml(artifact.name || artifact.id)}</div>
                    <div class="artifact-meta">
                      <span class="artifact-type">${artifact.type || '未知类型'}</span>
                      <span class="artifact-time">${this.formatTimeAgo(artifact.createdAt)}</span>
                    </div>
                  </div>
                  <button class="btn-small artifact-view-btn" data-artifact-id="${artifact.id}">
                    打开
                  </button>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <!-- 消息记录 -->
        <div class="detail-section">
          <h4>💬 任务消息</h4>
          <div id="task-messages-${task.id}" class="task-messages">
            <div class="loading-state">
              <div class="spinner"></div>
              <p>加载中...</p>
            </div>
          </div>
        </div>

        <!-- 操作按钮 -->
        <div class="detail-section">
          <h4>🔧 操作</h4>
          <div class="action-buttons">
            <button class="btn-primary task-resend-action-btn" data-task-id="${task.id}" data-owner-id="${ownerAgentId}">
              🔄 发送给负责人
            </button>
            <button class="btn-secondary task-copy-btn" data-task-id="${task.id}">
              📋 复制任务信息
            </button>
            ${task.status === 'active' || task.status === 'running' || task.status === 'pending' ? `
              <button class="btn-danger task-cancel-btn" data-task-id="${task.id}">
                ⏹ 取消任务
              </button>
            ` : ''}
          </div>
        </div>

        <!-- 重新发送表单 -->
        <div class="detail-section">
          <h4>✏️ 发送提示词给负责人</h4>
          <div class="resend-form" data-task-id="${task.id}" data-owner-id="${ownerAgentId}">
            <textarea
              id="additional-prompt-${task.id}"
              class="prompt-textarea"
              placeholder="输入额外的提示词或修改要求，这将发送给任务负责人..."
              rows="3"
            ></textarea>
            <div class="form-actions">
              <button class="btn-primary resend-with-prompt-btn" data-task-id="${task.id}" data-owner-id="${ownerAgentId}">
                发送给负责人
              </button>
              <button class="btn-secondary clear-prompt-btn">
                清空
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    // 加载任务消息
    this.loadTaskMessages(taskId, ownerAgentId);

    // 绑定事件委托
    this.bindTaskDetailEvents(chatArea, task, ownerAgentId);
  }

  /**
   * 绑定任务详情页面的事件
   */
  bindTaskDetailEvents(container, task, ownerAgentId) {
    // 移除旧的事件监听器（如果存在）
    const oldHandler = container._taskDetailHandler;
    if (oldHandler) {
      container.removeEventListener('click', oldHandler);
    }

    // 创建新的事件处理器
    const handler = (e) => {
      // 查看工件按钮
      const artifactBtn = e.target.closest('.artifact-view-btn');
      if (artifactBtn) {
        const artifactId = artifactBtn.dataset.artifactId;
        this.viewArtifact(artifactId);
        return;
      }

      // 点击工件项
      const artifactItem = e.target.closest('.artifact-item.clickable');
      if (artifactItem) {
        const artifactId = artifactItem.dataset.artifactId;
        this.viewArtifact(artifactId);
        return;
      }

      // 重新发送按钮
      const resendBtn = e.target.closest('.task-resend-action-btn');
      if (resendBtn) {
        const taskId = resendBtn.dataset.taskId;
        const ownerId = resendBtn.dataset.ownerId;
        this.resendTaskToOwner(taskId, ownerId);
        return;
      }

      // 复制任务信息按钮
      const copyBtn = e.target.closest('.task-copy-btn');
      if (copyBtn) {
        const taskId = copyBtn.dataset.taskId;
        this.copyTaskInfo(taskId);
        return;
      }

      // 取消任务按钮
      const cancelBtn = e.target.closest('.task-cancel-btn');
      if (cancelBtn) {
        const taskId = cancelBtn.dataset.taskId;
        this.cancelTask(taskId);
        return;
      }

      // 带提示词重新发送按钮
      const resendPromptBtn = e.target.closest('.resend-with-prompt-btn');
      if (resendPromptBtn) {
        const taskId = resendPromptBtn.dataset.taskId;
        const ownerId = resendPromptBtn.dataset.ownerId;
        this.resendTaskToOwnerWithPrompt(taskId, ownerId);
        return;
      }

      // 清空按钮
      const clearBtn = e.target.closest('.clear-prompt-btn');
      if (clearBtn) {
        const form = clearBtn.closest('.resend-form');
        const textarea = form.querySelector('textarea');
        textarea.value = '';
        return;
      }
    };

    // 保存处理器引用并添加监听器
    container._taskDetailHandler = handler;
    container.addEventListener('click', handler);
  }

  /**
   * 重新发送任务给负责人
   */
  async resendTaskToOwner(taskId, ownerId) {
    if (!ownerId) {
      this.showError('任务没有负责人，无法发送');
      return;
    }

    const task = this.tasks.get(taskId);
    if (!task) return;

    try {
      // 构建任务消息
      const messageContent = this.buildTaskMessage(task);

      // 发送消息给负责人
      const response = await fetch('/api/send-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: ownerId,
          from: 'user',
          content: messageContent,
          taskId: taskId
        })
      });

      if (!response.ok) {
        throw new Error('发送任务失败');
      }

      this.showSuccess(`任务已发送给负责人：${this.app?.agents?.get(ownerId)?.agentName || ownerId}`);
      await this.loadTasks(); // 刷新任务列表
    } catch (error) {
      console.error('发送任务失败:', error);
      this.showError('发送任务失败: ' + error.message);
    }
  }

  /**
   * 构建任务消息
   */
  buildTaskMessage(task) {
    let message = `请重新处理以下任务：\n\n`;
    message += `任务目标：${task.objective || task.name || '未命名'}\n`;

    if (task.taskBrief) {
      if (task.taskBrief.constraints && task.taskBrief.constraints.length > 0) {
        message += `约束条件：\n${task.taskBrief.constraints.map(c => `- ${c}`).join('\n')}\n`;
      }
      message += `\n输入：${task.taskBrief.inputs || '未指定'}\n`;
      message += `输出：${task.taskBrief.outputs || '未指定'}\n`;
      message += `完成标准：${task.taskBrief.completion_criteria || '未指定'}\n`;
    }

    message += `\n请开始处理任务。`;
    return message;
  }

  /**
   * 重新发送任务给使者（保留向后兼容）
   */
  async resendTask(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    // 使用 ownerAgentId 作为目标
    const ownerId = task.ownerAgentId || task.agentId;
    if (ownerId) {
      await this.resendTaskToOwner(taskId, ownerId);
    } else {
      this.showError('任务没有负责人，无法发送');
    }
  }

  /**
   * 带额外提示词重新发送任务给负责人
   */
  async resendTaskToOwnerWithPrompt(taskId, ownerId) {
    if (!ownerId) {
      this.showError('任务没有负责人，无法发送');
      return;
    }

    const task = this.tasks.get(taskId);
    if (!task) return;

    const textarea = document.getElementById(`additional-prompt-${taskId}`);
    const additionalPrompt = textarea ? textarea.value.trim() : '';

    if (!additionalPrompt) {
      this.showError('请输入额外的提示词');
      return;
    }

    try {
      // 构建任务消息
      let messageContent = this.buildTaskMessage(task);

      // 添加额外提示词
      messageContent += `\n\n=== 额外要求 ===\n${additionalPrompt}\n`;

      // 发送消息给负责人
      const response = await fetch('/api/send-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: ownerId,
          from: 'user',
          content: messageContent,
          taskId: taskId
        })
      });

      if (!response.ok) {
        throw new Error('发送任务失败');
      }

      this.showSuccess(`任务已发送给负责人（含额外提示词）`);

      // 清空输入框
      if (textarea) textarea.value = '';

      await this.loadTasks(); // 刷新任务列表
    } catch (error) {
      console.error('发送任务失败:', error);
      this.showError('发送任务失败: ' + error.message);
    }
  }

  /**
   * 带额外提示词重新发送任务（保留向后兼容）
   */
  async resendTaskWithPrompt(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    // 使用 ownerAgentId 作为目标
    const ownerId = task.ownerAgentId || task.agentId;
    if (ownerId) {
      await this.resendTaskToOwnerWithPrompt(taskId, ownerId);
    } else {
      this.showError('任务没有负责人，无法发送');
    }
  }

  /**
   * 取消任务
   */
  async cancelTask(taskId) {
    if (!confirm('确定要取消此任务吗？')) return;

    try {
      const response = await fetch(`/api/tasks/${taskId}/cancel`, {
        method: 'POST'
      });

      if (!response.ok) {
        throw new Error('取消任务失败');
      }

      this.showSuccess('任务已取消');
      document.getElementById('modal-container').classList.add('hidden');
      await this.loadTasks();
    } catch (error) {
      console.error('取消任务失败:', error);
      this.showError('取消任务失败: ' + error.message);
    }
  }

  /**
   * 查看工件
   */
  viewArtifact(artifactId) {
    // 触发工件查看事件
    if (this.app.artifactManager) {
      this.app.artifactManager.showArtifact(artifactId);
    }
  }

  /**
   * 复制任务信息
   */
  copyTaskInfo(taskId) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    const info = `
任务: ${task.name || task.objective}
状态: ${this.getStatusText(task.status)}
创建时间: ${this.formatDateTime(task.createdAt)}
${task.taskBrief ? `
任务目标: ${task.taskBrief.objective}
约束: ${task.taskBrief.constraints?.join(', ') || '无'}
输出: ${task.taskBrief.outputs || '未指定'}
` : ''}
    `.trim();

    navigator.clipboard.writeText(info).then(() => {
      this.showSuccess('任务信息已复制到剪贴板');
    }).catch(err => {
      console.error('复制失败:', err);
      this.showError('复制失败');
    });
  }

  /**
   * 获取状态图标
   */
  getStatusIcon(status) {
    const icons = {
      'pending': '⏳',
      'active': '🔄',
      'completed': '✅',
      'terminated': '⏹',
      'failed': '❌'
    };
    return icons[status] || '❓';
  }

  /**
   * 获取状态文本
   */
  getStatusText(status) {
    const texts = {
      'pending': '等待中',
      'active': '进行中',
      'completed': '已完成',
      'terminated': '已终止',
      'failed': '失败'
    };
    return texts[status] || '未知';
  }

  /**
   * 获取工件图标
   */
  getArtifactIcon(type) {
    if (type.includes('image')) return '🖼️';
    if (type.includes('json') || type.includes('data')) return '📊';
    if (type.includes('text') || type.includes('markdown')) return '📄';
    if (type.includes('html')) return '🌐';
    return '📎';
  }

  /**
   * 格式化时间
   */
  formatDateTime(dateStr) {
    const date = new Date(dateStr);
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  /**
   * 格式化相对时间
   */
  formatTimeAgo(dateStr) {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = Math.floor((now - date) / 1000);

    if (diff < 60) return '刚刚';
    if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}小时前`;
    if (diff < 604800) return `${Math.floor(diff / 86400)}天前`;
    return this.formatDateTime(dateStr);
  }

  /**
   * HTML 转义
   */
  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  /**
   * 显示成功消息
   */
  showSuccess(message) {
    if (this.app.showToast) {
      this.app.showToast(message, 'success');
    }
  }

  /**
   * 显示错误消息
   */
  showError(message) {
    if (this.app.showToast) {
      this.app.showToast(message, 'error');
    }
  }

  /**
   * 加载任务消息列表
   */
  async loadTaskMessages(taskId, agentId) {
    const container = document.getElementById(`task-messages-${taskId}`);
    if (!container) return;

    if (!agentId) {
      container.innerHTML = `
        <div class="empty-state">
          <p>该任务没有关联的智能体</p>
        </div>
      `;
      return;
    }

    try {
      // 获取智能体的消息
      const response = await fetch(`/api/agent-messages/${agentId}`);
      if (!response.ok) {
        throw new Error('获取消息失败');
      }

      const data = await response.json();
      const messages = data.messages || [];

      if (messages.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <p>暂无消息记录</p>
          </div>
        `;
        return;
      }

      // 按时间排序消息
      const sortedMessages = messages.sort((a, b) =>
        new Date(a.timestamp) - new Date(b.timestamp)
      );

      container.innerHTML = `
        <div class="messages-list">
          ${sortedMessages.map(msg => this.renderMessage(msg)).join('')}
        </div>
      `;
    } catch (error) {
      console.error('加载任务消息失败:', error);
      container.innerHTML = `
        <div class="error-state">
          <p>加载消息失败: ${error.message}</p>
        </div>
      `;
    }
  }

  /**
   * 渲染单条消息
   */
  renderMessage(message) {
    const isUser = message.role === 'user';
    const isSystem = message.type === 'system' || message.role === 'system';

    return `
      <div class="message-item ${isSystem ? 'system-message' : ''} ${isUser ? 'user-message' : 'agent-message'}">
        <div class="message-header">
          <span class="message-role">${this.escapeHtml(message.role || 'unknown')}</span>
          <span class="message-time">${this.formatTimeAgo(message.timestamp)}</span>
        </div>
        <div class="message-content">
          ${isSystem ? this.escapeHtml(message.content) : this.renderMessageContent(message.content)}
        </div>
      </div>
    `;
  }

  /**
   * 渲染消息内容（支持 Markdown）
   */
  renderMessageContent(content) {
    if (typeof marked !== 'undefined' && marked.parse) {
      try {
        return marked.parse(content);
      } catch (e) {
        return this.escapeHtml(content);
      }
    }
    return this.escapeHtml(content);
  }

  /**
   * 关闭模态框
   */
  closeModal() {
    const modal = document.getElementById('modal-container');
    if (modal) {
      modal.classList.add('hidden');
    }
  }
}

// 导出到全局对象
window.TaskManager = TaskManager;
