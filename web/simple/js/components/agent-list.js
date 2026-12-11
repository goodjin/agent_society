/**
 * 智能体列表组件
 * 显示所有智能体，支持搜索筛选和排序
 */

const AgentList = {
  // 组件状态
  agents: [],           // 所有智能体
  filteredAgents: [],   // 筛选后的智能体
  selectedAgentId: null,// 当前选中的智能体 ID
  sortOrder: 'desc',    // 排序方向（默认降序，最新的在前）
  sortType: 'active',   // 排序类型（默认按最后活跃时间）
  filterKeyword: '',    // 筛选关键词
  newMessageAgents: new Set(), // 有新消息的智能体 ID 集合
  showTerminated: false, // 是否显示已终止的智能体（默认隐藏）

  // DOM 元素引用
  listContainer: null,
  searchInput: null,
  searchClearBtn: null,
  sortBtn: null,
  sortTypeBtn: null,
  toggleTerminatedBtn: null,

  /**
   * 初始化组件
   */
  init() {
    this.listContainer = document.getElementById('agent-list');
    this.searchInput = document.getElementById('search-input');
    this.searchClearBtn = document.getElementById('search-clear-btn');
    this.sortBtn = document.getElementById('sort-btn');
    this.sortTypeBtn = document.getElementById('sort-type-btn');
    this.toggleTerminatedBtn = document.getElementById('toggle-terminated-btn');

    // 绑定事件
    if (this.searchInput) {
      this.searchInput.addEventListener('input', (e) => {
        this.filterKeyword = e.target.value;
        this.updateSearchClearButton();
        this.applyFilterAndSort();
        this.render();
      });
    }

    if (this.searchClearBtn) {
      this.searchClearBtn.addEventListener('click', () => {
        this.clearFilter();
      });
    }

    if (this.sortBtn) {
      this.sortBtn.addEventListener('click', () => {
        this.sortOrder = SortUtils.toggleOrder(this.sortOrder);
        this.updateSortButtonText();
        this.applyFilterAndSort();
        this.render();
      });
    }

    if (this.sortTypeBtn) {
      this.sortTypeBtn.addEventListener('click', () => {
        this.toggleSortType();
        this.updateSortButtonText();
        this.applyFilterAndSort();
        this.render();
      });
    }

    if (this.toggleTerminatedBtn) {
      this.toggleTerminatedBtn.addEventListener('click', () => {
        this.toggleShowTerminated();
      });
    }

    this.updateSortButtonText();
    this.updateToggleTerminatedButton();
  },

  /**
   * 切换显示/隐藏已终止智能体
   */
  toggleShowTerminated() {
    this.showTerminated = !this.showTerminated;
    this.updateToggleTerminatedButton();
    this.applyFilterAndSort();
    this.render();
  },

  /**
   * 清除筛选关键词
   */
  clearFilter() {
    this.filterKeyword = '';
    if (this.searchInput) {
      this.searchInput.value = '';
    }
    this.updateSearchClearButton();
    this.applyFilterAndSort();
    this.render();
  },

  /**
   * 更新清除按钮显示状态
   */
  updateSearchClearButton() {
    if (this.searchClearBtn) {
      this.searchClearBtn.style.display = this.filterKeyword ? 'block' : 'none';
    }
  },

  /**
   * 更新显示/隐藏已终止智能体按钮状态
   */
  updateToggleTerminatedButton() {
    if (this.toggleTerminatedBtn) {
      if (this.showTerminated) {
        this.toggleTerminatedBtn.classList.add('active');
        this.toggleTerminatedBtn.title = '隐藏已终止的智能体';
        this.toggleTerminatedBtn.textContent = '👁️';
      } else {
        this.toggleTerminatedBtn.classList.remove('active');
        this.toggleTerminatedBtn.title = '显示已终止的智能体';
        this.toggleTerminatedBtn.textContent = '🙈';
      }
    }
  },

  /**
   * 切换排序类型
   */
  toggleSortType() {
    if (this.sortType === 'active') {
      this.sortType = 'created';
    } else {
      this.sortType = 'active';
    }
  },

  /**
   * 更新排序按钮文本
   */
  updateSortButtonText() {
    if (this.sortBtn) {
      const arrow = this.sortOrder === 'asc' ? '↑' : '↓';
      this.sortBtn.textContent = arrow;
      this.sortBtn.title = this.sortOrder === 'asc' ? '当前：最早优先' : '当前：最新优先';
    }
    if (this.sortTypeBtn) {
      const typeText = this.sortType === 'active' ? '活跃' : '创建';
      this.sortTypeBtn.textContent = typeText;
      this.sortTypeBtn.title = this.sortType === 'active' ? '按最后活跃时间排序' : '按创建时间排序';
    }
  },

  /**
   * 设置智能体数据
   * @param {Array} agents - 智能体数组
   */
  setAgents(agents) {
    this.agents = agents || [];
    this.applyFilterAndSort();
    this.render();
  },

  /**
   * 应用筛选和排序
   */
  applyFilterAndSort() {
    // 先筛选
    let result = FilterUtils.filterByKeyword(this.agents, this.filterKeyword);
    // 根据设置过滤已终止的智能体
    if (!this.showTerminated) {
      result = result.filter(agent => agent.status !== 'terminated');
    }
    // 使用固定排序函数，确保 user 和 root 在顶部
    result = SortUtils.sortWithPinnedAgents(result, this.sortOrder, this.sortType);
    this.filteredAgents = result;
  },

  /**
   * 选择智能体（由用户点击触发，会通知 App）
   * @param {string} agentId - 智能体 ID
   */
  selectAgent(agentId) {
    if (this.selectedAgentId === agentId) {
      return; // 已经选中，不重复处理
    }
    this.selectedAgentId = agentId;
    // 清除该智能体的新消息标记
    this.newMessageAgents.delete(agentId);
    this.render();
    
    // 触发选择事件
    if (window.App && window.App.onAgentSelected) {
      window.App.onAgentSelected(agentId);
    }
  },

  /**
   * 更新选中状态（由 App 调用，不触发回调）
   * @param {string} agentId - 智能体 ID
   */
  updateSelection(agentId) {
    this.selectedAgentId = agentId;
    // 清除该智能体的新消息标记
    this.newMessageAgents.delete(agentId);
    this.render();
  },

  /**
   * 标记智能体有新消息
   * @param {string} agentId - 智能体 ID
   */
  markNewMessage(agentId) {
    // 不标记当前选中的智能体
    if (agentId !== this.selectedAgentId) {
      this.newMessageAgents.add(agentId);
      this.render();
    }
  },

  /**
   * 设置筛选关键词（供外部调用）
   * @param {string} keyword - 筛选关键词
   */
  setFilterKeyword(keyword) {
    this.filterKeyword = keyword || '';
    
    // 同步更新搜索框
    if (this.searchInput) {
      this.searchInput.value = this.filterKeyword;
    }
    
    // 更新清除按钮显示状态
    this.updateSearchClearButton();
    
    this.applyFilterAndSort();
    this.render();
  },

  /**
   * 获取智能体图标类型
   * @param {object} agent - 智能体对象
   * @returns {string} 图标类型
   */
  getAgentIconType(agent) {
    if (agent.id === 'root') return 'root';
    if (agent.id === 'user') return 'user';
    if (agent.status === 'terminated') return 'terminated';
    return 'normal';
  },

  /**
   * 获取智能体图标文字
   * @param {object} agent - 智能体对象
   * @returns {string} 图标文字
   */
  getAgentIconText(agent) {
    if (agent.id === 'root') return '🌳';
    if (agent.id === 'user') return '👤';
    // 优先使用角色姓名，其次岗位名称
    const name = agent.customName || agent.agentName || agent.roleName || agent.id || '?';
    return name.charAt(0).toUpperCase();
  },

  /**
   * 获取智能体头像 URL
   * @param {object} agent - 智能体对象
   * @returns {string} 头像 URL
   */
  getAgentAvatarUrl(agent) {
    if (agent.id === 'root') {
      // Root 智能体使用特殊头像
      return 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAiIGhlaWdodD0iNDAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjQwIiBoZWlnaHQ9IjQwIiBmaWxsPSIjZmY5ODAwIi8+PHRleHQgeD0iMjAiIHk9IjI4IiBmb250LXNpemU9IjI0IiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmaWxsPSJ3aGl0ZSI+8J+MkDwvdGV4dD48L3N2Zz4=';
    }
    if (agent.id === 'user') {
      // 用户使用特殊头像
      return 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAiIGhlaWdodD0iNDAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjQwIiBoZWlnaHQ9IjQwIiBmaWxsPSIjMjE5NmYzIi8+PHRleHQgeD0iMjAiIHk9IjI4IiBmb250LXNpemU9IjI0IiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmaWxsPSJ3aGl0ZSI+8J+PjTwvdGV4dD48L3N2Zz4=';
    }

    // 为每个智能体生成唯一的头像
    // 使用 agentName 或 customName 或 roleName 或 ID 生成唯一的种子
    const seed = agent.agentName || agent.customName || agent.roleName || agent.id;
    const color = this.generateColorFromSeed(seed);

    // 获取首字母
    const name = agent.agentName || agent.customName || agent.roleName || agent.id || '?';
    const firstLetter = name.charAt(0).toUpperCase();

    // 生成 SVG 头像
    const svg = `
      <svg width="40" height="40" xmlns="http://www.w3.org/2000/svg">
        <rect width="40" height="40" fill="${color}"/>
        <text x="20" y="28" font-size="20" text-anchor="middle" fill="white" font-weight="bold">${firstLetter}</text>
      </svg>
    `;

    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
  },

  /**
   * 从种子生成颜色
   * @param {string} seed - 种子字符串
   * @returns {string} 十六进制颜色值
   */
  generateColorFromSeed(seed) {
    // 使用简单的哈希算法生成颜色
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = seed.charCodeAt(i) + ((hash << 5) - hash);
    }

    // 生成柔和的颜色 (使用 HSL)
    const h = Math.abs(hash % 360);
    const s = 60 + (Math.abs(hash >> 8) % 20); // 60-80% 饱和度
    const l = 40 + (Math.abs(hash >> 16) % 15); // 40-55% 亮度

    return `hsl(${h}, ${s}%, ${l}%)`;
  },

  /**
   * 获取智能体显示名称
   * @param {object} agent - 智能体对象
   * @returns {string} 显示名称
   */
  getAgentDisplayName(agent) {
    // 特殊智能体使用固定显示名称
    if (agent.id === 'root') {
      return '系统';
    }
    if (agent.id === 'user') {
      return '用户';
    }

    // 显示格式：岗位名称 + 角色姓名
    const roleName = agent.roleName || '未知岗位';
    const agentName = agent.customName || agent.agentName || '';

    if (agentName) {
      return `${roleName} · ${agentName}`;
    }
    return roleName;
  },

  /**
   * 格式化时间显示
   * @param {string} isoTime - ISO 格式时间字符串
   * @returns {string} 格式化后的时间
   */
  formatTime(isoTime) {
    if (!isoTime) return '';
    const date = new Date(isoTime);

    // 格式化为 yyyy-MM-dd HH:mm:ss
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');

    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
  },

  /**
   * 获取显示的时间（根据排序类型）
   * @param {object} agent - 智能体对象
   * @returns {string} 格式化后的时间
   */
  getDisplayTime(agent) {
    if (this.sortType === 'active') {
      // 优先显示最后活跃时间，没有则显示创建时间
      return this.formatTime(agent.lastActiveAt || agent.createdAt);
    }
    return this.formatTime(agent.createdAt);
  },

  /**
   * 渲染智能体列表
   */
  render() {
    if (!this.listContainer) return;

    if (this.filteredAgents.length === 0) {
      this.listContainer.innerHTML = `
        <div class="empty-state" style="color: #888; padding: 20px; text-align: center;">
          ${this.filterKeyword ? '没有找到匹配的智能体' : '暂无智能体'}
        </div>
      `;
      return;
    }

    const html = this.filteredAgents.map(agent => {
      const isSelected = agent.id === this.selectedAgentId;
      const hasNewMessage = this.newMessageAgents.has(agent.id);
      const iconType = this.getAgentIconType(agent);
      const avatarUrl = this.getAgentAvatarUrl(agent);
      const displayName = this.getAgentDisplayName(agent);
      const computeStatusHtml = this.renderComputeStatus(agent);

      return `
        <div class="agent-item ${isSelected ? 'selected' : ''} ${hasNewMessage ? 'has-new-message' : ''}"
             data-agent-id="${agent.id}"
             onclick="AgentList.selectAgent('${agent.id}')">
          <div class="agent-icon ${iconType}" style="background-image: url('${avatarUrl}'); background-size: cover; background-position: center;"></div>
          <div class="agent-info">
            <div class="agent-name-row">
              <span class="agent-name">${this.escapeHtml(displayName)}</span>
              ${computeStatusHtml}
            </div>
          </div>
          <div class="agent-actions">
            <div class="agent-time">${this.getDisplayTime(agent)}</div>
            ${agent.status === 'terminated' ? '<span class="agent-status terminated" title="已终止">⛔</span>' : ''}
            ${this.renderDeleteButton(agent)}
          </div>
        </div>
      `;
    }).join('');

    this.listContainer.innerHTML = html;
  },

  /**
   * 渲染运算状态指示器
   * @param {object} agent - 智能体对象
   * @returns {string} HTML 字符串
   */
  renderComputeStatus(agent) {
    const computeStatus = agent.computeStatus;
    if (!computeStatus || computeStatus === 'idle') {
      return '';
    }
    
    if (computeStatus === 'waiting_llm') {
      return `
        <span class="compute-status waiting" title="等待大模型响应">⏳</span>
        <button class="abort-btn" 
                onclick="event.stopPropagation(); AgentList.abortLlmCall('${agent.id}')" 
                title="停止调用">⏹</button>
      `;
    }
    
    if (computeStatus === 'processing') {
      // 处理中状态也显示停止按钮，允许用户中断工具调用循环
      return `
        <span class="compute-status processing" title="处理中">⚙️</span>
        <button class="abort-btn" 
                onclick="event.stopPropagation(); AgentList.abortLlmCall('${agent.id}')" 
                title="停止处理">⏹</button>
      `;
    }
    
    if (computeStatus === 'stopping') {
      return `
        <span class="compute-status stopping" title="正在停止">⏸️</span>
      `;
    }
    
    if (computeStatus === 'stopped') {
      return `
        <span class="compute-status stopped" title="已停止">⏹️</span>
      `;
    }
    
    if (computeStatus === 'terminating') {
      return `
        <span class="compute-status terminating" title="正在删除">🗑️</span>
      `;
    }
    
    return '';
  },

  /**
   * 渲染删除按钮
   * @param {object} agent - 智能体对象
   * @returns {string} HTML 字符串
   */
  renderDeleteButton(agent) {
    // 系统智能体不显示删除按钮
    if (agent.id === 'root' || agent.id === 'user') {
      return '';
    }
    
    // 已终止的智能体不显示删除按钮
    if (agent.status === 'terminated') {
      return '';
    }
    
    return `
      <button class="delete-btn" 
              onclick="event.stopPropagation(); AgentList.confirmDeleteAgent('${agent.id}', '${this.escapeHtml(this.getAgentDisplayName(agent))}')" 
              title="删除智能体">🗑️</button>
    `;
  },

  /**
   * 确认删除智能体
   * @param {string} agentId - 智能体 ID
   * @param {string} displayName - 显示名称
   */
  async confirmDeleteAgent(agentId, displayName) {
    const confirmed = confirm(`确定要删除智能体 "${displayName}" 吗？\n\n删除后将会：\n- 终止该智能体及其所有子智能体\n- 停止接受任何交互\n- 保留历史数据用于审计\n\n此操作不可撤销！`);
    
    if (!confirmed) {
      return;
    }

    try {
      Toast.show('正在删除智能体...', 'info');
      const result = await API.deleteAgent(agentId, '用户删除');
      
      if (result.ok) {
        Toast.show(`智能体 "${displayName}" 已删除`, 'success');
        // 刷新智能体列表
        if (window.App && window.App.loadAgents) {
          await window.App.loadAgents();
        }
      } else {
        Toast.show('删除失败: ' + (result.message || '未知错误'), 'error');
      }
    } catch (error) {
      console.error('删除智能体失败:', error);
      Toast.show('删除失败: ' + error.message, 'error');
    }
  },

  /**
   * 中断智能体的 LLM 调用
   * @param {string} agentId - 智能体 ID
   */
  async abortLlmCall(agentId) {
    try {
      const result = await API.abortAgentLlmCall(agentId);
      if (result.aborted) {
        Toast.show('已停止 LLM 调用', 'success');
      } else {
        Toast.show('当前没有进行中的 LLM 调用', 'info');
      }
    } catch (error) {
      console.error('中断 LLM 调用失败:', error);
      Toast.show('停止调用失败: ' + error.message, 'error');
    }
  },

  /**
   * HTML 转义，防止 XSS
   * @param {string} text - 原始文本
   * @returns {string} 转义后的文本
   */
  escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  },
};

// 导出供其他模块使用
window.AgentList = AgentList;
