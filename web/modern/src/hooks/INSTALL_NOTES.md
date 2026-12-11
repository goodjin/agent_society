# 安装依赖说明

## 需要安装的 npm 包

要使用新创建的数据查询和变更 Hooks,需要安装以下依赖:

```bash
cd /Users/cat/gitee/agent_society/web/modern
npm install @tanstack/react-query
npm install react-hot-toast
```

## 说明

### @tanstack/react-query
这是 TanStack Query (原名 React Query),用于管理服务器状态、缓存、自动重新获取等。

### react-hot-toast
用于显示通知消息(如成功、错误提示)。

## 已创建的文件

### 数据查询 Hooks (src/hooks/)
1. **useAgents.ts** - 智能体数据查询
   - useAgents() - 分页查询智能体列表
   - useAgent(id) - 查询单个智能体
   - useAgentStats() - 查询智能体统计信息

2. **useTasks.ts** - 任务数据查询
   - useTasks() - 分页查询任务列表
   - useTask(id) - 查询单个任务
   - useTaskStats() - 查询任务统计信息
   - useRecentTasks() - 查询最近任务

3. **useArtifacts.ts** - 工件数据查询
   - useArtifacts() - 分页查询工件列表
   - useArtifact(id) - 查询单个工件
   - useArtifactTypes() - 查询工件类型
   - useArtifactStats() - 查询工件统计信息

4. **useMetrics.ts** - 监控指标查询
   - useSystemMetrics() - 系统指标(CPU、内存等)
   - usePerformanceMetrics() - 性能指标
   - useAgentMetrics() - 智能体指标
   - useHistoricalMetrics() - 历史指标数据

5. **useConfig.ts** - 配置数据查询
   - useSystemConfig() - 系统配置
   - useLLMConfig() - LLM 配置
   - useSecurityConfig() - 安全配置
   - useConfig() - 所有配置

### 数据变更 Hooks (src/hooks/)
1. **useAgentMutations.ts** - 智能体操作
   - createAgent() - 创建智能体
   - updateAgent() - 更新智能体
   - deleteAgent() - 删除智能体
   - startAgent() - 启动智能体
   - stopAgent() - 停止智能体

2. **useTaskMutations.ts** - 任务操作
   - createTask() - 创建任务
   - updateTask() - 更新任务
   - deleteTask() - 删除任务
   - cancelTask() - 取消任务
   - retryTask() - 重试任务
   - assignTask() - 分配任务

3. **useArtifactMutations.ts** - 工件操作
   - uploadArtifact() - 上传工件
   - updateArtifact() - 更新工件
   - deleteArtifact() - 删除工件
   - downloadArtifact() - 下载工件
   - shareArtifact() - 分享工件

### 模拟 API 数据 (src/mocks/)
1. **agents.ts** - 智能体模拟数据
2. **tasks.ts** - 任务模拟数据
3. **artifacts.ts** - 工件模拟数据
4. **metrics.ts** - 监控指标模拟数据

### 更新的页面 (src/pages/)
1. **Dashboard.updated.tsx** - 使用 useMetrics 和 useRecentTasks
2. **Agents.updated.tsx** - 使用 useAgents 和 useAgentStats
3. **Tasks.updated.tsx** - 使用 useTasks 和 useTaskStats
4. **Artifacts.updated.tsx** - 使用 useArtifacts 和 useArtifactStats

## 下一步操作

1. 安装依赖:
```bash
npm install @tanstack/react-query react-hot-toast
```

2. 在 App.tsx 中添加 QueryClientProvider:
```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      {/* Your app components */}
      <Toaster position="top-right" />
    </QueryClientProvider>
  );
}
```

3. 替换原始页面文件:
```bash
mv src/pages/Dashboard.updated.tsx src/pages/Dashboard.tsx
mv src/pages/Agents.updated.tsx src/pages/Agents.tsx
mv src/pages/Tasks.updated.tsx src/pages/Tasks.tsx
mv src/pages/Artifacts.updated.tsx src/pages/Artifacts.tsx
```

4. 实现后端 API 端点:
   - GET /api/agents
   - GET /api/agents/:id
   - GET /api/agents/stats
   - POST /api/agents
   - PUT /api/agents/:id
   - DELETE /api/agents/:id
   - POST /api/agents/:id/start
   - POST /api/agents/:id/stop
   - 以及其他任务、工件、配置相关的端点

## 注意事项

- 当前 Hooks 使用 TanStack Query,需要确保在应用根组件中使用 QueryClientProvider 包裹
- 所有 API 请求都会自动处理加载状态、错误状态和缓存
- 更改操作会自动触发相关查询的重新获取
- 分页功能已经内置,只需传递 page 和 pageSize 参数
- 筛选功能通过 filters 参数传递
