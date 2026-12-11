/**
 * 现代化界面 - 主应用逻辑
 * Glassmorphism Design
 */

class ModernApp {
  constructor() {
    this.agents = [];
    this.currentAgent = null;
    this.currentView = 'agents';
    this.eventSource = null;
    this.filter = 'all';
    this.sortBy = 'activity';
    this.taskManager = null; // 任务管理器

    // 消息管理器
    this.messageManager = null;

    // 滚动控制
    this.isUserScrolling = false;  // 用户是否正在手动滚动
    this.scrollTimeout = null;     // 滚动检测定时器
    this.newMessageCount = 0;      // 未读新消息计数

    // 性能优化：缓存和工具
    this.renderCache = PerformanceUtils.createRenderCache(200);
    this.agentListUpdater = null; // 延迟初始化
    this.messageListUpdater = null; // 延迟初始化
    this.lastMessagesHash = null; // 用于检测消息变化

    // 防抖的加载方法（增加防抖时间以降低更新频率）
    this.loadMessagesDebounced = PerformanceUtils.debounce(this.loadMessages.bind(this), 1000); // 300ms → 1000ms
    this.loadAgentsDebounced = PerformanceUtils.debounce(this.loadAgents.bind(this), 2000); // 1000ms → 2000ms

    // 虚拟滚动（用于消息列表）
    this.virtualScroll = PerformanceUtils.createVirtualScroll({
      itemHeight: 120,
      containerHeight: 600,
      overscan: 3
    });

    this.init();
  }

  async init() {
    console.log('🚀 初始化现代化界面...');

    // 绑定事件
    this.bindEvents();

    // 初始化拖拽调整高度功能
    this.initResizableInput();

    // 初始化 DOM 更新器
    this.agentListUpdater = PerformanceUtils.createDOMUpdater('agent-list');
    this.messageListUpdater = PerformanceUtils.createDOMUpdater('chat-area');

    // 初始化消息管理器
    if (typeof MessageManager !== 'undefined') {
      this.messageManager = new MessageManager(this);
      console.log('✅ 消息管理器已初始化');
    }

    // 懒加载任务管理器 - 只在需要时初始化
    this.taskManagerInitialized = false;

    // 加载核心数据
    await this.loadAgents();

    // 建立 SSE 连接
    this.connectSSE();

    // 检查并显示恢复通知
    await this.showRecoveryNotification();

    this.showToast('欢迎使用 Agent Society!', 'success');

    // 延迟加载非关键功能
    setTimeout(() => {
      this.lazyLoadNonCritical();
    }, 1000);
  }

  /**
   * 懒加载非关键功能
   */
  async lazyLoadNonCritical() {
    console.log('🔄 懒加载非关键功能...');

    // 预加载任务管理器（但不初始化）
    if (typeof TaskManager !== 'undefined') {
      this.taskManager = new TaskManager(this);
      console.log('✅ 任务管理器已预加载');
    }

    // 预加载其他可能用到的资源
    // 这里可以添加更多的预加载逻辑
  }

  /**
   * 确保任务管理器已初始化
   */
  ensureTaskManager() {
    if (!this.taskManagerInitialized && this.taskManager) {
      this.taskManager.init();
      this.taskManagerInitialized = true;
      console.log('✅ 任务管理器已初始化');
    }
  }

