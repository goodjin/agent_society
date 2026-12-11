# Components Documentation

Complete guide to all reusable UI components in Agent Society Web.

## Table of Contents

- [Base UI Components](#base-ui-components)
- [Common Components](#common-components)
- [Layout Components](#layout-components)
- [Agent Components](#agent-components)
- [Task Components](#task-components)
- [Artifact Components](#artifact-components)
- [Monitoring Components](#monitoring-components)
- [Settings Components](#settings-components)

---

## Base UI Components

### Card

A versatile card component with optional header, border, shadow, and hover effects.

```typescript
import { Card } from '@/components/ui/Card';

interface CardProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  className?: string;
  hoverable?: boolean;
  bordered?: boolean;
  shadow?: 'none' | 'sm' | 'md' | 'lg' | 'xl';
  onClick?: () => void;
}
```

**Usage:**

```tsx
// Basic card
<Card>
  <p>Card content</p>
</Card>

// Card with header
<Card title="Title" subtitle="Subtitle">
  <p>Card content</p>
</Card>

// Hoverable card with custom shadow
<Card hoverable shadow="lg" onClick={handleClick}>
  <p>Clickable card</p>
</Card>
```

### Badge

A badge component for displaying status, labels, or counts.

```typescript
import Badge from '@/components/ui/Badge';

type BadgeVariant = 'default' | 'primary' | 'success' | 'warning' | 'error' | 'info';
type BadgeSize = 'sm' | 'md' | 'lg';

interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  size?: BadgeSize;
  className?: string;
  dot?: boolean;
}
```

**Usage:**

```tsx
// Default badge
<Badge>Default</Badge>

// Variant badges
<Badge variant="success">Success</Badge>
<Badge variant="error">Error</Badge>
<Badge variant="warning">Warning</Badge>

// Dot badge
<Badge variant="success" dot>Online</Badge>

// Size variations
<Badge size="sm">Small</Badge>
<Badge size="lg">Large</Badge>
```

### Toast

Toast notification component for displaying alerts and messages.

```typescript
import Toast, { ToastType } from '@/components/ui/Toast';

export interface ToastProps {
  id: string;
  type: ToastType;
  message: string;
  duration?: number;
  onClose?: (id: string) => void;
}

type ToastType = 'success' | 'error' | 'warning' | 'info';
```

**Usage:**

```tsx
import { ToastContainer } from '@/components/ui/ToastContainer';

// In your app root
<ToastContainer />

// In components
import { useToast } from '@/hooks/useToast';

const { showToast } = useToast();

showToast({
  type: 'success',
  message: 'Operation completed successfully',
  duration: 3000,
});
```

### Spinner

Loading spinner component for indicating async operations.

```typescript
import Spinner from '@/components/ui/Spinner';

interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  color?: string;
  className?: string;
}
```

**Usage:**

```tsx
<Spinner />
<Spinner size="lg" />
<Spinner color="#3b82f6" />
```

### ToastContainer

Container component for managing and displaying toast notifications.

```typescript
import { ToastContainer } from '@/components/ui/ToastContainer';
```

**Usage:**

```tsx
// Place in your app root (App.tsx)
<ToastContainer position="top-right" />
```

---

## Common Components

### Modal

Reusable modal component for dialogs and overlays.

```typescript
import { Modal } from '@/components/common/Modal';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showCloseButton?: boolean;
}
```

**Usage:**

```tsx
const [isOpen, setIsOpen] = useState(false);

<Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title="Modal Title">
  <p>Modal content goes here</p>
</Modal>
```

### StatusBadge

Specialized badge for displaying entity statuses.

```typescript
import { StatusBadge } from '@/components/common/StatusBadge';

interface StatusBadgeProps {
  status: string;
  className?: string;
}
```

**Usage:**

```tsx
<StatusBadge status="active" />
<StatusBadge status="idle" />
<StatusBadge status="error" />
```

### VirtualList

High-performance virtual scrolling list for large datasets.

```typescript
import { VirtualList } from '@/components/common/VirtualList';

interface VirtualListProps<T> {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  itemHeight: number;
  height: number;
  className?: string;
}
```

**Usage:**

```tsx
<VirtualList
  items={largeDataArray}
  renderItem={(item) => <div>{item.name}</div>}
  itemHeight={50}
  height={500}
/>
```

### LazyLoad

Component for lazy loading content when it comes into view.

```typescript
import { LazyLoad } from '@/components/common/LazyLoad';

interface LazyLoadProps {
  children: ReactNode;
  placeholder?: ReactNode;
  offset?: number;
}
```

**Usage:**

```tsx
<LazyLoad>
  <ExpensiveComponent />
</LazyLoad>
```

---

## Layout Components

### Layout

Main layout wrapper with header, sidebar, and content area.

```typescript
import { Layout } from '@/components/layout/Layout';

interface LayoutProps {
  children: ReactNode;
}
```

**Usage:**

```tsx
<Layout>
  <YourPageContent />
</Layout>
```

### Header

Application header with navigation and user controls.

```typescript
import { Header } from '@/components/layout/Header';

interface HeaderProps {
  title?: string;
  onMenuClick?: () => void;
}
```

**Usage:**

```tsx
<Header title="Dashboard" onMenuClick={toggleSidebar} />
```

### Sidebar

Navigation sidebar with menu items and collapsible sections.

```typescript
import { Sidebar } from '@/components/layout/Sidebar';

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}
```

**Usage:**

```tsx
<Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
```

---

## Agent Components

### AgentCard

Card component for displaying agent information.

```typescript
import { AgentCard } from '@/components/agents/AgentCard';
import type { Agent } from '@/types/agent';

interface AgentCardProps {
  agent: Agent;
  onViewDetails: (agent: Agent) => void;
  onClick?: () => void;
}
```

**Usage:**

```tsx
<AgentCard
  agent={agentData}
  onViewDetails={(agent) => console.log('View:', agent)}
/>
```

### AgentList

List component for displaying multiple agents.

```typescript
import { AgentList } from '@/components/agents/AgentList';

interface AgentListProps {
  agents: Agent[];
  loading?: boolean;
  onAgentSelect?: (agent: Agent) => void;
}
```

### AgentSearch

Search component for filtering agents by name, role, or capability.

```typescript
import { AgentSearch } from '@/components/agents/AgentSearch';

interface AgentSearchProps {
  onSearch: (query: string) => void;
  placeholder?: string;
}
```

### AgentDetailModal

Modal for displaying detailed agent information.

```typescript
import { AgentDetailModal } from '@/components/agents/AgentDetailModal';

interface AgentDetailModalProps {
  agent: Agent | null;
  isOpen: boolean;
  onClose: () => void;
}
```

---

## Task Components

### TaskCard

Card component for displaying task information.

```typescript
import { TaskCard } from '@/components/tasks/TaskCard';
import type { Task } from '@/types/task';

interface TaskCardProps {
  task: Task;
  onViewDetails?: (task: Task) => void;
}
```

### TaskList

List component for displaying tasks with filtering and sorting.

```typescript
import { TaskList } from '@/components/tasks/TaskList';

interface TaskListProps {
  tasks: Task[];
  loading?: boolean;
  onTaskClick?: (task: Task) => void;
}
```

### TaskProgress

Progress bar component for task completion status.

```typescript
import { TaskProgress } from '@/components/tasks/TaskProgress';

interface TaskProgressProps {
  progress: number;
  status: string;
}
```

### TaskFilter

Filter component for filtering tasks by status, priority, etc.

```typescript
import { TaskFilter } from '@/components/tasks/TaskFilter';

interface TaskFilterProps {
  onFilter: (filters: TaskFilters) => void;
}
```

### TaskDetailModal

Modal for displaying detailed task information and logs.

```typescript
import { TaskDetailModal } from '@/components/tasks/TaskDetailModal';

interface TaskDetailModalProps {
  task: Task | null;
  isOpen: boolean;
  onClose: () => void;
}
```

---

## Artifact Components

### ArtifactCard

Card component for displaying artifact information.

```typescript
import { ArtifactCard } from '@/components/artifacts/ArtifactCard';
import type { Artifact } from '@/types/artifact';

interface ArtifactCardProps {
  artifact: Artifact;
  onClick?: () => void;
}
```

### ArtifactList

Grid/list view component for displaying artifacts.

```typescript
import { ArtifactList } from '@/components/artifacts/ArtifactList';

interface ArtifactListProps {
  artifacts: Artifact[];
  view?: 'grid' | 'list';
  loading?: boolean;
}
```

### ArtifactFilter

Filter component for filtering artifacts by type, date, etc.

```typescript
import { ArtifactFilter } from '@/components/artifacts/ArtifactFilter';

interface ArtifactFilterProps {
  onFilter: (filters: ArtifactFilters) => void;
}
```

### ArtifactPreview

Preview component for artifact content.

```typescript
import { ArtifactPreview } from '@/components/artifacts/ArtifactPreview';

interface ArtifactPreviewProps {
  artifact: Artifact;
}
```

---

## Monitoring Components

### ResourceCard

Card for displaying system resource metrics.

```typescript
import { ResourceCard } from '@/components/monitoring/ResourceCard';

interface ResourceCardProps {
  title: string;
  value: string | number;
  unit?: string;
  trend?: number;
  icon?: ReactNode;
}
```

### MetricChart

Chart component for visualizing metrics over time.

```typescript
import { MetricChart } from '@/components/monitoring/MetricChart';

interface MetricChartProps {
  data: MetricDataPoint[];
  type?: 'line' | 'bar' | 'area';
  height?: number;
}
```

### ErrorLog

Component for displaying error logs and alerts.

```typescript
import { ErrorLog } from '@/components/monitoring/ErrorLog';

interface ErrorLogProps {
  errors: ErrorEntry[];
  onDismiss?: (id: string) => void;
}
```

### AlertList

List component for displaying system alerts.

```typescript
import { AlertList } from '@/components/monitoring/AlertList';

interface AlertListProps {
  alerts: Alert[];
  onAcknowledge?: (id: string) => void;
}
```

---

## Settings Components

### SettingsLayout

Layout wrapper for settings pages.

```typescript
import { SettingsLayout } from '@/components/settings/SettingsLayout';

interface SettingsLayoutProps {
  children: ReactNode;
}
```

### BasicSettings

Form component for basic application settings.

```typescript
import { BasicSettings } from '@/components/settings/BasicSettings';

interface BasicSettingsProps {
  settings: BasicSettingsConfig;
  onSave: (settings: BasicSettingsConfig) => void;
}
```

### LLMConfigForm

Form for configuring LLM providers and settings.

```typescript
import { LLMConfigForm } from '@/components/settings/LLMConfigForm';

interface LLMConfigFormProps {
  config: LLMConfig;
  onSave: (config: LLMConfig) => void;
}
```

### SecuritySettings

Form for security-related settings.

```typescript
import { SecuritySettings } from '@/components/settings/SecuritySettings';

interface SecuritySettingsProps {
  settings: SecurityConfig;
  onSave: (settings: SecurityConfig) => void;
}
```

### RoleManager

Component for managing user roles and permissions.

```typescript
import { RoleManager } from '@/components/settings/RoleManager';

interface RoleManagerProps {
  roles: Role[];
  onUpdate: (roles: Role[]) => void;
}
```

---

## Custom Hooks

### useToast

Hook for displaying toast notifications.

```typescript
import { useToast } from '@/hooks/useToast';

const { showToast, dismissToast } = useToast();

showToast({
  type: 'success',
  message: 'Operation successful',
});
```

### useApi

Hook for making API requests.

```typescript
import { useApi } from '@/hooks/useApi';

const { data, loading, error, request } = useApi();

await request('/api/agents', { method: 'GET' });
```

### useWebSocket

Hook for WebSocket connections.

```typescript
import { useWebSocket } from '@/hooks/useWebSocket';

const { sendMessage, lastMessage, readyState } = useWebSocket('ws://localhost:3000');
```

### useTheme

Hook for theme management (light/dark mode).

```typescript
import { useTheme } from '@/hooks/useTheme';

const { theme, toggleTheme } = useTheme();
```

### useStore

Hook for global state management.

```typescript
import { useStore } from '@/hooks/useStore';

const { state, setState } = useStore();
```

### useRealTimeAgents

Hook for real-time agent updates.

```typescript
import { useRealTimeAgents } from '@/hooks/useRealTimeAgents';

const { agents, loading } = useRealTimeAgents();
```

### useRealTimeTasks

Hook for real-time task updates.

```typescript
import { useRealTimeTasks } from '@/hooks/useRealTimeTasks';

const { tasks, loading } = useRealTimeTasks();
```

### useRealTimeMetrics

Hook for real-time metrics updates.

```typescript
import { useRealTimeMetrics } from '@/hooks/useRealTimeMetrics';

const { metrics } = useRealTimeMetrics();
```

### useKeyboard

Hook for keyboard shortcuts.

```typescript
import { useKeyboard } from '@/hooks/useKeyboard';

useKeyboard(['ctrl+s'], (e) => {
  e.preventDefault();
  saveData();
});
```

---

## Type Definitions

### Agent

```typescript
interface Agent {
  id: string;
  name: string;
  role: string;
  status: 'active' | 'idle' | 'error' | 'offline';
  messageCount: number;
  lastActiveTime: string;
  capabilities?: string[];
}
```

### Task

```typescript
interface Task {
  id: string;
  title: string;
  description?: string;
  status: string;
  progress: number;
  createdAt: string;
  updatedAt: string;
  agentId?: string;
}
```

### Artifact

```typescript
interface Artifact {
  id: string;
  name: string;
  type: string;
  size: number;
  createdAt: string;
  content?: string;
}
```

---

## Styling Guidelines

All components use Tailwind CSS for styling. Key conventions:

- Use dark mode variants: `dark:bg-gray-800`
- Responsive design: `md:`, `lg:` prefixes
- Hover states: `hover:`
- Focus states: `focus:ring-2`
- Transitions: `transition-all duration-200`

---

## Best Practices

1. **Props Interface**: Always define props interface
2. **Default Props**: Provide sensible defaults
3. **Type Safety**: Use TypeScript for all props
4. **Accessibility**: Include ARIA labels where needed
5. **Performance**: Use `React.memo` for expensive components
6. **Error Boundaries**: Wrap components in error boundaries
7. **Loading States**: Show loading indicators during async operations
