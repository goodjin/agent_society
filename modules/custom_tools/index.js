/**
 * 自定义工具模块
 *
 * 这个模块用于动态加载Root智能体创建的自定义工具
 * 工具定义保存在 config/custom_tools.json 中
 */

import path from "node:path";
import fs from "node:fs";

// 自定义工具配置文件路径
const CUSTOM_TOOLS_CONFIG_PATH = path.join(process.cwd(), 'config', 'custom_tools.json');

/**
 * 模块元信息
 */
export const name = "custom_tools";
export const version = "1.0.0";
export const description = "动态加载Root创建的自定义工具";

/**
 * 获取模块元数据（向后兼容）
 */
export function getMetadata() {
  return {
    id: 'custom_tools',
    name: '自定义工具模块',
    version: '1.0.0',
    description: '动态加载Root创建的自定义工具',
    author: 'system',
    enabled: true
  };
}

/**
 * 获取工具定义
 */
export function getToolDefinitions() {
  try {
    if (!fs.existsSync(CUSTOM_TOOLS_CONFIG_PATH)) {
      return [];
    }

    const content = fs.readFileSync(CUSTOM_TOOLS_CONFIG_PATH, 'utf-8');
    const config = JSON.parse(content);

    return config.tools || [];
  } catch (error) {
    console.error('加载自定义工具定义失败:', error.message);
    return [];
  }
}

/**
 * 检查是否有指定的工具
 */
export function hasToolName(toolName) {
  const tools = getToolDefinitions();
  return tools.some(t => t.function?.name === toolName);
}

/**
 * 执行工具调用
 */
export async function executeToolCall(toolName, args, context) {
  const { runtime, agentId } = context;

  try {
    // 读取工具定义
    if (!fs.existsSync(CUSTOM_TOOLS_CONFIG_PATH)) {
      return {
        error: 'config_not_found',
        message: '自定义工具配置文件不存在'
      };
    }

    const content = fs.readFileSync(CUSTOM_TOOLS_CONFIG_PATH, 'utf-8');
    const config = JSON.parse(content);

    // 查找工具
    const tool = config.tools?.find(t => t.function?.name === toolName);
    if (!tool) {
      return {
        error: 'tool_not_found',
        message: `工具 ${toolName} 不存在`
      };
    }

    // 获取工具实现
    const implementation = tool.implementation;
    if (!implementation) {
      return {
        error: 'no_implementation',
        message: `工具 ${toolName} 没有实现代码`
      };
    }

    // 执行工具实现
    const result = await _executeImplementation(implementation, args, context);

    return {
      success: true,
      ...result
    };

  } catch (error) {
    runtime?.log?.error?.('自定义工具执行失败', { toolName, error: error.message });
    return {
      error: 'execution_failed',
      message: `工具执行失败: ${error.message}`
    };
  }
}

/**
 * 执行工具实现
 */
async function _executeImplementation(implementation, args, context) {
  const { runtime, agentId } = context;
  const log = runtime?.log;

  switch (implementation.type) {
    case 'http_request':
      return await _executeHttpRequest(implementation, args, context);

    case 'data_transformation':
      return await _executeDataTransformation(implementation, args, context);

    case 'javascript_code':
      return await _executeJavaScriptCode(implementation, args, context);

    case 'template_response':
      return await _executeTemplateResponse(implementation, args, context);

    case 'conditional_logic':
      return await _executeConditionalLogic(implementation, args, context);

    default:
      return {
        error: 'unknown_implementation_type',
        message: `未知的实现类型: ${implementation.type}`
      };
  }
}

/**
 * HTTP请求实现
 */
async function _executeHttpRequest(implementation, args, context) {
  const { url, method = 'GET', headers = {}, bodyTemplate, responseMapping } = implementation;

  try {
    // 构建请求URL (支持参数替换)
    let finalUrl = url;
    if (args.params) {
      Object.keys(args.params).forEach(key => {
        finalUrl = finalUrl.replace(`{${key}}`, encodeURIComponent(args.params[key]));
      });
    }

    // 构建请求选项
    const options = {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      }
    };

    // 如果有body
    if (bodyTemplate && method !== 'GET') {
      options.body = JSON.stringify(_buildBodyFromTemplate(bodyTemplate, args));
    }

    // 发送请求
    const response = await fetch(finalUrl, options);
    const data = await response.json();

    // 映射响应
    if (responseMapping) {
      return _mapResponse(data, responseMapping);
    }

    return { data };

  } catch (error) {
    return {
      error: 'http_request_failed',
      message: error.message
    };
  }
}

/**
 * 数据转换实现
 */
