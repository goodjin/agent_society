# Keyword → Memory File Mapping

## File Metadata

- **Last Updated**: 2026-02-12
- **Git Commit**: docs: create architecture task breakdown
- **Git Branch**: master
- **Version**: 1.4

---

## Purpose

快速根据任务关键词找到相关记忆文件，实现按需加载。

---

## File Sizes (Token Estimates)

### Core Files (Always Load)

| File                       | Tokens | Priority |
| -------------------------- | ------ | -------- |
| `core/user_profile.md`     | ~250   | High     |
| `core/project_overview.md` | ~400   | High     |
| `core/quick_facts.md`      | ~150   | Medium   |

### Index Files (Always Load)

| File                    | Tokens | Priority |
| ----------------------- | ------ | -------- |
| `index/keyword_map.md`  | ~200   | High     |
| `index/memory_index.md` | ~300   | Medium   |

---

## Technology Keywords

| Keyword                                                        | File                                           | Priority |
| -------------------------------------------------------------- | ---------------------------------------------- | -------- |
| `tool`, `工具`, `extension`                                    | `technologies/tool_system.md`                  | High     |
| `artifact`, `工件`, `artifact_manager`, `工件管理器`           | `technologies/tool_system.md`                  | High     |
| `version`, `版本`, `版本控制`, `rollback`, `回滚`              | `technologies/tool_system.md`                  | High     |
| `acl`, `permission`, `权限`, `access_control`, `访问控制`      | `technologies/tool_system.md`                  | High     |
| `dependency`, `依赖`, `dependency_graph`, `依赖图`             | `technologies/tool_system.md`                  | High     |
| `conversation`, `会话`, `history`, `历史`                      | `technologies/conversation_system.md`          | High     |
| `agent`, `智能体`, `multi-agent`                               | `technologies/agent_system.md`                 | High     |
| `javascript`, `nodejs`, `typescript`                           | `technologies/javascript.md`                   | Medium   |
| `task`, `任务`, `recovery`, `恢复`, `restart`, `重启`          | `technologies/task_recovery.md`                | High     |
| `implementation`, `实现`, `persistence`, `持久化`              | `technologies/task_recovery_implementation.md` | High     |
| `deduplication`, `去重`, `ui`, `展示`                          | `technologies/task_recovery_detailed.md`       | High     |
| `processed`, `已处理`, `幂等性`                                | `technologies/message_deduplication.md`        | High     |
| `checkpoint`, `断点续传`, `状态模型`                           | `technologies/task_state_model.md`             | High     |
| `通用模型`, `灵活性`, `通用性`                                 | `technologies/task_state_model_v3.md`          | High     |
| `ui`, `界面`, `web`, `frontend`, `前端`, `dashboard`           | `technologies/web_ui_design.md`                | High     |
| `react`, `vue`, `typescript`, `zustand`                        | `technologies/web_ui_design.md`                | High     |
| `设计`, `design`, `交互`, `interaction`                        | `technologies/web_ui_design.md`                | High     |
| `bug`, `fix`, `样式`, `style`, `css`, `theme`, `accessibility` | `technologies/frontend_bugs.md`                | High     |
| `architecture`, `架构`, `design`                               | `domains/architecture.md`                      | High     |
| `task`, `任务`, `breakdown`, `拆分`, `开发任务`                | `domains/architecture.md`                      | High     |

---

## Domain Keywords

| Keyword                          | File                         | Priority |
| -------------------------------- | ---------------------------- | -------- |
| `storage`, `存储`, `persistence` | `domains/data_storage.md`    | High     |
| `architecture`, `架构`, `design` | `domains/architecture.md`    | High     |
| `async`, `异步`, `message`       | `domains/async_messaging.md` | Medium   |

---

## Token Budget

**Target**: Keep total loaded tokens under 2000 per task

**Allocation Strategy**:

- **Core files**: 950 tokens (always load)
- **Index files**: 200 tokens (always load)
- **Topic files**: 400-700 tokens (1-2 files)
- **Total**: 1550-1850 tokens ✅

---

## Tags

#index #keywords #mapping #loading-strategy
