/**
 * 配置管理工具模块
 *
 * 提供配置热更新、版本管理、回滚等功能
 * 使用 Git 进行版本控制
 */

import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { createNoopModuleLogger } from "../../src/platform/utils/logger/logger.js";

const log = createNoopModuleLogger();

// Git 操作包装
async function gitOperation(cwd, command) {
  try {
    const result = execSync(command, { cwd, encoding: 'utf-8', stdio: 'pipe' });
    return { success: true, output: result.trim() };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

/**
 * 检查目录是否是 Git 仓库
 */
async function isGitRepo(dir) {
  const result = await gitOperation(dir, 'git rev-parse --git-dir 2>/dev/null');
  return result.success;
}

/**
 * 初始化 Git 仓库（如果不存在）
 */
async function initGitRepo(dir) {
  if (!await isGitRepo(dir)) {
    const result = await gitOperation(dir, 'git init');
    if (!result.success) {
      throw new Error(`初始化 Git 仓库失败: ${result.error}`);
    }

    // 创建 .gitignore
    const gitignorePath = path.join(dir, '.gitignore');
    await writeFile(gitignorePath,
`# 忽略运行时数据
data/runtime/
node_modules/
*.log

# 保留配置文件
!config/
!config/*.json
!config/*.txt
!config/prompts/

# 忽略但保留 local 配置
!*.local.json
`);

    log?.info?.('Git 仓库初始化完成', { dir });
  }
}

/**
 * 提交配置更改
 */
async function commitConfig(configDir, message, author = 'root <root@system>') {
  await gitOperation(configDir, 'git add config/');
  await gitOperation(configDir, `git commit -m "${message}" --author="${author}"`);
  log?.info?.('配置已提交到 Git', { message });
}

/**
 * 获取 Git 提交历史
 */
async function getGitHistory(configDir, limit = 20) {
  const result = await gitOperation(configDir,
    `git log --pretty=format:"%H|%an|%ae|%ai|%s" -n ${limit} config/`
  );

  if (!result.success) {
    return [];
  }

  return result.output.split('\n')
    .filter(line => line.trim())
    .map(line => {
      const [hash, author, email, date, message] = line.split('|');
      return { hash, author, email, date, message };
    });
}

/**
 * 回滚配置到指定提交
 */
async function rollbackConfig(configDir, commitHash) {
  const result = await gitOperation(configDir, `git checkout ${commitHash} -- config/`);
  if (!result.success) {
    throw new Error(`回滚配置失败: ${result.error}`);
  }
  log?.info?.('配置已回滚', { commitHash });
}

/**
 * 获取配置文件的 Git 差异
 */
async function getConfigDiff(configDir, filePath, commitHash = null) {
  let command = commitHash
    ? `git diff ${commitHash} -- ${filePath}`
    : `git diff -- ${filePath}`;

  const result = await gitOperation(configDir, command);

  if (!result.success) {
    return null;
  }

  return result.output;
}

// ==================== 工具定义 ====================

export function getToolDefinitions() {
  return [
    // 配置查看工具
    {
      type: 'function',
      function: {
        name: 'list_configs',
        description: '列出所有配置文件及其状态。查看系统中所有可管理的配置文件,包括 LLM 服务配置、应用配置等。',
        parameters: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: ['all', 'llm', 'app', 'prompts', 'modules'],
              description: '配置类别,默认为 all'
            }
          }
        }
      }
    },

    // 配置读取工具
    {
      type: 'function',
      function: {
        name: 'get_config',
        description: '读取指定配置文件的内容。支持 JSON、文本等格式的配置文件。',
        parameters: {
          type: 'object',
          properties: {
            configFile: {
              type: 'string',
              description: '配置文件路径,相对于 config 目录。例如: "llmservices.local.json", "app.local.json", "prompts/root.txt"'
            },
            format: {
              type: 'string',
              enum: ['raw', 'json', 'pretty'],
              description: '返回格式: raw-原始文本, json-解析为JSON对象, pretty-格式化显示(默认pretty)'
            }
          },
          required: ['configFile']
        }
      }
    },

    // 配置更新工具
    {
      type: 'function',
      function: {
        name: 'update_config',
        description: '更新配置文件并自动提交到 Git 版本管理。修改会立即生效(支持热重载)。可以启用/禁用模型、修改调用上限等。',
        parameters: {
          type: 'object',
          properties: {
            configFile: {
              type: 'string',
              description: '配置文件路径,相对于 config 目录。例如: "llmservices.local.json"'
            },
            updates: {
              type: 'object',
              description: '要更新的内容,使用 JSONPath 格式。例如: { "services[0].enabled": false } 或 { "maxTokens": 4096 }'
            },
            commitMessage: {
              type: 'string',
              description: '提交信息,描述本次修改的内容。例如: "禁用 MiniMax 模型"'
            },
            validateOnly: {
              type: 'boolean',
              description: '仅验证不实际修改,默认为 false'
            }
          },
          required: ['configFile', 'updates', 'commitMessage']
        }
      }
    },

    // 模型管理工具
    {
      type: 'function',
      function: {
        name: 'manage_model',
        description: '快速管理 LLM 模型配置。可以启用/禁用模型、修改并发限制、修改速率上限等。操作会自动提交到 Git。',
        parameters: {
          type: 'object',
          properties: {
            modelId: {
              type: 'string',
              description: '模型 ID,例如: "minimax-image-gen", "coding-model"'
            },
            action: {
              type: 'string',
              enum: ['enable', 'disable', 'update'],
              description: '操作类型: enable-启用模型, disable-禁用模型, update-更新配置'
            },
            settings: {
              type: 'object',
              description: '要更新的设置。例如: { "maxConcurrentRequests": 3, "maxTokens": 8192 }。action 为 update 时必需'
            },
            reason: {
              type: 'string',
              description: '操作原因,用于 Git 提交信息'
            }
          },
          required: ['modelId', 'action', 'reason']
        }
      }
    },

    // 配置历史工具
    {
      type: 'function',
      function: {
        name: 'get_config_history',
        description: '查看配置文件的修改历史。使用 Git 版本管理,可以查看所有修改记录。',
        parameters: {
          type: 'object',
          properties: {
            configFile: {
              type: 'string',
              description: '配置文件路径,为空则查看所有配置的历史'
            },
            limit: {
              type: 'number',
              description: '返回的记录数量,默认 10 条'
            }
          }
        }
      }
    },

    // 配置回滚工具
    {
      type: 'function',
      function: {
        name: 'rollback_config',
        description: '回滚配置到指定的历史版本。使用 Git 回滚,可以撤销错误的配置修改。',
        parameters: {
          type: 'object',
          properties: {
            configFile: {
              type: 'string',
              description: '配置文件路径,为空则回滚所有配置'
            },
            commitHash: {
              type: 'string',
              description: 'Git 提交的哈希值,表示要回滚到的版本'
            },
            reason: {
              type: 'string',
              description: '回滚原因,用于记录'
            }
          },
          required: ['commitHash', 'reason']
        }
      }
    },

    // 配置差异工具
    {
      type: 'function',
      function: {
        name: 'diff_config',
        description: '查看配置文件的修改差异。可以对比当前版本与历史版本的差异。',
        parameters: {
          type: 'object',
          properties: {
            configFile: {
              type: 'string',
              description: '配置文件路径',
              required: true
            },
            commitHash: {
              type: 'string',
              description: '要对比的历史版本提交哈希,为空则对比最近一次修改'
            }
          },
          required: ['configFile']
        }
      }
    },

    // 配置重载工具
    {
      type: 'function',
      function: {
        name: 'reload_config',
        description: '手动重载配置文件。系统会自动检测文件变化并热重载,但也可以手动触发重载。',
        parameters: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: ['all', 'llm', 'app', 'prompts'],
              description: '要重载的配置类别,默认为 all'
            }
          }
        }
      }
    },

    // ==================== 工具管理工具 ====================

    // 列出所有工具
    {
      type: 'function',
      function: {
        name: 'list_tools',
        description: '列出系统中所有可用的工具,包括内置工具和模块工具。可以查看工具的名称、描述、所属工具组等信息。',
        parameters: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              enum: ['all', 'builtin', 'module', 'org_management', 'artifact', 'workspace', 'command', 'network', 'context', 'console'],
              description: '工具类别,默认为 all'
            }
          }
        }
      }
    },

    // 禁用工具
    {
      type: 'function',
      function: {
        name: 'disable_tool',
        description: '禁用指定的工具,使其对所有智能体(除了使者)不可用。适用于临时关闭某些功能。禁用记录会保存到配置文件并提交到 Git。',
        parameters: {
          type: 'object',
          properties: {
            toolName: {
              type: 'string',
              description: '要禁用的工具名称,例如: "run_command", "chrome_launch"'
            },
            reason: {
              type: 'string',
              description: '禁用原因,用于记录和 Git 提交'
            },
            scope: {
              type: 'string',
              enum: ['all', 'new_agents_only'],
              description: '禁用范围: all-所有智能体(除了使者), new_agents_only-仅新创建的智能体。默认为 all'
            }
          },
          required: ['toolName', 'reason']
        }
      }
    },

    // 启用工具
    {
      type: 'function',
      function: {
        name: 'enable_tool',
        description: '启用之前被禁用的工具,使其对所有智能体可用。',
        parameters: {
          type: 'object',
          properties: {
            toolName: {
              type: 'string',
              description: '要启用的工具名称'
            },
            reason: {
              type: 'string',
              description: '启用原因,用于记录和 Git 提交'
            }
          },
          required: ['toolName', 'reason']
        }
      }
    },

    // 查看禁用的工具列表
    {
      type: 'function',
      function: {
        name: 'list_disabled_tools',
        description: '查看当前所有被禁用的工具列表。',
        parameters: {
          type: 'object',
          properties: {}
        }
      }
    },

    // 添加自定义工具
    {
      type: 'function',
      function: {
        name: 'add_custom_tool',
        description: '创建一个新的自定义工具。工具定义会保存到配置文件中,立即可用。支持多种实现类型:HTTP请求、数据转换、模板响应、条件逻辑等。',
        parameters: {
          type: 'object',
          properties: {
            toolConfig: {
              type: 'object',
              description: '工具配置,遵循 OpenAI tools schema 格式。例如: { "type": "function", "function": { "name": "my_tool", "description": "工具描述", "parameters": {...} } }'
            },
            implementation: {
              type: 'object',
              description: '工具实现配置,必须包含 type 字段指定实现类型。支持类型: http_request(HTTP请求), data_transformation(数据转换), javascript_code(JS代码), template_response(模板响应), conditional_logic(条件逻辑)'
            },
            commitMessage: {
              type: 'string',
              description: '创建原因,用于 Git 提交记录'
            }
          },
          required: ['toolConfig', 'implementation', 'commitMessage']
        }
      }
    }
  ];
}

