# 通用任务状态模型设计

## File Metadata
- **Last Updated**: 2026-01-29
- **Git Commit**: design: 重新设计通用的任务状态模型
- **Git Branch**: master
- **Version**: 3.0
- **Maintainer**: Claude

---

## 问题分析

### 原设计的问题

```javascript
// ❌ 过于特定化
'step1_creating_file',
'step2_writing_code',
'step3_testing'
```

**问题**:
- 这些步骤只适用于"写代码"类任务
- 不同类型任务有不同的步骤（如：数据分析、文档编写、系统配置）
- 无法通用化

---

## 一、通用任务状态模型

### 1.1 核心状态（通用且必要）

```javascript
// 适用于所有任务的核心状态
const TaskCoreStatus = {
  // === 初始状态 ===
  'pending': 'pending',              // 待开始（任务刚创建）
  'running': 'running',              // 运行中（任务正在执行）

  // === 临时暂停状态 ===
  'waiting': 'waiting',              // 等待中（等待外部输入/资源）
  'paused': 'paused',                // 已暂停（用户主动暂停）

  // === 终止状态 ===
  'completed': 'completed',          // 已完成
  'failed': 'failed',                // 失败
  'cancelled': 'cancelled',          // 已取消
  'timeout': 'timeout'               // 超时
};
```

**原则**:
- ✅ 通用性 - 适用于所有任务类型
- ✅ 简洁 - 只有8个核心状态
- ✅ 必要 - 覆盖任务生命周期的所有关键节点

### 1.2 扩展状态（可选，业务定义）

```javascript
// 任务类型可以定义自己的子状态
const TaskExtendedStatus = {
  // 代码类任务
  'coding.analyzing': 'coding.analyzing',
  'coding.writing': 'coding.writing',
  'coding.testing': 'coding.testing',

  // 数据处理类任务
  'data.extracting': 'data.extracting',
  'data.transforming': 'data.transforming',
  'data.loading': 'data.loading',

  // 文档类任务
  'doc.outlining': 'doc.outlining',
  'doc.drafting': 'doc.drafting',
  'doc.reviewing': 'doc.reviewing'
};
```

**使用方式**:
- 核心状态必填（`status`）
- 扩展状态可选（`subStatus`）
- 不同任务类型可以定义不同的 `subStatus`

---

## 二、通用的进度跟踪

### 2.1 进度结构（不依赖具体步骤）

```javascript
{
  "id": "task-uuid-1",
  "objective": "处理数据并生成报告",

  // === 核心状态 ===
  "status": "running",           // 必填：核心状态

  // === 可选扩展 ===
  "subStatus": "data.transforming",  // 可选：子状态（任务类型定义）

  // === 通用进度（不依赖步骤）⭐ ===
  "progress": {
    "percentage": 45,             // 0-100：完成百分比
    "currentItem": "处理用户数据",  // 当前正在做的事情（自由文本）
    "completedItems": 450,        // 已完成的项目数
    "totalItems": 1000,           // 总项目数（如果可计算）
    "estimatedRemainingMs": 300000  // 预计剩余时间（毫秒）
  },

  // === 检查点（通用）⭐ ===
  "checkpoint": {
    "checkpointId": "cp-uuid-1",
    "createdAt": "2026-01-29T10:25:00.000Z",
    "summary": "已完成数据提取，正在转换",
    "data": {                     // 任意数据，由任务定义
      "extractedRecords": 1000,
      "transformedRecords": 450,
      "lastProcessedId": "rec-450"
    },
    "canResume": true
  }
}
```

### 2.2 关键设计点

#### 1. percentage 而不是 step

```javascript
// ❌ 特定化：依赖步骤
"currentStep": 3,
"totalSteps": 4,

// ✅ 通用化：使用百分比
"percentage": 75,  // 0-100，所有任务都适用
```

#### 2. currentItem 而不是 stepName

