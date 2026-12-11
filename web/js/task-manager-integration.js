/**
 * 任务管理器集成示例
 *
 * 将此代码添加到 app.js 的 initialize() 方法中
 */

// 在 initialize() 方法中添加任务管理器初始化
class App {
  constructor() {
    // ... 现有代码
    this.taskManager = null;
  }

  async initialize() {
    // ... 现有初始化代码

    // 初始化任务管理器
    this.taskManager = new TaskManager(this);
    this.taskManager.init();

    // 绑定导航事件
    this.bindNavigation();

    // ... 其他初始化
  }

  bindNavigation() {
    // 处理导航点击
    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', (e) => {
        const viewName = e.currentTarget.dataset.view;
        this.switchView(viewName);
      });
    });
  }

  switchView(viewName) {
    // 隐藏所有视图面板
    document.querySelectorAll('.view-panel').forEach(panel => {
      panel.classList.add('hidden');
    });

    // 移除所有导航项的 active 状态
    document.querySelectorAll('.nav-item').forEach(item => {
      item.classList.remove('active');
    });

    // 显示目标视图
    const targetPanel = document.getElementById(`${viewName}-view`);
    if (targetPanel) {
      targetPanel.classList.remove('hidden');
    }

    // 激活对应导航项
    const targetNav = document.querySelector(`.nav-item[data-view="${viewName}"]`);
    if (targetNav) {
      targetNav.classList.add('active');
    }

    // 切换到任务视图时加载任务列表
    if (viewName === 'tasks' && this.taskManager) {
      this.taskManager.loadTasks();
    }
  }

  // Toast 通知
  showToast(message, type = 'info') {
    const container = document.querySelector('.toast-container') || this.createToastContainer();

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;

    container.appendChild(toast);

    // 3秒后自动消失
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  createToastContainer() {
    const container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
    return container;
  }
}

// 全局暴露 taskManager 供 HTML 中的 onclick 使用
window.taskManager = null;

// 在 App 实例化后设置
const app = new App();
await app.initialize();
window.taskManager = app.taskManager;
