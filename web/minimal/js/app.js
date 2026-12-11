/**
 * 简化版界面 - 主应用逻辑
 */

class MinimalApp {
  constructor() {
    this.agents = [];
    this.currentAgent = null;
    this.pollingInterval = null;

    this.init();
  }

  async init() {
    console.log('初始化简化版界面...');

    // 绑定事件
    this.bindEvents();

    // 加载智能体列表
    await this.loadAgents();

    // 开始轮询更新
    this.startPolling();
  }

  bindEvents() {
    // 搜索输入
    const searchInput = document.getElementById('search-input');
    searchInput.addEventListener('input', (e) => {
      this.filterAgents(e.target.value);
    });

    // 发送消息
    const sendBtn = document.getElementById('send-btn');
    const chatInput = document.getElementById('chat-input');

    sendBtn.addEventListener('click', () => this.sendMessage());
    chatInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });

    // 刷新按钮
    const refreshBtn = document.getElementById('refresh-btn');
    refreshBtn.addEventListener('click', () => {
      this.loadAgents();
      this.showToast('已刷新');
    });
  }

  async loadAgents() {
    try {
      const response = await API.getAgents();
      this.agents = response.agents || [];
      this.renderAgentList();
    } catch (error) {
      console.error('加载智能体列表失败:', error);
      this.showToast('加载失败: ' + error.message);
    }
  }

  renderAgentList(filter = '') {
    const agentList = document.getElementById('agent-list');

    // 过滤智能体
    const filteredAgents = this.agents.filter(agent => {
      if (!filter) return true;
      const searchLower = filter.toLowerCase();
      return (agent.role || '').toLowerCase().includes(searchLower) ||
             (agent.name || '').toLowerCase().includes(searchLower);
    });

    if (filteredAgents.length === 0) {
      agentList.innerHTML = '<div class="empty-state">没有找到匹配的智能体</div>';
      return;
    }

    agentList.innerHTML = filteredAgents.map(agent => `
      <div class="agent-item ${this.currentAgent?.agentId === agent.agentId ? 'active' : ''}"
           data-agent-id="${agent.agentId}">
        <div class="agent-name">
          <span class="agent-status ${agent.terminated ? 'terminated' : 'running'}"></span>
          ${agent.customName || agent.name || '未命名'}
        </div>
        <div class="agent-role">${agent.role || '未知角色'}</div>
      </div>
    `).join('');

    // 绑定点击事件
    agentList.querySelectorAll('.agent-item').forEach(item => {
      item.addEventListener('click', () => {
        const agentId = item.dataset.agentId;
        this.selectAgent(agentId);
      });
    });
  }

  filterAgents(filter) {
    this.renderAgentList(filter);
  }

  async selectAgent(agentId) {
    try {
      this.currentAgent = this.agents.find(a => a.agentId === agentId);
      if (!this.currentAgent) {
        this.showToast('智能体不存在');
        return;
      }

      // 更新选中状态
      this.renderAgentList(document.getElementById('search-input').value);

      // 加载消息
      await this.loadMessages(agentId);
    } catch (error) {
      console.error('选择智能体失败:', error);
      this.showToast('加载失败: ' + error.message);
    }
  }

  async loadMessages(agentId) {
    try {
      const response = await API.getAgentMessages(agentId);
      const messages = response.messages || [];
      this.renderMessages(messages);
    } catch (error) {
      console.error('加载消息失败:', error);
      this.showToast('加载消息失败: ' + error.message);
    }
  }

  renderMessages(messages) {
    const chatContainer = document.getElementById('chat-container');

    if (messages.length === 0) {
      chatContainer.innerHTML = '<div class="empty-state">暂无消息</div>';
      return;
    }

    chatContainer.innerHTML = messages.map(msg => {
      const isUser = msg.from === 'user' || msg.role === 'user';
      return `
        <div class="message ${isUser ? 'user' : 'assistant'}">
          <div class="message-header">
            ${isUser ? '用户' : (this.currentAgent?.customName || this.currentAgent?.name || 'AI')}
            ${msg.timestamp ? new Date(msg.timestamp).toLocaleString() : ''}
          </div>
          <div class="message-content">
            ${this.formatMessage(msg.content || msg.message || '')}
          </div>
        </div>
      `;
    }).join('');

    // 滚动到底部
    chatContainer.scrollTop = chatContainer.scrollHeight;
  }

  formatMessage(content) {
    // 简单的文本格式化
    if (!content) return '';

    // 转义 HTML
    let formatted = String(content)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // 如果是 markdown 内容，使用 marked 库解析
    if (typeof marked !== 'undefined') {
      try {
        return marked.parse(formatted);
      } catch (e) {
        console.warn('Markdown 解析失败:', e);
      }
    }

    // 简单的换行处理
    return formatted.replace(/\n/g, '<br>');
  }

  async sendMessage() {
    if (!this.currentAgent) {
      this.showToast('请先选择一个智能体');
      return;
    }

    const input = document.getElementById('chat-input');
    const message = input.value.trim();

    if (!message) {
      return;
    }

    try {
      input.value = '';
      input.disabled = true;

      await API.sendMessage(this.currentAgent.agentId, message);
      this.showToast('消息已发送');

      // 重新加载消息
      await this.loadMessages(this.currentAgent.agentId);
    } catch (error) {
      console.error('发送消息失败:', error);
      this.showToast('发送失败: ' + error.message);
    } finally {
      input.disabled = false;
      input.focus();
    }
  }

  startPolling() {
    // 每 5 秒轮询一次更新
    this.pollingInterval = setInterval(async () => {
      await this.loadAgents();

      if (this.currentAgent) {
        await this.loadMessages(this.currentAgent.agentId);
      }
    }, 5000);
  }

  stopPolling() {
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
    }
  }

  showToast(message) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);

    // 3 秒后自动移除
    setTimeout(() => {
      toast.remove();
    }, 3000);
  }
}

// 页面加载完成后初始化应用
document.addEventListener('DOMContentLoaded', () => {
  window.app = new MinimalApp();
});

// 页面卸载时清理
window.addEventListener('beforeunload', () => {
  if (window.app) {
    window.app.stopPolling();
  }
});