```javascript
// ❌ 特定化
"stepName": "step3_testing"

// ✅ 通用化：自由文本描述
"currentItem": "正在运行单元测试..."  // 任何任务都可以描述
```

#### 3. checkpoint.data 是任意的

```javascript
// 检查点数据由任务类型定义，不强制结构
"checkpoint": {
  "data": {
    // 代码任务可以存：
    "filePath": "/workspace/app.js",
    "linesWritten": 150,

    // 数据任务可以存：
    "processedRecords": 1000,
    "lastRecordId": "rec-1000",

    // 任意任务可以存任意字段
    "customField": "any value"
  }
}
```

---

## 三、通用的断点续传机制

### 3.1 检查点设计（完全通用）

```javascript
// 智能体在任何时候都可以创建检查点
await ctx.createCheckpoint(taskId, {
  summary: "当前进度描述（自由文本）",
  data: {
    // 任意数据，任务自己定义
    // 系统不强制结构
  },
  canResume: true
});
```

### 3.2 恢复机制（通用）

#### 系统只负责传递，不解释

```javascript
// Runtime.init() 恢复任务
async _resumeTaskFromCheckpoint(task) {
  const checkpoint = task.checkpoint;

  if (checkpoint?.canResume) {
    // 发送恢复消息，把检查点数据原样传递
    this.bus.send({
      to: task.activeAgentId || task.entryAgentId,
      from: "system",
      taskId: task.id,
      payload: {
        type: "resume",
        checkpoint: checkpoint  // 原样传递，不解释
      }
    });
  }
}
```

#### 智能体自己决定如何恢复

```javascript
// 智能体行为函数
async function myBehavior(ctx, message) {
  // 检查是否是恢复消息
  if (message.payload?.type === "resume") {
    const checkpoint = message.payload.checkpoint;

    // 智能体自己决定如何处理检查点数据
    if (checkpoint.data.filePath) {
      // 有文件路径，继续编辑
      await continueEditingFile(ctx, checkpoint.data);
    } else if (checkpoint.data.processedRecords) {
      // 有处理记录，继续处理
      await continueProcessing(ctx, checkpoint.data);
    } else {
      // 没有识别的数据，从头开始
      await startFromBeginning(ctx);
    }
  }

  // 正常执行流程
  await executeTask(ctx);
}

// 创建检查点（智能体决定保存什么）
async function executeTask(ctx) {
  // 执行到某个阶段
  const result = await doSomething();

  // 创建检查点，保存需要的数据
  await ctx.createCheckpoint(ctx.taskId, {
    summary: "已完成第一阶段",
    data: {
      // 保存需要的数据（任务自己决定）
      lastResult: result,
      anyField: anyValue
    },
    canResume: true
  });
}
```

---

## 四、TaskStateManager 通用实现

### 4.1 完全通用的状态管理

