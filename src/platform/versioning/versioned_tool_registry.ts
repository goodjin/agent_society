// @ts-nocheck
/**
 * 版本化工具注册表
 *
 * 【职责】
 * - 管理多版本工具的注册和存储
 * - 提供版本选择和获取功能
 * - 支持工具别名
 * - 集成版本管理、描述规范化和迁移功能
 *
 * 【设计原则】
 * - 支持多版本工具共存
 * - 版本选择透明化
 * - 自动处理废弃警告
 * - 提供统一的工具访问接口
 */

import type { ToolHandler } from '../../types/tool.js';
import {
  ToolVersion,
  ToolVersioning,
  VersionSelector,
  parseVersion,
  stringifyVersion
} from './tool_versioning.js';
import {
  StandardizedToolDescription,
  ToolDescriptionValidator,
  ToolDescriptionGenerator
} from './tool_description.js';
import { ToolMigrator, MigrationFunction } from './tool_migration.js';

/**
 * 版本化工具定义
 */
export interface VersionedTool {
  /** 工具名称 */
  name: string;
  /** 工具版本 */
  version: ToolVersion;
  /** 工具处理器 */
  handler: ToolHandler;
  /** 工具描述 */
  description?: StandardizedToolDescription;
  /** 是否已废弃 */
  deprecated?: boolean;
  /** 替代版本 */
  deprecatedBy?: string;
  /** 工具别名 */
  aliases?: string[];
  /** 元数据 */
  metadata?: Record<string, any>;
}

/**
 * 工具查询选项
 */
export interface ToolQueryOptions {
  /** 版本选择器 */
  version?: VersionSelector;
  /** 是否包含废弃工具 */
  includeDeprecated?: boolean;
  /** 是否仅返回稳定版本 */
  stableOnly?: boolean;
}

/**
 * 工具注册结果
 */
export interface ToolRegistrationResult {
  /** 是否成功 */
  success: boolean;
  /** 工具名称 */
  toolName: string;
  /** 版本 */
  version: string;
  /** 错误信息 */
  error?: string;
}

/**
 * 版本化工具注册表配置
 */
export interface VersionedToolRegistryConfig {
  /** 是否启用严格模式 */
  strict?: boolean;
  /** 是否允许预发布版本 */
  allowPreRelease?: boolean;
  /** 默认版本选择器 */
  defaultSelector?: VersionSelector;
  /** 是否自动验证描述 */
  autoValidateDescriptions?: boolean;
}

/**
 * 版本化工具注册表
 *
 * 管理多版本工具的注册、查询和调用。
 */
export class VersionedToolRegistry {
  private versioning: ToolVersioning;
  private migrator: ToolMigrator;
  private validator: ToolDescriptionValidator;
  private generator: ToolDescriptionGenerator;
  private config: Required<VersionedToolRegistryConfig>;

  /** 工具存储 Map<toolName, Map<versionString, VersionedTool>> */
  private tools: Map<string, Map<string, VersionedTool>>;

  /** 别名索引 Map<alias, {toolName, version}> */
  private aliasIndex: Map<string, { toolName: string; version: string }>;

  constructor(config: VersionedToolRegistryConfig = {}) {
    this.config = {
      strict: config.strict ?? false,
      allowPreRelease: config.allowPreRelease ?? true,
      defaultSelector: config.defaultSelector ?? 'latest',
      autoValidateDescriptions: config.autoValidateDescriptions ?? true
    };

    this.versioning = new ToolVersioning({
      strict: this.config.strict,
      allowPreRelease: this.config.allowPreRelease,
      defaultSelector: this.config.defaultSelector
    });

    this.migrator = new ToolMigrator();
    this.validator = new ToolDescriptionValidator();
    this.generator = new ToolDescriptionGenerator();

    this.tools = new Map();
    this.aliasIndex = new Map();
  }

