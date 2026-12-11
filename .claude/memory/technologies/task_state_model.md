# 任务状态模型与断点续传

## File Metadata
- **Last Updated**: 2026-01-29
- **Git Commit**: design: 任务状态模型优化和断点续传机制
- **Git Branch**: master
- **Version**: 2.0
- **Maintainer**: Claude

---

## 问题分析

### 问题1: 任务只有三种状态吗？

**原设计的问题**:
```javascript
// ❌ 过于简化
enum TaskStatus {
  'pending',      // 待开始
  'in_progress',  // 进行中
  'completed',    // 已完成
  'failed',       // 失败
  'cancelled'     // 已取消
}
```

**问题**:
- `in_progress` 状态太粗糙，无法反映任务的实际进展
- 无法知道任务卡在哪个阶段
- 恢复时无法判断是从头开始还是继续

### 问题2: 恢复时完全从头开始合理吗？

**场景举例**:
```
任务: "创建一个Python脚本来处理数据"
1. ✅ 创建脚本文件 (已完成)
2. ✅ 编写数据处理逻辑 (已完成)
3. ⏳ 测试脚本 (进行中...)
   → 系统重启
   → 从头开始？❌ 前面的工作白费了
```

**应该做什么**:
- 记录任务执行进度
- 恢复时从上次断点继续
- 跳过已完成的步骤

---

## 一、增强的任务状态模型

### 1.1 任务生命周期状态

```javascript
// 完整的任务状态枚举
const TaskLifecycleStatus = {
  // === 初始阶段 ===
  'pending': 'pending',              // 待开始（任务刚创建）
  'scheduled': 'scheduled',          // 已调度（等待执行）

  // === 执行阶段 ===
  'initializing': 'initializing',    // 初始化中（创建子智能体等）
  'analyzing': 'analyzing',          // 需求分析中
  'planning': 'planning',            // 任务规划中
  'executing': 'executing',          // 执行中（核心工作阶段）

  // === 子阶段（执行中的细分） ===
  'step1_creating_file': 'step1_creating_file',     // 步骤1: 创建文件
  'step2_writing_code': 'step2_writing_code',       // 步骤2: 编写代码
  'step3_testing': 'step3_testing',                 // 步骤3: 测试
  'step4_reviewing': 'step4_reviewing',             // 步骤4: 审查

  // === 等待状态 ===
  'waiting_for_input': 'waiting_for_input',         // 等待用户输入
  'waiting_for_approval': 'waiting_for_approval',   // 等待审批
  'waiting_for_resource': 'waiting_for_resource',   // 等待资源（如API调用）
  'blocked': 'blocked',                             // 阻塞（无法继续）

  // === 完成阶段 ===
  'completed': 'completed',         // 已完成
  'failed': 'failed',               // 失败
  'cancelled': 'cancelled',         // 已取消
  'timeout': 'timeout',             // 超时
  'paused': 'paused'                // 已暂停（用户主动暂停）
};
```

### 1.2 任务状态结构

```javascript
// task_states.json
{
  "version": 2,
  "updatedAt": "2026-01-29T10:30:00.000Z",
  "tasks": {
    "task-uuid-1": {
      // === 基本信息 ===
      "id": "task-uuid-1",
      "objective": "创建一个Python脚本来处理数据",
      "status": "step3_testing",  // 当前状态

      // === 执行进度 ===
      "progress": {
        "currentStep": 3,
        "totalSteps": 4,
        "percentage": 75,
        "completedSteps": ["step1_creating_file", "step2_writing_code"]
      },

      // === 断点信息 ⭐ ===
      "checkpoint": {
        "step": "step3_testing",
        "data": {
          "filePath": "/workspace/data_processor.py",
          "testResults": [],
          "lastAction": "running tests"
        },
        "canResume": true  // 是否可以断点续传
      },

      // === 时间信息 ===
      "createdAt": "2026-01-29T10:20:00.000Z",
      "updatedAt": "2026-01-29T10:28:00.000Z",
      "startedAt": "2026-01-29T10:21:00.000Z",
      "estimatedCompletionAt": "2026-01-29T10:35:00.000Z",

      // === 智能体信息 ===
      "entryAgentId": "agent-123",
      "entryAgentRoleId": "developer",
      "activeAgentId": "agent-456",  // 当前执行的智能体

      // === 工作空间 ===
      "workspacePath": "/workspace/task-123",

      // === 消息统计 ===
      "pendingMessageCount": 2,
      "totalMessageCount": 15,

      // === 错误信息 ===
      "errors": [],
      "warnings": [],

      // === 元数据 ===
      "metadata": {
        "priority": "high",
        "tags": ["python", "data-processing"],
        "parentTaskId": null
      }
    }
  }
}
```