/**
 * 检查是否有指定的工具
 */
export function hasToolName(toolName) {
  const tools = getToolDefinitions();
  return tools.some(tool => tool.function?.name === toolName);
}

/**
 * 执行工具调用
 */
export async function executeToolCall(toolName, args, runtime) {
  try {
    const configDir = path.resolve(process.cwd(), 'config');

    // 确保 Git 仓库已初始化
    await initGitRepo(configDir);

    switch (toolName) {
      case 'list_configs':
        return await _executeListConfigs(args, configDir, runtime);

      case 'get_config':
        return await _executeGetConfig(args, configDir, runtime);

      case 'update_config':
        return await _executeUpdateConfig(args, configDir, runtime);

      case 'manage_model':
        return await _executeManageModel(args, configDir, runtime);

      case 'get_config_history':
        return await _executeGetConfigHistory(args, configDir, runtime);

      case 'rollback_config':
        return await _executeRollbackConfig(args, configDir, runtime);

      case 'diff_config':
        return await _executeDiffConfig(args, configDir, runtime);

      case 'reload_config':
        return await _executeReloadConfig(args, runtime);

      case 'list_tools':
        return await _executeListTools(args, runtime);

      case 'disable_tool':
        return await _executeDisableTool(args, configDir, runtime);

      case 'enable_tool':
        return await _executeEnableTool(args, configDir, runtime);

      case 'list_disabled_tools':
        return await _executeListDisabledTools(runtime);

      case 'add_custom_tool':
        return await _executeAddCustomTool(args, configDir, runtime);

      default:
        return {
          error: 'unknown_tool',
          toolName,
          message: `未知的工具: ${toolName}`
        };
    }
  } catch (error) {
    log?.error?.('配置管理工具执行失败', { toolName, error: error.message });
    return {
      error: 'tool_execution_failed',
      toolName,
      message: error.message
    };
  }
}

