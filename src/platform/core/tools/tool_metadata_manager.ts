/**
 * 工具元数据管理器
 * 负责工具元数据的加载、验证、缓存和查询
 */

import { readFileSync, existsSync } from 'fs';
import { ConfigManager } from '../config_manager.js';

/**
 * 工具元数据接口
 */
export interface ToolMetadata {
  /** 工具名称 */
  name: string;
  /** 工具描述 */
  description: string;
  /** 参数定义 */
  parameters: Record<string, ParameterDefinition>;
  /** 标签列表（可选） */
  tags?: string[];
  /** 工具组（可选） */
  toolGroup?: string;
  /** 版本号（可选） */
  version?: string;
}

/**
 * 参数定义
 */
export interface ParameterDefinition {
  /** 参数类型 */
  type: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'any';
  /** 参数描述 */
  description: string;
  /** 是否必需 */
  required?: boolean;
  /** 枚举值（可选） */
  enum?: any[];
  /** 默认值（可选） */
  default?: any;
  /** 是否可为 null（可选） */
  nullable?: boolean;
}

/**
 * 验证结果
 */
export interface ValidationResult {
  /** 是否有效 */
  valid: boolean;
  /** 错误列表 */
  errors?: string[];
}

/**
 * 元数据统计信息
 */
export interface MetadataStats {
  /** 总数 */
  total: number;
  /** 缓存数量 */
  cached: number;
  /** 无效数量 */
  invalid: number;
}

/**
 * ToolMetadataManager 类
 */
export class ToolMetadataManager {
  private configManager?: ConfigManager;
  private metadataCache: Map<string, ToolMetadata>;
  private invalidMetadata: Set<string>;
  private metadataPath?: string;

  constructor(configManager?: ConfigManager) {
    this.configManager = configManager;
    this.metadataCache = new Map();
    this.invalidMetadata = new Set();
  }