---

## 二、断点续传机制

### 2.1 检查点（Checkpoint）设计

#### 什么是检查点？

检查点是任务执行过程中的关键状态快照，用于断点续传。

```javascript
// 检查点结构
{
  "checkpointId": "cp-uuid-1",
  "step": "step2_writing_code",
  "timestamp": "2026-01-29T10:25:00.000Z",
  "data": {
    // 步骤特定的数据
    "filePath": "/workspace/data_processor.py",
    "linesWritten": 150,
    "functionsCreated": ["load_data", "process_data"]
  },
  "canResume": true,
  "rollbackOnFailure": true  // 失败时是否回滚到此检查点
}
```

### 2.2 智能体行为中的检查点

#### 在关键步骤创建检查点

```javascript
// 智能体行为函数
async function developerBehavior(ctx, message) {
  const taskId = ctx.taskId;

  // === 步骤1: 创建文件 ===
  ctx.updateTaskStatus(taskId, 'step1_creating_file');
  const filePath = await createFile(ctx, '/workspace/data_processor.py');

  // 创建检查点1
  await ctx.createCheckpoint(taskId, {
    step: 'step1_creating_file',
    data: { filePath },
    canResume: true
  });

  // === 步骤2: 编写代码 ===
  ctx.updateTaskStatus(taskId, 'step2_writing_code');
  await writeFile(ctx, filePath, code);

  // 创建检查点2
  await ctx.createCheckpoint(taskId, {
    step: 'step2_writing_code',
    data: {
      filePath,
      linesWritten: 150,
      functionsCreated: ['load_data', 'process_data']
    },
    canResume: true
  });

  // === 步骤3: 测试 ===
  ctx.updateTaskStatus(taskId, 'step3_testing');
  const testResults = await runTests(ctx, filePath);

  // 创建检查点3
  await ctx.createCheckpoint(taskId, {
    step: 'step3_testing',
    data: { testResults },
    canResume: true
  });

  // === 步骤4: 完成 ===
  ctx.updateTaskStatus(taskId, 'completed');
  await ctx.completeTask(taskId);
}
```

### 2.3 恢复时的断点续传

#### 检查是否可以断点续传

```javascript
// Runtime.init() 中恢复任务
async init() {
  // ... 现有代码

  // 恢复未完成任务
  const incompleteTasks = this.taskStateManager.getIncompleteTasks();

  for (const task of incompleteTasks) {
    // 检查是否有检查点
    if (task.checkpoint && task.checkpoint.canResume) {
      void this.log.info("任务支持断点续传", {
        taskId: task.id,
        checkpoint: task.checkpoint.step
      });

      // 恢复任务：从检查点继续
      await this._resumeTaskFromCheckpoint(task);
    } else {
      void this.log.warn("任务不支持断点续传，将从头开始", {
        taskId: task.id
      });

      // 从头开始
      await this._restartTask(task);
    }
  }
}
```

#### 从检查点恢复