// ==================== 工具实现 ====================

async function _executeListConfigs(args, configDir, runtime) {
  const { category = 'all' } = args;

  const configs = [];

  // LLM 服务配置
  if (category === 'all' || category === 'llm') {
    const llmFiles = ['llmservices.local.json', 'llmservices.json'];
    for (const file of llmFiles) {
      const filePath = path.join(configDir, file);
      if (existsSync(filePath)) {
        configs.push({
          category: 'llm',
          file,
          path: filePath,
          exists: true
        });
      }
    }
  }

  // 应用配置
  if (category === 'all' || category === 'app') {
    const appFiles = ['app.json', 'app.local.json'];
    for (const file of appFiles) {
      const filePath = path.join(configDir, file);
      if (existsSync(filePath)) {
        configs.push({
          category: 'app',
          file,
          path: filePath,
          exists: true
        });
      }
    }
  }

  // 提示词配置
  if (category === 'all' || category === 'prompts') {
    const promptsDir = path.join(configDir, 'prompts');
    if (existsSync(promptsDir)) {
      const { readdir } = await import('node:fs/promises');
      const files = await readdir(promptsDir);
      for (const file of files) {
        if (file.endsWith('.txt') || file.endsWith('.md')) {
          configs.push({
            category: 'prompts',
            file: `prompts/${file}`,
            path: path.join(promptsDir, file),
            exists: true
          });
        }
      }
    }
  }

  return {
    success: true,
    configs,
    count: configs.length
  };
}