  /**
   * 从文件加载元数据
   * @param metadataPath 元数据文件路径
   */
  async load(metadataPath: string): Promise<void> {
    this.metadataPath = metadataPath;

    if (!existsSync(metadataPath)) {
      throw new Error(`Metadata file not found: ${metadataPath}`);
    }

    try {
      const content = readFileSync(metadataPath, 'utf-8');
      const data = JSON.parse(content);

      if (Array.isArray(data)) {
        // 数组格式： [{ name: 'tool1', ... }, { name: 'tool2', ... }]
        for (const metadata of data) {
          await this.loadMetadata(metadata);
        }
      } else if (typeof data === 'object' && data !== null) {
        // 对象格式： { tool1: { ... }, tool2: { ... } }
        for (const [name, metadata] of Object.entries(data)) {
          if (metadata && typeof metadata === 'object') {
            await this.loadMetadata({ name, ...metadata });
          }
        }
      } else {
        throw new Error(`Invalid metadata format in file: ${metadataPath}`);
      }
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error(`Invalid JSON in metadata file: ${metadataPath}`);
      }
      throw error;
    }
  }

  /**
   * 加载单个元数据
   */
  private async loadMetadata(metadata: any): Promise<void> {
    const name = metadata.name;

    if (!name) {
      throw new Error('Tool metadata missing required field: name');
    }

    const validation = this.validate(metadata);
    if (!validation.valid) {
      this.invalidMetadata.add(name);
      throw new Error(`Invalid metadata for tool '${name}': ${validation.errors?.join(', ')}`);
    }

    this.metadataCache.set(name, metadata as ToolMetadata);
    this.invalidMetadata.delete(name);
  }

  /**
   * 获取工具元数据
   * @param name 工具名称
   */
  get(name: string): ToolMetadata | undefined {
    return this.metadataCache.get(name);
  }

  /**
   * 获取所有元数据
   */
  getAll(): Record<string, ToolMetadata> {
    const result: Record<string, ToolMetadata> = {};
    for (const [name, metadata] of this.metadataCache.entries()) {
      result[name] = metadata;
    }
    return result;
  }

  /**
   * 验证元数据
   * @param metadata 元数据对象
   */
  validate(metadata: any): ValidationResult {
    const errors: string[] = [];

    // 验证必需字段
    if (!metadata.name || typeof metadata.name !== 'string') {
      errors.push('name is required and must be a string');
    }

    if (!metadata.description || typeof metadata.description !== 'string') {
      errors.push('description is required and must be a string');
    }

    if (!metadata.parameters || typeof metadata.parameters !== 'object') {
      errors.push('parameters is required and must be an object');
    } else {
      // 验证参数定义
      const paramErrors = this.validateParameters(metadata.parameters);
      errors.push(...paramErrors);
    }

    // 验证可选字段
    if (metadata.tags !== undefined) {
      if (!Array.isArray(metadata.tags)) {
        errors.push('tags must be an array if provided');
      } else if (!metadata.tags.every((tag: any) => typeof tag === 'string')) {
        errors.push('all tags must be strings');
      }
    }

    if (metadata.toolGroup !== undefined && typeof metadata.toolGroup !== 'string') {
      errors.push('toolGroup must be a string if provided');
    }

    if (metadata.version !== undefined && typeof metadata.version !== 'string') {
      errors.push('version must be a string if provided');
    }

    return {
      valid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined
    };
  }

  /**
   * 验证参数定义
   */
  private validateParameters(parameters: Record<string, any>): string[] {
    const errors: string[] = [];
    const validTypes = ['string', 'number', 'boolean', 'object', 'array', 'any'];

    for (const [paramName, paramDef] of Object.entries(parameters)) {
      if (!paramDef.type || typeof paramDef.type !== 'string') {
        errors.push(`parameter '${paramName}': type is required and must be a string`);
      } else if (!validTypes.includes(paramDef.type)) {
        errors.push(`parameter '${paramName}': type must be one of ${validTypes.join(', ')}`);
      }

      if (!paramDef.description || typeof paramDef.description !== 'string') {
        errors.push(`parameter '${paramName}': description is required and must be a string`);
      }

      if (paramDef.required !== undefined && typeof paramDef.required !== 'boolean') {
        errors.push(`parameter '${paramName}': required must be a boolean if provided`);
      }

      if (paramDef.enum !== undefined && !Array.isArray(paramDef.enum)) {
        errors.push(`parameter '${paramName}': enum must be an array if provided`);
      }

      if (paramDef.nullable !== undefined && typeof paramDef.nullable !== 'boolean') {
        errors.push(`parameter '${paramName}': nullable must be a boolean if provided`);
      }
    }

    return errors;
  }

  /**
   * 清除缓存
   * @param name 工具名称（可选，不指定则清除所有缓存）
   */
  invalidate(name?: string): void {
    if (name) {
      this.metadataCache.delete(name);
      this.invalidMetadata.delete(name);
    } else {
      this.metadataCache.clear();
      this.invalidMetadata.clear();
    }
  }

  /**
   * 获取统计信息
   */
  getStats(): MetadataStats {
    return {
      total: this.metadataCache.size + this.invalidMetadata.size,
      cached: this.metadataCache.size,
      invalid: this.invalidMetadata.size
    };
  }

  /**
   * 批量设置元数据（直接设置，不验证）
   * @param metadataMap 元数据映射
   */
  setMetadataMap(metadataMap: Record<string, ToolMetadata>): void {
    for (const [name, metadata] of Object.entries(metadataMap)) {
      this.metadataCache.set(name, metadata);
    }
  }

  /**
   * 检查工具是否存在
   * @param name 工具名称
   */
  has(name: string): boolean {
    return this.metadataCache.has(name);
  }

  /**
   * 列出所有工具名称
   */
  listNames(): string[] {
    return Array.from(this.metadataCache.keys());
  }

  /**
   * 按标签过滤工具
   * @param tags 标签列表（AND 关系）
   */
  filterByTags(tags: string[]): ToolMetadata[] {
    const result: ToolMetadata[] = [];

    for (const metadata of this.metadataCache.values()) {
      if (!metadata.tags) continue;

      const hasAllTags = tags.every(tag => metadata.tags!.includes(tag));
      if (hasAllTags) {
        result.push(metadata);
      }
    }

    return result;
  }

  /**
   * 按工具组过滤工具
   * @param toolGroup 工具组名称
   */
  filterByToolGroup(toolGroup: string): ToolMetadata[] {
    const result: ToolMetadata[] = [];

    for (const metadata of this.metadataCache.values()) {
      if (metadata.toolGroup === toolGroup) {
        result.push(metadata);
      }
    }

    return result;
  }

  /**
   * 获取工具的参数定义
   * @param name 工具名称
   */
  getParameters(name: string): Record<string, ParameterDefinition> | undefined {
    const metadata = this.get(name);
    return metadata?.parameters;
  }

  /**
   * 检查工具是否有指定标签
   * @param name 工具名称
   * @param tag 标签
   */
  hasTag(name: string, tag: string): boolean {
    const metadata = this.get(name);
    if (!metadata || !metadata.tags) return false;
    return metadata.tags.includes(tag);
  }

  /**
   * 获取工具版本
   * @param name 工具名称
   */
  getVersion(name: string): string | undefined {
    const metadata = this.get(name);
    return metadata?.version;
  }
}

/**
 * 创建元数据管理器实例
 */
export function createMetadataManager(configManager?: ConfigManager): ToolMetadataManager {
  return new ToolMetadataManager(configManager);
}