  /**
   * 注册工具
   *
   * @param tool - 版本化工具
   * @returns 注册结果
   */
  registerTool(tool: VersionedTool): ToolRegistrationResult {
    const versionString = stringifyVersion(tool.version);

    // 验证工具描述
    if (this.config.autoValidateDescriptions && tool.description) {
      const validation = this.validator.validate(tool.description);
      if (!validation.valid) {
        const errorMessages = validation.errors.map(e => e.message).join(', ');
        if (this.config.strict) {
          return {
            success: false,
            toolName: tool.name,
            version: versionString,
            error: `工具描述验证失败: ${errorMessages}`
          };
        }
        console.warn(`[ToolRegistry] 工具描述验证警告: ${errorMessages}`);
      }
    }

    // 注册版本
    const versionRegistered = this.versioning.registerVersion(tool.name, tool.version);
    if (!versionRegistered) {
      return {
        success: false,
        toolName: tool.name,
        version: versionString,
        error: '版本注册失败（可能已存在）'
      };
    }

    // 存储工具
    if (!this.tools.has(tool.name)) {
      this.tools.set(tool.name, new Map());
    }

    const toolMap = this.tools.get(tool.name)!;
    toolMap.set(versionString, tool);

    // 注册别名
    if (tool.aliases) {
      for (const alias of tool.aliases) {
        this.aliasIndex.set(alias, {
          toolName: tool.name,
          version: versionString
        });
      }
    }

    // 如果工具已废弃，注册废弃信息
    if (tool.deprecated && tool.description) {
      this.migrator.registerDeprecation({
        toolName: tool.name,
        version: versionString,
        deprecatedAt: tool.description.updatedAt || new Date().toISOString(),
        alternativeVersion: tool.deprecatedBy,
        migrationGuide: tool.description.migrationGuide
      });
    }

    return {
      success: true,
      toolName: tool.name,
      version: versionString
    };
  }

  /**
   * 获取工具
   *
   * @param toolName - 工具名称或别名
   * @param options - 查询选项
   * @returns 工具或 null
   */
  getTool(toolName: string, options: ToolQueryOptions = {}): VersionedTool | null {
    const version = options.version ?? this.config.defaultSelector;

    // 检查是否是别名
    const aliasInfo = this.aliasIndex.get(toolName);
    const actualName = aliasInfo?.toolName || toolName;

    // 如果是别名且有指定版本，使用别名指向的版本
    const actualVersion = aliasInfo && !options.version ? aliasInfo.version : version;

    // 选择版本
    const selectedVersion = this.versioning.selectVersion(actualName, actualVersion);
    if (!selectedVersion) {
      return null;
    }

    const versionString = stringifyVersion(selectedVersion);

    // 获取工具
    const toolMap = this.tools.get(actualName);
    if (!toolMap) {
      return null;
    }

    const tool = toolMap.get(versionString);
    if (!tool) {
      return null;
    }

    // 检查废弃
    if (!options.includeDeprecated && tool.deprecated) {
      this.migrator.emitDeprecationWarning(tool.name, versionString);
    }

    // 检查稳定性
    if (options.stableOnly && tool.version.preRelease) {
      // 返回最新稳定版本
      const stableVersion = this.versioning.getStableVersion(actualName);
      if (stableVersion) {
        const stableVersionString = stringifyVersion(stableVersion);
        return toolMap.get(stableVersion.string) || null;
      }
    }

    return tool;
  }

  /**
   * 获取最新版本工具
   *
   * @param toolName - 工具名称
   * @returns 工具或 null
   */
  getLatestTool(toolName: string): VersionedTool | null {
    return this.getTool(toolName, { version: 'latest' });
  }

  /**
   * 获取稳定版本工具
   *
   * @param toolName - 工具名称
   * @returns 工具或 null
   */
  getStableTool(toolName: string): VersionedTool | null {
    return this.getTool(toolName, { version: 'stable' });
  }

  /**
   * 列出工具的所有版本
   *
   * @param toolName - 工具名称
   * @returns 版本列表
   */
  listVersions(toolName: string): string[] {
    const versions = this.versioning.getVersions(toolName);
    return versions.map(v => stringifyVersion(v));
  }

  /**
   * 检查工具是否存在
   *
   * @param toolName - 工具名称
   * @returns 是否存在
   */
  hasTool(toolName: string): boolean {
    return this.versioning.hasTool(toolName);
  }