async function _executeGetConfig(args, configDir, runtime) {
  const { configFile, format = 'pretty' } = args;
  const filePath = path.join(configDir, configFile);

  if (!existsSync(filePath)) {
    return {
      error: 'file_not_found',
      message: `配置文件不存在: ${configFile}`
    };
  }

  const content = await readFile(filePath, 'utf-8');

  // 根据格式返回
  if (format === 'raw') {
    return {
      success: true,
      file: configFile,
      content
    };
  }

  if (format === 'json' || format === 'pretty') {
    try {
      const parsed = JSON.parse(content);
      return {
        success: true,
        file: configFile,
        content: format === 'pretty' ? JSON.stringify(parsed, null, 2) : parsed
      };
    } catch {
      // 不是 JSON 文件,返回原始内容
      return {
        success: true,
        file: configFile,
        content,
        note: '文件不是 JSON 格式'
      };
    }
  }
}

async function _executeUpdateConfig(args, configDir, runtime) {
  const { configFile, updates, commitMessage, validateOnly = false } = args;
  const filePath = path.join(configDir, configFile);

  if (!existsSync(filePath)) {
    return {
      error: 'file_not_found',
      message: `配置文件不存在: ${configFile}`
    };
  }

  // 读取当前配置
  const content = await readFile(filePath, 'utf-8');
  let config;

  try {
    config = JSON.parse(content);
  } catch (error) {
    return {
      error: 'invalid_json',
      message: `配置文件不是有效的 JSON: ${error.message}`
    };
  }

  // 应用更新 (使用简单的 JSONPath 实现)
  const updatedConfig = applyUpdates(config, updates);

  if (validateOnly) {
    return {
      success: true,
      validated: true,
      preview: JSON.stringify(updatedConfig, null, 2),
      message: '配置验证通过,未实际修改'
    };
  }

  // 写入更新后的配置
  await writeFile(filePath, JSON.stringify(updatedConfig, null, 2), 'utf-8');

  // 提交到 Git
  await commitConfig(configDir, commitMessage);

  // 触发重载
  if (configFile.includes('llmservices')) {
    await runtime.serviceRegistry?.load?.();
  }
  if (configFile.includes('prompts')) {
    // 提示词会自动重载
  }

  log?.info?.('配置已更新并重载', { configFile, updates });

  return {
    success: true,
    file: configFile,
    updates,
    message: '配置已更新并自动重载',
    reloaded: true
  };
}