```javascript
export class TaskStateManager {
  constructor(dataDir, logger) {
    this.dataDir = dataDir;
    this.stateDir = path.join(dataDir, 'state');
    this.taskStatesPath = path.join(this.stateDir, 'task_states.json');
    this.logger = logger;
    this._states = new Map();
  }

  async initialize() {
    await mkdir(this.stateDir, { recursive: true });
    await this.load();
  }

  /**
   * 创建任务（通用）
   */
  createTask(taskId, objective, entryAgentId, entryAgentRoleId, options = {}) {
    const now = new Date().toISOString();
    const state = {
      // === 必填字段 ===
      id: taskId,
      objective: objective,
      status: 'pending',  // 核心状态
      entryAgentId: entryAgentId,
      entryAgentRoleId: entryAgentRoleId,
      createdAt: now,
      updatedAt: now,

      // === 可选字段 ===
      subStatus: options.subStatus || null,  // 子状态
      workspacePath: options.workspacePath || null,
      activeAgentId: options.activeAgentId || null,

      // === 进度（通用） ===
      progress: options.progress || {
        percentage: 0,
        currentItem: "待开始",
        completedItems: 0,
        totalItems: null,
        estimatedRemainingMs: null
      },

      // === 检查点 ===
      checkpoint: null,

      // === 元数据（完全自由） ===
      metadata: options.metadata || {}
    };

    this._states.set(taskId, state);
    void this._persist();

    return state;
  }

  /**
   * 更新任务状态（通用）
   */
  updateTask(taskId, updates) {
    const state = this._states.get(taskId);
    if (!state) return null;

    // 合并更新
    Object.assign(state, updates, {
      updatedAt: new Date().toISOString()
    });

    this._states.set(taskId, state);
    void this._persist();

    return state;
  }

  /**
   * 更新进度（通用）
   */
  updateProgress(taskId, progressUpdate) {
    const state = this._states.get(taskId);
    if (!state) return null;

    // 合并进度更新
    state.progress = {
      ...state.progress,
      ...progressUpdate
    };
    state.updatedAt = new Date().toISOString();

    this._states.set(taskId, state);
    void this._persist();

    return state;
  }

  /**
   * 创建/更新检查点（通用）
   */
  async setCheckpoint(taskId, checkpointData) {
    const state = this._states.get(taskId);
    if (!state) {
      throw new Error(`Task not found: ${taskId}`);
    }

    const checkpoint = {
      checkpointId: checkpointData.checkpointId || randomUUID(),
      createdAt: new Date().toISOString(),
      ...checkpointData
    };

    state.checkpoint = checkpoint;
    state.updatedAt = new Date().toISOString();

    this._states.set(taskId, state);
    await this._persist();

    return checkpoint;
  }

  /**
   * 标记任务完成（通用）
   */
  completeTask(taskId, result = null) {
    return this.updateTask(taskId, {
      status: 'completed',
      progress: {
        percentage: 100,
        currentItem: "已完成"
      },
      checkpoint: null,  // 清空检查点
      result: result  // 可选：保存结果
    });
  }

  /**
   * 标记任务失败（通用）
   */
  failTask(taskId, error) {
    return this.updateTask(taskId, {
      status: 'failed',
      progress: {
        currentItem: `失败: ${error?.message || String(error)}`
      },
      error: {
        message: error?.message || String(error),
        stack: error?.stack || null,
        at: new Date().toISOString()
      }
    });
  }

  /**
   * 获取未完成任务（通用）
   */
  getIncompleteTasks() {
    return Array.from(this._states.values()).filter(state =>
      state.status === 'pending' ||
      state.status === 'running' ||
      state.status === 'waiting' ||
      state.status === 'paused'
    );
  }

  /**
   * 获取可恢复任务（通用）⭐
   */
  getResumableTasks() {
    return Array.from(this._states.values()).filter(state =>
      state.checkpoint?.canResume === true
    );
  }

  /**
   * 持久化
   */
  async _persist() {
    try {
      const data = {
        version: 3,  // 通用版本
        updatedAt: new Date().toISOString(),
        tasks: Object.fromEntries(this._states)
      };

      await writeFile(this.taskStatesPath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      void this.logger?.error?.("持久化任务状态失败", { error: err.message });
    }
  }

  /**
   * 加载
   */
  async load() {
    try {
      const content = await readFile(this.taskStatesPath, 'utf8');
      const data = JSON.parse(content);

      // 版本兼容性检查
      if (data.version < 3) {
        void this.logger?.warn?.("任务状态版本过旧，将自动迁移");
      }

      for (const [taskId, state] of Object.entries(data.tasks)) {
        this._states.set(taskId, state);
      }

      void this.logger?.info?.("任务状态已加载", {
        count: this._states.size,
        version: data.version
      });

      return { loaded: this._states.size };
    } catch (err) {
      if (err.code === 'ENOENT') {
        void this.logger?.info?.("任务状态文件不存在，将创建新的");
        return { loaded: 0 };
      }
      throw err;
    }
  }
}
```

