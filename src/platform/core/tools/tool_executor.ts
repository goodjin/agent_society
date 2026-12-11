/**
 * 工具执行器（ToolExecutor）
 * 
 * 核心功能：
 * - 执行工具调用
 * - 参数验证
 * - 错误处理和重试
 * - 超时控制
 * - 执行结果包装
 */

import { ToolFinder, ToolFunction } from './tool_finder';

/**
 * 执行选项
 */
export interface ExecuteOptions {
  timeout?: number;
  retries?: number;
  context?: any;
  validateArgs?: boolean;
}

/**
 * 执行结果
 */
export interface ExecuteResult {
  success: boolean;
  data?: any;
  error?: Error;
  duration: number;
  retries?: number;
  toolName?: string;
}

/**
 * 验证结果
 */
export interface ValidationResult {
  valid: boolean;
  errors?: string[];
}

/**
 * 执行统计
 */
export interface ExecutionStats {
  totalExecutions: number;
  successfulExecutions: number;
  failedExecutions: number;
  totalDuration: number;
  averageDuration: number;
  errorsByTool: Map<string, number>;
  lastExecuted?: string;
  lastExecutionTime?: number;
}

/**
 * 权限检查器接口
 */
export interface ToolPermissionChecker {
  checkPermission(toolName: string, context?: any): Promise<boolean>;
}

/**
 * 工具执行器
 */
export class ToolExecutor {
  private _finder: ToolFinder;
  private _permissionChecker?: ToolPermissionChecker;
  private _stats: ExecutionStats;
  private _disposed: boolean = false;

  /**
   * 默认配置
   */
  private readonly _defaultConfig = {
    timeout: 30000, // 30 秒
    retries: 3,
    validateArgs: true
  };

  /**
   * 构造函数
   * @param finder 工具查找器
   * @param permissionChecker 权限检查器（可选）
   */
  constructor(finder: ToolFinder, permissionChecker?: ToolPermissionChecker) {
    if (!finder) {
      throw new Error('ToolFinder is required');
    }
    this._finder = finder;
    this._permissionChecker = permissionChecker;
    this._stats = this._createEmptyStats();
  }

  /**
   * 执行工具调用
   * @param name 工具名称
   * @param args 参数
   * @param options 执行选项
   * @returns 执行结果
   */
  async execute(
    name: string,
    args: any,
    options: ExecuteOptions = {}
  ): Promise<ExecuteResult> {
    if (this._disposed) {
      throw new Error('ToolExecutor has been disposed');
    }

    const startTime = Date.now();
    const config = { ...this._defaultConfig, ...options };

    try {
      // 查找工具
      const tool = this._finder.findByName(name);
      if (!tool) {
        const error = new Error(`Tool '${name}' not found`);
        this._recordExecution(false, name, Date.now() - startTime, error);
        return {
          success: false,
          error,
          duration: Date.now() - startTime,
          toolName: name
        };
      }

      // 检查权限
      if (this._permissionChecker) {
        const hasPermission = await this._permissionChecker.checkPermission(name, config.context);
        if (!hasPermission) {
          const error = new Error(`Permission denied for tool '${name}'`);
          this._recordExecution(false, name, Date.now() - startTime, error);
          return {
            success: false,
            error,
            duration: Date.now() - startTime,
            toolName: name
          };
        }
      }

      // 参数验证
      if (config.validateArgs !== false) {
        const metadata = this._getToolMetadata(name);
        if (metadata?.parameters) {
          const validation = this.validateArgs(metadata.parameters, args);
          if (!validation.valid) {
            const error = new Error(`Argument validation failed: ${validation.errors?.join(', ')}`);
            this._recordExecution(false, name, Date.now() - startTime, error);
            return {
              success: false,
              error,
              duration: Date.now() - startTime,
              toolName: name
            };
          }
        }
      }

      // 执行工具（带超时）
      const result = await this._executeWithTimeout(tool, args, config.timeout);

      this._recordExecution(true, name, Date.now() - startTime);

      return {
        success: true,
        data: result,
        duration: Date.now() - startTime,
        toolName: name
      };

    } catch (error) {
      this._recordExecution(false, name, Date.now() - startTime, error as Error);
      return {
        success: false,
        error: error as Error,
        duration: Date.now() - startTime,
        toolName: name
      };
    }
  }

  /**
   * 带重试的工具执行
   * @param name 工具名称
   * @param args 参数
   * @param options 执行选项
   * @returns 执行结果
   */
  async executeWithRetry(
    name: string,
    args: any,
    options: ExecuteOptions & { retries?: number } = {}
  ): Promise<ExecuteResult> {
    if (this._disposed) {
      throw new Error('ToolExecutor has been disposed');
    }

    const config = { ...this._defaultConfig, ...options };
    const maxRetries = config.retries !== undefined ? config.retries : this._defaultConfig.retries;
    let lastResult: ExecuteResult | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const result = await this.execute(name, args, options);

      if (result.success) {
        result.retries = attempt;
        return result;
      }

      lastResult = result;

      // 如果是权限错误或工具不存在，不重试
      if (result.error?.message?.includes('not found') ||
          result.error?.message?.includes('Permission denied')) {
        return result;
      }

      // 如果不是最后一次尝试，等待一段时间再重试
      if (attempt < maxRetries) {
        await this._sleep(1000 * (attempt + 1)); // 指数退避
      }
    }