async function _executeManageModel(args, configDir, runtime) {
  const { modelId, action, settings, reason } = args;

  const configFile = 'llmservices.local.json';
  const filePath = path.join(configDir, configFile);

  if (!existsSync(filePath)) {
    return {
      error: 'config_not_found',
      message: 'LLM 服务配置文件不存在'
    };
  }

  const content = await readFile(filePath, 'utf-8');
  const config = JSON.parse(content);

  // 查找模型
  const serviceIndex = config.services?.findIndex(s => s.id === modelId);
  if (serviceIndex === -1 || serviceIndex === undefined) {
    return {
      error: 'model_not_found',
      message: `未找到模型: ${modelId}`
    };
  }

  const oldConfig = { ...config.services[serviceIndex] };

  // 执行操作
  switch (action) {
    case 'enable':
      config.services[serviceIndex].enabled = true;
      break;

    case 'disable':
      config.services[serviceIndex].enabled = false;
      break;

    case 'update':
      if (!settings) {
        return {
          error: 'settings_required',
          message: 'update 操作需要提供 settings 参数'
        };
      }
      Object.assign(config.services[serviceIndex], settings);
      break;
  }

  // 保存并提交
  await writeFile(filePath, JSON.stringify(config, null, 2), 'utf-8');
  await commitConfig(configDir, `模型管理: ${reason} (${modelId} ${action})`);

  // 重载服务注册表
  await runtime.serviceRegistry?.load?.();

  log?.info?.('模型配置已更新', { modelId, action, oldConfig, newConfig: config.services[serviceIndex] });

  return {
    success: true,
    modelId,
    action,
    oldConfig,
    newConfig: config.services[serviceIndex],
    message: `模型 ${modelId} 已${action === 'enable' ? '启用' : action === 'disable' ? '禁用' : '更新'}`
  };
}

async function _executeGetConfigHistory(args, configDir, runtime) {
  const { configFile, limit = 10 } = args;

  const history = await getGitHistory(configDir, limit);

  // 过滤特定文件的提交
  let filteredHistory = history;
  if (configFile) {
    filteredHistory = history.filter(commit =>
      commit.message.includes(configFile) || commit.message.includes(configFile.replace('.json', ''))
    );
  }

  return {
    success: true,
    history: filteredHistory,
    count: filteredHistory.length
  };
}

async function _executeRollbackConfig(args, configDir, runtime) {
  const { configFile, commitHash, reason } = args;

  // 回滚配置
  if (configFile) {
    await rollbackConfig(configDir, `${commitHash} -- config/${configFile}`);
  } else {
    await rollbackConfig(configDir, commitHash);
  }

  // 提交回滚操作
  await commitConfig(configDir, `回滚配置: ${reason}`);

  // 重载配置
  await runtime.serviceRegistry?.load?.();

  log?.info?.('配置已回滚', { configFile, commitHash, reason });

  return {
    success: true,
    configFile: configFile || 'all',
    rollbackTo: commitHash,
    reason,
    message: '配置已回滚并重载'
  };
}