---

## 五、使用示例（不同任务类型）

### 5.1 代码类任务

```javascript
async function developerBehavior(ctx, message) {
  const taskId = ctx.taskId;

  // 开始任务
  ctx.updateTaskStatus(taskId, 'running', {
    subStatus: 'coding.analyzing',
    progress: {
      percentage: 0,
      currentItem: "分析需求"
    }
  });

  // 阶段1：分析
  const requirements = await analyzeRequirements(ctx);

  await ctx.setCheckpoint(taskId, {
    summary: "需求分析完成",
    data: { requirements },
    canResume: true
  });

  // 阶段2：编写代码
  ctx.updateProgress(taskId, {
    percentage: 30,
    currentItem: "编写代码"
  });

  const code = await writeCode(ctx, requirements);

  await ctx.setCheckpoint(taskId, {
    summary: "代码编写完成",
    data: { code, filePath: "/workspace/app.js" },
    canResume: true
  });

  // 阶段3：测试
  ctx.updateProgress(taskId, {
    percentage: 70,
    currentItem: "运行测试"
  });

  const tests = await runTests(ctx);

  // 完成
  ctx.completeTask(taskId, { testsPassed: tests.passed });
}
```

### 5.2 数据处理类任务

```javascript
async function dataProcessorBehavior(ctx, message) {
  const taskId = ctx.taskId;

  // 开始任务
  ctx.updateTaskStatus(taskId, 'running', {
    subStatus: 'data.extracting',
    progress: {
      percentage: 0,
      currentItem: "提取数据",
      totalItems: 1000
    }
  });

  // 阶段1：提取
  const data = await extractData(ctx);

  await ctx.setCheckpoint(taskId, {
    summary: "数据提取完成",
    data: {
      extractedCount: data.length,
      lastId: data[data.length - 1].id
    },
    canResume: true
  });

  // 阶段2：转换（分批处理，可以断点续传）
  ctx.updateProgress(taskId, {
    currentItem: "转换数据"
  });

  const batchSize = 100;
  for (let i = 0; i < data.length; i += batchSize) {
    const batch = data.slice(i, i + batchSize);
    await transformBatch(ctx, batch);

    // 更新进度
    ctx.updateProgress(taskId, {
      percentage: Math.round(((i + batchSize) / data.length) * 100),
      completedItems: i + batchSize,
      currentItem: `处理记录 ${i + 1}-${i + batchSize}`
    });

    // 每批都创建检查点（可以随时恢复）
    await ctx.setCheckpoint(taskId, {
      summary: `已处理 ${i + batchSize} 条记录`,
      data: {
        processedCount: i + batchSize,
        lastProcessedId: batch[batch.length - 1].id
      },
      canResume: true
    });
  }

  // 完成
  ctx.completeTask(taskId, { totalProcessed: data.length });
}
```

### 5.3 文档类任务

```javascript
async function writerBehavior(ctx, message) {
  const taskId = ctx.taskId;

  // 开始任务
  ctx.updateTaskStatus(taskId, 'running', {
    subStatus: 'doc.outlining',
    progress: {
      percentage: 0,
      currentItem: "编写大纲"
    }
  });

  // 阶段1：大纲
  const outline = await createOutline(ctx);

  await ctx.setCheckpoint(taskId, {
    summary: "大纲已完成",
    data: { outline },
    canResume: true
  });

  // 阶段2：起草
  ctx.updateProgress(taskId, {
    percentage: 30,
    currentItem: "起草文档"
  });

  const draft = await writeDraft(ctx, outline);

  await ctx.setCheckpoint(taskId, {
    summary: "草稿已完成",
    data: {
      draft,
      wordCount: draft.split(/\s+/).length
    },
    canResume: true
  });

  // 阶段3：审查
  ctx.updateProgress(taskId, {
    percentage: 70,
    currentItem: "审查文档"
  });

  await reviewDraft(ctx, draft);

  // 完成
  ctx.completeTask(taskId, { wordCount: draft.split(/\s+/).length });
}
```

