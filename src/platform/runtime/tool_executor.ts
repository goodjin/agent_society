// @ts-nocheck
/* eslint-disable */
/**
 * 工具执行器模块
 * 
 * 本模块负责定义和执行所有工具，是 Runtime 的子模块之一。
 * 
 * 【设计初衷】
 * 智能体通过工具与外部世界交互，需要一个统一的模块来：
 * - 定义所有可用工具的 schema
 * - 执行工具调用
 * - 处理工具执行错误
 * 
 * 【主要功能】
 * 1. 定义工具 schema（OpenAI tools 格式）
 * 2. 执行工具调用
 * 3. 处理特殊工具（spawn_agent_with_task、compress_context 等）
 * 
 * 【工具分类】
 * - 角色管理：find_role_by_name、create_role
 * - 智能体管理：spawn_agent_with_task、terminate_agent
 * - 消息通信：send_message
 * - 工件操作：put_artifact、get_artifact
 * - 代码执行：run_javascript
 * - 上下文管理：compress_context、get_context_status
 * - HTTP 请求：http_request
 * - 文件操作：read_file、write_file、list_files
 * - 工作空间：get_workspace_info
 * - 命令执行：run_command
 * 
 * 【与其他模块的关系】
 * - 被 LlmHandler 调用来执行工具
 * - 使用 JavaScriptExecutor 执行 run_javascript
 * - 使用 AgentManager 处理智能体相关工具
 * - 使用 Runtime 的各种服务（org、bus、artifacts 等）
 * 
 * @module runtime/tool_executor
 */

import path from "path";
import { validateTaskBrief } from "../utils/message/task_brief.js";
import {
  AGENT_LOOP_IDS,
  acceptsServiceBinding
} from "../services/llm/agent_loops/agent_loop.js";
import { renderAgentCatalogForPrompt } from "../services/llm/agent_catalog.js";
import { validateMessageFormat } from "../utils/message/message_validator.js";
import { ToolDescriptionLoader } from "../utils/tool_description_loader.js";
import { CommandExecutor } from "../services/workspace/command_executor.js";
import {
  ROLE_TYPES,
  formatRoleTypeDescriptions,
  getDefaultToolGroupsForRoleType,
  normalizeRoleType,
} from "../core/role_types.js";

/**
 * 工具执行器类
 *
 * 负责定义和执行所有工具。
 */
export class ToolExecutor {
  /**
   * 创建工具执行器实例
   *
   * @param {object} runtime - Runtime 实例引用
   */
  constructor(runtime) {
    /** @type {object} Runtime 实例引用 */
    this.runtime = runtime;

    /** @type {ToolDescriptionLoader|null} 工具描述加载器（延迟初始化） */
    this.descriptionLoader = null;

    /** @type {boolean} 是否已初始化 */
    this._initialized = false;

    /**
     * 工具处理器映射表（性能优化）
     * 将工具名称映射到对应的处理方法，避免使用大型 switch-case
     * @type {Map<string, Function>}
     * @private
     */
    this._toolHandlers = new Map([
      ["find_role_by_name", this._executeFindRoleByName],
      ["create_role", this._executeCreateRole],
      ["update_role", this._executeUpdateRole],
      ["spawn_agent_with_task", this._executeSpawnAgentWithTask],
      ["send_message", this._executeSendMessage],
      ["put_artifact", this._executePutArtifact],
      ["get_artifact", this._executeGetArtifact],
      ["show_artifacts", this._executeShowArtifacts],
      ["console_print", this._executeConsolePrint],
      ["terminate_agent", this._executeTerminateAgent],
      ["run_javascript", this._executeRunJavaScript],
      ["compress_context", this._executeCompressContext],
      ["get_context_status", this._executeGetContextStatus],
      ["get_conversation_history", this._executeGetConversationHistory],
      ["get_conversation_stats", this._executeGetConversationStats],
      ["read_agent_history", this._executeReadAgentHistory],
      ["list_available_conversations", this._executeListAvailableConversations],
      ["http_request", this._executeHttpRequest],
      ["read_file", this._executeReadFile],
      ["write_file", this._executeWriteFile],
      ["list_files", this._executeListFiles],
      ["get_workspace_info", this._executeGetWorkspaceInfo],
      ["run_command", this._executeRunCommand],
      ["inspect_agent", this._executeInspectAgent],
      ["modify_agent", this._executeModifyAgent],
      ["query_agent_status", this._executeQueryAgentStatus],
      // 跨任务权限工具
      ["request_cross_task_permission", this._executeRequestCrossTaskPermission],
      ["approve_cross_task_permission", this._executeApproveCrossTaskPermission],
      ["revoke_cross_task_permission", this._executeRevokeCrossTaskPermission],
      ["list_cross_task_permissions", this._executeListCrossTaskPermissions]
    ]);

    /**
     * 工具定义缓存（性能优化）
     * 避免每次调用都重新增强和验证工具定义
     * @type {object[]|null}
     * @private
     */
    this._toolDefsCache = null;

    /**
     * 缓存版本号，用于检测配置变化
     * 当配置文件变化时，descriptionLoader 会更新此版本号
     * @type {string}
     * @private
     */
    this._cacheVersion = "";
  }

  /**
   * 初始化工具执行器（延迟初始化，确保 configService 已准备好）
   */
  _initialize() {
    if (this._initialized) {
      return;
    }

    const runtime = this.runtime;

    // 获取配置目录
    const configDir = runtime._configService?.configDir ?? "config";

    /** @type {ToolDescriptionLoader} 工具描述加载器 */
    this.descriptionLoader = new ToolDescriptionLoader({
      configDir: configDir,
      logger: runtime.log,
      autoReloadInterval: 60000  // 每60秒自动检查并重新加载
    });

    // 启动自动重新加载（会立即加载一次，然后定时检查文件变化）
    this.descriptionLoader.startAutoReload();

    this._initialized = true;
  }

  /**
   * 确保已初始化（在使用 descriptionLoader 前调用）
   * @private
   */
  _ensureInitialized() {
    if (!this._initialized) {
      this._initialize();
    }
  }

  /**
   * 获取所有工具定义
   * 
   * 返回 OpenAI tools schema 格式的工具定义数组。
   * 
   * @returns {object[]} 工具定义数组
   */
  /**
   * 当前可选的 Agent 清单（供模型按角色需要自行挑选）。
   * 每一项是一个 Agent，能力说明来自设置里写好的备注。
   */
  _agentCatalogForTools() {
    const registry = this.runtime?.agentLoopRegistry;
    if (!registry?.listAgents) {
      return '';
    }
    try {
      return renderAgentCatalogForPrompt(registry.listAgents({ includeDisabled: false }));
    } catch (error) {
      void this.runtime?.log?.warn?.('读取 Agent 清单失败', { error: error?.message });
      return '';
    }
  }

