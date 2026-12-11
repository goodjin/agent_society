export const PRD_CORE_COVERAGE_THRESHOLD = 80;

export const PRD_CORE_MODULES = [
  {
    id: 'core-org-primitives',
    name: '组织原语与角色',
    paths: ['src/platform/core/org_primitives.ts', 'src/platform/core/context_primitives.ts'],
    refs: ['FR-001', 'FR-002', 'AC-001-01', 'AC-002-01', 'AC-002-02'],
  },
  {
    id: 'agent-runtime',
    name: '智能体生命周期与 Root 运行时',
    paths: [
      'src/agents/',
      'src/platform/runtime/agent_manager.ts',
      'src/platform/runtime/root_context_builder.ts',
      'src/platform/runtime/runtime_state.ts',
      'src/platform/runtime/runtime_lifecycle.ts',
    ],
    refs: ['FR-003', 'FR-004', 'AC-003-01', 'AC-003-02', 'AC-004-01', 'AC-004-02'],
  },
  {
    id: 'task-state',
    name: '任务系统与状态恢复',
    paths: [
      'src/platform/runtime/task_history_manager.ts',
      'src/platform/runtime/state_machine.ts',
      'src/platform/runtime/state_persistence.ts',
      'src/platform/routes/task_api_handler.ts',
    ],
    refs: ['FR-005', 'AC-005-01', 'AC-005-02'],
  },
  {
    id: 'message-system',
    name: '消息系统与跨任务通信',
    paths: [
      'src/platform/core/message_bus.ts',
      'src/platform/runtime/runtime_messaging.ts',
      'src/platform/runtime/message_processor.ts',
      'src/platform/services/message/',
      'src/platform/utils/message/',
    ],
    refs: ['FR-006', 'AC-006-01', 'AC-006-02'],
  },
  {
    id: 'workspace-security',
    name: '工作空间与命令边界',
    paths: ['src/platform/services/workspace/', 'src/platform/runtime/runtime_tools.ts'],
    refs: ['FR-007', 'AC-007-01', 'AC-007-02', 'NFR-012'],
  },
  {
    id: 'artifact-reference',
    name: '工件存储与引用',
    paths: ['src/platform/services/artifact/', 'src/store/artifactStore.ts'],
    refs: ['FR-008', 'AC-008-01', 'AC-008-02'],
  },
  {
    id: 'prompt-config',
    name: '提示词与配置',
    paths: [
      'src/platform/prompt_loader.ts',
      'src/platform/utils/tool_description_loader.ts',
      'src/platform/core/config_manager.ts',
      'src/platform/config/',
      'src/platform/utils/config/',
    ],
    refs: ['FR-009', 'FR-010', 'AC-009-01', 'AC-009-02', 'AC-010-01'],
  },
  {
    id: 'management-ui',
    name: '管理界面与 API 支撑',
    paths: [
      'web/modern/src/pages/Tasks.tsx',
      'web/modern/src/pages/Agents.tsx',
      'web/modern/src/services/api.ts',
      'src/frontend/services/agentService.ts',
      'src/frontend/services/taskService.ts',
      'src/frontend/types/agent.ts',
      'src/frontend/types/task.ts',
    ],
    refs: ['FR-011', 'AC-011-01', 'AC-011-02'],
  },
];