async function _executeDataTransformation(implementation, args, context) {
  const { transformations } = implementation;

  let result = args.input || args;

  if (transformations) {
    for (const transform of transformations) {
      switch (transform.type) {
        case 'uppercase':
          if (typeof result === 'string') {
            result = result.toUpperCase();
          }
          break;

        case 'lowercase':
          if (typeof result === 'string') {
            result = result.toLowerCase();
          }
          break;

        case 'format_date':
          // 简单的日期格式化
          result = new Date(result).toISOString();
          break;

        case 'extract_field':
          if (result && transform.field) {
            result = result[transform.field];
          }
          break;

        case 'calculate':
          result = _calculate(result, transform.expression);
          break;
      }
    }
  }

  return { result };
}

/**
 * JavaScript代码执行实现 (沙箱化)
 */
async function _executeJavaScriptCode(implementation, args, context) {
  const { code } = implementation;

  try {
    // 创建受限的执行环境
    const sandbox = {
      args,
      result: undefined,
      console: {
        log: (...msg) => context.runtime?.log?.info?.(...msg)
      },
      // 只提供安全的工具
      JSON,
      Math,
      Date,
      Object,
      Array,
      String,
      Number,
      Boolean
    };

    // 执行代码
    const fn = new Function(...Object.keys(sandbox), code);
    fn(...Object.values(sandbox));

    return { result: sandbox.result };

  } catch (error) {
    return {
      error: 'code_execution_failed',
      message: error.message
    };
  }
}

/**
 * 模板响应实现
 */
async function _executeTemplateResponse(implementation, args, context) {
  const { template } = implementation;

  let response = template;

  // 替换模板变量 {variable_name}
  const matches = template.match(/\{([^}]+)\}/g) || [];
  for (const match of matches) {
    const key = match.slice(1, -1);
    const value = _getNestedValue(args, key);
    if (value !== undefined) {
      response = response.replace(new RegExp(match, 'g'), value);
    }
  }

  return { response };
}

/**
 * 条件逻辑实现
 */
async function _executeConditionalLogic(implementation, args, context) {
  const { conditions, defaultResponse } = implementation;

  for (const condition of conditions) {
    if (_evaluateCondition(condition, args)) {
      if (condition.response) {
        return { response: condition.response };
      }
      if (condition.then) {
        return await _executeImplementation(condition.then, args, context);
      }
    }
  }

  if (defaultResponse) {
    return { response: defaultResponse };
  }

  return {
    error: 'no_matching_condition',
    message: '没有匹配的条件'
  };
}

/**
 * 辅助函数: 从模板构建body
 */
function _buildBodyFromTemplate(template, args) {
  const body = {};

  if (template.fields) {
    for (const field of template.fields) {
      body[field.name] = _getNestedValue(args, field.source) || field.defaultValue;
    }
  }

  return body;
}

/**
 * 辅助函数: 映射响应
 */
function _mapResponse(data, mapping) {
  const result = {};

  for (const [targetKey, sourcePath] of Object.entries(mapping)) {
    result[targetKey] = _getNestedValue(data, sourcePath);
  }

  return result;
}

/**
 * 辅助函数: 获取嵌套值
 */
function _getNestedValue(obj, path) {
  const keys = path.split('.');
  let value = obj;

  for (const key of keys) {
    if (value && typeof value === 'object') {
      value = value[key];
    } else {
      return undefined;
    }
  }

  return value;
}

/**
 * 辅助函数: 计算表达式
 */
function _calculate(value, expression) {
  try {
    // 简单计算,只支持基本运算
    switch (expression) {
      case 'length':
        return Array.isArray(value) || typeof value === 'string' ? value.length : 0;
      case 'keys':
        return Object.keys(value || {}).length;
      case 'sum':
        return Array.isArray(value) ? value.reduce((a, b) => a + b, 0) : value;
      default:
        return value;
    }
  } catch {
    return value;
  }
}

/**
 * 辅助函数: 评估条件
 */
function _evaluateCondition(condition, args) {
  const { field, operator, value } = condition;
  const actualValue = _getNestedValue(args, field);

  switch (operator) {
    case 'equals':
      return actualValue === value;
    case 'not_equals':
      return actualValue !== value;
    case 'contains':
      return String(actualValue).includes(value);
    case 'greater_than':
      return actualValue > value;
    case 'less_than':
      return actualValue < value;
    case 'exists':
      return actualValue !== undefined && actualValue !== null;
    default:
      return false;
  }
}

/**
 * 模块初始化
 */
export async function init(runtime) {
  const log = runtime?.log;
  log?.info?.('自定义工具模块已加载');

  // 确保配置文件存在
  if (!fs.existsSync(CUSTOM_TOOLS_CONFIG_PATH)) {
    const initialConfig = { tools: [] };
    fs.writeFileSync(CUSTOM_TOOLS_CONFIG_PATH, JSON.stringify(initialConfig, null, 2), 'utf-8');
    log?.info?.('已创建自定义工具配置文件');
  }

  return { success: true };
}

/**
 * 模块清理
 */
export async function cleanup(runtime) {
  return { success: true };
}

/**
 * 模块关闭
 */
export async function shutdown() {
  // 关闭资源
}