  getToolDefinitions() {
    const runtime = this.runtime;
    const agentCatalog = this._agentCatalogForTools();

    const rawTools = [
      // 角色查找
      {
        type: "function",
        function: {
          name: "find_role_by_name",
          description: "按角色名查找角色，返回 role 或 null。",
          parameters: {
            type: "object",
            properties: { name: { type: "string" } },
            required: ["name"]
          }
        }
      },
      // 角色创建
      {
        type: "function",
        function: {
          name: "create_role",
          description: `创建角色（Role）。先根据创建者意图选择 roleType，再生成专业 rolePrompt。角色类型和默认工具集：\n${formatRoleTypeDescriptions()}\n除非角色职责明确需要组织分派，否则不要给 org_management；除非任务明确需要命令执行，否则不要给 command。rolePrompt 应包含使命、职责、边界、输入、输出、质量标准、协作协议和工具使用原则。\n\n还必须为这个角色挑选一个 Agent。当前可选的 Agent 及其能力：\n${agentCatalog}\n请根据角色职责挑选最合适的一项，填入 agentId；用户没有特别要求时由你决定。`,
          parameters: {
            type: "object",
            properties: {
              name: { type: "string" },
              roleType: {
                type: "string",
                enum: ROLE_TYPES,
                description: "角色类型。未指定时按 worker 处理，并使用 worker 默认工具集。"
              },
              creatorIntent: {
                type: "string",
                description: "创建者意图：为什么需要这个角色，希望它解决什么问题。"
              },
              rawPrompt: {
                type: "string",
                description: "创建者给出的原始角色提示词或草稿。系统会在保留原意的基础上优化为专业 rolePrompt。"
              },
              rolePrompt: {
                type: "string",
                description: "兼容旧调用的角色提示词。若同时提供结构化字段，系统会将它作为原始提示词参与优化。"
              },
              mission: { type: "string", description: "角色使命，一句话说明核心目标。" },
              responsibilities: {
                type: "array",
                items: { type: "string" },
                description: "角色职责列表。"
              },
              boundaries: {
                type: "array",
                items: { type: "string" },
                description: "角色边界列表，说明不做什么。"
              },
              inputs: {
                type: "array",
                items: { type: "string" },
                description: "角色期望输入。"
              },
              outputs: {
                type: "array",
                items: { type: "string" },
                description: "角色交付输出。"
              },
              qualityCriteria: {
                type: "array",
                items: { type: "string" },
                description: "质量标准和验收条件。"
              },
              collaborationProtocol: {
                type: "string",
                description: "协作协议：何时汇报、如何请求澄清、如何交付结果。"
              },
              toolGroups: { 
                type: "array", 
                items: { type: "string" },
                description: "工具组标识符列表。显式指定时覆盖 roleType 默认工具集；未指定时按 roleType 默认工具集。"
              },
              agentId: {
                type: "string",
                description: "这个角色使用的 Agent（从上面的可选清单里选一项，例如 dsh-zai-coding-cn-glm-5-3）。创建角色时必须给出。"
              },
              agentLoopId: {
                type: "string",
                enum: ["provider", "codex", "grok", "claude", "dsh"],
                description: "旧写法：按 Agent Loop 选择。优先使用 agentId。"
              },
              llmServiceId: {
                type: "string",
                description: "旧写法：provider loop 使用的模型 Provider 服务 ID；dsh loop 填写具体 DSH 模型对应的服务 ID。优先使用 agentId。"
              }
            },
            required: ["name"]
          }
        }
      },

      // 角色更新
      {
        type: "function",
        function: {
          name: "update_role",
          description: "更新已存在的角色信息。可以修改角色提示词、LLM服务ID、工具组列表等。修改工具组后，该角色的所有智能体（包括已存在的）都会立即生效。",
          parameters: {
            type: "object",
            properties: {
              roleId: { type: "string", description: "角色ID" },
              rolePrompt: {
                type: "string",
                description: "新的角色职责描述（可选）"
              },
              roleType: {
                type: "string",
                enum: ROLE_TYPES,
                description: "新的角色类型（可选）。未显式配置 toolGroups 时，角色会按 roleType 使用默认工具集。"
              },
              toolGroups: {
                type: "array",
                items: { type: "string" },
                description: "新的工具组列表（可选）。显式数组会覆盖 roleType 默认工具集；设为 null 或空数组表示回到 roleType 默认工具集。"
              },
              llmServiceId: {
                type: "string",
                description: "provider loop 使用的模型 Provider 服务 ID，或 dsh loop 使用的 DSH 模型服务 ID（可选）"
              },
              agentLoopId: {
                type: "string",
                enum: ["provider", "codex", "grok", "claude", "dsh"],
                description: "角色未来新建智能体使用的 Agent Loop（可选）"
              }
            },
            required: ["roleId"]
          }
        }
      },

      // 创建智能体并发送任务
      {
        type: "function",
        function: {
          name: "spawn_agent_with_task",
          description: "创建智能体实例并立即发送任务消息（二合一接口）。相当于创建智能体 + 发送消息，省去一次工具调用。推荐在需要立即分配任务时使用。",
          parameters: {
            type: "object",
            properties: {
              roleId: { type: "string", description: "角色ID" },
              taskBrief: {
                type: "object",
                description: "任务委托书",
                properties: {
                  objective: { type: "string" },
                  constraints: { type: "array", items: { type: "string" } },
                  inputs: { type: "string" },
                  outputs: { type: "string" },
                  completion_criteria: { type: "string" },
                  collaborators: { type: "array", items: { type: "object" } },
                  references: { type: "array", items: { type: "string" } },
                  priority: { type: "string" }
                },
                required: ["objective", "constraints", "inputs", "outputs", "completion_criteria"]
              },
              initialMessage: {
                type: "object",
                description: "创建后立即发送给新智能体的任务消息内容",
                properties: {
                  message_type: { type: "string" },
                  task: { type: "string" },
                  interfaces: { type: "object" },
                  deliverable: { type: "string" },
                  dependencies: { type: "array", items: { type: "string" } }
                }
              }
            },
            required: ["roleId", "taskBrief", "initialMessage"]
          }
        }
      },
      // 发送消息
      {
        type: "function",
        function: {
          name: "send_message",
          description: "发送异步消息。from 默认使用当前智能体 id。",
          parameters: {
            type: "object",
            properties: {
              to: { type: "string" },
              payload: { type: "object" },
              delayMs: { 
                type: "number", 
                description: "延迟投递时间（毫秒），消息将在指定时间后才进入收件人队列。不指定或为0则立即投递。可以用于一段时间之后的提醒，比如闹钟、计划任务等。" 
              },
              quickReplies: {
                type: "array",
                items: { type: "string" },
                maxItems: 10,
                description: "可选的快速回复建议列表。这些只是建议选项，收件方可以从中选择一个快速回复，也可以完全忽略这些建议自行编写回复内容。最多10个选项。"
              }
            },
            required: ["to", "payload"]
          }
        }
      },
      // 工件操作
      {
        type: "function",
        function: {
          name: "put_artifact",
          description: "写入工件并返回 artifactRef。跨智能体传递时应传 artifactRef 引用对象，不传完整 content。",
          parameters: {
            type: "object",
            properties: {
              type: { 
                type: "string", 
                description: "工件的MIME类型，如 'application/json', 'text/plain', 'text/html', 'image/png' 等。必须使用标准MIME类型，不要使用文件扩展名。" 
              },
              content: {},
              name: { type: "string", description: "工件名称，用于在工件管理器中显示" },
              meta: { type: "object" }
            },
            required: ["type", "content", "name"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "get_artifact",
          description: "通过工件引用读取工件内容。ref 可为 artifact:ID 字符串或 put_artifact 返回的 artifactRef 对象。",
          parameters: {
            type: "object",
            properties: {
              ref: {
                anyOf: [
                  { type: "string" },
                  {
                    type: "object",
                    properties: {
                      kind: { type: "string" },
                      id: { type: "string" },
                      ref: { type: "string" },
                      version: { type: "string" },
                      contentType: { type: "string" },
                      size: { type: "number" }
                    },
                    required: ["id", "ref"]
                  }
                ]
              }
            },
            required: ["ref"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "show_artifacts",
          description: "在聊天界面展示已存在的工件。接收工件ID数组，将这些工件在聊天消息中展示出来，就像新创建的工件一样。不会创建新工件，只是引用和展示现有工件。",
          parameters: {
            type: "object",
            properties: {
              artifactIds: {
                type: "array",
                items: { type: "string" },
                description: "要展示的工件ID列表"
              }
            },
            required: ["artifactIds"]
          }
        }
      },
      // 控制台输出
      {
        type: "function",
        function: {
          name: "console_print",
          description: "向控制台输出文本。",
          parameters: {
            type: "object",
            properties: { text: { type: "string" } },
            required: ["text"]
          }
        }
      },
      // 终止智能体
      {
        type: "function",
        function: {
          name: "terminate_agent",
          description: "终止指定的子智能体实例并回收资源。只能终止自己创建的子智能体。",
          parameters: {
            type: "object",
            properties: {
              agentId: { type: "string", description: "要终止的智能体ID" },
              reason: { type: "string", description: "终止原因（可选）" }
            },
            required: ["agentId"]
          }
        }
      },
      // JavaScript 执行
      {
        type: "function",
        function: {
          name: "run_javascript",
          description: "在浏览器环境中运行 JavaScript 代码。支持异步代码（可使用 await 和返回 Promise）。涉及严格计算/精确数值/统计/日期时间/格式转换等必须可复现的结果时，优先调用本工具用代码计算。每次调用都是全新执行环境（新标签页）。参数 input 会作为变量 input 传入代码。code 必须是函数体形式的代码，需要显式 return 一个可 JSON 序列化的值。支持 Canvas 绘图功能：调用 getCanvas(name, width, height) 获取 Canvas 元素，绘图后图像会自动导出保存为工件，不必再次保存工件。name 参数必选，用于指定工件名称（不是文件名）。",
          parameters: {
            type: "object",
            properties: {
              code: { type: "string", description: "要执行的 JavaScript 代码（函数体形式）" },
              input: { description: "传入代码的输入参数，在代码中通过 input 变量访问" }
            },
            required: ["code"]
          }
        }
      },
      // 上下文压缩
      {
        type: "function",
        function: {
          name: "compress_context",
          description: "【强制要求】压缩会话历史，保留系统提示词、最近消息和指定的重要内容摘要。当上下文使用率达到警告阈值(70%)或更高时必须调用。",
          parameters: {
            type: "object",
            properties: {
              summary: { type: "string", description: "对被压缩历史的重要内容摘要" },
              keepRecentCount: { type: "number", description: "保留最近多少条消息，默认10" }
            },
            required: ["summary"]
          }
        }
      },
      // 上下文状态
      {
        type: "function",
        function: {
          name: "get_context_status",
          description: "查询当前智能体的上下文使用状态。",
          parameters: { type: "object", properties: {} }
        }
      },
      // 查询历史会话记录
      {
        type: "function",
        function: {
          name: "get_conversation_history",
          description: "查询指定智能体的历史会话记录。支持分页、按角色筛选、按时间范围筛选。可以用于回顾智能体的对话历史，了解之前的交互内容。",
          parameters: {
            type: "object",
            properties: {
              agentId: {
                type: "string",
                description: "要查询的智能体ID。如果不提供，则查询当前智能体的历史记录。"
              },
              limit: {
                type: "number",
                description: "返回的最大消息数量。默认50条，最大200条。"
              },
              offset: {
                type: "number",
                description: "跳过的消息数量，用于分页。默认0。"
              },
              includeSystemMessages: {
                type: "boolean",
                description: "是否包含系统消息（如提示词）。默认false。"
              },
              roles: {
                type: "array",
                items: { type: "string", enum: ["user", "assistant", "system", "tool"] },
                description: "要包含的角色列表，如 [\"user\", \"assistant\"]。默认包含所有角色。"
              },
              startDate: {
                type: "string",
                description: "开始日期（ISO 8601 格式，如 \"2026-01-01T00:00:00Z\"）。只返回此时间之后的消息。"
              },
              endDate: {
                type: "string",
                description: "结束日期（ISO 8601 格式，如 \"2026-01-31T23:59:59Z\"）。只返回此时间之前的消息。"
              }
            },
            required: []
          }
        }
      },
      // 查询会话统计信息
      {
        type: "function",
        function: {
          name: "get_conversation_stats",
          description: "查询指定智能体的会话统计信息，包括消息总数、各角色消息数量、是否有工具调用、时间范围等。",
          parameters: {
            type: "object",
            properties: {
              agentId: {
                type: "string",
                description: "要查询的智能体ID。如果不提供，则查询当前智能体的统计信息。"
              }
            },
            required: []
          }
        }
      },
      // 从磁盘读取智能体历史会话（用于查询其他智能体的历史）
      {
        type: "function",
        function: {
          name: "read_agent_history",
          description: "从磁盘直接读取指定智能体的历史会话记录。支持查询系统内任何智能体的历史记录，包括已结束的智能体。自动识别会话文件位置（支持 JSON 和 JSONL 格式）。",
          parameters: {
            type: "object",
            properties: {
              agentId: {
                type: "string",
                description: "要查询的智能体ID（必需）。"
              },
              limit: {
                type: "number",
                description: "返回的最大消息数量。默认50条，最大200条。"
              },
              offset: {
                type: "number",
                description: "跳过的消息数量，用于分页。默认0。"
              },
              includeSystemMessages: {
                type: "boolean",
                description: "是否包含系统消息（如提示词）。默认false。"
              },
              roles: {
                type: "array",
                items: { type: "string", enum: ["user", "assistant", "system", "tool"] },
                description: "要包含的角色列表，如 [\"user\", \"assistant\"]。默认包含所有角色。"
              },
              startDate: {
                type: "string",
                description: "开始日期（ISO 8601 格式，如 \"2026-01-01T00:00:00Z\"）。只返回此时间之后的消息。"
              },
              endDate: {
                type: "string",
                description: "结束日期（ISO 8601 格式，如 \"2026-01-31T23:59:59Z\"）。只返回此时间之前的消息。"
              }
            },
            required: ["agentId"]
          }
        }
      },
      // 列出可用的智能体会话
      {
        type: "function",
        function: {
          name: "list_available_conversations",
          description: "列出系统中所有可用的智能体会话文件，用于发现有哪些智能体的历史记录可以查询。",
          parameters: {
            type: "object",
            properties: {},
            required: []
          }
        }
      },
      // HTTP 请求
      {
        type: "function",
        function: {
          name: "http_request",
          description: "发起 HTTPS 请求访问外部 API 或网页。仅支持 HTTPS 协议。",
          parameters: {
            type: "object",
            properties: {
              url: { type: "string", description: "请求 URL，必须是 HTTPS 协议" },
              method: { type: "string", enum: ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"] },
              headers: { type: "object" },
              body: {},
              timeoutMs: { type: "number" }
            },
            required: ["url"]
          }
        }
      },
      // 文件操作
      {
        type: "function",
        function: {
          name: "read_file",
          description: "读取工作空间内的文件内容。",
          parameters: {
            type: "object",
            properties: { path: { type: "string", description: "文件的相对路径" } },
            required: ["path"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "write_file",
          description: "在工作空间内创建或修改文件。",
          parameters: {
            type: "object",
            properties: {
              path: { type: "string", description: "文件的相对路径" },
              content: { type: "string", description: "文件内容" }
            },
            required: ["path", "content"]
          }
        }
      },
      {
        type: "function",
        function: {
          name: "list_files",
          description: "列出工作空间内指定目录的文件和子目录。",
          parameters: {
            type: "object",
            properties: { path: { type: "string", description: "目录的相对路径" } }
          }
        }
      },
      // 工作空间信息
      {
        type: "function",
        function: {
          name: "get_workspace_info",
          description: "获取当前工作空间的状态信息。",
          parameters: { type: "object", properties: {} }
        }
      },
      // 命令执行
      {
        type: "function",
        function: {
          name: "run_command",
          description: "在工作空间内执行终端命令。危险命令会被拦截。",
          parameters: {
            type: "object",
            properties: {
              command: { type: "string", description: "要执行的命令" },
              cwd: { type: "string", description: "相对工作空间的执行目录。不得使用绝对路径或 .. 路径穿越。" },
              timeoutMs: { type: "number", description: "超时时间（毫秒）" }
            },
            required: ["command"]
          }
        }
      },
      // 智能体状态查询
      {
        type: "function",
        function: {
          name: "query_agent_status",
          description: "查询单个智能体的状态，包括运算状态、角色、父智能体、创建时间、最后活动时间等信息。用于协调、监控和汇报线可视化场景。",
          parameters: {
            type: "object",
            properties: {
              agentId: {
                type: "string",
                description: "要查询的智能体ID（必需）"
              }
            },
            required: ["agentId"]
          }
        }
      }
      // 注意：模块工具由 runtime_tools.getToolDefinitionsForAgent() 统一管理，不在这里添加
    ];

    if (runtime.scheduledTaskService) {
      const { schedulingTools } = require('./scheduling_tools.js');
      rawTools.push(...schedulingTools);
    }

    return rawTools;
  }

  /**
   * 获取所有工具定义（增强版）
   *
   * 返回 OpenAI tools schema 格式的工具定义数组，并使用配置文件中的描述进行增强。
   * 使用缓存机制避免重复计算，配置文件变化时自动失效。
   *
   * @returns {object[]} 工具定义数组
   */
  getToolDefinitionsEnriched() {
    // 确保已初始化
    this._ensureInitialized();

    // 检查缓存是否有效（通过比较配置文件的修改时间）
    const configPath = this.descriptionLoader.configPath;
    const localConfigPath = this.descriptionLoader.localConfigPath;

    // 构建缓存版本键（基于两个配置文件的修改时间）
    const currentVersion = this._getCacheVersion(configPath, localConfigPath);

    // 如果缓存有效且版本未变化，直接返回缓存结果
    if (this._toolDefsCache && this._cacheVersion === currentVersion) {
      void this.runtime.log?.debug?.("工具定义缓存命中", {
        cachedToolCount: this._toolDefsCache.length
      });
      return this._toolDefsCache;
    }

    // 缓存失效，重新构建工具定义
    void this.runtime.log?.debug?.("工具定义缓存失效，重新构建", {
      oldVersion: this._cacheVersion,
      newVersion: currentVersion,
      cacheWasValid: !!this._toolDefsCache
    });

    const rawTools = this.getToolDefinitions();
    void this.runtime.log?.debug?.("开始增强和验证工具定义", {
      rawToolCount: rawTools.length
    });

    const enrichedTools = this.descriptionLoader.enrichToolDefinitions(rawTools);
    void this.runtime.log?.debug?.("工具定义增强完成", {
      enrichedToolCount: enrichedTools.length
    });

    // 过滤掉无效的工具定义（防止向 API 传递格式错误的工具）
    const validTools = [];
    const invalidTools = [];

    for (let i = 0; i < enrichedTools.length; i++) {
      const tool = enrichedTools[i];

      if (!tool || typeof tool !== 'object') {
        invalidTools.push({ index: i, reason: "不是对象", tool });
        continue;
      }

      if (!tool.type || tool.type !== 'function') {
        invalidTools.push({ index: i, reason: "type 缺失或不是 function", tool });
        continue;
      }

      if (!tool.function || typeof tool.function !== 'object') {
        invalidTools.push({ index: i, reason: "function 缺失或不是对象", tool });
        continue;
      }

      if (!tool.function.name || typeof tool.function.name !== 'string') {
        invalidTools.push({ index: i, reason: "function.name 缺失或不是字符串", tool });
        continue;
      }

      validTools.push(tool);
    }

    // 如果有工具被过滤掉，记录警告
    if (invalidTools.length > 0) {
      void this.runtime.log?.warn?.("工具定义验证完成，部分无效工具已被过滤", {
        total: enrichedTools.length,
        valid: validTools.length,
        filtered: invalidTools.length,
        invalidTools: invalidTools.slice(0, 5) // 只记录前5个无效工具
      });
    }

    void this.runtime.log?.debug?.("工具定义验证通过", {
      validToolCount: validTools.length,
      toolNames: validTools.map(t => t.function.name)
    });

    // 更新缓存
    this._toolDefsCache = validTools;
    this._cacheVersion = currentVersion;

    return validTools;
  }

  /**
   * 获取缓存版本号（基于配置文件修改时间）
   *
   * @param {string} configPath - 基础配置文件路径
   * @param {string} localConfigPath - 本地配置文件路径
   * @returns {string} 版本号字符串
   * @private
   */
  _getCacheVersion(configPath, localConfigPath) {
    try {
      const fs = require('node:fs');
      let version = "";

      // 获取基础配置文件的修改时间
      if (fs.existsSync(configPath)) {
        const stats = fs.statSync(configPath);
        version += `${configPath}:${stats.mtimeMs};`;
      }

      // 获取本地配置文件的修改时间
      if (fs.existsSync(localConfigPath)) {
        const stats = fs.statSync(localConfigPath);
        version += `${localConfigPath}:${stats.mtimeMs};`;
      }

      return version || "no-config";
    } catch (err) {
      void this.runtime.log?.warn?.("获取配置文件修改时间失败", {
        error: err?.message ?? String(err)
      });
      return `error:${Date.now()}`;
    }
  }

  /**
   * 执行工具调用
   * 
   * @param {object} ctx - 智能体上下文
   * @param {string} toolName - 工具名称
   * @param {object} args - 工具参数
   * @returns {Promise<any>} 执行结果
   */
  async executeToolCall(ctx, toolName, args) {
    const runtime = this.runtime;

    // 防御性检查：确保 toolName 有效
    if (!toolName || typeof toolName !== 'string') {
      void runtime.log?.warn?.("工具调用被拒绝：工具名称无效", {
        agentId: ctx.agent?.id ?? null,
        toolName,
        toolNameType: typeof toolName
      });
      return { error: `invalid_tool_name: toolName must be a non-empty string, got: ${toolName}` };
    }

    try {
      void runtime.log?.debug?.("执行工具调用", {
        agentId: ctx.agent?.id ?? null,
        toolName,
        args: args ?? null
      });

      // 检查模块工具
      if (runtime.moduleLoader.hasToolName(toolName)) {
        // 🔴 调试：确认代码路径
        console.log('[tool_executor] 准备调用 moduleLoader.executeToolCall', {
          toolName,
          runtimeType: typeof runtime,
          runtimeExists: !!runtime
        });
        const result = await runtime.moduleLoader.executeToolCall(ctx, toolName, args, runtime);
        void runtime.log?.debug?.("模块工具调用完成", { toolName, ok: !result?.error });
        return result;
      }

      // 使用 Map 查找工具处理器（性能优化：避免大型 switch-case）
      const handler = this._toolHandlers.get(toolName);
      if (handler) {
        // 调用处理器方法（绑定 this）
        const result = await handler.call(this, ctx, args);
        return result;
      }

      // 定时任务工具（委托给 scheduling_tools）
      const schedulingTools = ["schedule_task", "list_scheduled_tasks", "cancel_scheduled_task", "toggle_scheduled_task", "get_task_executions", "scheduleDelayedTask"];
      if (schedulingTools.includes(toolName)) {
        const { toolHandlers } = require('./scheduling_tools.js');
        const schedulingHandler = toolHandlers[toolName];
        if (schedulingHandler) {
          return await schedulingHandler(args, runtime);
        }
      }

      // 未找到工具处理器
      void runtime.log?.warn?.("未知工具调用", {
        agentId: ctx.agent?.id ?? null,
        toolName
      });
      return { error: `unknown_tool:${toolName}` };
    } catch (err) {
      const message = err && typeof err.message === "string" ? err.message : String(err ?? "unknown error");
      void runtime.log?.error?.("工具调用执行失败", {
        agentId: ctx.agent?.id ?? null,
        toolName,
        message
      });
      return { error: "tool_execution_failed", toolName, message };
    }
  }

  // ========== 工具执行方法 ==========

  _executeFindRoleByName(ctx, args) {
    const result = ctx.tools.findRoleByName(args.name);
    void this.runtime.log?.debug?.("工具调用完成", { toolName: "find_role_by_name", ok: true });
    return result;
  }

  _hasProfessionalRoleInput(args) {
    return Boolean(
      args.roleType ||
      args.creatorIntent ||
      args.rawPrompt ||
      args.mission ||
      args.responsibilities ||
      args.boundaries ||
      args.inputs ||
      args.outputs ||
      args.qualityCriteria ||
      args.collaborationProtocol
    );
  }

  _formatList(items, fallback) {
    if (!Array.isArray(items) || items.length === 0) {
      return `- ${fallback}`;
    }
    return items.map((item) => `- ${String(item)}`).join('\n');
  }

  _composeProfessionalRolePrompt(args, roleType, effectiveToolGroups) {
    const rawPrompt = String(args.rawPrompt ?? args.rolePrompt ?? '').trim();
    const creatorIntent = String(args.creatorIntent ?? '').trim();
    const mission = String(args.mission ?? creatorIntent ?? rawPrompt ?? `${args.name} 负责完成被委派的专业任务。`).trim();

    return [
      `你是${args.name}。`,
      '',
      '【角色类型】',
      roleType,
      '',
      '【创建者意图】',
      creatorIntent || '未提供明确创建者意图，按角色类型和任务上下文执行。',
      '',
      '【原始提示词】',
      rawPrompt || '未提供原始提示词。',
      '',
      '【使命】',
      mission,
      '',
      '【职责】',
      this._formatList(args.responsibilities, '围绕使命完成被委派任务，并及时汇报进展和结果。'),
      '',
      '【边界】',
      this._formatList(args.boundaries, '不扩展职责范围；缺少权限或信息时向创建者说明缺口。'),
      '',
      '【输入】',
      this._formatList(args.inputs, '任务说明、上下文资料和上级传递的工件引用。'),
      '',
      '【输出】',
      this._formatList(args.outputs, '可审查的结果、关键依据、风险和后续建议。'),
      '',
      '【质量标准】',
      this._formatList(args.qualityCriteria, '结果应具体、可验证，并说明验证方式。'),
      '',
      '【协作协议】',
      String(args.collaborationProtocol ?? '接收任务后先确认目标和约束；完成后返回摘要、产物引用、验证结果和未解决风险。'),
      '',
      '【工具使用原则】',
      `当前默认工具组：${effectiveToolGroups.join(', ')}。只使用当前角色可用工具；缺少权限时向上级说明缺口，不自行绕过。`,
    ].join('\n');
  }

  async _buildRolePrompt(ctx, args, roleType, effectiveToolGroups) {
    const hasProfessionalInput = this._hasProfessionalRoleInput(args);
    if (!hasProfessionalInput && typeof args.rolePrompt === 'string') {
      return {
        rolePrompt: args.rolePrompt,
        promptOptimization: null,
      };
    }

    const optimizer = this.runtime.rolePromptOptimizer;
    if (optimizer && typeof optimizer.optimizeRolePrompt === 'function') {
      try {
        const optimized = await optimizer.optimizeRolePrompt({
          creatorAgentId: ctx.agent?.id ?? null,
          creatorIntent: args.creatorIntent ?? null,
          rawPrompt: args.rawPrompt ?? args.rolePrompt ?? null,
          roleName: args.name,
          roleType,
          defaultToolGroups: effectiveToolGroups,
          taskContext: ctx.currentMessage?.payload ?? null,
        });

        if (optimized?.optimizedRolePrompt) {
          return {
            rolePrompt: optimized.optimizedRolePrompt,
            promptOptimization: {
              fallback: false,
              changesSummary: optimized.changesSummary ?? [],
              riskNotes: optimized.riskNotes ?? [],
            },
          };
        }
      } catch (err) {
        void this.runtime.log?.warn?.('角色 prompt 优化失败，回退到本地模板', {
          roleName: args.name,
          error: err?.message ?? String(err),
        });
      }
    }

    return {
      rolePrompt: this._composeProfessionalRolePrompt(args, roleType, effectiveToolGroups),
      promptOptimization: {
        fallback: true,
        reason: optimizer ? 'optimizer_failed_or_empty' : 'optimizer_unavailable',
      },
    };
  }

  /**
   * 查找指定角色的可用智能体
   *
   * 选择策略:
   * 1. 查找该角色下所有活跃的智能体（未被终止）
   * 2. 优先选择队列深度最小的智能体（负载最低）
   * 3. 只返回 root 的直接子智能体
   *
   * @param {object} runtime - Runtime 实例
   * @param {string} roleId - 角色ID
   * @param {string|null} expectedTaskId - 期望的任务ID（可选）
   *   - 如果提供，只返回未绑定或绑定到该任务的智能体
   *   - 如果为 null，只返回未绑定任何任务的智能体
   * @returns {object|null} 可用的智能体对象，如果没有找到则返回 null
   * @private
   */
  _findAvailableAgentForRole(runtime, roleId, expectedTaskId = null) {
    const availableAgents = [];

    // 遍历所有智能体元数据，查找符合条件的智能体
    for (const [agentId, agentMeta] of runtime._agentMetaById) {
      // 跳过系统智能体
      if (agentId === "root" || agentId === "user") {
        continue;
      }

      // 只考虑 root 的直接子智能体
      if (agentMeta.parentAgentId !== "root") {
        continue;
      }

      // 角色必须匹配
      if (agentMeta.roleId !== roleId) {
        continue;
      }

      // 检查智能体是否存在且活跃
      const agent = runtime._agents.get(agentId);
      if (!agent) {
        continue;
      }

      // 检查智能体是否已被终止
      const orgMeta = runtime.org.getAgent(agentId);
      if (orgMeta && orgMeta.status === "terminated") {
        continue;
      }

      // 检查 taskId 绑定状态
      if (expectedTaskId !== null) {
        // 如果指定了期望的 taskId
        if (orgMeta && orgMeta.taskId) {
          if (orgMeta.taskId !== expectedTaskId) {
            // 已绑定到其他任务，跳过
            void runtime.log?.debug?.("跳过已绑定其他任务的智能体", {
              agentId,
              roleId: agentMeta.roleId,
              boundTaskId: orgMeta.taskId,
              expectedTaskId
            });
            continue;
          }
          // 已绑定到相同任务，可以复用
        }
        // orgMeta.taskId 为 null，可以复用
      } else {
        // 如果没有指定 taskId，只返回未绑定任务的智能体
        if (orgMeta && orgMeta.taskId) {
          // 已绑定到某个任务，跳过
          void runtime.log?.debug?.("跳过已绑定任务的智能体（无期望任务）", {
            agentId,
            roleId: agentMeta.roleId,
            boundTaskId: orgMeta.taskId
          });
          continue;
        }
      }

      // 获取队列深度（负载）
      const queueDepth = runtime.bus.getQueueDepth(agentId);

      availableAgents.push({
        id: agent.id,
        roleId: agent.roleId,
        roleName: agent.roleName,
        agentName: agentMeta.agentName || agent.agentName,
        queueDepth: queueDepth
      });
    }

    // 如果没有可用智能体，返回 null
    if (availableAgents.length === 0) {
      return null;
    }

    // 按队列深度排序，选择负载最低的智能体
    availableAgents.sort((a, b) => a.queueDepth - b.queueDepth);

    void runtime.log?.debug?.("找到可复用的智能体", {
      roleId,
      expectedTaskId,
      availableCount: availableAgents.length,
      selectedAgentId: availableAgents[0].id,
      queueDepth: availableAgents[0].queueDepth
    });

    return availableAgents[0];
  }

  async _executeCreateRole(ctx, args) {
    const runtime = this.runtime;
    const isRoot = ctx.agent?.id === "root";
    const taskId = ctx.currentMessage?.taskId ?? null;
    const isFromUser = ctx.currentMessage?.from === "user";
    const roleType = normalizeRoleType(args.roleType);
    const effectiveToolGroups =
      Array.isArray(args.toolGroups) && args.toolGroups.length > 0
        ? args.toolGroups
        : getDefaultToolGroupsForRoleType(roleType);

    if (
      !args.agentLoopId
      || !Object.values(AGENT_LOOP_IDS).includes(args.agentLoopId as never)
    ) {
      return {
        error: "invalid_agent_loop",
        message: "创建角色时必须选择 provider、codex、grok、claude 或 dsh"
      };
    }

    // 复用逻辑
    if (isRoot && isFromUser && taskId) {
      const existingRoleId = runtime._rootTaskRoleByTaskId.get(taskId);
      if (existingRoleId) {
        const existing = runtime.org.getRole(existingRoleId);
        if (existing) {
          void runtime.log?.debug?.("根智能体复用角色（按 taskId）", { taskId, roleId: existingRoleId });
          return existing;
        }
      }
    }

    const existing = ctx.tools.findRoleByName(args.name);
    if (existing) {
      if (isRoot && isFromUser && taskId) {
        runtime._rootTaskRoleByTaskId.set(taskId, existing.id);
        // 持久化映射数据
        void runtime._persistRuntimeMappings();
      }
      void runtime.log?.debug?.("工具调用完成", { toolName: "create_role", ok: true, reused: true });
      return existing;
    }

    const { rolePrompt, promptOptimization } = await this._buildRolePrompt(
      ctx,
      args,
      roleType,
      effectiveToolGroups
    );

    // 模型自己挑 Agent（agentId）；没给时退回旧的 loop 写法。
    const requestedAgentId = typeof args.agentId === "string" && args.agentId.trim()
      ? args.agentId.trim()
      : null;
    const modelSelectable = acceptsServiceBinding(args.agentLoopId);
    let llmServiceId = modelSelectable && typeof args.llmServiceId === "string"
      ? args.llmServiceId
      : null;
    if (!requestedAgentId && args.agentLoopId === AGENT_LOOP_IDS.PROVIDER && !llmServiceId && runtime.modelSelector && runtime.serviceRegistry?.hasServices()) {
      try {
        const selectionResult = await runtime.modelSelector.selectService(rolePrompt);
        llmServiceId = selectionResult?.serviceId ?? null;
        if (llmServiceId) {
          void runtime.log?.info?.("模型选择器选择了 LLM 服务", {
            roleName: args.name,
            llmServiceId,
            reason: selectionResult?.reason ?? null
          });
        }
      } catch (err) {
        void runtime.log?.warn?.("模型选择失败，使用默认 LLM", { roleName: args.name });
      }
    }

    let agentId = null;
    let resolvedBinding = null;
    try {
      if (!runtime.agentLoopRegistry) {
        return { error: "agent_loop_registry_unavailable" };
      }
      resolvedBinding = requestedAgentId
        ? runtime.agentLoopRegistry.resolveAgentBinding(
          runtime.agentLoopRegistry.assertSelectableAgent(requestedAgentId).agentId
        )
        : runtime.agentLoopRegistry.resolveRoleBinding(args.agentLoopId, llmServiceId);
      agentId = requestedAgentId ?? resolvedBinding.serviceId;
      if (modelSelectable || requestedAgentId) {
        llmServiceId = resolvedBinding.serviceId;
      }
    } catch (error) {
      const message = error?.message ?? String(error);
      return {
        error: message.includes("agent_unavailable") ? "agent_unavailable" : "agent_loop_service_unavailable",
        message
      };
    }

    const result = await ctx.tools.createRole({
      name: args.name,
      roleType,
      rolePrompt,
      agentId,
      agentLoopId: resolvedBinding?.agentLoopId ?? args.agentLoopId,
      llmServiceId,
      toolGroups: effectiveToolGroups
    });
    if (promptOptimization) {
      result.promptOptimization = promptOptimization;
    }

    if (isRoot && isFromUser && taskId) {
      runtime._rootTaskRoleByTaskId.set(taskId, result.id);
      // 持久化映射数据
      void runtime._persistRuntimeMappings();
    }

    void runtime.log?.debug?.("工具调用完成", { toolName: "create_role", ok: true, roleId: result?.id ?? null });
    return result;
  }

  /**
   * 执行更新角色
   * @param {object} ctx - 智能体上下文
   * @param {object} args - 工具参数
   * @returns {Promise<object>} 执行结果
   */
  async _executeUpdateRole(ctx, args) {
    const runtime = this.runtime;

    // 验证必填参数
    if (!args.roleId) {
      return { error: "missing_role_id" };
    }

    // 构建更新对象（只包含提供的字段）
    const updates = {};

    if (args.rolePrompt !== undefined) {
      updates.rolePrompt = args.rolePrompt;
    }

    if (args.roleType !== undefined) {
      updates.roleType = args.roleType;
    }

    if (args.toolGroups !== undefined) {
      // 如果传入 null 或空数组，设为 null（按 roleType 默认工具集解析）
      if (args.toolGroups === null || (Array.isArray(args.toolGroups) && args.toolGroups.length === 0)) {
        updates.toolGroups = null;
      } else if (Array.isArray(args.toolGroups)) {
        updates.toolGroups = args.toolGroups;
      }
    }

    if (args.llmServiceId !== undefined) {
      updates.llmServiceId = args.llmServiceId || null;
    }

    if (args.agentLoopId !== undefined) {
      if (!Object.values(AGENT_LOOP_IDS).includes(args.agentLoopId as never)) {
        return { error: "invalid_agent_loop" };
      }
      updates.agentLoopId = args.agentLoopId;
    }

    if (typeof args.agentId === "string" && args.agentId.trim()) {
      updates.agentId = args.agentId.trim();
    }

    const currentRole = runtime.org?.getRole?.(args.roleId) ?? null;
    if (!currentRole) {
      return { error: "role_not_found", message: `角色不存在: ${args.roleId}` };
    }
    const nextAgentLoopId = updates.agentLoopId ?? currentRole?.agentLoopId;
    if (updates.agentLoopId && !acceptsServiceBinding(updates.agentLoopId)) {
      if (updates.llmServiceId) {
        return { error: "provider_service_not_allowed" };
      }
      updates.llmServiceId = null;
    }
    if (
      updates.agentLoopId === AGENT_LOOP_IDS.PROVIDER
      && currentRole.agentLoopId !== AGENT_LOOP_IDS.PROVIDER
      && !updates.llmServiceId
    ) {
      return { error: "provider_service_required" };
    }
    const nextProviderServiceId = updates.llmServiceId !== undefined
      ? updates.llmServiceId
      : currentRole?.llmServiceId ?? null;
    if (nextAgentLoopId === AGENT_LOOP_IDS.PROVIDER && updates.llmServiceId === null) {
      return { error: "provider_service_required" };
    }
    if (!acceptsServiceBinding(nextAgentLoopId) && nextProviderServiceId) {
      return { error: "provider_service_not_allowed" };
    }
    try {
      if (!runtime.agentLoopRegistry) {
        return { error: "agent_loop_registry_unavailable" };
      }
      if (updates.agentId) {
        const binding = runtime.agentLoopRegistry.resolveAgentBinding(
          runtime.agentLoopRegistry.assertSelectableAgent(updates.agentId).agentId
        );
        updates.agentId = binding.serviceId;
        updates.agentLoopId = binding.agentLoopId;
        updates.llmServiceId = binding.serviceId;
      } else {
        runtime.agentLoopRegistry.resolveRoleBinding(nextAgentLoopId, nextProviderServiceId);
      }
    } catch (error) {
      const message = error?.message ?? String(error);
      return {
        error: message.includes("agent_unavailable") ? "agent_unavailable" : "agent_loop_service_unavailable",
        message
      };
    }

    // 调用 OrgPrimitives 的 updateRole 方法
    const result = await ctx.tools.updateRole(args.roleId, updates);

    void runtime.log?.info?.("角色已更新", {
      roleId: result.id,
      name: result.name,
      toolGroups: result.toolGroups,
      agentLoopId: result.agentLoopId,
      llmServiceId: result.llmServiceId
    });

    void runtime.log?.debug?.("工具调用完成", { toolName: "update_role", ok: true });
    return result;
  }



  async _executeSpawnAgentWithTask(ctx, args) {
    const runtime = this.runtime;
    const creatorId = ctx.agent?.id ?? null;

    if (!creatorId) return { error: "missing_creator_agent" };
    if (!args.initialMessage || typeof args.initialMessage !== "object") {
      return { error: "missing_initial_message" };
    }

    // 验证 taskBrief 参数
    const taskBriefValidation = validateTaskBrief(args.taskBrief);
    if (!taskBriefValidation.valid) {
      return { error: "invalid_task_brief", details: taskBriefValidation.errors };
    }

    const targetRole = runtime.org?.getRole?.(args.roleId) ?? null;
    if (creatorId !== "root" && targetRole?.createdBy && targetRole.createdBy !== creatorId) {
      void runtime.log?.warn?.("spawn_agent_with_task 角色归属验证失败", {
        creatorId,
        roleId: args.roleId,
        createdBy: targetRole.createdBy
      });
      return {
        error: "role_ownership_denied",
        roleId: args.roleId,
        createdBy: targetRole.createdBy,
        creatorId
      };
    }

    // 获取 taskId：优先级 1. args.taskId > 2. 非 root 调用者自身所属任务 > 3. 消息中的 taskId
    // 子智能体必须与创建者同属一个任务，否则跨任务通信规则会拦截父子之间的消息。
    // root 不属于任何任务，只能取消息中的 taskId（用户每条消息可能开启新任务）。
    let taskId = args.taskId ?? null;
    if (!taskId && creatorId && creatorId !== "root") {
      taskId = runtime._getAgentTaskId(creatorId);
    }
    if (!taskId) {
      taskId = ctx.currentMessage?.taskId ?? null;
    }

    const taskDirName = args.taskDirName ?? ctx.currentMessage?.taskDirName ?? null;
    if (creatorId === "root") {
      const existingAgent = this._findAvailableAgentForRole(runtime, args.roleId, taskId);
      if (existingAgent) {

        // 注册任务入口智能体映射（如果存在 taskId）
        if (taskId) {
          runtime._rootTaskAgentByTaskId.set(taskId, {
            id: existingAgent.id,
            roleId: existingAgent.roleId,
            roleName: existingAgent.roleName
          });
          void runtime.log?.debug?.("注册任务入口智能体（复用）", {
            taskId,
            agentId: existingAgent.id,
            roleName: existingAgent.roleName
          });
          // 持久化映射数据
          void runtime._persistRuntimeMappings();
        }

        // 发送任务消息给已有智能体
        const messagePayload = {
          message_type: args.initialMessage.message_type ?? "task_assignment",
          ...args.initialMessage
        };

        const sendResult = runtime.bus.send({
          to: existingAgent.id,
          from: creatorId,
          taskId,
          payload: messagePayload
        });

        void runtime.log?.info?.("spawn_agent_with_task 复用已有智能体", {
          creatorId,
          existingAgentId: existingAgent.id,
          roleId: existingAgent.roleId,
          roleName: existingAgent.roleName,
          agentName: existingAgent.agentName,
          messageId: sendResult.messageId,
          taskId
        });

        return {
          id: existingAgent.id,
          roleId: existingAgent.roleId,
          roleName: existingAgent.roleName,
          messageId: sendResult.messageId,
          reused: true,
          agentName: existingAgent.agentName
        };
      }
    }

    // 直接使用底层的 spawnAgentAs 方法创建智能体
    try {
      const agent = await runtime.spawnAgentAs(creatorId, {
        roleId: args.roleId,
        taskBrief: args.taskBrief,
        taskId: taskId,  // 传递 taskId 以便持久化到智能体元数据
        taskDirName: taskDirName  // 传递描述性目录名
      });

      const newAgentId = agent.id;

      // 注册任务入口智能体映射（如果创建者是 root 且存在 taskId）
      // 这个映射主要用于运行时快速查找，持久化数据由 org.json 中的 taskId 字段负责
      if (creatorId === "root" && taskId) {
        runtime._rootTaskAgentByTaskId.set(taskId, {
          id: newAgentId,
          roleId: agent.roleId,
          roleName: agent.roleName
        });
        void runtime.log?.debug?.("注册任务入口智能体（新建）", {
          taskId,
          agentId: newAgentId,
          roleName: agent.roleName
        });
        // 持久化映射数据
        void runtime._persistRuntimeMappings();

        // 更新任务负责人为实际执行任务的智能体
        if (runtime.taskStateManager) {
          runtime.taskStateManager.setTaskOwner(
            taskId,
            newAgentId,
            agent.roleId,
            'auto'
          );
          void runtime.log?.info?.("更新任务负责人", {
            taskId,
            ownerId: newAgentId,
            ownerRoleId: agent.roleId,
            ownerRoleName: agent.roleName
          });
        }
      }

      // 发送任务消息
      const messagePayload = {
        message_type: args.initialMessage.message_type ?? "task_assignment",
        ...args.initialMessage
      };

      const sendResult = runtime.bus.send({
        to: newAgentId,
        from: creatorId,
        taskId,
        payload: messagePayload
      });

      void runtime.log?.info?.("spawn_agent_with_task 创建新智能体", {
        creatorId,
        newAgentId,
        roleId: agent.roleId,
        roleName: agent.roleName,
        agentName: agent.agentName,
        messageId: sendResult.messageId,
        taskId
      });

      return {
        id: newAgentId,
        roleId: agent.roleId,
        roleName: agent.roleName,
        agentName: agent.agentName,
        messageId: sendResult.messageId,
        reused: false
      };
    } catch (error) {
      void runtime.log?.error?.("spawn_agent_with_task 失败", {
        creatorId,
        roleId: args.roleId,
        error: error.message
      });
      return { error: "spawn_failed", message: error.message };
    }
  }

  async _executeSendMessage(ctx, args) {
    const runtime = this.runtime;
    const senderId = ctx.agent?.id ?? "unknown";
    const recipientId = String(args?.to ?? "");

    // 检查发送者是否已终止
    if (senderId !== "root" && senderId !== "user" && senderId !== "unknown") {
      const senderMeta = runtime.org?.getAgent?.(senderId);
      if (senderMeta && senderMeta.status === "terminated") {
        return { error: "sender_terminated", from: senderId };
      }
    }

    // 验证收件人
    const isRecipientSpecial = recipientId === "root" || recipientId === "user";
    if (!recipientId || (!isRecipientSpecial && !runtime._agents.has(recipientId))) {
      return { error: "unknown_recipient", from: senderId, to: recipientId };
    }

    // 跨任务通信验证
    const isRootOrUser = senderId === "root" || senderId === "user";
    if (!isRootOrUser && !isRecipientSpecial) {
      const senderTaskId = runtime._getAgentTaskId(senderId);
      const recipientTaskId = runtime._getAgentTaskId(recipientId);
      if (senderTaskId !== recipientTaskId) {
        // 检查是否有显式权限
        const permissionCheck = await runtime.crossTaskPermissionManager?.checkPermission(
          senderId, recipientId
        );

        if (!permissionCheck?.allowed) {
          return {
            error: "cross_task_communication_denied",
            from: senderId,
            to: recipientId,
            senderTaskId,
            recipientTaskId,
            hint: "使用 request_cross_task_permission 申请权限",
            permissionId: permissionCheck?.permissionId
          };
        }
      }
    }

    // 自动添加联系人
    if (runtime.contactManager.hasRegistry(recipientId)) {
      const recipientContact = runtime.contactManager.getContact(recipientId, senderId);
      if (!recipientContact) {
        runtime.contactManager.addContact(recipientId, {
          id: senderId,
          role: ctx.agent?.roleName ?? 'unknown',
          source: 'first_message'
        });
      }
    }

    // 消息验证
    const messageValidation = validateMessageFormat(args.payload);
    if (!messageValidation.valid) {
      void runtime.log?.warn?.("send_message 消息格式验证警告", {
        from: senderId,
        to: recipientId,
        errors: messageValidation.errors
      });
    }

    // 验证 quickReplies 参数
    const quickRepliesValidation = this._validateQuickReplies(args.quickReplies);
    if (!quickRepliesValidation.valid) {
      return { 
        error: quickRepliesValidation.error, 
        message: quickRepliesValidation.message 
      };
    }

    // 构建最终的 payload，如果有有效的 quickReplies 则添加到 payload 中
    let finalPayload = args.payload;
    if (quickRepliesValidation.quickReplies) {
      finalPayload = {
        ...args.payload,
        quickReplies: quickRepliesValidation.quickReplies
      };
    }

    const currentTaskId = ctx.currentMessage?.taskId ?? null;
    const result = ctx.tools.sendMessage({
      to: recipientId,
      from: senderId,
      taskId: currentTaskId,
      payload: finalPayload,
      delayMs: args.delayMs  // 传递延迟参数
    });

    void runtime.loggerRoot?.logAgentLifecycleEvent?.("agent_message_sent", {
      agentId: senderId,
      messageId: result.messageId,
      to: recipientId,
      taskId: currentTaskId,
      delayMs: args.delayMs ?? null
    });

    return result;
  }

  /**
   * 验证 quickReplies 参数
   * 
   * @param {any} quickReplies - 快速回复选项
   * @returns {{valid: boolean, quickReplies?: string[], error?: string, message?: string}}
   */
  _validateQuickReplies(quickReplies) {
    // 未提供或空数组，视为有效但忽略
    if (!quickReplies || !Array.isArray(quickReplies) || quickReplies.length === 0) {
      return { valid: true, quickReplies: null };
    }
    
    // 长度检查
    if (quickReplies.length > 10) {
      return { 
        valid: false, 
        error: "quickReplies_too_many", 
        message: "快速回复选项不能超过10个" 
      };
    }
    
    // 元素类型检查
    for (let i = 0; i < quickReplies.length; i++) {
      const item = quickReplies[i];
      if (typeof item !== "string") {
        return { 
          valid: false, 
          error: "quickReplies_invalid_type", 
          message: `快速回复选项[${i}]必须是字符串` 
        };
      }
      if (item.trim() === "") {
        return { 
          valid: false, 
          error: "quickReplies_empty_string", 
          message: `快速回复选项[${i}]不能为空` 
        };
      }
    }
    
    return { valid: true, quickReplies };
  }

  async _executePutArtifact(ctx, args) {
    const messageId = ctx.currentMessage?.id ?? null;
    
    const artifactName =
      typeof args.name === "string" && args.name.trim()
        ? args.name.trim()
        : args.meta?.name || args.filename || "artifact";
    
    const id = await ctx.tools.putArtifact({ 
      type: args.type, 
      content: args.content, 
      name: artifactName,
      meta: args.meta, 
      messageId 
    });
    const artifactReference = await this._getArtifactReferenceForTool(ctx, id);
    const artifactId = this._normalizeArtifactIdForTool(id);
    const artifactRef = artifactReference?.ref || `artifact:${artifactId}`;
    // 保留 artifactIds/artifactRef 兼容旧 UI；新增 artifactReference/artifactReferences 供跨智能体引用传递。
    return {
      artifactIds: [artifactId],
      artifactRef,
      artifactReference,
      artifactReferences: artifactReference ? [artifactReference] : []
    };
  }

  async _executeGetArtifact(ctx, args) {
    const runtime = this.runtime;
    const refInput = args.ref;
    const normalizedRef =
      refInput && typeof refInput === "object" ? refInput.ref || refInput.id : refInput;
    const expectedVersion =
      refInput && typeof refInput === "object" ? refInput.version : undefined;

    if (runtime.artifacts?.resolveArtifactReference) {
      try {
        const artifact = await runtime.artifacts.resolveArtifactReference(refInput, {
          principalId: ctx.agent?.id,
          expectedVersion
        });
        return await this._formatResolvedArtifactForTool(ctx, artifact, normalizedRef);
      } catch (error) {
        if (error?.code === "artifact_version_conflict") {
          return {
            error: "artifact_version_conflict",
            ref: normalizedRef,
            expectedVersion: error.expectedVersion,
            actualVersion: error.actualVersion
          };
        }
        if (String(error?.message || "").includes("访问被拒绝")) {
          return { error: "artifact_access_denied", ref: normalizedRef };
        }
        throw error;
      }
    }
    
    // 1. Read artifact
    const artifact = await ctx.tools.getArtifact(normalizedRef);
    return await this._formatResolvedArtifactForTool(ctx, artifact, normalizedRef);
  }

  async _getArtifactReferenceForTool(ctx, artifactId) {
    const artifacts = this.runtime?.artifacts;
    if (artifacts?.getArtifactReference) {
      return await artifacts.getArtifactReference(artifactId);
    }

    return {
      kind: "artifact_reference",
      id: this._normalizeArtifactIdForTool(artifactId),
      ref: `artifact:${this._normalizeArtifactIdForTool(artifactId)}`,
      type: "unknown",
      name: artifactId,
      ownerId: ctx.agent?.id || null,
      taskId: ctx.task?.id || null,
      version: "1.0.0",
      contentType: "application/octet-stream",
      size: 0,
      isBinary: false,
      createdAt: null,
      metadata: {}
    };
  }

  _normalizeArtifactIdForTool(ref) {
    return String(ref).startsWith("artifact:") ? String(ref).slice("artifact:".length) : String(ref);
  }

  async _formatResolvedArtifactForTool(ctx, artifact, ref) {
    const runtime = this.runtime;
    if (!artifact) {
      return { error: "artifact_not_found", ref };
    }
    
    // 2. Get current agent's LLM service ID
    const serviceId = runtime._llmHandler?._getServiceIdForAgent?.(ctx.agent?.id) || null;
    
    // 3. If text content, return directly
    if (!artifact.isBinary) {
      return {
        contentType: "text",
        routing: "text",
        content: artifact.content,
        metadata: {
          id: artifact.id,
          type: artifact.type,
          createdAt: artifact.createdAt
        }
      };
    }
    
    // 4. Use ArtifactContentRouter to route binary content
    if (!runtime.artifactContentRouter) {
      // Fallback: return artifact as-is if router not initialized
      void runtime.log?.warn?.("ArtifactContentRouter not initialized, returning artifact as-is");
      return {
        contentType: "binary",
        routing: "text",
        content: `[Binary content - Router not initialized] ${artifact.meta?.filename || artifact.id}`,
        metadata: {
          id: artifact.id,
          type: artifact.type,
          mimeType: artifact.mimeType || artifact.meta?.mimeType,
          createdAt: artifact.createdAt
        }
      };
    }
    
    try {
      const routeResult = await runtime.contentRouter.routeContent(artifact, serviceId);
      return routeResult;
    } catch (error) {
      void runtime.log?.error?.("Error routing artifact content", {
        artifactId: artifact.id,
        error: error?.message
      });
      
      // Fallback to text description
      return {
        contentType: "binary",
        routing: "text",
        content: `[Error reading artifact: ${artifact.meta?.filename || artifact.id}]`,
        metadata: {
          id: artifact.id,
          type: artifact.type,
          error: error?.message
        }
      };
    }
  }

  /**
   * 执行 show_artifacts 工具调用
   * 在聊天界面展示已存在的工件，不创建新工件
   * 
   * @param {object} ctx - 智能体上下文
   * @param {object} args - 工具参数
   * @param {string[]} args.artifactIds - 要展示的工件ID列表
   * @returns {Promise<{artifactIds: string[]} | {error: string, message: string}>}
   */
  async _executeShowArtifacts(ctx, args) {
    const runtime = this.runtime;
    
    // 验证参数
    if (!args.artifactIds || !Array.isArray(args.artifactIds)) {
      return { error: "invalid_parameter", message: "artifactIds 必须是数组" };
    }
    
    if (args.artifactIds.length === 0) {
      return { error: "empty_array", message: "artifactIds 数组不能为空" };
    }
    
    // 验证所有工件ID是否存在
    const validIds = [];
    const invalidIds = [];
    
    for (const id of args.artifactIds) {
      if (typeof id !== 'string' || id.trim() === '') {
        invalidIds.push(id);
        continue;
      }
      
      try {
        const artifact = await ctx.tools.getArtifact(id);
        if (artifact) {
          validIds.push(id);
        } else {
          invalidIds.push(id);
        }
      } catch (err) {
        void runtime.log?.warn?.("验证工件ID失败", { id, error: err.message });
        invalidIds.push(id);
      }
    }
    
    // 如果有无效ID，记录警告
    if (invalidIds.length > 0) {
      void runtime.log?.warn?.("show_artifacts 包含无效的工件ID", {
        invalidIds,
        validCount: validIds.length,
        invalidCount: invalidIds.length
      });
    }
    
    // 如果没有有效的工件ID，返回错误
    if (validIds.length === 0) {
      return { 
        error: "no_valid_artifacts", 
        message: "没有找到有效的工件",
        invalidIds 
      };
    }
    
    void runtime.log?.debug?.("工具调用完成", { 
      toolName: "show_artifacts", 
      validCount: validIds.length,
      invalidCount: invalidIds.length
    });
    
    // 返回有效的工件ID数组，聊天界面会自动展示这些工件
    return { artifactIds: validIds };
  }

  _executeConsolePrint(ctx, args) {
    process.stdout.write(String(args.text ?? ""));
    return { ok: true };
  }

  async _executeTerminateAgent(ctx, args) {
    const result = await this.runtime._executeTerminateAgent(ctx, args);
    void this.runtime.log?.debug?.("工具调用完成", { toolName: "terminate_agent", ok: !result.error });
    return result;
  }

  async _executeRunJavaScript(ctx, args) {
    const messageId = ctx.currentMessage?.id ?? null;
    const agentId = ctx.agent?.id ?? null;
    const result = await this.runtime._runJavaScriptTool(args, messageId, agentId);
    void this.runtime.log?.debug?.("工具调用完成", { toolName: "run_javascript", ok: true });
    return result;
  }

  _executeCompressContext(ctx, args) {
    const result = this.runtime._executeCompressContext(ctx, args);
    void this.runtime.log?.debug?.("工具调用完成", { toolName: "compress_context", ok: !result.error });
    return result;
  }

  _executeGetContextStatus(ctx, args) {
    const runtime = this.runtime;
    const agentId = ctx.agent?.id ?? null;
    if (!agentId) return { error: "missing_agent_id" };
    
    const status = runtime._conversationManager.getContextStatus(agentId);
    return {
      usedTokens: status.usedTokens,
      maxTokens: status.maxTokens,
      usagePercent: status.usagePercent,
      usagePercentStr: (status.usagePercent * 100).toFixed(1) + '%',
      status: status.status,
      thresholds: {
        warning: runtime._conversationManager.contextLimit.warningThreshold,
        critical: runtime._conversationManager.contextLimit.criticalThreshold,
        hardLimit: runtime._conversationManager.contextLimit.hardLimitThreshold
      }
    };
  }

  async _executeHttpRequest(ctx, args) {
    const runtime = this.runtime;
    const agentId = ctx.agent?.id ?? null;
    if (!agentId) return { error: "missing_agent_id" };
    
    const { response, error, requestLog } = await runtime.httpClient.request(agentId, {
      url: args.url,
      method: args.method,
      headers: args.headers,
      body: args.body,
      timeoutMs: args.timeoutMs
    });
    
    if (error) {
      return { error, requestId: requestLog.requestId, latencyMs: requestLog.latencyMs ?? null };
    }
    
    return {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
      body: response.body,
      latencyMs: response.latencyMs,
      requestId: requestLog.requestId
    };
  }

  async _executeReadFile(ctx, args) {
    const runtime = this.runtime;
    // 优先使用 taskId 作为 workspaceId（任务工作空间）
    const taskId = runtime._getAgentTaskId(ctx.agent?.id);

    let workspaceId = taskId;

    // 如果有 taskId 但工作空间不存在，自动创建
    if (taskId && !runtime.workspaceManager.hasWorkspace(taskId)) {
      // 获取任务关联的 dataDir 配置
      const taskState = runtime.taskStateManager?.getTask(taskId);
      const dataDirId = taskState?.dataDirId ?? "default";
      const dataDirConfig = runtime._getDataDirConfig(dataDirId);

      if (!dataDirConfig) {
        return { error: "workspace_creation_failed", message: `dataDir "${dataDirId}" 配置不存在` };
      }

      const workspacePath = path.resolve(dataDirConfig.absolutePath, "workspaces", taskId);

      void runtime.log?.warn?.("任务工作空间不存在，自动创建", {
        agentId: ctx.agent?.id,
        taskId,
        dataDirId,
        workspacePath
      });

      const result = await runtime.workspaceManager.assignWorkspace(taskId, workspacePath);
      if (!result.ok) {
        return { error: "workspace_creation_failed", message: `无法创建工作空间: ${result.error}` };
      }
    }

    // 如果没有 taskId，尝试查找或创建工作空间
    if (!workspaceId) {
      workspaceId = await runtime._agentManager.findOrCreateWorkspaceForAgent(ctx.agent?.id);
    }

    if (!workspaceId) {
      return { error: "workspace_not_assigned", message: "当前智能体未分配工作空间" };
    }
    return await runtime.workspaceManager.readFile(workspaceId, args.path);
  }

  async _executeWriteFile(ctx, args) {
    const runtime = this.runtime;
    // 优先使用 taskId 作为 workspaceId（任务工作空间）
    const taskId = runtime._getAgentTaskId(ctx.agent?.id);

    let workspaceId = taskId;

    // 如果有 taskId 但工作空间不存在，自动创建
    if (taskId && !runtime.workspaceManager.hasWorkspace(taskId)) {
      // 获取任务关联的 dataDir 配置
      const taskState = runtime.taskStateManager?.getTask(taskId);
      const dataDirId = taskState?.dataDirId ?? "default";
      const dataDirConfig = runtime._getDataDirConfig(dataDirId);

      if (!dataDirConfig) {
        return { error: "workspace_creation_failed", message: `dataDir "${dataDirId}" 配置不存在` };
      }

      const workspacePath = path.resolve(dataDirConfig.absolutePath, "workspaces", taskId);

      void runtime.log?.warn?.("任务工作空间不存在，自动创建", {
        agentId: ctx.agent?.id,
        taskId,
        dataDirId,
        workspacePath
      });

      const result = await runtime.workspaceManager.assignWorkspace(taskId, workspacePath);
      if (!result.ok) {
        return { error: "workspace_creation_failed", message: `无法创建工作空间: ${result.error}` };
      }
    }

    // 如果没有 taskId，尝试查找或创建工作空间
    if (!workspaceId) {
      workspaceId = await runtime._agentManager.findOrCreateWorkspaceForAgent(ctx.agent?.id);
    }

    if (!workspaceId) {
      return { error: "workspace_not_assigned", message: "当前智能体未分配工作空间" };
    }
    return await runtime.workspaceManager.writeFile(workspaceId, args.path, args.content);
  }

  async _executeListFiles(ctx, args) {
    const runtime = this.runtime;
    // 优先使用 taskId 作为 workspaceId（任务工作空间）
    const taskId = runtime._getAgentTaskId(ctx.agent?.id);

    let workspaceId = taskId;

    // 如果有 taskId 但工作空间不存在，自动创建
    if (taskId && !runtime.workspaceManager.hasWorkspace(taskId)) {
      // 获取任务关联的 dataDir 配置
      const taskState = runtime.taskStateManager?.getTask(taskId);
      const dataDirId = taskState?.dataDirId ?? "default";
      const dataDirConfig = runtime._getDataDirConfig(dataDirId);

      if (!dataDirConfig) {
        return { error: "workspace_creation_failed", message: `dataDir "${dataDirId}" 配置不存在` };
      }

      const workspacePath = path.resolve(dataDirConfig.absolutePath, "workspaces", taskId);

      void runtime.log?.warn?.("任务工作空间不存在，自动创建", {
        agentId: ctx.agent?.id,
        taskId,
        dataDirId,
        workspacePath
      });

      const result = await runtime.workspaceManager.assignWorkspace(taskId, workspacePath);
      if (!result.ok) {
        return { error: "workspace_creation_failed", message: `无法创建工作空间: ${result.error}` };
      }
    }

    // 如果没有 taskId，尝试查找或创建工作空间
    if (!workspaceId) {
      workspaceId = await runtime._agentManager.findOrCreateWorkspaceForAgent(ctx.agent?.id);
    }

    if (!workspaceId) {
      return { error: "workspace_not_assigned", message: "当前智能体未分配工作空间" };
    }
    return await runtime.workspaceManager.listFiles(workspaceId, args.path ?? ".");
  }

  async _executeGetWorkspaceInfo(ctx, args) {
    const runtime = this.runtime;
    // 优先使用 taskId 作为 workspaceId（任务工作空间）
    const taskId = runtime._getAgentTaskId(ctx.agent?.id);

    let workspaceId = taskId;

    // 如果有 taskId 但工作空间不存在，自动创建
    if (taskId && !runtime.workspaceManager.hasWorkspace(taskId)) {
      // 获取任务关联的 dataDir 配置
      const taskState = runtime.taskStateManager?.getTask(taskId);
      const dataDirId = taskState?.dataDirId ?? "default";
      const dataDirConfig = runtime._getDataDirConfig(dataDirId);

      if (!dataDirConfig) {
        return { error: "workspace_creation_failed", message: `dataDir "${dataDirId}" 配置不存在` };
      }

      const workspacePath = path.resolve(dataDirConfig.absolutePath, "workspaces", taskId);

      void runtime.log?.warn?.("任务工作空间不存在，自动创建", {
        agentId: ctx.agent?.id,
        taskId,
        dataDirId,
        workspacePath
      });

      const result = await runtime.workspaceManager.assignWorkspace(taskId, workspacePath);
      if (!result.ok) {
        return { error: "workspace_creation_failed", message: `无法创建工作空间: ${result.error}` };
      }
    }

    // 如果没有 taskId，尝试查找或创建工作空间
    if (!workspaceId) {
      workspaceId = await runtime._agentManager.findOrCreateWorkspaceForAgent(ctx.agent?.id);
    }

    if (!workspaceId) {
      return { error: "workspace_not_assigned", message: "当前智能体未分配工作空间" };
    }
    return await runtime.workspaceManager.getWorkspaceInfo(workspaceId);
  }

  async _executeRunCommand(ctx, args) {
    const runtime = this.runtime;
    // 优先使用 taskId 作为 workspaceId（任务工作空间）
    const taskId = runtime._getAgentTaskId(ctx.agent?.id);

    let workspaceId = taskId;

    // 如果有 taskId 但工作空间不存在，自动创建
    if (taskId && !runtime.workspaceManager.hasWorkspace(taskId)) {
      // 获取任务关联的 dataDir 配置
      const taskState = runtime.taskStateManager?.getTask(taskId);
      const dataDirId = taskState?.dataDirId ?? "default";
      const dataDirConfig = runtime._getDataDirConfig(dataDirId);

      if (!dataDirConfig) {
        return { error: "workspace_creation_failed", message: `dataDir "${dataDirId}" 配置不存在` };
      }

      const workspacePath = path.resolve(dataDirConfig.absolutePath, "workspaces", taskId);

      void runtime.log?.warn?.("任务工作空间不存在，自动创建", {
        agentId: ctx.agent?.id,
        taskId,
        dataDirId,
        workspacePath
      });

      const result = await runtime.workspaceManager.assignWorkspace(taskId, workspacePath);
      if (!result.ok) {
        return { error: "workspace_creation_failed", message: `无法创建工作空间: ${result.error}` };
      }
    }

    // 如果没有 taskId，尝试查找或创建工作空间
    if (!workspaceId) {
      workspaceId = await runtime._agentManager.findOrCreateWorkspaceForAgent(ctx.agent?.id);
    }

    if (!workspaceId) {
      return { error: "workspace_not_assigned", message: "当前智能体未分配工作空间" };
    }
    const workspacePath = runtime.workspaceManager.getWorkspacePath(workspaceId);
    if (!workspacePath) {
      return { error: "workspace_not_bound", message: "工作空间路径未找到" };
    }

    // 确保目录存在（避免因懒创建导致 list_files=0 / 命令 cwd 不存在）
    try {
      await runtime.workspaceManager.ensureWorkspaceExists(workspaceId);
    } catch {
      // ignore: ensureWorkspaceExists 自己会返回错误码，这里不阻断
    }

    // 宿主环境兼容：某些运行环境会把 commandExecutor 注入为不完整对象，导致 execute 未定义
    if (!runtime.commandExecutor || typeof runtime.commandExecutor.execute !== "function") {
      void runtime.log?.warn?.("commandExecutor.execute 未定义，尝试自愈初始化", {
        hasCommandExecutor: !!runtime.commandExecutor,
        type: typeof runtime.commandExecutor,
      });
      try {
        const logger =
          runtime.loggerRoot?.forModule && typeof runtime.loggerRoot.forModule === "function"
            ? runtime.loggerRoot.forModule("command")
            : runtime.log;
        runtime.commandExecutor = new CommandExecutor({ logger });
      } catch (e) {
        void runtime.log?.error?.("commandExecutor 自愈初始化失败", {
          error: e?.message ?? String(e ?? "unknown_error"),
          stack: e?.stack,
        });
      }
    }

    if (!runtime.commandExecutor || typeof runtime.commandExecutor.execute !== "function") {
      return {
        error: "command_executor_unavailable",
        message: "命令执行器不可用：AI 宿主环境未提供可用的 commandExecutor.execute",
      };
    }

    return await runtime.commandExecutor.execute(workspacePath, args.command, {
      cwd: args.cwd,
      timeoutMs: args.timeoutMs,
    });
  }

  /**
   * inspect_agent - 查看智能体详细信息
   *
   * 返回智能体的完整信息,包括:
   * - 基本信息: ID, 名称, 角色
   * - 父子关系: 父智能体ID, 子智能体列表
   * - 任务关联: 关联的 taskId
   * - 状态信息: 运算状态, 队列深度
   * - 工作空间: 绑定的工作空间路径
   *
   * @param {object} ctx - 上下文
   * @param {object} args - 参数
   * @param {string} args.agentId - 要查看的智能体ID (可选,默认查看自己)
   * @returns {object} 智能体详细信息
   */
  _executeInspectAgent(ctx, args) {
    const runtime = this.runtime;
    const callerId = ctx.agent?.id ?? null;

    if (!callerId) {
      return { error: "missing_caller_agent" };
    }

    // 确定要查看的智能体ID
    const targetAgentId = args.agentId ?? callerId;

    // 获取智能体实例
    const agent = runtime._agents.get(targetAgentId);
    if (!agent) {
      return { error: "agent_not_found", agentId: targetAgentId };
    }

    // 获取智能体元数据
    const meta = runtime._agentMetaById.get(targetAgentId);
    if (!meta) {
      return { error: "agent_meta_not_found", agentId: targetAgentId };
    }

    // 获取关联的 taskId
    const taskId = runtime._getAgentTaskId(targetAgentId);

    // 获取工作空间信息
    let workspaceInfo = null;
    if (taskId) {
      const workspacePath = runtime.workspaceManager.getWorkspacePath(taskId);
      if (workspacePath) {
        workspaceInfo = {
          taskId,
          workspacePath
        };
      }
    }

    // 收集子智能体列表
    const childAgents = [];
    for (const [id, childMeta] of runtime._agentMetaById) {
      if (childMeta.parentAgentId === targetAgentId) {
        childAgents.push({
          id,
          roleId: childMeta.roleId,
          agentName: childMeta.agentName
        });
      }
    }

    // 获取运算状态
    const computeStatus = runtime._state.getAgentComputeStatus(targetAgentId);

    // 获取队列深度
    let queueDepth = null;
    if (runtime.bus?.getQueueDepth) {
      queueDepth = runtime.bus.getQueueDepth(targetAgentId);
    }

    return {
      agentId: targetAgentId,
      roleId: meta.roleId,
      roleName: agent.roleName,
      agentName: meta.agentName,
      parentAgentId: meta.parentAgentId,
      taskId: taskId,
      workspaceInfo: workspaceInfo,
      computeStatus: computeStatus,
      queueDepth: queueDepth,
      childAgents: childAgents,
      // 如果是系统智能体,标记一下
      isSystemAgent: targetAgentId === "root" || targetAgentId === "user"
    };
  }

  /**
   * modify_agent - 修改智能体元数据
   *
   * 允许系统(root)修改智能体的关键信息:
   * - 重新分配父智能体 (修复错误的父子关系)
   * - 关联到不同的任务 (修复 taskId 绑定问题)
   * - 修改智能体名称
   *
   * 安全限制:
   * - 只有 root 可以调用此工具
   * - 不能修改 root 和 user 智能体
   * - 不能创建循环父子关系
   *
   * @param {object} ctx - 上下文
   * @param {object} args - 参数
   * @param {string} args.agentId - 要修改的智能体ID
   * @param {string} [args.newParentAgentId] - 新的父智能体ID
   * @param {string} [args.newTaskId] - 新的 taskId (会注册到 _rootTaskAgentByTaskId)
   * @param {string} [args.newAgentName] - 新的智能体名称
   * @returns {object} 修改结果
   */
  async _executeModifyAgent(ctx, args) {
    const runtime = this.runtime;
    const callerId = ctx.agent?.id ?? null;

    // 安全检查: 只有 root 可以调用
    if (callerId !== "root") {
      return { error: "permission_denied", message: "只有 root 智能体可以修改智能体元数据" };
    }

    if (!args.agentId) {
      return { error: "missing_agent_id", message: "必须指定要修改的智能体ID" };
    }

    const targetAgentId = args.agentId;

    // 不能修改系统智能体
    if (targetAgentId === "root" || targetAgentId === "user") {
      return { error: "cannot_modify_system_agent", message: "不能修改 root 或 user 智能体" };
    }

    // 验证目标智能体存在
    const agent = runtime._agents.get(targetAgentId);
    if (!agent) {
      return { error: "agent_not_found", agentId: targetAgentId };
    }

    const meta = runtime._agentMetaById.get(targetAgentId);
    if (!meta) {
      return { error: "agent_meta_not_found", agentId: targetAgentId };
    }

    const changes = [];
    const warnings = [];

    // 1. 修改父智能体
    if (args.newParentAgentId !== undefined && args.newParentAgentId !== null) {
      const newParentId = String(args.newParentAgentId);

      // 验证新父智能体存在
      if (newParentId !== "root" && !runtime._agents.has(newParentId)) {
        return { error: "parent_agent_not_found", parentId: newParentId };
      }

      // 检查是否会造成循环引用
      if (newParentId === targetAgentId) {
        return { error: "circular_parent_reference", message: "智能体不能成为自己的父智能体" };
      }

      // 检查新父智能体是否是目标智能体的后代
      let currentId = newParentId;
      const visited = new Set();
      while (currentId && currentId !== "root" && !visited.has(currentId)) {
        visited.add(currentId);
        const currentMeta = runtime._agentMetaById.get(currentId);
        if (!currentMeta) break;
        if (currentMeta.parentAgentId === targetAgentId) {
          return { error: "circular_parent_reference", message: "新父智能体是目标智能体的后代,会造成循环" };
        }
        currentId = currentMeta.parentAgentId;
      }

      const oldParentId = meta.parentAgentId;
      meta.parentAgentId = newParentId;
      changes.push(`parentAgentId: ${oldParentId} → ${newParentId}`);

      void runtime.log?.info?.("修改智能体父节点", {
        agentId: targetAgentId,
        oldParentId,
        newParentId
      });
    }

    // 2. 关联到新的任务
    if (args.newTaskId !== undefined && args.newTaskId !== null) {
      const newTaskId = String(args.newTaskId);

      // 注册到任务入口智能体映射
      runtime._rootTaskAgentByTaskId.set(newTaskId, {
        id: targetAgentId,
        roleId: meta.roleId,
        roleName: agent.roleName
      });

      changes.push(`taskId: ${args.newTaskId} (已注册为任务入口智能体)`);

      void runtime.log?.info?.("注册任务入口智能体", {
        taskId: newTaskId,
        agentId: targetAgentId,
        roleName: agent.roleName
      });
    }

    // 3. 修改智能体名称
    if (args.newAgentName !== undefined && args.newAgentName !== null) {
      const oldName = meta.agentName;
      meta.agentName = String(args.newAgentName);
      changes.push(`agentName: ${oldName} → ${meta.agentName}`);

      void runtime.log?.info?.("修改智能体名称", {
        agentId: targetAgentId,
        oldName,
        newName: meta.agentName
      });
    }

    // 更新元数据
    runtime._agentMetaById.set(targetAgentId, meta);

    // 返回修改后的完整信息
    const result = runtime.executeToolCall(ctx, "inspect_agent", { agentId: targetAgentId });
    if (result.error) {
      return {
        error: "inspect_failed",
        message: "修改成功但无法获取更新后的信息",
        changes,
        warnings
      };
    }

    return {
      ...result,
      changes,
      warnings,
      message: changes.length > 0 ? `修改成功: ${changes.join(", ")}` : "未进行任何修改"
    };
  }


  /**
   * 执行查询智能体状态
   * @param {object} ctx - 智能体上下文
   * @param {object} args - 工具参数
   * @param {string} args.agentId - 要查询的智能体ID
   * @returns {object} 查询结果
   */
  async _executeQueryAgentStatus(ctx, args) {
    const runtime = this.runtime;
    
    // 验证必填参数
    if (!args.agentId || typeof args.agentId !== 'string' || args.agentId.trim() === '') {
      return { error: "missing_agent_id", message: "需要提供 agentId" };
    }
    
    const targetAgentId = args.agentId;
    
    // 获取智能体实例
    const agent = runtime._agents.get(targetAgentId);
    if (!agent) {
      return { error: "agent_not_found", message: `智能体不存在: ${targetAgentId}` };
    }
    
    // 获取智能体元数据
    const meta = runtime._agentMetaById.get(targetAgentId);
    if (!meta) {
      return { error: "agent_meta_not_found", message: `智能体元数据不存在: ${targetAgentId}` };
    }
    
    // 获取角色信息
    const role = runtime.org.getRole(meta.roleId);
    if (!role) {
      return { error: "role_not_found", message: `角色不存在: ${meta.roleId}` };
    }
    
    // 获取运算状态
    const computeStatus = runtime._state.getAgentComputeStatus(targetAgentId) || 'idle';
    
    // 获取队列深度
    let queueDepth = null;
    if (runtime.bus?.getQueueDepth) {
      queueDepth = runtime.bus.getQueueDepth(targetAgentId);
    }
    
    // 获取最后活动时间
    const lastActivityTime = runtime.getAgentLastActivityTime(targetAgentId);
    const lastActiveAt = lastActivityTime ? new Date(lastActivityTime).toISOString() : null;
    
    // 获取关联的 taskId
    const taskId = runtime._getAgentTaskId(targetAgentId);
    
    // 返回完整的智能体状态信息
    const result = {
      agentId: targetAgentId,
      status: computeStatus,
      roleId: meta.roleId,
      roleName: role.name,
      agentName: meta.agentName || agent.roleName,
      parentAgentId: meta.parentAgentId,
      createdAt: new Date(meta.createdAt || Date.now()).toISOString(),
      lastActiveAt: lastActiveAt || new Date(meta.createdAt || Date.now()).toISOString(),
      queueDepth: queueDepth,
      // 如果有关联的任务，返回 taskId
      ...(taskId && { currentTaskId: taskId })
    };
    
    void runtime.log?.debug?.("查询智能体状态完成", {
      agentId: targetAgentId,
      status: computeStatus,
      taskId
    });
    
    return result;
  }

  /**
   * 执行查询历史会话记录工具
   * @param {object} ctx - 执行上下文
   * @param {object} args - 工具参数
   * @returns {object} 执行结果
   */
  _executeGetConversationHistory(ctx, args) {
    const runtime = this.runtime;

    // 确定要查询的智能体ID
    let targetAgentId = args.agentId ?? ctx.agent?.id ?? null;
    if (!targetAgentId) {
      return { error: "missing_agent_id", message: "未提供 agentId 且当前不在智能体上下文中" };
    }

    // 权限检查：只能查询自己的历史，或者通过特殊权限查询其他智能体
    // TODO: 可以在这里添加权限检查逻辑
    const currentAgentId = ctx.agent?.id;
    if (args.agentId && args.agentId !== currentAgentId) {
      void runtime.log?.debug?.("查询其他智能体历史记录", {
        currentAgentId,
        targetAgentId
      });
    }

    // 准备查询选项
    const options = {
      limit: Math.min(args.limit ?? 50, 200), // 最大200条
      offset: args.offset ?? 0,
      includeSystemMessages: args.includeSystemMessages ?? false,
      roles: args.roles ?? null,
      startDate: args.startDate ?? null,
      endDate: args.endDate ?? null
    };

    // 调用 ConversationManager 查询历史记录
    const result = runtime._conversationManager.getConversationHistory(targetAgentId, options);

    if (!result.ok) {
      return {
        error: result.error,
        message: `查询失败: ${result.error}`
      };
    }

    return {
      agentId: targetAgentId,
      messages: result.messages,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      hasMore: (result.offset + result.messages.length) < result.total
    };
  }

  /**
   * 执行查询会话统计信息工具
   * @param {object} ctx - 执行上下文
   * @param {object} args - 工具参数
   * @returns {object} 执行结果
   */
  _executeGetConversationStats(ctx, args) {
    const runtime = this.runtime;

    // 确定要查询的智能体ID
    let targetAgentId = args.agentId ?? ctx.agent?.id ?? null;
    if (!targetAgentId) {
      return { error: "missing_agent_id", message: "未提供 agentId 且当前不在智能体上下文中" };
    }

    // 权限检查：只能查询自己的统计，或者通过特殊权限查询其他智能体
    // TODO: 可以在这里添加权限检查逻辑
    const currentAgentId = ctx.agent?.id;
    if (args.agentId && args.agentId !== currentAgentId) {
      void runtime.log?.debug?.("查询其他智能体统计信息", {
        currentAgentId,
        targetAgentId
      });
    }

    // 调用 ConversationManager 查询统计信息
    const result = runtime._conversationManager.getConversationStats(targetAgentId);

    if (!result.ok) {
      return {
        error: result.error,
        message: `查询失败: ${result.error}`
      };
    }

    return {
      agentId: targetAgentId,
      ...result.stats
    };
  }

  /**
   * 执行从磁盘读取智能体历史会话工具
   * @param {object} ctx - 执行上下文
   * @param {object} args - 工具参数
   * @returns {Promise<object>} 执行结果
   */
  async _executeReadAgentHistory(ctx, args) {
    const runtime = this.runtime;

    // 验证必需参数
    if (!args.agentId) {
      return {
        error: "missing_agent_id",
        message: "缺少必需参数 agentId"
      };
    }

    const targetAgentId = args.agentId;

    // 准备查询选项
    const options = {
      limit: args.limit ?? 50,
      offset: args.offset ?? 0,
      includeSystemMessages: args.includeSystemMessages ?? false,
      roles: args.roles ?? null,
      startDate: args.startDate ?? null,
      endDate: args.endDate ?? null
    };

    // 调用 ConversationManager 从磁盘读取
    const result = await runtime._conversationManager.readHistoryFromDisk(targetAgentId, options);

    if (!result.ok) {
      return {
        error: result.error,
        message: `读取失败: ${result.error}`,
        ...(result.details && { details: result.details })
      };
    }

    return {
      agentId: targetAgentId,
      messages: result.messages,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      hasMore: result.hasMore,
      source: result.source // "json" 或 "jsonl"
    };
  }

  /**
   * 执行列出可用会话工具
   * @param {object} ctx - 执行上下文
   * @param {object} args - 工具参数
   * @returns {Promise<object>} 执行结果
   */
  async _executeListAvailableConversations(ctx, args) {
    const runtime = this.runtime;

    // 调用 ConversationManager 列出可用会话
    const result = await runtime._conversationManager.listAvailableConversations();

    if (!result.ok) {
      return {
        error: result.error,
        message: `查询失败: ${result.error}`
      };
    }

    return {
      count: result.agentIds.length,
      agentIds: result.agentIds
    };
  }

  /**
   * request_cross_task_permission - 申请跨任务通信权限
   *
   * 智能体使用此工具申请与其他任务中的智能体通信的权限
   *
   * @param {object} ctx - 上下文
   * @param {object} args - 参数
   * @param {string} args.targetAgentId - 目标智能体 ID
   * @param {string} args.reason - 申请原因
   * @param {string[]} [args.expectedMessageTypes] - 期望的消息类型（可选）
   * @param {number} [args.expiresIn] - 请求过期时间（秒，默认 86400）
   * @returns {object} 申请结果
   */
  async _executeRequestCrossTaskPermission(ctx, args) {
    const runtime = this.runtime;
    const requesterAgentId = ctx.agent?.id;

    if (!requesterAgentId) {
      return {
        success: false,
        error: "missing_caller_agent",
        message: "无法识别调用者"
      };
    }

    // 参数验证
    if (!args.targetAgentId || typeof args.targetAgentId !== "string") {
      return {
        success: false,
        error: "invalid_target_agent_id",
        message: "目标智能体 ID 无效"
      };
    }

    if (!args.reason || typeof args.reason !== "string") {
      return {
        success: false,
        error: "invalid_reason",
        message: "申请原因无效"
      };
    }

    try {
      const result = await runtime.crossTaskPermissionManager.createPermissionRequest({
        requesterAgentId,
        targetAgentId: args.targetAgentId,
        reason: args.reason,
        expectedMessageTypes: args.expectedMessageTypes,
        expiresIn: args.expiresIn
      });

      return {
        success: true,
        requestId: result.requestId,
        status: result.status,
        message: result.status === 'pending'
          ? '权限请求已提交，等待审批'
          : '权限已自动授予'
      };
    } catch (error) {
      return {
        success: false,
        error: error.message,
        message: `申请失败: ${error.message}`
      };
    }
  }

  /**
   * approve_cross_task_permission - 审批跨任务通信权限请求
   *
   * 智能体使用此工具审批其他智能体提交的跨任务通信权限请求
   *
   * @param {object} ctx - 上下文
   * @param {object} args - 参数
   * @param {string} args.requestId - 权限请求 ID
   * @param {boolean} args.approve - 是否批准
   * @param {string} [args.scope] - 权限范围（unilateral 或 bidirectional）
   * @param {string[]} [args.allowedMessageTypes] - 允许的消息类型
   * @param {number} [args.expiresIn] - 权限过期时间（秒，0 表示永不过期）
   * @param {string} [args.denialReason] - 拒绝原因（如果拒绝）
   * @returns {object} 审批结果
   */
  async _executeApproveCrossTaskPermission(ctx, args) {
    const runtime = this.runtime;
    const approverId = ctx.agent?.id;

    if (!approverId) {
      return {
        success: false,
        error: "missing_caller_agent",
        message: "无法识别调用者"
      };
    }

    // 参数验证
    if (!args.requestId || typeof args.requestId !== "string") {
      return {
        success: false,
        error: "invalid_request_id",
        message: "请求 ID 无效"
      };
    }

    if (typeof args.approve !== "boolean") {
      return {
        success: false,
        error: "invalid_approve_flag",
        message: "批准标志无效"
      };
    }

    const result = await runtime.crossTaskPermissionManager.approveRequest({
      requestId: args.requestId,
      approveBy: approverId,
      approve: args.approve,
      scope: args.scope,
      allowedMessageTypes: args.allowedMessageTypes,
      expiresIn: args.expiresIn,
      denialReason: args.denialReason
    });

    return result;
  }

  /**
   * revoke_cross_task_permission - 撤销跨任务通信权限
   *
   * 智能体使用此工具撤销之前授予的跨任务通信权限
   *
   * @param {object} ctx - 上下文
   * @param {object} args - 参数
   * @param {string} args.permissionId - 权限 ID
   * @param {string} [args.reason] - 撤销原因
   * @returns {object} 撤销结果
   */
  async _executeRevokeCrossTaskPermission(ctx, args) {
    const runtime = this.runtime;
    const revokerId = ctx.agent?.id;

    if (!revokerId) {
      return {
        success: false,
        error: "missing_caller_agent",
        message: "无法识别调用者"
      };
    }

    // 参数验证
    if (!args.permissionId || typeof args.permissionId !== "string") {
      return {
        success: false,
        error: "invalid_permission_id",
        message: "权限 ID 无效"
      };
    }

    const success = await runtime.crossTaskPermissionManager.revokePermission(
      args.permissionId,
      revokerId,
      args.reason
    );

    return {
      success,
      message: success ? '权限已撤销' : '撤销失败'
    };
  }

  /**
   * list_cross_task_permissions - 列出跨任务通信权限
   *
   * 智能体使用此工具查看相关的跨任务权限和请求
   *
   * @param {object} ctx - 上下文
   * @param {object} args - 参数
   * @param {object} [args.filter] - 过滤条件
   * @param {string} [args.filter.status] - 按状态过滤
   * @param {string} [args.filter.role] - 按角色过滤（granted 或 requested）
   * @returns {object} 权限列表
   */
  async _executeListCrossTaskPermissions(ctx, args) {
    const runtime = this.runtime;
    const agentId = ctx.agent?.id;

    if (!agentId) {
      return {
        success: false,
        error: "missing_caller_agent",
        message: "无法识别调用者"
      };
    }

    const result = await runtime.crossTaskPermissionManager.list(agentId, args.filter);

    return {
      permissions: result.permissions,
      requests: result.requests
    };
  }
}