  bindEvents() {
    // 导航切换
    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', (e) => {
        const view = e.currentTarget.dataset.view;
        this.switchView(view);
      });
    });

    // 过滤器切换
    document.querySelectorAll('.chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        const filter = e.currentTarget.dataset.filter;
        this.setFilter(filter);
      });
    });

    // 排序按钮
    document.querySelectorAll('.sort-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const sort = e.currentTarget.dataset.sort;
        this.setSort(sort);
      });
    });

    // 全局搜索（使用防抖 - 增加防抖时间）
    const searchInput = document.getElementById('global-search');
    const handleSearchDebounced = PerformanceUtils.debounce((value) => {
      this.handleSearch(value);
    }, 500); // 300ms → 500ms
    searchInput.addEventListener('input', (e) => {
      handleSearchDebounced(e.target.value);
    });

    // 消息输入
    const messageInput = document.getElementById('message-input');
    const sendBtn = document.getElementById('send-btn');

    sendBtn.addEventListener('click', () => this.sendMessage());

    messageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });

    // 自动调整输入框高度（使用节流优化性能 - 增加节流时间）
    const adjustHeightThrottled = PerformanceUtils.throttle((target) => {
      target.style.height = 'auto';
      target.style.height = Math.min(target.scrollHeight, 200) + 'px';
    }, 200); // 100ms → 200ms

    messageInput.addEventListener('input', (e) => {
      adjustHeightThrottled(e.target);
    });

    // 工具栏按钮
    document.getElementById('settings-btn')?.addEventListener('click', () => {
      this.showSettings();
    });

    document.getElementById('artifacts-btn')?.addEventListener('click', () => {
      this.showArtifacts();
    });

    // 模态框关闭
    document.getElementById('modal-close')?.addEventListener('click', () => {
      this.closeModal();
    });

    // 模态框容器点击关闭
    document.getElementById('modal-container')?.addEventListener('click', (e) => {
      if (e.target.id === 'modal-container') {
        this.closeModal();
      }
    });

    // 使用事件委托处理复制按钮点击（性能优化）
    const chatArea = document.getElementById('chat-area');
    chatArea.addEventListener('click', async (e) => {
      const copyBtn = e.target.closest('.message-copy-btn');
      if (copyBtn) {
        e.stopPropagation();
        const messageBubble = copyBtn.closest('.message-bubble');
        const messageContent = messageBubble.querySelector('.message-content');

        let textToCopy = '';
        if (messageContent) {
          const jsonViewer = messageContent.querySelector('.json-viewer');
          if (jsonViewer) {
            textToCopy = jsonViewer.textContent;
          } else {
            textToCopy = messageContent.textContent;
          }
        }

        if (textToCopy) {
          await this.copyToClipboard(textToCopy, copyBtn);
        }
      }
    });

    // 消息控制面板事件（延迟绑定，确保 DOM 已加载）
    setTimeout(() => {
      this.bindMessageControlEvents();
    }, 100);
  }

  /**
   * 绑定消息控制面板事件
   */
  bindMessageControlEvents() {
    // 视图模式切换
    document.querySelectorAll('.view-mode-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const view = e.currentTarget.dataset.view;
        this.switchMessageView(view);
      });
    });

    // 消息类型筛选
    const typeFilter = document.getElementById('message-type-filter');
    typeFilter?.addEventListener('change', (e) => {
      if (this.messageManager) {
        this.messageManager.setFilter('type', e.target.value);
        this.renderMessages(this.messageManager.filteredMessages);
      }
    });

    // 消息搜索
    const searchInput = document.getElementById('message-search');
    const handleSearchDebounced = PerformanceUtils.debounce((value) => {
      if (this.messageManager) {
        this.messageManager.setFilter('search', value);
        this.renderMessages(this.messageManager.filteredMessages);
      }
    }, 500);
    searchInput?.addEventListener('input', (e) => {
      handleSearchDebounced(e.target.value);
    });

    // 分组方式
    const groupBySelect = document.getElementById('group-by-select');
    groupBySelect?.addEventListener('change', (e) => {
      this.renderMessages(this.messageManager?.filteredMessages || [], e.target.value);
    });

    // 刷新按钮
    document.getElementById('refresh-messages-btn')?.addEventListener('click', () => {
      this.refreshMessages();
    });

    // 展开/折叠全部
    document.getElementById('toggle-all-btn')?.addEventListener('click', () => {
      this.toggleAllGroups();
    });

    // 加载更多按钮
    document.getElementById('load-more-btn')?.addEventListener('click', () => {
      this.loadMoreMessages();
    });

    // 聊天区域滚动监听
    const chatArea = document.getElementById('chat-area');
    if (chatArea) {
      chatArea.addEventListener('scroll', () => {
        this.handleChatScroll();
      });
    }
  }

  /**
   * 处理聊天区域滚动
   */
  handleChatScroll() {
    const chatArea = document.getElementById('chat-area');
    if (!chatArea) return;

    // 检测是否在底部
    const isAtBottom = this.isAtBottom(chatArea);

    if (!isAtBottom) {
      // 用户正在滚动（不在底部）
      this.isUserScrolling = true;

      // 清除之前的定时器
      if (this.scrollTimeout) {
        clearTimeout(this.scrollTimeout);
      }

      // 3秒后自动重置状态
      this.scrollTimeout = setTimeout(() => {
        this.isUserScrolling = false;
      }, 3000);
    } else {
      // 用户滚动到底部
      this.isUserScrolling = false;
      this.newMessageCount = 0;
      this.hideNewMessageIndicator();
    }
  }

  /**
   * 检测聊天区域是否在底部
   */
  isAtBottom(chatArea) {
    const threshold = 100; // 100px 容差
    return chatArea.scrollHeight - chatArea.scrollTop - chatArea.clientHeight < threshold;
  }

  /**
   * 切换消息视图模式
   */
  switchMessageView(viewMode) {
    if (!this.messageManager) return;

    // 更新按钮状态
    document.querySelectorAll('.view-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === viewMode);
    });

    // 设置视图模式
    this.messageManager.setViewMode(viewMode);

    // 显示/隐藏时间轴视图
    const timelineView = document.getElementById('timeline-view');
    const chatArea = document.getElementById('chat-area');

    if (viewMode === 'timeline') {
      timelineView?.classList.remove('hidden');
      chatArea?.classList.add('hidden');
      this.renderTimeline();
    } else {
      timelineView?.classList.add('hidden');
      chatArea?.classList.remove('hidden');
      this.renderMessages(this.messageManager.filteredMessages);
    }
  }

  /**
   * 渲染时间轴视图
   */
  renderTimeline() {
    if (!this.messageManager) return;

    const container = document.getElementById('timeline-container');
    if (!container) return;

    const timeline = this.messageManager.getTimelineData();

    let html = '<div class="timeline">';
    for (const item of timeline) {
      html += `
        <div class="timeline-item" data-type="${item.type}">
          <div class="timeline-dot"></div>
          <div class="timeline-time">${item.timeLabel}</div>
          <div class="timeline-content">
            ${this.renderMessageItem(item.message)}
          </div>
        </div>
      `;
    }
    html += '</div>';

    container.innerHTML = html;
  }

  /**
   * 刷新消息
   */
  async refreshMessages() {
    if (!this.messageManager || !this.currentAgent) return;

    try {
      await this.messageManager.loadMessages();
      this.renderMessages(this.messageManager.filteredMessages);
      this.updateMessageStats();
      this.showToast('消息已刷新', 'success');
    } catch (error) {
      this.showToast('刷新失败: ' + error.message, 'error');
    }
  }

  /**
   * 加载更多消息
   */
  async loadMoreMessages() {
    if (!this.messageManager) return;

    // 检查是否有更多消息可加载
    if (!this.messageManager.pagination.hasMore) {
      this.showToast('没有更多历史消息了', 'info');
      return;
    }

    try {
      const btn = document.getElementById('load-more-btn');
      if (btn) {
        btn.textContent = '⏳ 加载中...';
        btn.disabled = true;
      }

      await this.messageManager.loadMoreMessages();

      // 获取当前分组模式
      const groupBySelect = document.getElementById('group-by-select');
      const groupBy = groupBySelect?.value || 'none';

      // 重新渲染所有消息（新消息已插入到前面）
      this.renderMessages(this.messageManager.filteredMessages, groupBy);

      this.updateLoadMoreButton();

      // 保持滚动位置（避免跳动）
      const chatArea = document.getElementById('chat-area');
      if (chatArea) {
        const scrollHeight = chatArea.scrollHeight;
        const oldScrollHeight = parseInt(chatArea.dataset.oldScrollHeight || scrollHeight);
        chatArea.scrollTop = scrollHeight - oldScrollHeight;
      }
    } catch (error) {
      console.error('❌ 加载更多消息失败:', error);

      // 恢复按钮状态
      const btn = document.getElementById('load-more-btn');
      if (btn) {
        btn.textContent = '⏳ 加载更多历史消息...';
        btn.disabled = false;
      }

      this.showToast('加载失败: ' + error.message, 'error');
    }
  }

  /**
   * 更新加载更多按钮状态
   */
  updateLoadMoreButton() {
    const container = document.getElementById('load-more-container');
    const btn = document.getElementById('load-more-btn');

    if (!this.messageManager) return;

    // 检查按钮是否存在
    if (!btn || !container) return;

    if (this.messageManager.pagination.hasMore) {
      container.classList.remove('hidden');
      btn.textContent = '⏳ 加载更多历史消息...';
      btn.disabled = false;
    } else {
      container.classList.add('hidden');
    }
  }

  /**
   * 更新消息统计
   */
  updateMessageStats() {
    if (!this.messageManager) return;

    const stats = this.messageManager.getStatistics();
    const statsEl = document.getElementById('message-stats');

    if (statsEl) {
      statsEl.innerHTML = `
        <span title="总消息数">💬 ${stats.total}</span>
        <span title="用户消息">👤 ${stats.user}</span>
        <span title="AI回复">🤖 ${stats.assistant}</span>
        <span title="工具调用">🔧 ${stats.toolCalls}</span>
      `;
    }
  }

  /**
   * 切换所有分组的折叠状态
   */
  toggleAllGroups() {
    if (!this.messageManager) return;

    // 简单实现：清空所有折叠状态
    this.messageManager.collapsedGroups.clear();
    this.renderMessages(this.messageManager.filteredMessages);
    this.showToast('已展开所有分组', 'success');
  }

  /**
   * 滚动聊天区域到底部
   */
  scrollToBottom() {
    const chatArea = document.getElementById('chat-area');
    if (chatArea) {
      // 使用 requestAnimationFrame 确保 DOM 更新完成
      requestAnimationFrame(() => {
        chatArea.scrollTop = chatArea.scrollHeight;
      });
    }
  }

  /**
   * 显示新消息提示
   */
  showNewMessageIndicator() {
    this.newMessageCount++;
    const indicator = document.getElementById('new-message-indicator');
    if (indicator) {
      indicator.textContent = `↓ ${this.newMessageCount} 条新消息`;
      indicator.classList.remove('hidden');
      indicator.style.display = 'flex';

      // 点击提示滚动到底部
      indicator.onclick = () => {
        this.scrollToBottom();
        this.isUserScrolling = false;
        this.newMessageCount = 0;
        this.hideNewMessageIndicator();
      };
    }
  }

  /**
   * 隐藏新消息提示
   */
  hideNewMessageIndicator() {
    const indicator = document.getElementById('new-message-indicator');
    if (indicator) {
      indicator.classList.add('hidden');
      indicator.style.display = 'none';
    }
  }

  async loadAgents() {
    try {
      const response = await API.getAgents();
      this.agents = response.agents || [];
      this.renderAgents();

      // 默认选择 root 智能体
      if (!this.currentAgent && this.agents.length > 0) {
        const rootAgent = this.agents.find(a => a.id === 'root');
        if (rootAgent) {
          console.log('🎯 默认选择 root 智能体');
          await this.selectAgent(rootAgent.id);
        }
      }
    } catch (error) {
      console.error('加载智能体失败:', error);
      this.showToast('加载失败: ' + error.message, 'error');
    }
  }

  renderAgents() {
    // 更新过滤器按钮的数字
    this.updateFilterCounts();

    // 过滤
    let filtered = this.agents.filter(agent => {
      const isTerminated = agent.status === 'terminated';
      if (this.filter === 'all') return true; // 显示全部智能体
      if (this.filter === 'active') return !isTerminated; // 只显示活跃的
      if (this.filter === 'terminated') return isTerminated; // 只显示已终止的
      return true;
    });

    // 排序 - 使用固定排序，user 和 root 固定在前面
    filtered = this.sortAgents(filtered);

    // 绑定点击事件（使用事件委托，只绑定一次）
    const container = document.getElementById('agent-list');

    // 清空容器中的初始状态元素（如 loading-state）
    const loadingState = container.querySelector('.loading-state');
    if (loadingState) {
      loadingState.remove();
    }

    // 使用增量更新
    if (this.agentListUpdater) {
      const result = this.agentListUpdater.update(
        filtered,
        (agent) => this.renderAgentItem(agent),
        (agent) => agent.id,
        (element, agent) => {
          // 更新选中状态
          const isActive = this.currentAgent?.id === agent.id;
          element.classList.toggle('active', isActive);

          // 更新状态
          const statusIndicator = element.querySelector('.agent-status');
          if (statusIndicator) {
            statusIndicator.classList.toggle('terminated', agent.status === 'terminated');
          }
        }
      );

      console.log(`🔄 智能体列表增量更新: +${result.added} -${result.removed} ~${result.updated}`);
    } else {
      // 降级到传统渲染
      this.renderAgentsLegacy(filtered);
    }

    if (!container.hasAttribute('data-delegate-bound')) {
      container.addEventListener('click', (e) => {
        const card = e.target.closest('.agent-card');
        if (card) {
          const agentId = card.dataset.agentId;
          this.selectAgent(agentId);
        }
      });
      container.setAttribute('data-delegate-bound', 'true');
    }
  }

  /**
   * 渲染单个智能体项（简化 DOM 结构）
   */
  renderAgentItem(agent) {
    const isTerminated = agent.status === 'terminated';
    const isActive = this.currentAgent?.id === agent.id;
    // 扁平化 DOM 结构，减少嵌套
    return `
      <div class="agent-card ${isActive ? 'active' : ''}" data-agent-id="${agent.id}">
        <span class="agent-status ${isTerminated ? 'terminated' : ''}"></span>
        <span class="agent-name">${this.escapeHtml(agent.customName || agent.agentName || agent.roleName || '未命名')}</span>
        <span class="agent-role">${this.escapeHtml(agent.roleName || '未知角色')}</span>
        <span class="agent-meta">⚡ ${agent.computeStatus || 'idle'} · 📅 ${this.formatTime(agent.createdAt)}</span>
      </div>
    `;
  }

  /**
   * 传统渲染方法（降级使用）
   */
  renderAgentsLegacy(filtered) {
    const container = document.getElementById('agent-list');

    if (filtered.length === 0) {
      if (!container.querySelector('.empty-state')) {
        container.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon">🔍</div>
            <p>没有找到智能体</p>
          </div>
        `;
      }
      return;
    }

    container.innerHTML = filtered.map(agent => this.renderAgentItem(agent)).join('');
  }

  async selectAgent(agentId) {
    try {
      this.currentAgent = this.agents.find(a => a.id === agentId);
      if (!this.currentAgent) {
        this.showToast('智能体不存在', 'error');
        return;
      }

      // 更新选中状态
      this.renderAgents();

      // 加载消息
      await this.loadMessages(agentId);
    } catch (error) {
      console.error('选择智能体失败:', error);
      this.showToast('加载失败: ' + error.message, 'error');
    }
  }

  async loadMessages(agentId) {
    try {
      console.log(`📨 加载消息: agentId=${agentId}`);

      // 使用消息管理器加载
      if (this.messageManager) {
        try {
          await this.messageManager.init(agentId);
        } catch (initError) {
          console.error('❌ MessageManager init failed:', initError);
          this.showToast('初始化消息管理器失败: ' + initError.message, 'error');
          return;
        }

        // 获取筛选后的消息
        const messages = this.messageManager.filteredMessages;

        // 获取当前分组模式
        const groupBySelect = document.getElementById('group-by-select');
        const groupBy = groupBySelect?.value || 'none';

        console.log(`✅ Loaded ${messages.length} messages, grouping by: ${groupBy}`);

        // 渲染消息
        try {
          this.renderMessages(messages, groupBy);
        } catch (renderError) {
          console.error('❌ Render messages failed:', renderError);
          this.showToast('渲染消息失败: ' + renderError.message, 'error');
          return;
        }

        // 更新统计信息
        this.updateMessageStats();

        // 更新加载更多按钮
        this.updateLoadMoreButton();

        // 滚动到底部（首次加载）
        this.scrollToBottom();
      } else {
        // 降级到原始方法
        const response = await fetch(`/api/agent-messages/${encodeURIComponent(agentId)}`);
        if (!response.ok) {
          throw new Error('获取消息失败');
        }

        const data = await response.json();
        const messages = data.messages || [];
        this.renderMessages(messages);
      }

      // 滚动到底部
      const chatArea = document.getElementById('chat-area');
      if (chatArea) {
        // 使用 requestAnimationFrame 确保渲染完成后再滚动
        requestAnimationFrame(() => {
          chatArea.scrollTop = chatArea.scrollHeight;
        });
      }

      console.log(`✅ 消息加载完成`);
    } catch (error) {
      console.error('加载消息失败:', error);
      this.showToast('加载消息失败: ' + error.message, 'error');
    }
  }

  renderMessages(messages, groupBy = 'none') {
    const chatArea = document.getElementById('chat-area');

    // 安全检查
    if (!chatArea) {
      console.error('❌ chat-area element not found');
      return;
    }

    if (!messages || messages.length === 0) {
      // 显示"暂无消息"的空状态
      chatArea.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">💬</div>
          <h2>暂无消息</h2>
          <p>发送第一条消息开始对话</p>
        </div>
      `;
      return;
    }

    // 保存当前滚动高度（用于加载更多后保持位置）
    if (chatArea.scrollTop > 0) {
      chatArea.dataset.oldScrollHeight = chatArea.scrollHeight.toString();
    }

    // 清空容器（保留加载更多按钮）
    const loadMoreContainer = document.getElementById('load-more-container');
    chatArea.innerHTML = '';
    if (loadMoreContainer) {
      chatArea.appendChild(loadMoreContainer);
    }

    // 根据分组方式渲染
    if (groupBy === 'date' && this.messageManager) {
      this.renderGroupedByDate(messages, chatArea);
    } else if (groupBy === 'task' && this.messageManager) {
      this.renderGroupedByTask(messages, chatArea);
    } else if (groupBy === 'type' && this.messageManager) {
      this.renderGroupedByType(messages, chatArea);
    } else {
      // 标准视图，直接渲染所有消息
      this.renderStandardMessages(messages, chatArea);
    }
  }

  /**
   * 标准消息渲染
   */
  renderStandardMessages(messages, container) {
    const messagesHtml = messages.map(msg => this.renderMessageItem(msg)).join('');
    container.innerHTML = messagesHtml;
  }

  /**
   * 按日期分组渲染
   */
  renderGroupedByDate(messages, container) {
    if (!this.messageManager) {
      console.error('❌ messageManager not available');
      this.renderStandardMessages(messages, container);
      return;
    }

    const groups = this.messageManager.groupByDate(messages);

    let html = '';
    for (const group of groups) {
      html += `
        <div class="message-group date-group" data-group-id="${group.key}">
          <div class="group-header" onclick="app.toggleGroup('${group.key}')">
            <span class="group-label">${group.label}</span>
            <span class="group-count">${group.messages.length}</span>
            <span class="group-toggle">${group.collapsed ? '▶' : '▼'}</span>
          </div>
          <div class="group-messages" style="display: ${group.collapsed ? 'none' : 'block'}">
            ${group.messages.map(msg => this.renderMessageItem(msg)).join('')}
          </div>
        </div>
      `;
    }
    container.innerHTML = html;
  }

  /**
   * 按任务分组渲染
   */
  renderGroupedByTask(messages, container) {
    if (!this.messageManager) {
      console.error('❌ messageManager not available');
      this.renderStandardMessages(messages, container);
      return;
    }

    const groups = this.messageManager.groupByTask(messages);

    let html = '';
    for (const group of groups) {
      html += `
        <div class="message-group task-group" data-group-id="${group.key}">
          <div class="group-header" onclick="app.toggleGroup('${group.key}')">
            <span class="group-label">📋 任务: ${group.key.substring(0, 8)}...</span>
            <span class="group-count">${group.messages.length}</span>
            <span class="group-toggle">${group.collapsed ? '▶' : '▼'}</span>
          </div>
          <div class="group-messages" style="display: ${group.collapsed ? 'none' : 'block'}">
            ${group.messages.map(msg => this.renderMessageItem(msg)).join('')}
          </div>
        </div>
      `;
    }
    container.innerHTML = html;
  }

  /**
   * 按类型分组渲染
   */
  renderGroupedByType(messages, container) {
    if (!this.messageManager) {
      console.error('❌ messageManager not available');
      this.renderStandardMessages(messages, container);
      return;
    }

    const groups = this.messageManager.groupByType(messages);

    let html = '';
    for (const group of groups) {
      html += `
        <div class="message-group type-group" data-group-id="${group.key}">
          <div class="group-header" onclick="app.toggleGroup('${group.key}')">
            <span class="group-label">${group.label}</span>
            <span class="group-count">${group.messages.length}</span>
            <span class="group-toggle">${group.collapsed ? '▶' : '▼'}</span>
          </div>
          <div class="group-messages" style="display: ${group.collapsed ? 'none' : 'block'}">
            ${group.messages.map(msg => this.renderMessageItem(msg)).join('')}
          </div>
        </div>
      `;
    }
    container.innerHTML = html;
  }

  /**
   * 切换分组折叠状态
   */
  toggleGroup(groupId) {
    if (!this.messageManager) return;

    this.messageManager.toggleGroup(groupId);

    // 更新UI
    const group = document.querySelector(`[data-group-id="${groupId}"]`);
    if (group) {
      const header = group.querySelector('.group-header');
      const messages = group.querySelector('.group-messages');
      const toggle = group.querySelector('.group-toggle');

      if (this.messageManager.collapsedGroups.has(groupId)) {
        messages.style.display = 'none';
        toggle.textContent = '▶';
      } else {
        messages.style.display = 'block';
        toggle.textContent = '▼';
      }
    }
  }

  /**
   * 计算消息列表的哈希值
   */
  calculateMessagesHash(messages) {
    return messages.map(msg => {
      const content = msg.payload ?
        (typeof msg.payload === 'string' ? msg.payload : JSON.stringify(msg.payload)) :
        '';
      return `${msg.id || ''}-${msg.createdAt || ''}-${PerformanceUtils.hash(content)}`;
    }).join('|');
  }

  /**
   * 渲染单个消息项（简化 DOM 结构）
   */
  renderMessageItem(msg) {
    // 安全检查
    if (!msg) {
      console.error('❌ renderMessageItem: msg is null or undefined');
      return '<div class="message error">❌ 消息数据无效</div>';
    }

    const isUser = msg.from === 'user' || msg.role === 'user';

    // 检查是否为错误消息
    if (msg.payload && msg.payload.kind === 'error') {
      return this.renderErrorMessage(msg);
    }

    // 检查是否为中断消息
    if (msg.payload && msg.payload.kind === 'abort') {
      return this.renderAbortMessage(msg);
    }

    // 从 payload 中提取消息内容
    let msgContent = '';
    try {
      if (msg.payload) {
        if (typeof msg.payload === 'string') {
          msgContent = msg.payload;
        } else if (msg.payload.text) {
          msgContent = msg.payload.text;
        } else if (msg.payload.content) {
          msgContent = msg.payload.content;
        } else if (msg.payload.message) {
          msgContent = msg.payload.message;
        } else {
          // 是 JSON 对象，格式化显示
          msgContent = JSON.stringify(msg.payload, null, 2);
        }
      }
    } catch (e) {
      console.error('❌ Error extracting message content:', e);
      msgContent = '(无法解析消息内容)';
    }

    const timestamp = msg.createdAt || msg.timestamp;

    // 安全获取发送者名称
    let senderName = 'AI';
    try {
      if (isUser) {
        senderName = '用户';
      } else {
        // 从消息的 from 字段获取发送者 ID
        const fromId = msg.from;

        if (fromId && this.currentAgent && fromId === this.currentAgent.id) {
          // 消息来自当前选中的智能体
          senderName = this.currentAgent?.customName ||
                       this.currentAgent?.agentName ||
                       this.currentAgent?.roleName ||
                       'AI';
        } else if (fromId) {
          // 消息来自其他智能体，从智能体列表中查找
          const agent = this.agents.find(a => a.id === fromId);
          if (agent) {
            senderName = agent.customName || agent.agentName || agent.roleName || 'AI';
          } else {
            senderName = fromId; // 找不到智能体，显示 ID
          }
        } else {
          senderName = 'AI';
        }
      }
    } catch (e) {
      console.error('❌ Error getting sender name:', e);
      senderName = 'AI';
    }

    // 扁平化 DOM 结构
    return `
      <div class="message ${isUser ? 'user' : 'assistant'}">
        <button class="message-copy-btn" title="复制">📋</button>
        <span class="message-sender">${senderName}</span>
        <span class="message-time">${timestamp ? new Date(timestamp).toLocaleString() : ''}</span>
        <div class="message-content">${this.formatMessageCached(msgContent)}</div>
      </div>
    `;
  }

  /**
   * 带缓存的消息格式化
   */
  formatMessageCached(content) {
    try {
      // 使用内容哈希作为缓存键
      const cacheKey = PerformanceUtils.hash(content);

      if (this.renderCache.has(cacheKey)) {
        return this.renderCache.get(cacheKey);
      }

      const result = this.formatMessage(content);
      this.renderCache.set(cacheKey, result);
      return result;
    } catch (e) {
      console.error('❌ Error in formatMessageCached:', e);
      return `<pre>${content}</pre>`;
    }
  }

  /**
   * 传统渲染方法（降级使用）
   */
  renderMessagesLegacy(messages) {
    const chatArea = document.getElementById('chat-area');

    // 生成新消息的 HTML
    const newMessagesHtml = messages.map(msg => this.renderMessageItem(msg)).join('');

    // 更新 DOM
    chatArea.innerHTML = newMessagesHtml;

    // 滚动到底部
    chatArea.scrollTop = chatArea.scrollHeight;
  }

  /**
   * 渲染错误消息
   */
  renderErrorMessage(msg) {
    const payload = msg.payload || {};
    const errorType = payload.errorType || 'unknown_error';
    const errorMessage = payload.message || '发生未知错误';
    const timestamp = msg.createdAt || msg.timestamp;

    const errorTypeNames = {
      'llm_call_failed': 'LLM 调用失败',
      'llm_call_aborted': 'LLM 调用已中断',
      'context_limit_exceeded': '上下文超出限制',
      'max_tool_rounds_exceeded': '工具调用次数超限',
      'agent_message_processing_failed': '智能体处理异常',
      'network_error': '网络错误',
      'api_error': 'API 错误'
    };
    const errorTypeName = errorTypeNames[errorType] || errorType;

    // 构建详细信息
    const details = [];
    details.push(`错误类型: ${errorType}`);
    if (payload.agentId) details.push(`智能体: ${payload.agentId}`);
    if (payload.errorName) details.push(`错误名称: ${payload.errorName}`);
    if (payload.originalError) details.push(`原始错误: ${payload.originalError}`);
    if (payload.taskId) details.push(`任务ID: ${payload.taskId}`);
    if (payload.originalMessageId) details.push(`消息ID: ${payload.originalMessageId}`);
    const detailsText = details.join('\n');

    return `
      <div class="message error-message">
        <div class="message-bubble error-bubble">
          <div class="error-header">
            <span class="error-indicator">❌</span>
            <span class="error-type">${this.escapeHtml(errorTypeName)}</span>
            <span class="error-time">${timestamp ? new Date(timestamp).toLocaleString() : ''}</span>
          </div>
          <div class="error-content">
            <div class="error-main-message">⚠️ ${this.escapeHtml(errorMessage)}</div>
            <pre class="error-details">${this.escapeHtml(detailsText)}</pre>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * 渲染中断消息
   */
  renderAbortMessage(msg) {
    const payload = msg.payload || {};
    const abortMessage = payload.message || 'LLM 调用已中断';
    const timestamp = msg.createdAt || msg.timestamp;

    return `
      <div class="message abort-message">
        <div class="message-bubble abort-bubble">
          <div class="abort-header">
            <span class="abort-indicator">⏹️</span>
            <span class="abort-type">已中断</span>
            <span class="abort-time">${timestamp ? new Date(timestamp).toLocaleString() : ''}</span>
          </div>
          <div class="abort-content">
            ⚠️ ${this.escapeHtml(abortMessage)}
          </div>
        </div>
      </div>
    `;
  }

  formatMessage(content) {
    if (!content) return '';

    // 检查是否为 JSON 字符串
    if (this.isJsonString(content)) {
      try {
        const jsonObj = JSON.parse(content);
        // 如果是简单对象（非嵌套太深），使用格式化显示
        if (typeof jsonObj === 'object' && jsonObj !== null) {
          return `<pre class="json-viewer">${this.syntaxHighlightJson(jsonObj)}</pre>`;
        }
      } catch (e) {
        // 不是有效的 JSON，继续处理
      }
    }

    let formatted = String(content)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // 使用 marked 解析 Markdown
    if (typeof marked !== 'undefined') {
      try {
        return marked.parse(formatted);
      } catch (e) {
        console.warn('Markdown 解析失败:', e);
      }
    }

    return formatted.replace(/\n/g, '<br>');
  }

  /**
   * 检查字符串是否为 JSON
   */
  isJsonString(str) {
    if (typeof str !== 'string') return false;
    const trimmed = str.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        JSON.parse(trimmed);
        return true;
      } catch (e) {
        return false;
      }
    }
    return false;
  }

  /**
   * JSON 语法高亮
   */
  syntaxHighlightJson(obj) {
    const jsonStr = JSON.stringify(obj, null, 2);

    // 定义语法高亮的颜色
    const colors = {
      key: '#9cdcfe',        // 蓝色 - 属性名
      string: '#ce9178',     // 橙色 - 字符串
      number: '#b5cea8',     // 绿色 - 数字
      boolean: '#569cd6',    // 蓝紫色 - 布尔值
      null: '#569cd6'       // 蓝紫色 - null
    };

    // JSON语法高亮 - 按顺序匹配不同的token类型
    let highlighted = jsonStr;

    // 1. 匹配属性名 (带引号和冒号的)
    highlighted = highlighted.replace(/"([^"]+)":/g, (match, key) => {
      return `<span style="color: ${colors.key}">"${this.escapeHtml(key)}"</span>:`;
    });

    // 2. 匹配字符串值 (冒号后面的引号内容)
    highlighted = highlighted.replace(/:\s*"([^"]*)"/g, (match, value) => {
      return `: <span style="color: ${colors.string}">"${this.escapeHtml(value)}"</span>`;
    });

    // 3. 匹配数字
    highlighted = highlighted.replace(/:\s*(-?\d+\.?\d*)/g, (match, number) => {
      return `: <span style="color: ${colors.number}">${number}</span>`;
    });

    // 4. 匹配布尔值和null
    highlighted = highlighted.replace(/:\s*(true|false)/g, (match, value) => {
      return `: <span style="color: ${colors.boolean}">${value}</span>`;
    });

    highlighted = highlighted.replace(/:\s*(null)/g, (match) => {
      return `: <span style="color: ${colors.null}">null</span>`;
    });

    return highlighted;
  }

  async sendMessage() {
    if (!this.currentAgent) {
      this.showToast('请先选择一个智能体', 'warning');
      return;
    }

    const input = document.getElementById('message-input');
    const message = input.value.trim();

    if (!message) {
      return;
    }

    try {
      input.value = '';
      input.style.height = 'auto';
      input.disabled = true;

      await API.sendMessage(this.currentAgent.id, message);
      this.showToast('消息已发送', 'success');

      // 重新加载消息
      await this.loadMessages(this.currentAgent.id);
    } catch (error) {
      console.error('发送消息失败:', error);
      this.showToast('发送失败: ' + error.message, 'error');
    } finally {
      input.disabled = false;
      input.focus();
    }
  }

  switchView(view) {
    this.currentView = view;

    // 更新导航状态
    document.querySelectorAll('.nav-item').forEach(item => {
      item.classList.toggle('active', item.dataset.view === view);
    });

    // 切换面板
    document.querySelectorAll('.view-panel').forEach(panel => {
      panel.classList.add('hidden');
    });

    const viewPanel = document.getElementById(`${view}-view`);
    if (viewPanel) {
      viewPanel.classList.remove('hidden');
    }

    // 按需加载对应视图数据
    if (view === 'overview') {
      this.loadOverview();
    } else if (view === 'modules') {
      this.loadModules();
    } else if (view === 'tasks') {
      // 确保任务管理器已初始化
      this.ensureTaskManager();
      if (this.taskManager) {
        this.taskManager.loadTasks();
      }
    }
  }

  async loadOverview() {
    try {
      const [agentsResponse, rolesResponse, orgResponse] = await Promise.all([
        API.getAgents(),
        API.getRoles(),
        API.getOrgStructure()
      ]);

      const agents = agentsResponse.agents || [];
      const roles = rolesResponse.roles || [];
      const orgData = orgResponse.orgStructure || { roles: [], agents: [] };

      // 更新统计
      document.getElementById('total-agents').textContent = agents.length;
      document.getElementById('active-agents').textContent = agents.filter(a => !a.terminated).length;
      document.getElementById('total-roles').textContent = roles.length;

      // 计算消息总数
      const totalMessages = agents.reduce((sum, a) => sum + (a.messageCount || 0), 0);
      document.getElementById('total-messages').textContent = totalMessages;

      // 渲染组织架构树
      this.renderOrgTree(orgData);
    } catch (error) {
      console.error('加载总览失败:', error);
      this.showToast('加载总览失败: ' + error.message, 'error');
    }
  }

  async loadModules() {
    try {
      const response = await API.getModules();
      const modules = response.modules || [];

      const container = document.getElementById('modules-list');
      container.innerHTML = modules.map(module => `
        <div class="module-card">
          <div class="module-name">${this.escapeHtml(module.name)}</div>
          <div class="module-status">${module.loaded ? '✅ 已加载' : '⚪ 未加载'}</div>
        </div>
      `).join('');
    } catch (error) {
      console.error('加载模块失败:', error);
      this.showToast('加载模块失败: ' + error.message, 'error');
    }
  }

  setFilter(filter) {
    this.filter = filter;

    // 更新按钮状态
    document.querySelectorAll('.chip').forEach(chip => {
      chip.classList.toggle('active', chip.dataset.filter === filter);
    });

    this.renderAgents();
  }

  /**
   * 渲染组织架构树
   * @param {Object} orgData - 组织架构数据，包含 roles 和 agents
   */
  renderOrgTree(orgData) {
    const orgTree = document.getElementById('org-tree');
    if (!orgTree) return;

    const roles = orgData.roles || [];
    const agents = orgData.agents || [];

    // 构建角色-智能体层次结构
    const treeData = roles.map(role => {
      // 找到属于此角色的所有智能体
      const roleAgents = agents.filter(a => a.roleId === role.id);

      // 递归构建子树（处理智能体的父子关系）
      const buildAgentTree = (agentId, visited = new Set()) => {
        if (visited.has(agentId)) return null;
        visited.add(agentId);

        const agent = agents.find(a => a.id === agentId);
        if (!agent) return null;

        const children = agents
          .filter(a => a.parentAgentId === agentId)
          .map(child => buildAgentTree(child.id, visited))
          .filter(child => child !== null);

        return {
          id: agent.id,
          name: agent.customName || agent.agentName || `Agent ${agent.id.substring(0, 8)}`,
          type: 'agent',
          status: agent.status,
          roleId: role.id,
          roleName: role.name,
          children: children.length > 0 ? children : undefined
        };
      };

      const agentTrees = roleAgents
        .map(agent => buildAgentTree(agent.id))
        .filter(tree => tree !== null);

      return {
        id: role.id,
        name: role.name,
        type: 'role',
        status: this.getRoleStatus(roleAgents),
        children: agentTrees
      };
    });

    // 渲染树
    orgTree.innerHTML = treeData.map(node => this.renderTreeNode(node)).join('');

    // 添加展开/收起交互
    this.addTreeInteractions(orgTree);
  }

  /**
   * 获取角色状态统计
   */
  getRoleStatus(agents) {
    if (agents.length === 0) return 'empty';
    const activeCount = agents.filter(a => a.status === 'active').length;
    const terminatedCount = agents.filter(a => a.status === 'terminated').length;

    if (terminatedCount === agents.length) return 'terminated';
    if (activeCount > 0) return 'active';
    return 'partial';
  }

  /**
   * 渲染树节点
   */
  renderTreeNode(node, level = 0) {
    const indent = level * 24;
    const icon = this.getNodeIcon(node.type, node.status);
    const statusClass = this.getNodeStatusClass(node.status);

    let childrenHtml = '';
    if (node.children && node.children.length > 0) {
      childrenHtml = `
        <div class="tree-children" style="padding-left: ${indent + 20}px;">
          ${node.children.map(child => this.renderTreeNode(child, level + 1)).join('')}
        </div>
      `;
    }

    return `
      <div class="tree-node ${statusClass}" data-id="${node.id}" data-type="${node.type}" style="padding-left: ${indent}px;">
        <div class="node-header">
          <span class="node-icon">${icon}</span>
          <span class="node-name">${this.escapeHtml(node.name)}</span>
          ${node.children && node.children.length > 0 ? '<span class="node-toggle">▼</span>' : ''}
        </div>
        ${childrenHtml}
      </div>
    `;
  }

  /**
   * 获取节点图标
   */
  getNodeIcon(type, status) {
    if (type === 'role') {
      return '👔';
    }
    switch (status) {
      case 'active':
        return '🟢';
      case 'terminated':
        return '⚫';
      case 'idle':
        return '⏸';
      default:
        return '🟡';
    }
  }

  /**
   * 获取节点状态样式类
   */
  getNodeStatusClass(status) {
    if (!status) return '';
    switch (status) {
      case 'active':
        return 'status-active';
      case 'terminated':
        return 'status-terminated';
      case 'idle':
        return 'status-idle';
      default:
        return 'status-partial';
    }
  }

  /**
   * 添加树的交互功能
   */
  addTreeInteractions(container) {
    // 点击节点展开/收起
    container.addEventListener('click', (e) => {
      const header = e.target.closest('.node-header');
      if (!header) return;

      const node = header.parentElement;
      const children = node.querySelector('.tree-children');
      const toggle = header.querySelector('.node-toggle');

      if (children) {
        const isExpanded = children.style.display !== 'none';
        children.style.display = isExpanded ? 'none' : 'block';
        if (toggle) {
          toggle.textContent = isExpanded ? '▼' : '▲';
          toggle.style.transform = isExpanded ? '' : 'rotate(180deg)';
        }
      }
    });

    // 双击节点查看详情
    container.addEventListener('dblclick', (e) => {
      const header = e.target.closest('.node-header');
      if (!header) return;

      const node = header.parentElement;
      const nodeId = node.dataset.id;
      const nodeType = node.dataset.type;

      this.showNodeDetails(nodeId, nodeType);
    });
  }

  /**
   * 显示节点详情
   */
  async showNodeDetails(nodeId, nodeType) {
    try {
      let data;
      if (nodeType === 'role') {
        const response = await API.get(`/roles/${nodeId}`);
        data = response.role;
      } else {
        const response = await API.get(`/agents/${nodeId}`);
        data = response.agent;
      }

      const modal = document.getElementById('modal-container');
      const title = document.getElementById('modal-title');
      const content = document.getElementById('modal-content');

      title.textContent = nodeType === 'role' ? '岗位详情' : '智能体详情';

      content.innerHTML = `
        <div class="detail-panel">
          <div class="detail-row">
            <span class="detail-label">ID:</span>
            <span class="detail-value">${this.escapeHtml(nodeId)}</span>
          </div>
          ${data.status ? `
          <div class="detail-row">
            <span class="detail-label">状态:</span>
            <span class="detail-value status-${data.status}">${this.getStatusText(data.status)}</span>
          </div>
          ` : ''}
          ${data.roleName ? `
          <div class="detail-row">
            <span class="detail-label">岗位:</span>
            <span class="detail-value">${this.escapeHtml(data.roleName)}</span>
          </div>
          ` : ''}
          ${data.description ? `
          <div class="detail-row">
            <span class="detail-label">描述:</span>
            <span class="detail-value">${this.escapeHtml(data.description || '无描述')}</span>
          </div>
          ` : ''}
          ${data.createdAt ? `
          <div class="detail-row">
            <span class="detail-label">创建时间:</span>
            <span class="detail-value">${new Date(data.createdAt).toLocaleString('zh-CN')}</span>
          </div>
          ` : ''}
        </div>
      `;

      modal.classList.remove('hidden');
    } catch (error) {
      console.error('加载节点详情失败:', error);
      this.showToast('加载详情失败: ' + error.message, 'error');
    }
  }

  /**
   * 获取状态文本
   */
  getStatusText(status) {
    const statusMap = {
      active: '活跃中',
      terminated: '已终止',
      idle: '空闲',
      partial: '部分活跃'
    };
    return statusMap[status] || status;
  }

  /**
   * 更新过滤器按钮的数字显示
   */
  updateFilterCounts() {
    const allCount = this.agents.length;
    const activeCount = this.agents.filter(a => a.status !== 'terminated').length;
    const terminatedCount = this.agents.filter(a => a.status === 'terminated').length;

    // 更新按钮文本
    document.querySelectorAll('.chip').forEach(chip => {
      const filter = chip.dataset.filter;
      let count = 0;
      let text = '';

      switch (filter) {
        case 'all':
          count = allCount;
          text = `全部 ${count}`;
          break;
        case 'active':
          count = activeCount;
          text = `活跃中 ${count}`;
          break;
        case 'terminated':
          count = terminatedCount;
          text = `已终止 ${count}`;
          break;
      }

      // 保留按钮的图标（如果有）并更新文本
      chip.textContent = text;
    });
  }

  setSort(sort) {
    this.sortBy = sort;

    // 更新按钮状态
    document.querySelectorAll('.sort-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.sort === sort);
    });

    this.renderAgents();
  }

  handleSearch(query) {
    const container = document.getElementById('agent-list');
    const cards = container.querySelectorAll('.agent-card');

    const lowerQuery = query.toLowerCase();

    cards.forEach(card => {
      const name = card.querySelector('.agent-name').textContent.toLowerCase();
      const role = card.querySelector('.agent-role').textContent.toLowerCase();

      const matches = name.includes(lowerQuery) || role.includes(lowerQuery);
      card.style.display = matches ? '' : 'none';
    });
  }

  showSettings() {
    const modal = document.getElementById('modal-container');
    const title = document.getElementById('modal-title');
    const content = document.getElementById('modal-content');

    title.textContent = '设置';
    content.innerHTML = '<p style="color: var(--text-secondary);">设置功能开发中...</p>';

    modal.classList.remove('hidden');
  }

  showArtifacts() {
    const modal = document.getElementById('modal-container');
    const title = document.getElementById('modal-title');
    const content = document.getElementById('modal-content');

    title.textContent = '工件管理器';
    content.innerHTML = '<p style="color: var(--text-secondary);">工件管理器功能开发中...</p>';

    modal.classList.remove('hidden');
  }

  closeModal() {
    const modal = document.getElementById('modal-container');
    modal.classList.add('hidden');
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    // 3秒后自动移除
    setTimeout(() => {
      toast.style.animation = 'fadeOut 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  /**
   * 建立 SSE 连接
   */
  connectSSE() {
    if (this.eventSource) {
      return; // 已经建立连接
    }

    try {
      this.eventSource = new EventSource('/api/sse');

      // 连接成功
      this.eventSource.addEventListener('connected', (e) => {
        console.log('✅ SSE 连接成功', JSON.parse(e.data));
      });

      // 监听消息事件 - 使用防抖避免频繁更新
      this.eventSource.addEventListener('message', (e) => {
        try {
          const data = JSON.parse(e.data);
          console.log('📨 收到 SSE 消息事件', data);

          // 如果消息属于当前选中的智能体
          if (this.currentAgent && data.agentId === this.currentAgent.id) {
            const chatArea = document.getElementById('chat-area');
            const isAtBottom = chatArea && this.isAtBottom(chatArea);

            if (isAtBottom || !chatArea) {
              // 在底部或没有聊天区域，正常刷新（会自动滚动到底部）
              this.loadMessagesDebounced(this.currentAgent.id);
            } else {
              // 不在底部，显示新消息提示
              this.showNewMessageIndicator();

              // 仍然刷新消息，但不自动滚动
              this.loadMessagesDebounced(this.currentAgent.id);
            }
          }

          // 智能体列表也使用防抖更新
          this.loadAgentsDebounced();
        } catch (err) {
          console.error('处理 SSE 消息失败:', err);
        }
      });

      // 监听错误
      this.eventSource.onerror = (e) => {
        console.error('SSE 连接错误:', e);

        // 如果连接关闭，尝试重连
        if (this.eventSource.readyState === EventSource.CLOSED) {
          console.log('SSE 连接已关闭，5秒后重连...');
          setTimeout(() => {
            this.eventSource = null;
            this.connectSSE();
          }, 5000);
        }
      };

      console.log('🔌 SSE 连接已建立');
    } catch (error) {
      console.error('建立 SSE 连接失败:', error);
    }
  }

  /**
   * 断开 SSE 连接
   */
  disconnectSSE() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
      console.log('SSE 连接已断开');
    }
  }

  /**
   * @deprecated SSE 已替代轮询机制
   */
  startPolling() {
    console.warn('startPolling 已废弃，现在使用 SSE 实时推送');
  }

  /**
   * @deprecated SSE 已替代轮询机制
   */
  stopPolling() {
    console.warn('stopPolling 已废弃，现在使用 SSE 实时推送');
  }

  /**
   * 检查用户是否在聊天区域底部
   */
  isNearBottom(chatArea, threshold = 100) {
    return chatArea.scrollHeight - chatArea.scrollTop - chatArea.clientHeight < threshold;
  }

  /**
   * 智能体排序 - user 和 root 固定在前面
   */
  sortAgents(agents) {
    if (!Array.isArray(agents)) {
      return [];
    }

    // 分离固定智能体和普通智能体
    const regular = [];
    let userAgent = null;
    let rootAgent = null;

    for (const agent of agents) {
      if (agent.id === 'user') {
        userAgent = agent;
      } else if (agent.id === 'root') {
        rootAgent = agent;
      } else {
        regular.push(agent);
      }
    }

    // 按固定顺序添加: user（上帝）第一，root（使者）第二
    const pinned = [];
    if (userAgent) pinned.push(userAgent);
    if (rootAgent) pinned.push(rootAgent);

    // 根据排序类型对普通智能体排序
    let sortedRegular;
    if (this.sortBy === 'name') {
      sortedRegular = this.sortByName(regular);
    } else if (this.sortBy === 'role') {
      sortedRegular = this.sortByRole(regular);
    } else {
      // 默认按活跃度（最后活跃时间）排序
      sortedRegular = this.sortByActivity(regular);
    }

    // 合并结果
    return [...pinned, ...sortedRegular];
  }

  /**
   * 按名称排序
   */
  sortByName(agents) {
    return [...agents].sort((a, b) => {
      const nameA = (a.customName || a.agentName || '').toLowerCase();
      const nameB = (b.customName || b.agentName || '').toLowerCase();
      return nameA.localeCompare(nameB, 'zh-CN');
    });
  }

  /**
   * 按角色排序
   */
  sortByRole(agents) {
    return [...agents].sort((a, b) => {
      const roleA = (a.roleName || '').toLowerCase();
      const roleB = (b.roleName || '').toLowerCase();
      return roleA.localeCompare(roleB, 'zh-CN');
    });
  }

  /**
   * 按活跃度排序（最后活跃时间降序）
   */
  sortByActivity(agents) {
    return [...agents].sort((a, b) => {
      // 未终止的在前
      const aTerminated = a.status === 'terminated';
      const bTerminated = b.status === 'terminated';

      if (aTerminated !== bTerminated) {
        return aTerminated ? 1 : -1;
      }

      // 按最后活跃时间降序排序
      const timeA = new Date(a.lastActiveAt || a.createdAt || 0).getTime();
      const timeB = new Date(b.lastActiveAt || b.createdAt || 0).getTime();
      return timeB - timeA; // 降序：最新的在前
    });
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  formatTime(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now - date;

    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + '小时前';
    return Math.floor(diff / 86400000) + '天前';
  }

  /**
   * 复制到剪贴板
   */
  async copyToClipboard(text, button) {
    try {
      await navigator.clipboard.writeText(text);

      // 显示打勾效果
      button.classList.add('copied');
      button.textContent = '';

      // 2秒后恢复
      setTimeout(() => {
        button.classList.remove('copied');
        button.textContent = '📋';
      }, 2000);

      this.showToast('已复制到剪贴板', 'success');
    } catch (error) {
      console.error('复制失败:', error);
      this.showToast('复制失败', 'error');
    }
  }

  /**
   * 初始化可调整大小的输入框
   */
  initResizableInput() {
    const resizeHandle = document.getElementById('resize-handle');
    const messageInput = document.getElementById('message-input');
    const inputContainer = document.querySelector('.message-input-container');

    if (!resizeHandle || !messageInput || !inputContainer) {
      return;
    }

    let isResizing = false;
    let startY = 0;
    let startHeight = 0;

    resizeHandle.addEventListener('mousedown', (e) => {
      isResizing = true;
      startY = e.clientY;
      startHeight = messageInput.offsetHeight;

      resizeHandle.classList.add('dragging');
      document.body.style.cursor = 'ns-resize';
      document.body.style.userSelect = 'none';

      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!isResizing) return;

      const deltaY = startY - e.clientY;
      const newHeight = Math.max(
        100, // 最小高度
        Math.min(
          600, // 最大高度
          startHeight + deltaY
        )
      );

      messageInput.style.height = newHeight + 'px';
    });

    document.addEventListener('mouseup', () => {
      if (isResizing) {
        isResizing = false;
        resizeHandle.classList.remove('dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    });

    // 触摸设备支持
    resizeHandle.addEventListener('touchstart', (e) => {
      const touch = e.touches[0];
      isResizing = true;
      startY = touch.clientY;
      startHeight = messageInput.offsetHeight;

      resizeHandle.classList.add('dragging');

      e.preventDefault();
    });

    document.addEventListener('touchmove', (e) => {
      if (!isResizing) return;

      const touch = e.touches[0];
      const deltaY = startY - touch.clientY;
      const newHeight = Math.max(100, Math.min(600, startHeight + deltaY));

      messageInput.style.height = newHeight + 'px';
    });

    document.addEventListener('touchend', () => {
      if (isResizing) {
        isResizing = false;
        resizeHandle.classList.remove('dragging');
      }
    });
  }

  /**
   * 显示恢复通知（如果有恢复的消息）
   */
  async showRecoveryNotification() {
    try {
      const response = await fetch('/api/recovery/status');
      if (!response.ok) {
        console.warn('获取恢复状态失败', response.status);
        return;
      }

      const status = await response.json();

      // 只有当有恢复的消息或任务时才显示通知
      if (status.messagesRestored > 0 || status.tasksRestored > 0) {
        const notification = document.createElement('div');
        notification.className = 'recovery-notification';
        notification.innerHTML = `
          <div class="notification-content">
            <div class="notification-icon">🔄</div>
            <div class="notification-text">
              <strong>系统已恢复</strong><br>
              恢复了 ${status.messagesRestored} 条消息和 ${status.tasksRestored} 个任务
            </div>
            <button class="btn-view-details">查看详情</button>
            <button class="btn-dismiss">✕</button>
          </div>
        `;

        document.body.appendChild(notification);

        // 绑定事件
        notification.querySelector('.btn-view-details').addEventListener('click', () => {
          this.showRecoveryDetails();
        });

        notification.querySelector('.btn-dismiss').addEventListener('click', () => {
          notification.remove();
        });

        // 5秒后自动消失
        setTimeout(() => {
          if (notification.parentElement) {
            notification.remove();
          }
        }, 5000);
      }
    } catch (error) {
      console.error('显示恢复通知失败', error);
    }
  }

  /**
   * 显示恢复详情模态框
   */
  async showRecoveryDetails() {
    try {
      // 加载详情数据
      const [statusResp, messagesResp] = await Promise.all([
        fetch('/api/recovery/status'),
        fetch('/api/recovery/messages')
      ]);

      if (!statusResp.ok || !messagesResp.ok) {
        this.showToast('加载恢复详情失败', 'error');
        return;
      }

      const status = await statusResp.json();
      const messagesData = await messagesResp.json();

      const modal = document.getElementById('modal-container');
      const title = document.getElementById('modal-title');
      const content = document.getElementById('modal-content');

      title.textContent = '恢复状态详情';

      content.innerHTML = `
        <div class="recovery-details">
          <!-- 恢复摘要 -->
          <div class="recovery-summary">
            <h3>恢复摘要</h3>
            <div class="summary-grid">
              <div class="summary-item">
                <label>恢复时间</label>
                <span>${status.restoredAt ? this.formatDateTime(status.restoredAt) : '无'}</span>
              </div>
              <div class="summary-item">
                <label>消息数量</label>
                <span>${status.messagesRestored} 条</span>
              </div>
              <div class="summary-item">
                <label>任务数量</label>
                <span>${status.tasksRestored} 个</span>
              </div>
              <div class="summary-item">
                <label>队列数量</label>
                <span>${status.summary.totalQueues} 个</span>
              </div>
            </div>
          </div>

          <!-- 未完成任务 -->
          ${status.incompleteTasks.length > 0 ? `
            <div class="incomplete-tasks">
              <h3>未完成任务 (${status.incompleteTasks.length})</h3>
              <div class="task-list">
                ${status.incompleteTasks.map(task => `
                  <div class="task-item" data-task-id="${task.id}">
                    <div class="task-header">
                      <span class="task-status">${this.getTaskStatusText(task.status)}</span>
                      <span class="task-time">${this.formatTimeAgo(task.lastActivityAt)}</span>
                    </div>
                    <h4>${this.escapeHtml(task.objective)}</h4>
                    <div class="task-meta">
                      <span>🤖 ${task.entryAgentRoleId}</span>
                      <span>📧 ${task.pendingMessageCount || 0} 条待处理消息</span>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : '<p style="text-align:center; color:#999; padding:20px;">没有未完成任务</p>'}

          <!-- 恢复的消息 -->
          <div class="restored-messages">
            <h3>恢复的消息 (${messagesData.messages.length})</h3>
            <div class="message-list">
              ${messagesData.messages.slice(0, 20).map(msg => `
                <div class="message-item ${msg._isDelayed ? 'delayed' : ''}">
                  <div class="message-header">
                    <span class="message-id">${msg.id.slice(0, 8)}...</span>
                    <span class="message-route">${msg.from} → ${msg._agentId}</span>
                    ${msg._isDelayed ? `<span class="delayed-badge">延迟</span>` : ''}
                  </div>
                  <div class="message-payload">
                    ${this.escapeHtml(JSON.stringify(msg.payload, null, 2))}
                  </div>
                  <div class="message-time">
                    ${this.formatDateTime(msg.createdAt)}
                    ${msg._isDelayed ? `<br>投递时间: ${this.formatDateTime(msg._deliverAt)}` : ''}
                  </div>
                </div>
              `).join('')}
              ${messagesData.messages.length > 20 ? `
                <div class="more-messages">
                  还有 ${messagesData.messages.length - 20} 条消息...
                </div>
              ` : ''}
            </div>
          </div>
        </div>
      `;

      modal.classList.remove('hidden');
    } catch (error) {
      console.error('显示恢复详情失败', error);
      this.showToast('显示恢复详情失败', 'error');
    }
  }

  /**
   * 格式化日期时间
   */
  formatDateTime(isoString) {
    if (!isoString) return '无';
    return new Date(isoString).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  /**
   * 格式化相对时间
   */
  formatTimeAgo(isoString) {
    if (!isoString) return '未知';

    const now = new Date();
    const past = new Date(isoString);
    const diffMs = now - past;
    const diffSecs = Math.floor(diffMs / 1000);
    const diffMins = Math.floor(diffSecs / 60);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffSecs < 60) return '刚刚';
    if (diffMins < 60) return `${diffMins} 分钟前`;
    if (diffHours < 24) return `${diffHours} 小时前`;
    if (diffDays < 7) return `${diffDays} 天前`;
    return this.formatDateTime(isoString);
  }

  /**
   * 获取任务状态文本
   */
  getTaskStatusText(status) {
    const statusMap = {
      'pending': '待开始',
      'running': '进行中',
      'waiting': '等待中',
      'paused': '已暂停',
      'completed': '已完成',
      'failed': '失败',
      'cancelled': '已取消',
      'timeout': '超时'
    };
    return statusMap[status] || status;
  }

  /**
   * HTML 转义
   */
  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', () => {
  window.app = new ModernApp();
});

// 页面卸载时清理
window.addEventListener('beforeunload', () => {
  if (window.app) {
    window.app.disconnectSSE();
  }
});