```javascript
/**
 * 从检查点恢复任务
 */
async _resumeTaskFromCheckpoint(task) {
  const { checkpoint, entryAgentId, activeAgentId } = task;

  // 1. 恢复智能体状态
  const agent = this._agents.get(activeAgentId || entryAgentId);
  if (!agent) {
    void this.log.error("智能体不存在，无法恢复任务", {
      taskId: task.id,
      agentId: activeAgentId || entryAgentId
    });
    return await this._restartTask(task); // 降级到从头开始
  }

  // 2. 发送恢复消息
  this.bus.send({
    to: agent.id,
    from: "system",
    taskId: task.id,
    payload: {
      type: "resume_from_checkpoint",
      checkpoint: checkpoint,
      message: `从检查点恢复：${checkpoint.step}`
    }
  });

  void this.log.info("任务已从检查点恢复", {
    taskId: task.id,
    checkpoint: checkpoint.step,
    agentId: agent.id
  });
}
```

#### 智能体处理恢复消息

```javascript
// 智能体行为函数中处理恢复
async function developerBehavior(ctx, message) {
  // 处理恢复消息
  if (message.payload?.type === "resume_from_checkpoint") {
    const checkpoint = message.payload.checkpoint;

    void ctx.log.info("从检查点恢复执行", {
      step: checkpoint.step,
      data: checkpoint.data
    });

    // 根据检查点步骤继续执行
    switch (checkpoint.step) {
      case 'step1_creating_file':
        // 文件已创建，跳到步骤2
        return await step2_writing_code(ctx, checkpoint.data);

      case 'step2_writing_code':
        // 代码已编写，跳到步骤3
        return await step3_testing(ctx, checkpoint.data);

      case 'step3_testing':
        // 测试已开始，继续测试
        return await continueTesting(ctx, checkpoint.data);

      default:
        // 未知步骤，从头开始
        return await executeFromStart(ctx);
    }
  }

  // 正常执行流程
  await executeFromStart(ctx);
}
```

---

## 三、TaskStateManager 增强

### 3.1 更新任务状态

```javascript
export class TaskStateManager {
  /**
   * 更新任务状态（增强版）
   */
  updateTaskStatus(taskId, status, metadata = {}) {
    const state = this._states.get(taskId);
    if (!state) return null;

    // 更新状态
    state.status = status;
    state.updatedAt = new Date().toISOString();

    // 更新进度
    if (metadata.progress) {
      state.progress = {
        ...state.progress,
        ...metadata.progress
      };
    }

    // 更新检查点
    if (metadata.checkpoint) {
      state.checkpoint = {
        ...state.checkpoint,
        ...metadata.checkpoint
      };
    }

    // 持久化
    this._states.set(taskId, state);
    void this._persist();

    return state;
  }

  /**
   * 创建检查点
   */
  async createCheckpoint(taskId, checkpointData) {
    const state = this._states.get(taskId);
    if (!state) {
      throw new Error(`Task not found: ${taskId}`);
    }

    const checkpoint = {
      checkpointId: randomUUID(),
      timestamp: new Date().toISOString(),
      ...checkpointData
    };

    state.checkpoint = checkpoint;
    state.updatedAt = new Date().toISOString();

    // 持久化
    this._states.set(taskId, state);
    await this._persist();

    void this.logger?.info?.("检查点已创建", {
      taskId,
      checkpointId: checkpoint.checkpointId,
      step: checkpoint.step
    });

    return checkpoint;
  }

  /**
   * 获取可恢复的任务
   */
  getResumableTasks() {
    return Array.from(this._states.values())
      .filter(state => state.checkpoint?.canResume === true);
  }
}
```

---

## 四、Runtime 上下文增强

### 4.1 添加任务状态管理方法到上下文

```javascript
// ContextBuilder.buildAgentContext()
buildAgentContext(agent) {
  const ctx = {
    // ... 现有上下文字段

    // === 任务状态管理（新增） ===
    updateTaskStatus: (taskId, status, metadata) => {
      return this.runtime.taskStateManager?.updateTaskStatus(
        taskId,
        status,
        metadata
      );
    },

    createCheckpoint: async (taskId, checkpointData) => {
      return await this.runtime.taskStateManager?.createCheckpoint(
        taskId,
        checkpointData
      );
    },

    getTaskStatus: (taskId) => {
      return this.runtime.taskStateManager?.getTask(taskId);
    },

    getCurrentStep: (taskId) => {
      const task = this.runtime.taskStateManager?.getTask(taskId);
      return task?.checkpoint?.step || null;
    }
  };

  return ctx;
}
```