  /**
   * 注册迁移路径
   *
   * @param toolName - 工具名称
   * @param fromVersion - 源版本
   * @param toVersion - 目标版本
   * @param migrate - 迁移函数
   */
  registerMigration(
    toolName: string,
    fromVersion: string,
    toVersion: string,
    migrate: MigrationFunction
  ): void {
    this.migrator.registerMigration({
      toolName,
      fromVersion,
      toVersion,
      migrate
    });
  }

  /**
   * 迁移工具调用参数
   *
   * @param toolName - 工具名称
   * @param params - 原始参数
   * @param fromVersion - 源版本
   * @param toVersion - 目标版本
   * @returns 迁移后的参数
   */
  migrateParams(
    toolName: string,
    params: Record<string, any>,
    fromVersion: string,
    toVersion: string
  ): Record<string, any> {
    return this.migrator.migrateParams(toolName, params, fromVersion, toVersion);
  }

  /**
   * 检查版本兼容性
   *
   * @param toolName - 工具名称
   * @param fromVersion - 源版本
   * @param toVersion - 目标版本
   * @returns 兼容性结果
   */
  checkCompatibility(
    toolName: string,
    fromVersion: string,
    toVersion: string
  ) {
    return this.migrator.checkCompatibility(toolName, fromVersion, toVersion);
  }

  /**
   * 生成工具文档
   *
   * @param toolName - 工具名称
   * @param version - 版本号
   * @returns Markdown 文档
   */
  generateToolDocumentation(toolName: string, version?: string): string | null {
    const tool = version
      ? this.getTool(toolName, { version })
      : this.getLatestTool(toolName);

    if (!tool || !tool.description) {
      return null;
    }

    return this.generator.generateMarkdown(tool.description);
  }

  /**
   * 生成迁移指南
   *
   * @param toolName - 工具名称
   * @param fromVersion - 源版本
   * @param toVersion - 目标版本
   * @returns 迁移指南 Markdown 文档
   */
  generateMigrationGuide(
    toolName: string,
    fromVersion: string,
    toVersion: string
  ): string {
    return this.migrator.generateMigrationGuide(toolName, fromVersion, toVersion);
  }

  /**
   * 列出所有工具
   *
   * @param options - 查询选项
   * @returns 工具名称列表
   */
  listTools(options: ToolQueryOptions = {}): string[] {
    const toolNames: string[] = [];

    for (const [toolName] of this.tools) {
      const tool = this.getTool(toolName, options);
      if (tool) {
        toolNames.push(toolName);
      }
    }

    return toolNames;
  }

  /**
   * 获取工具统计信息
   */
  getStats(): {
    toolCount: number;
    totalVersions: number;
    aliasCount: number;
  } {
    let totalVersions = 0;

    for (const toolMap of this.tools.values()) {
      totalVersions += toolMap.size;
    }

    const versionStats = this.versioning.getStats();

    return {
      toolCount: versionStats.toolCount,
      totalVersions,
      aliasCount: this.aliasIndex.size
    };
  }

  /**
   * 清除所有注册的工具
   */
  clear(): void {
    this.tools.clear();
    this.aliasIndex.clear();
    this.versioning.clear();
    this.migrator.clear();
  }

  /**
   * 导出工具注册表快照
   */
  exportSnapshot(): any {
    const snapshot: any = {
      version: '1.0.0',
      tools: {},
      aliases: {},
      migrations: this.migrator.getAllMigrations(),
      deprecations: this.migrator.getAllDeprecations()
    };

    for (const [toolName, toolMap] of this.tools) {
      snapshot.tools[toolName] = {};

      for (const [version, tool] of toolMap) {
        snapshot.tools[toolName][version] = {
          name: tool.name,
          version: stringifyVersion(tool.version),
          description: tool.description,
          deprecated: tool.deprecated,
          deprecatedBy: tool.deprecatedBy,
          aliases: tool.aliases,
          metadata: tool.metadata
          // 不导出 handler，因为它不可序列化
        };
      }
    }

    for (const [alias, info] of this.aliasIndex) {
      snapshot.aliases[alias] = info;
    }

    return snapshot;
  }
}