async function _executeDiffConfig(args, configDir, runtime) {
  const { configFile, commitHash } = args;
  const filePath = path.join(configDir, configFile);

  const diff = await getConfigDiff(configDir, filePath, commitHash);

  if (!diff) {
    return {
      error: 'diff_failed',
      message: '获取差异失败'
    };
  }

  return {
    success: true,
    file: configFile,
    diff,
    hasChanges: diff.trim().length > 0
  };
}

async function _executeReloadConfig(args, runtime) {
  const { category = 'all' } = args;

  // 重载 LLM 服务注册表
  if (category === 'all' || category === 'llm') {
    await runtime.serviceRegistry?.load?.();
  }

  // 提示词会自动重载

  log?.info?.('配置已重载', { category });

  return {
    success: true,
    category,
    message: '配置已重载'
  };
}

// ==================== 辅助函数 ====================

/**
 * 应用 JSONPath 格式的更新
 */
function applyUpdates(config, updates) {
  const result = JSON.parse(JSON.stringify(config));

  for (const [path, value] of Object.entries(updates)) {
    // 简单的 JSONPath 实现,支持 services[0].enabled 格式
    const keys = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(k => k);

    let current = result;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!(keys[i] in current)) {
        current[keys[i]] = {};
      }
      current = current[keys[i]];
    }

    const lastKey = keys[keys.length - 1];
    current[lastKey] = value;
  }

  return result;
}

// ==================== 工具管理实现 ====================

/**
 * 禁用工具实现
 */
async function _executeDisableTool(args, configDir, runtime) {
  const { toolName, reason, scope = 'all' } = args;

  // 配置文件路径
  const disabledToolsConfigPath = path.join(configDir, 'disabled_tools.local.json');

  // 读取当前禁用列表
  let disabledTools = {};
  if (existsSync(disabledToolsConfigPath)) {
    const content = await readFile(disabledToolsConfigPath, 'utf-8');
    try {
      disabledTools = JSON.parse(content);
    } catch (error) {
      return {
        error: 'config_parse_failed',
        message: `解析禁用工具配置失败: ${error.message}`
      };
    }
  }

  // 添加到禁用列表
  if (!disabledTools.tools) {
    disabledTools.tools = [];
  }

  if (!disabledTools.tools.includes(toolName)) {
    disabledTools.tools.push(toolName);
  }

  // 记录禁用时间和原因
  if (!disabledTools.history) {
    disabledTools.history = [];
  }

  disabledTools.history.push({
    toolName,
    action: 'disable',
    reason,
    timestamp: new Date().toISOString(),
    scope
  });

  // 保存配置
  await writeFile(
    disabledToolsConfigPath,
    JSON.stringify(disabledTools, null, 2),
    'utf-8'
  );

  // 提交到 Git
  await commitConfig(configDir, `工具管理: 禁用工具 ${toolName} - ${reason}`);

  log?.info?.('工具已禁用', { toolName, reason, scope });

  return {
    success: true,
    toolName,
    reason,
    scope,
    message: `工具 ${toolName} 已禁用`,
    affectedAgents: scope === 'all' ? '所有智能体(除了使者)' : '新创建的智能体'
  };
}

/**
 * 启用工具实现
 */