### 4.2 智能体使用示例

```javascript
// 在智能体行为中使用
async function myBehavior(ctx, message) {
  const taskId = ctx.taskId;

  // 更新任务状态
  ctx.updateTaskStatus(taskId, 'step1_creating_file', {
    progress: {
      currentStep: 1,
      totalSteps: 4,
      percentage: 25
    }
  });

  // 执行步骤1
  const result = await doSomething();

  // 创建检查点
  await ctx.createCheckpoint(taskId, {
    step: 'step1_creating_file',
    data: { result },
    canResume: true
  });

  // 继续执行...
}
```

---

## 五、断点续传的UI展示

### 5.1 前端显示恢复选项

```javascript
// 恢复详情模态框
showRecoveryDetails() {
  // ... 加载恢复状态

  content.innerHTML = `
    <div class="recovery-details">
      <!-- 恢复摘要 -->
      <div class="recovery-summary">
        <h3>恢复摘要</h3>
        <div class="summary-grid">
          <div class="summary-item">
            <label>恢复时间</label>
            <span>${new Date(status.restoredAt).toLocaleString('zh-CN')}</span>
          </div>
          <div class="summary-item">
            <label>消息数量</label>
            <span>${status.messagesRestored} 条</span>
          </div>
          <div class="summary-item">
            <label>任务数量</label>
            <span>${status.tasksRestored} 个</span>
          </div>
        </div>
      </div>

      <!-- 未完成任务（增强版） -->
      ${status.incompleteTasks.map(task => `
        <div class="task-item" data-task-id="${task.id}">
          <div class="task-header">
            <span class="task-status status-${task.status}">
              ${this.getStatusText(task.status)}
            </span>
            <span class="task-time">
              ${this.formatTimeAgo(task.updatedAt)}
            </span>
          </div>

          <h4>${this.escapeHtml(task.objective)}</h4>

          <!-- 进度条 -->
          ${task.progress ? `
            <div class="task-progress">
              <div class="progress-bar">
                <div class="progress-fill" style="width: ${task.progress.percentage}%">
                </div>
              </div>
              <div class="progress-text">
                步骤 ${task.progress.currentStep}/${task.progress.totalSteps}
                (${task.progress.percentage}%)
              </div>
            </div>
          ` : ''}

          <!-- 检查点信息 -->
          ${task.checkpoint && task.checkpoint.canResume ? `
            <div class="task-checkpoint">
              <div class="checkpoint-icon">📍</div>
              <div class="checkpoint-info">
                <strong>支持断点续传</strong>
                <div class="checkpoint-step">
                  上次执行到：${this.formatStepName(task.checkpoint.step)}
                </div>
                <div class="checkpoint-data">
                  ${this.formatCheckpointData(task.checkpoint.data)}
                </div>
              </div>
              <button class="btn-resume" data-task-id="${task.id}">
                ▶️ 继续
              </button>
            </div>
          ` : `
            <div class="task-checkpoint">
              <div class="checkpoint-icon">⚠️</div>
              <div class="checkpoint-info">
                <strong>不支持断点续传</strong>
                <div class="checkpoint-warning">
                  恢复后将从头开始执行
                </div>
              </div>
              <button class="btn-restart" data-task-id="${task.id}">
                🔄 重新开始
              </button>
            </div>
          `}

          <!-- 任务元数据 -->
          <div class="task-meta">
            <span>🤖 ${task.entryAgentRoleId}</span>
            <span>📧 ${task.pendingMessageCount} 条待处理</span>
            ${task.workspacePath ? `
              <span>📁 ${task.workspacePath}</span>
            ` : ''}
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

formatStepName(step) {
  const stepNames = {
    'pending': '待开始',
    'initializing': '初始化',
    'analyzing': '需求分析',
    'planning': '任务规划',
    'executing': '执行中',
    'step1_creating_file': '创建文件',
    'step2_writing_code': '编写代码',
    'step3_testing': '测试',
    'step4_reviewing': '审查',
    'waiting_for_input': '等待输入',
    'waiting_for_approval': '等待审批',
    'blocked': '阻塞'
  };
  return stepNames[step] || step;
}

formatCheckpointData(data) {
  if (!data) return '';

  const items = Object.entries(data).map(([key, value]) => {
    if (key === 'filePath') {
      return `📄 ${value}`;
    }
    if (key === 'linesWritten') {
      return `✍️ ${value} 行`;
    }
    if (key === 'testResults') {
      return `🧪 测试结果`;
    }
    return `${key}: ${value}`;
  });

  return items.join(' | ');
}
```

---

## 六、完整流程图

### 6.1 带断点续传的任务执行流程

```
┌─────────────────────────────────────────────────────────┐
│                    任务开始                              │
└─────────────────────────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│  步骤1: 创建文件                                          │
│  - updateTaskStatus('step1_creating_file')               │
│  - 执行创建文件操作                                       │
│  - createCheckpoint({ step: 'step1', data: {...} })      │
└─────────────────────────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│  步骤2: 编写代码                                          │
│  - updateTaskStatus('step2_writing_code')                │
│  - 执行编写代码操作                                       │
│  - createCheckpoint({ step: 'step2', data: {...} })      │
└─────────────────────────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│  系统崩溃/重启 💥                                         │
└─────────────────────────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│  系统恢复                                                 │
│  - 检查任务状态：step2_writing_code                      │
│  - 检查检查点：{ step: 'step2', canResume: true }        │
│  - 判断：支持断点续传 ✅                                 │
└─────────────────────────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│  发送恢复消息                                             │
│  bus.send({                                             │
│    to: agent.id,                                        │
│    payload: {                                           │
│      type: "resume_from_checkpoint",                    │
│      checkpoint: { step: 'step2', data: {...} }         │
│    }                                                     │
│  })                                                      │
└─────────────────────────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│  智能体接收恢复消息                                       │
│  - 识别 checkpoint.step = 'step2_writing_code'           │
│  - 跳过步骤1（已完成）                                   │
│  - 从步骤2继续执行                                       │
└─────────────────────────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│  步骤3: 测试                                              │
│  - updateTaskStatus('step3_testing')                     │
│  - createCheckpoint({ step: 'step3', data: {...} })      │
└─────────────────────────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────┐
│  步骤4: 完成                                              │
│  - updateTaskStatus('completed')                         │
│  - completeTask()                                        │
└─────────────────────────────────────────────────────────┘
```

---

## 七、总结

### 7.1 关键改进

| 项目 | 原设计 | 新设计 |
|------|--------|--------|
| **任务状态** | 5种简化状态 | 15+种细化状态 |
| **进度跟踪** | 无 | 详细的进度信息 |
| **断点续传** | 不支持 | 完整支持 ⭐ |
| **恢复策略** | 从头开始 | 从检查点继续 |
| **用户体验** | 差（重复工作） | 好（无缝继续） |

### 7.2 实现优先级

1. **Phase 1**: 增强任务状态模型（15+状态）
2. **Phase 2**: 实现检查点机制
3. **Phase 3**: 智能体中集成检查点
4. **Phase 4**: 恢复时的断点续传逻辑
5. **Phase 5**: UI展示恢复选项

### 7.3 关键设计决策

✅ **支持断点续传** - 不从头开始
✅ **细化任务状态** - 精确跟踪进度
✅ **检查点机制** - 关键步骤保存状态
✅ **智能恢复** - 自动判断是否可续传

---

## 标签
#task-state #断点续传 #checkpoint #状态模型 #任务进度