---

## 六、恢复逻辑（通用）

### 6.1 系统启动时

```javascript
// Runtime.init()
async init() {
  // ... 现有代码

  // 恢复未完成任务
  const incompleteTasks = this.taskStateManager.getIncompleteTasks();

  for (const task of incompleteTasks) {
    // 检查是否有检查点
    if (task.checkpoint?.canResume) {
      // 有检查点，发送恢复消息
      await this._resumeTask(task);
    } else {
      // 无检查点，发送重新开始消息
      await this._restartTask(task);
    }
  }
}

async _resumeTask(task) {
  const agentId = task.activeAgentId || task.entryAgentId;

  this.bus.send({
    to: agentId,
    from: "system",
    taskId: task.id,
    payload: {
      type: "resume",
      // 原样传递检查点数据，不解释
      checkpoint: task.checkpoint
    }
  });

  void this.log.info("任务已从检查点恢复", {
    taskId: task.id,
    checkpoint: task.checkpoint.summary
  });
}

async _restartTask(task) {
  const agentId = task.entryAgentId;

  this.bus.send({
    to: agentId,
    from: "system",
    taskId: task.id,
    payload: {
      type: "restart",
      message: "任务已重启，将从头开始执行"
    }
  });

  void this.log.info("任务已重启", {
    taskId: task.id
  });
}
```

### 6.2 智能体处理（通用）

```javascript
async function myBehavior(ctx, message) {
  // 处理恢复消息（通用）
  if (message.payload?.type === "resume") {
    const checkpoint = message.payload.checkpoint;

    // 智能体自己判断如何恢复
    if (checkpoint.data.filePath) {
      // 有文件路径，继续处理文件
      return await resumeFromFile(ctx, checkpoint.data);
    } else if (checkpoint.data.processedCount) {
      // 有处理计数，继续处理
      return await resumeFromCount(ctx, checkpoint.data);
    } else if (checkpoint.data.outline) {
      // 有大纲，继续编写
      return await resumeFromOutline(ctx, checkpoint.data);
    } else {
      // 无法识别，从头开始
      void ctx.log.warn("无法识别检查点数据，从头开始", {
        checkpointData: checkpoint.data
      });
      return await startFromBeginning(ctx);
    }
  }

  // 处理重启消息
  if (message.payload?.type === "restart") {
    return await startFromBeginning(ctx);
  }

  // 正常执行
  await startFromBeginning(ctx);
}
```

---

## 七、总结

### 7.1 关键设计原则

| 原则 | 说明 | 示例 |
|------|------|------|
| **通用性** | 适用于所有任务类型 | `percentage` 而不是 `step` |
| **灵活性** | 任务自定义细节 | `currentItem` 自由文本 |
| **可扩展** | 可选字段，不强制 | `subStatus` 可选 |
| **不解释** | 系统不解释业务数据 | `checkpoint.data` 任意结构 |

### 7.2 数据结构对比

| 项目 | 特定化设计（❌） | 通用设计（✅） |
|------|------------------|---------------|
| **状态** | `step3_testing` | `status: 'running'` + `subStatus: 'testing'` |
| **进度** | `currentStep: 3` | `percentage: 75` + `currentItem: "测试中..."` |
| **检查点** | `step: 'step3'` | `summary: "测试中"` + `data: {...}` |

### 7.3 实现要点

✅ **核心状态**: 8个通用状态
✅ **进度跟踪**: percentage + currentItem（0-100 + 自由文本）
✅ **检查点**: summary + 任意 data（系统不解释）
✅ **恢复逻辑**: 智能体自己决定如何恢复（系统只传递）

---

## 标签
#task-state #通用模型 #灵活性 #checkpoint #断点续传
