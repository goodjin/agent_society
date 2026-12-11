# Agent Society Web - 项目设置指南

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 配置环境变量

复制 `.env.example` 为 `.env`：

```bash
cp .env.example .env
```

根据您的环境修改 `.env` 文件中的配置。

### 3. 启动开发服务器

```bash
npm run dev
```

访问 `http://localhost:5173` 查看应用。

## 可用脚本

### 开发

- `npm run dev` - 启动开发服务器（Vite）
- `npm run build` - 构建生产版本
- `npm run build:analyze` - 构建并分析包大小
- `npm run preview` - 预览生产构建

### 代码质量

- `npm run lint` - 运行 ESLint 检查
- `npm run lint:fix` - 自动修复 ESLint 问题
- `npm run format` - 格式化代码（Prettier）
- `npm run format:check` - 检查代码格式
- `npm run type-check` - TypeScript 类型检查

### 维护

- `npm run clean` - 清理构建产物
- `npm run rebuild` - 清理并重新构建

## 项目结构

```
web/modern/
├── src/
│   ├── components/      # React 组件
│   │   ├── layout/      # 布局组件
│   │   ├── ui/          # UI 基础组件
│   │   ├── common/      # 通用组件
│   │   ├── agents/      # Agent 相关组件
│   │   ├── tasks/       # 任务相关组件
│   │   ├── artifacts/   # 工件相关组件
│   │   ├── monitoring/  # 监控相关组件
│   │   └── settings/    # 设置相关组件
│   ├── pages/           # 页面组件
│   ├── providers/       # Context Providers
│   ├── types/           # TypeScript 类型定义
│   ├── hooks/           # 自定义 Hooks
│   ├── App.tsx          # 应用根组件
│   └── main.tsx         # 应用入口
├── public/              # 静态资源
├── .env.example         # 环境变量示例
└── package.json         # 项目配置
```

## 技术栈

- **框架**: React 19.2.0
- **语言**: TypeScript 5.9.3
- **构建工具**: Vite 7.2.4
- **路由**: React Router DOM 7.13.0
- **样式**: Tailwind CSS 4.1.18
- **图标**: Lucide React 0.563.0
- **图表**: Recharts 3.7.0

## 功能特性

### 已实现

- ✅ 响应式布局
- ✅ 明暗主题切换
- ✅ 全局错误边界
- ✅ Toast 通知系统
- ✅ 路由管理
- ✅ 404 错误页面
- ✅ 环境变量管理

### 页面

- 📊 Dashboard - 仪表盘
- 🤖 Agents - Agent 管理
- 📋 Tasks - 任务管理
- 📦 Artifacts - 工件管理
- 📈 Monitoring - 系统监控
- ⚙️ Settings - 系统设置
- 🧪 Test - 组件测试页面

## 浏览器支持

- Chrome (最新版)
- Firefox (最新版)
- Safari (最新版)
- Edge (最新版)

## 环境要求

- Node.js >= 18.0.0
- npm >= 9.0.0

## 开发建议

1. 使用 TypeScript 严格模式
2. 遵循 ESLint 和 Prettier 规则
3. 组件采用函数式组件 + Hooks
4. 使用 TypeScript 定义 Props 类型
5. 保持组件单一职责原则

## 常见问题

### 端口被占用

如果 5173 端口被占用，Vite 会自动选择下一个可用端口。

### 热更新不工作

尝试重启开发服务器：

```bash
npm run clean
npm run dev
```

### TypeScript 错误

运行类型检查查看详细错误：

```bash
npm run type-check
```

## 下一步

- [ ] 添加单元测试
- [ ] 添加 E2E 测试
- [ ] 配置 CI/CD
- [ ] 添加性能监控
- [ ] 优化构建体积