async function _executeEnableTool(args, configDir, runtime) {
  const { toolName, reason } = args;

  const disabledToolsConfigPath = path.join(configDir, 'disabled_tools.local.json');

  if (!existsSync(disabledToolsConfigPath)) {
    return {
      error: 'no_disabled_tools',
      message: '当前没有禁用的工具'
    };
  }

  // 读取配置
  const content = await readFile(disabledToolsConfigPath, 'utf-8');
  let disabledTools;
  try {
    disabledTools = JSON.parse(content);
  } catch (error) {
    return {
      error: 'config_parse_failed',
      message: `解析禁用工具配置失败: ${error.message}`
    };
  }

  if (!disabledTools.tools || !disabledTools.tools.includes(toolName)) {
    return {
      error: 'tool_not_disabled',
      message: `工具 ${toolName} 当前未被禁用`
    };
  }

  // 从禁用列表中移除
  disabledTools.tools = disabledTools.tools.filter(t => t !== toolName);

  // 记录历史
  if (!disabledTools.history) {
    disabledTools.history = [];
  }

  disabledTools.history.push({
    toolName,
    action: 'enable',
    reason,
    timestamp: new Date().toISOString()
  });

  // 保存配置
  await writeFile(
    disabledToolsConfigPath,
    JSON.stringify(disabledTools, null, 2),
    'utf-8'
  );

  // 提交到 Git
  await commitConfig(configDir, `工具管理: 启用工具 ${toolName} - ${reason}`);

  log?.info?.('工具已启用', { toolName, reason });

  return {
    success: true,
    toolName,
    reason,
    message: `工具 ${toolName} 已启用`
  };
}

/**
 * 列出禁用的工具
 */
async function _executeListDisabledTools(runtime) {
  const disabledToolsConfigPath = path.join(process.cwd(), 'config', 'disabled_tools.local.json');

  if (!existsSync(disabledToolsConfigPath)) {
    return {
      success: true,
      disabledTools: [],
      count: 0,
      message: '当前没有禁用的工具'
    };
  }

  const content = await readFile(disabledToolsConfigPath, 'utf-8');
  let disabledTools;
  try {
    disabledTools = JSON.parse(content);
  } catch (error) {
    return {
      error: 'config_parse_failed',
      message: `解析禁用工具配置失败: ${error.message}`
    };
  }

  return {
    success: true,
    disabledTools: disabledTools.tools || [],
    history: disabledTools.history || [],
    count: (disabledTools.tools || []).length
  };
}

/**
 * 列出所有工具
 */
async function _executeListTools(args, runtime) {
  const { category = 'all' } = args;

  // 获取所有工具定义
  const allToolDefs = runtime._toolExecutor.getToolDefinitions();

  // 获取工具组信息
  const allGroups = runtime.toolGroupManager.listGroups();

  // 按类别分组
  const tools = [];

  for (const toolDef of allToolDefs) {
    const toolName = toolDef.function?.name;

    // 检查工具是否被禁用
    const isDisabled = await _isToolDisabled(toolName);

    // 确定工具类别
    let toolCategory = 'builtin';
    let groupName = 'default';

    // 从工具组管理器获取工具所属的组
    for (const group of allGroups) {
      if (group.tools && group.tools.some(t => t.function?.name === toolName)) {
        groupName = group.id;
        toolCategory = 'builtin';
        break;
      }
    }

    // 检查是否是模块工具
    const isModuleTool = runtime.moduleLoader.hasToolName(toolName);
    if (isModuleTool) {
      toolCategory = 'module';
    }

    // 过滤类别
    if (category !== 'all') {
      if (category === 'builtin' && isModuleTool) continue;
      if (category === 'module' && !isModuleTool) continue;
      if (category !== 'all' && category !== 'builtin' && category !== 'module') {
        // 检查是否匹配工具组
        const groupMatches = category === groupName;
        if (!groupMatches) continue;
      }
    }

    tools.push({
      name: toolName,
      description: toolDef.function?.description || '',
      category: toolCategory,
      group: groupName,
      disabled: isDisabled
    });
  }

  return {
    success: true,
    tools,
    count: tools.length,
    category
  };
}

/**
 * 检查工具是否被禁用
 */