    // 所有重试都失败
    return lastResult!;
  }

  /**
   * 验证参数
   * @param schema 参数模式
   * @param args 参数
   * @returns 验证结果
   */
  validateArgs(schema: object, args: any): ValidationResult {
    const errors: string[] = [];

    // 简单的参数验证
    // 如果需要更复杂的验证，可以集成 JSON Schema 验证库
    if (!args && schema) {
      errors.push('Arguments are required');
      return { valid: false, errors };
    }

    if (!schema) {
      return { valid: true };
    }

    // 检查必需字段
    const schemaObj = schema as any;
    if (schemaObj.type === 'object' && schemaObj.properties) {
      for (const [propName, propSchema] of Object.entries(schemaObj.properties)) {
        const propSchemaObj = propSchema as any;

        // 检查必填字段
        if (propSchemaObj.required && !(propName in args)) {
          errors.push(`Required field '${propName}' is missing`);
        }

        // 检查类型
        if (propName in args && propSchemaObj.type) {
          const value = args[propName];
          const actualType = typeof value;

          if (propSchemaObj.type === 'string' && actualType !== 'string') {
            errors.push(`Field '${propName}' must be a string`);
          } else if (propSchemaObj.type === 'number' && actualType !== 'number') {
            errors.push(`Field '${propName}' must be a number`);
          } else if (propSchemaObj.type === 'boolean' && actualType !== 'boolean') {
            errors.push(`Field '${propName}' must be a boolean`);
          } else if (propSchemaObj.type === 'array' && !Array.isArray(value)) {
            errors.push(`Field '${propName}' must be an array`);
          }
        }

        // 检查枚举值
        if (propName in args && propSchemaObj.enum) {
          const value = args[propName];
          if (!propSchemaObj.enum.includes(value)) {
            errors.push(`Field '${propName}' must be one of: ${propSchemaObj.enum.join(', ')}`);
          }
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined
    };
  }

  /**
   * 获取执行统计
   * @returns 执行统计
   */
  getExecutionStats(): ExecutionStats {
    if (this._disposed) {
      throw new Error('ToolExecutor has been disposed');
    }

    return {
      ...this._stats,
      errorsByTool: new Map(this._stats.errorsByTool)
    };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    if (this._disposed) {
      throw new Error('ToolExecutor has been disposed');
    }

    this._stats = this._createEmptyStats();
  }

  /**
   * 设置权限检查器
   * @param permissionChecker 权限检查器
   */
  setPermissionChecker(permissionChecker: ToolPermissionChecker | undefined): void {
    if (this._disposed) {
      throw new Error('ToolExecutor has been disposed');
    }

    this._permissionChecker = permissionChecker;
  }

  /**
   * 销毁工具执行器
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }

    this._disposed = true;
  }

  /**
   * 检查是否已销毁
   */
  isDisposed(): boolean {
    return this._disposed;
  }

  // 私有方法

  /**
   * 带超时执行工具
   */
  private async _executeWithTimeout(
    tool: ToolFunction,
    args: any,
    timeout?: number
  ): Promise<any> {
    if (!timeout || timeout <= 0) {
      return tool(args);
    }

    return Promise.race([
      tool(args),
      this._createTimeoutPromise(timeout)
    ]);
  }

  /**
   * 创建超时 Promise
   */
  private _createTimeoutPromise(timeout: number): Promise<never> {
    return new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Tool execution timeout after ${timeout}ms`));
      }, timeout);
    });
  }

  /**
   * 记录执行结果
   */
  private _recordExecution(
    success: boolean,
    toolName: string,
    duration: number,
    error?: Error
  ): void {
    this._stats.totalExecutions++;

    if (success) {
      this._stats.successfulExecutions++;
    } else {
      this._stats.failedExecutions++;

      if (toolName) {
        const count = this._stats.errorsByTool.get(toolName) || 0;
        this._stats.errorsByTool.set(toolName, count + 1);
      }
    }

    this._stats.totalDuration += duration;
    this._stats.averageDuration = this._stats.totalDuration / this._stats.totalExecutions;
    this._stats.lastExecuted = toolName;
    this._stats.lastExecutionTime = Date.now();
  }

  /**
   * 获取工具元数据
   */
  private _getToolMetadata(name: string): any {
    // 这里应该从 ToolRegistrar 获取元数据
    // 由于当前设计中 ToolFinder 不暴露元数据，我们返回 undefined
    // 如果需要，可以扩展 ToolFinder 接口
    return undefined;
  }

  /**
   * 创建空的统计对象
   */
  private _createEmptyStats(): ExecutionStats {
    return {
      totalExecutions: 0,
      successfulExecutions: 0,
      failedExecutions: 0,
      totalDuration: 0,
      averageDuration: 0,
      errorsByTool: new Map(),
      lastExecuted: undefined,
      lastExecutionTime: undefined
    };
  }

  /**
   * 休眠指定时间
   */
  private _sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * 创建工具执行器实例
 */
export function createToolExecutor(
  finder: ToolFinder,
  permissionChecker?: ToolPermissionChecker
): ToolExecutor {
  return new ToolExecutor(finder, permissionChecker);
}