async function _isToolDisabled(toolName) {
  const disabledToolsConfigPath = path.join(process.cwd(), 'config', 'disabled_tools.local.json');

  if (!existsSync(disabledToolsConfigPath)) {
    return false;
  }

  try {
    const content = await readFile(disabledToolsConfigPath, 'utf-8');
    const disabledTools = JSON.parse(content);
    return disabledTools.tools?.includes(toolName) || false;
  } catch {
    return false;
  }
}

/**
 * 添加自定义工具
 */
async function _executeAddCustomTool(args, configDir, runtime) {
  const { toolConfig, implementation, commitMessage } = args;

  // 验证工具配置
  if (!toolConfig?.function?.name) {
    return {
      error: 'invalid_tool_config',
      message: '工具配置必须包含 function.name'
    };
  }

  const toolName = toolConfig.function.name;

  // 检查工具是否已存在
  const allTools = runtime._toolExecutor.getToolDefinitions();
  const toolExists = allTools.some(t => t.function?.name === toolName);

  if (toolExists) {
    return {
      error: 'tool_exists',
      message: `工具 ${toolName} 已存在`
    };
  }

  // 自定义工具配置文件路径
  const customToolsConfigPath = path.join(configDir, 'custom_tools.json');

  // 读取现有配置
  let customToolsConfig;
  if (existsSync(customToolsConfigPath)) {
    const content = await readFile(customToolsConfigPath, 'utf-8');
    try {
      customToolsConfig = JSON.parse(content);
    } catch (error) {
      return {
        error: 'config_parse_failed',
        message: `解析自定义工具配置失败: ${error.message}`
      };
    }
  } else {
    customToolsConfig = { tools: [] };
  }

  // 验证实现类型
  if (!implementation || !implementation.type) {
    return {
      error: 'invalid_implementation',
      message: '必须提供实现配置,包括 type 字段'
    };
  }

  const supportedTypes = ['http_request', 'data_transformation', 'javascript_code', 'template_response', 'conditional_logic'];
  if (!supportedTypes.includes(implementation.type)) {
    return {
      error: 'unsupported_implementation_type',
      message: `不支持的实现类型: ${implementation.type}。支持的类型: ${supportedTypes.join(', ')}`
    };
  }

  // 添加工具定义(包含实现)
  const toolWithImplementation = {
    ...toolConfig,
    implementation,
    createdAt: new Date().toISOString(),
    createdBy: 'root'
  };

  customToolsConfig.tools.push(toolWithImplementation);

  // 保存配置
  await writeFile(
    customToolsConfigPath,
    JSON.stringify(customToolsConfig, null, 2),
    'utf-8'
  );

  // 提交到Git
  await commitConfig(configDir, `工具管理: 创建自定义工具 ${toolName} - ${commitMessage}`);

  log?.info?.('自定义工具已创建', { toolName, implementation: implementation.type });

  // 通知模块重新加载
  try {
    const customToolsModule = runtime.moduleLoader.modules.get('custom_tools');
    if (customToolsModule) {
      // 清除工具定义缓存
      customToolsModule._toolDefinitionsCache = null;
    }
  } catch (error) {
    log?.warn?.('重新加载自定义工具失败', { error: error.message });
  }

  return {
    success: true,
    toolName,
    implementation: implementation.type,
    message: `自定义工具 ${toolName} 创建成功`,
    usage: `现在可以使用工具: ${toolName}`
  };
}

/**
 * 模块元信息
 */
export const name = "config_manager";
export const version = "1.0.0";
export const description = "配置管理工具模块，提供配置热更新、版本管理、回滚等功能";

/**
 * 模块初始化
 */
export async function init(runtime, config) {
  // 模块初始化逻辑
  log?.info?.('配置管理模块初始化', { config });
}

/**
 * 模块清理
 */
export async function cleanup() {
  // 清理资源
}

/**
 * 模块关闭
 */
export async function shutdown() {
  // 关闭资源
}