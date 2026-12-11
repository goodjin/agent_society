// @ts-nocheck
/**
 * 工具版本迁移模块
 *
 * 【职责】
 * - 管理工具版本间的迁移路径
 * - 提供参数转换功能
 * - 检查版本兼容性
 * - 发出废弃警告
 *
 * 【设计原则】
 * - 向后兼容优先
 * - 平滑版本迁移
 * - 清晰的废弃警告
 * - 完整的迁移指南
 */

import { ToolVersion, compareVersions, VersionComparison, parseVersion, stringifyVersion } from './tool_versioning.js';
import { StandardizedToolDescription } from './tool_description.js';

/**
 * 迁移函数类型
 */
export type MigrationFunction = (params: Record<string, any>) => Record<string, any>;

/**
 * 工具版本迁移定义
 */
export interface ToolMigration {
  /** 工具名称 */
  toolName: string;
  /** 源版本 */
  fromVersion: string;
  /** 目标版本 */
  toVersion: string;
  /** 迁移函数 */
  migrate: MigrationFunction;
  /** 迁移描述 */
  description?: string;
  /** 是否为破坏性变更 */
  breaking?: boolean;
  /** 迁移日期 */
  migratedAt?: string;
}

/**
 * 兼容性检查结果
 */
export interface CompatibilityResult {
  /** 是否兼容 */
  compatible: boolean;
  /** 源版本 */
  fromVersion: string;
  /** 目标版本 */
  toVersion: string;
  /** 兼容性级别 */
  level: 'full' | 'partial' | 'none';
  /** 不兼容的原因 */
  reasons?: string[];
  /** 迁移建议 */
  suggestions?: string[];
}

/**
 * 废弃信息
 */
export interface DeprecationInfo {
  /** 工具名称 */
  toolName: string;
  /** 废弃的版本 */
  version: string;
  /** 废弃日期 */
  deprecatedAt: string;
  /** 计划移除日期 */
  removeAt?: string;
  /** 替代版本 */
  alternativeVersion?: string;
  /** 废弃原因 */
  reason?: string;
  /** 迁移指南 */
  migrationGuide?: string;
}

/**
 * 工具迁移器
 *
 * 负责管理工具版本间的迁移逻辑，提供参数转换和兼容性检查。
 */
export class ToolMigrator {
  private migrations: Map<string, ToolMigration[]> = new Map();
  private deprecations: Map<string, DeprecationInfo[]> = new Map();

  /**
   * 注册迁移路径
   *
   * @param migration - 迁移定义
   */
  registerMigration(migration: ToolMigration): void {
    const key = this.getMigrationKey(migration.toolName, migration.fromVersion, migration.toVersion);

    const toolMigrations = this.migrations.get(migration.toolName) || [];
    toolMigrations.push(migration);
    this.migrations.set(migration.toolName, toolMigrations);
  }

  /**
   * 执行参数迁移
   *
   * @param toolName - 工具名称
   * @param params - 原始参数
   * @param fromVersion - 源版本
   * @param toVersion - 目标版本
   * @returns 迁移后的参数
   * @throws {Error} 如果找不到迁移路径
   */
  migrateParams(
    toolName: string,
    params: Record<string, any>,
    fromVersion: string,
    toVersion: string
  ): Record<string, any> {
    // 如果版本相同，直接返回
    if (fromVersion === toVersion) {
      return params;
    }

    // 查找直接迁移路径
    const migration = this.findMigration(toolName, fromVersion, toVersion);

    if (migration) {
      console.warn(`[ToolMigration] 迁移 ${toolName} 从 ${fromVersion} 到 ${toVersion}`);
      return migration.migrate(params);
    }

    // 尝试通过中间版本迁移
    const migratedParams = this.migrateThroughIntermediates(
      toolName,
      params,
      fromVersion,
      toVersion
    );

    if (migratedParams !== null) {
      return migratedParams;
    }

    throw new Error(
      `找不到从 ${fromVersion} 到 ${toVersion} 的迁移路径: ${toolName}`
    );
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
  ): CompatibilityResult {
    const from = parseVersion(fromVersion);
    const to = parseVersion(toVersion);

    const comparison = compareVersions(from, to);

    // 版本相同
    if (comparison === VersionComparison.EQUAL) {
      return {
        compatible: true,
        fromVersion,
        toVersion,
        level: 'full'
      };
    }

    // 目标版本更新 (from < to)
    if (comparison === VersionComparison.LESS) {
      return this.checkUpgradeCompatibility(toolName, from, to);
    }

    // 目标版本更旧 (from > to)
    if (comparison === VersionComparison.GREATER) {
      return {
        compatible: false,
        fromVersion,
        toVersion,
        level: 'none',
        reasons: ['目标版本比源版本更旧'],
        suggestions: ['请升级到更新版本']
      };
    }

    // 不应该到达这里
    return {
      compatible: true,
      fromVersion,
      toVersion,
      level: 'full'
    };
  }

  /**
   * 注册工具废弃信息
   *
   * @param deprecation - 废弃信息
   */
  registerDeprecation(deprecation: DeprecationInfo): void {
    const deprecations = this.deprecations.get(deprecation.toolName) || [];
    deprecations.push(deprecation);
    this.deprecations.set(deprecation.toolName, deprecations);
  }

  /**
   * 检查工具版本是否已废弃
   *
   * @param toolName - 工具名称
   * @param version - 版本号
   * @returns 废弃信息，如果未废弃则返回 null
   */
  checkDeprecation(toolName: string, version: string): DeprecationInfo | null {
    const deprecations = this.deprecations.get(toolName) || [];

    for (const dep of deprecations) {
      const depVersion = parseVersion(dep.version);
      const targetVersion = parseVersion(version);

      if (compareVersions(depVersion, targetVersion) === VersionComparison.EQUAL) {
        return dep;
      }
    }

    return null;
  }

  /**
   * 发出废弃警告
   *
   * @param toolName - 工具名称
   * @param version - 版本号
   */
  emitDeprecationWarning(toolName: string, version: string): void {
    const deprecation = this.checkDeprecation(toolName, version);

    if (!deprecation) {
      return;
    }

    const lines: string[] = [];
    lines.push(`⚠️  [DEPRECATED] ${toolName} v${version}`);
    lines.push('');

    if (deprecation.reason) {
      lines.push(`原因: ${deprecation.reason}`);
    }

    if (deprecation.alternativeVersion) {
      lines.push(`请使用: v${deprecation.alternativeVersion}`);
    }

    if (deprecation.removeAt) {
      lines.push(`计划移除日期: ${deprecation.removeAt}`);
    }

    if (deprecation.migrationGuide) {
      lines.push('');
      lines.push('迁移指南:');
      lines.push(deprecation.migrationGuide);
    }

    console.warn(lines.join('\n'));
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
    const lines: string[] = [];

    lines.push(`# ${toolName} 迁移指南`);
    lines.push(`从 v${fromVersion} 迁移到 v${toVersion}`);
    lines.push('');

    const compatibility = this.checkCompatibility(toolName, fromVersion, toVersion);

    if (!compatibility.compatible) {
      lines.push('## ⚠️ 不兼容的变更');
      lines.push('');

      if (compatibility.reasons) {
        for (const reason of compatibility.reasons) {
          lines.push(`- ${reason}`);
        }
      }
      lines.push('');
    }

    // 查找迁移路径
    const migration = this.findMigration(toolName, fromVersion, toVersion);

    if (migration) {
      lines.push('## 迁移步骤');
      lines.push('');

      if (migration.description) {
        lines.push(migration.description);
        lines.push('');
      }

      if (migration.breaking) {
        lines.push('> **注意**: 这是一个破坏性变更，需要修改代码');
        lines.push('');
      }
    }

    // 参数迁移示例
    lines.push('## 参数变更');
    lines.push('');
    lines.push('### 旧版本 (v' + fromVersion + ')');
    lines.push('```typescript');
    lines.push('// 旧版本调用方式');
    lines.push('```');
    lines.push('');

    lines.push('### 新版本 (v' + toVersion + ')');
    lines.push('```typescript');
    lines.push('// 新版本调用方式');
    lines.push('```');
    lines.push('');

    if (compatibility.suggestions) {
      lines.push('## 建议');
      lines.push('');
      for (const suggestion of compatibility.suggestions) {
        lines.push(`- ${suggestion}`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }

  /**
   * 查找直接迁移路径
   */
  private findMigration(
    toolName: string,
    fromVersion: string,
    toVersion: string
  ): ToolMigration | null {
    const migrations = this.migrations.get(toolName) || [];

    for (const migration of migrations) {
      if (migration.fromVersion === fromVersion && migration.toVersion === toVersion) {
        return migration;
      }
    }

    return null;
  }

  /**
   * 通过中间版本迁移
   */
  private migrateThroughIntermediates(
    toolName: string,
    params: Record<string, any>,
    fromVersion: string,
    toVersion: string
  ): Record<string, any> | null {
    const migrations = this.migrations.get(toolName) || [];

    // 构建版本迁移图
    const graph = this.buildMigrationGraph(migrations);

    // 查找最短路径
    const path = this.findShortestPath(graph, fromVersion, toVersion);

    if (!path) {
      return null;
    }

    // 依次执行迁移
    let currentParams = params;
    for (let i = 0; i < path.length - 1; i++) {
      const from = path[i];
      const to = path[i + 1];

      const migration = this.findMigration(toolName, from, to);
      if (migration) {
        currentParams = migration.migrate(currentParams);
      }
    }

    return currentParams;
  }

  /**
   * 构建迁移图
   */
  private buildMigrationGraph(migrations: ToolMigration[]): Map<string, string[]> {
    const graph = new Map<string, string[]>();

    for (const migration of migrations) {
      const neighbors = graph.get(migration.fromVersion) || [];
      neighbors.push(migration.toVersion);
      graph.set(migration.fromVersion, neighbors);
    }

    return graph;
  }

  /**
   * 查找最短路径 (BFS)
   */
  private findShortestPath(
    graph: Map<string, string[]>,
    start: string,
    end: string
  ): string[] | null {
    if (start === end) {
      return [start];
    }

    const queue: { node: string; path: string[] }[] = [{ node: start, path: [start] }];
    const visited = new Set<string>([start]);

    while (queue.length > 0) {
      const { node, path } = queue.shift()!;

      const neighbors = graph.get(node) || [];
      for (const neighbor of neighbors) {
        if (neighbor === end) {
          return [...path, neighbor];
        }

        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push({
            node: neighbor,
            path: [...path, neighbor]
          });
        }
      }
    }

    return null;
  }

  /**
   * 检查升级兼容性
   */
  private checkUpgradeCompatibility(
    toolName: string,
    from: ToolVersion,
    to: ToolVersion
  ): CompatibilityResult {
    const reasons: string[] = [];
    const suggestions: string[] = [];

    // 主版本号变更通常意味着不兼容
    if (to.major > from.major) {
      reasons.push(`主版本号从 ${from.major} 升级到 ${to.major}，可能包含破坏性变更`);
      suggestions.push('请查看变更日志了解不兼容的变更');

      // 检查是否有迁移路径
      const hasMigration = this.findMigration(
        toolName,
        stringifyVersion(from),
        stringifyVersion(to)
      );

      if (hasMigration) {
        suggestions.push('存在自动迁移路径，建议使用迁移工具');
      }

      return {
        compatible: false,
        fromVersion: stringifyVersion(from),
        toVersion: stringifyVersion(to),
        level: 'none',
        reasons,
        suggestions
      };
    }

    // 次版本号变更或补丁号变更都是兼容的
    // (因为主版本号相同，且目标版本更新)
    return {
      compatible: true,
      fromVersion: stringifyVersion(from),
      toVersion: stringifyVersion(to),
      level: 'full'
    };
  }

  /**
   * 生成迁移键
   */
  private getMigrationKey(toolName: string, fromVersion: string, toVersion: string): string {
    return `${toolName}:${fromVersion}:${toVersion}`;
  }

  /**
   * 获取所有已注册的迁移
   */
  getAllMigrations(): ToolMigration[] {
    const all: ToolMigration[] = [];
    for (const migrations of this.migrations.values()) {
      all.push(...migrations);
    }
    return all;
  }

  /**
   * 获取所有已注册的废弃信息
   */
  getAllDeprecations(): DeprecationInfo[] {
    const all: DeprecationInfo[] = [];
    for (const deprecations of this.deprecations.values()) {
      all.push(...deprecations);
    }
    return all;
  }

  /**
   * 清除所有数据
   */
  clear(): void {
    this.migrations.clear();
    this.deprecations.clear();
  }
}

/**
 * 常用迁移函数工厂
 */
export class MigrationFunctions {
  /**
   * 参数重命名迁移
   *
   * @param oldName - 旧参数名
   * @param newName - 新参数名
   * @returns 迁移函数
   */
  static renameParameter(oldName: string, newName: string): MigrationFunction {
    return (params: Record<string, any>) => {
      const newParams = { ...params };

      if (oldName in newParams) {
        newParams[newName] = newParams[oldName];
        delete newParams[oldName];
      }

      return newParams;
    };
  }

  /**
   * 参数类型转换迁移
   *
   * @param paramName - 参数名
   * @param converter - 转换函数
   * @returns 迁移函数
   */
  static convertParameter(
    paramName: string,
    converter: (value: any) => any
  ): MigrationFunction {
    return (params: Record<string, any>) => {
      const newParams = { ...params };

      if (paramName in newParams) {
        newParams[paramName] = converter(newParams[paramName]);
      }

      return newParams;
    };
  }

  /**
   * 添加默认值迁移
   *
   * @param paramName - 参数名
   * @param defaultValue - 默认值
   * @returns 迁移函数
   */
  static addDefaultValue(paramName: string, defaultValue: any): MigrationFunction {
    return (params: Record<string, any>) => {
      const newParams = { ...params };

      if (!(paramName in newParams)) {
        newParams[paramName] = defaultValue;
      }

      return newParams;
    };
  }

  /**
   * 移除参数迁移
   *
   * @param paramName - 要移除的参数名
   * @returns 迁移函数
   */
  static removeParameter(paramName: string): MigrationFunction {
    return (params: Record<string, any>) => {
      const newParams = { ...params };
      delete newParams[paramName];
      return newParams;
    };
  }

  /**
   * 拆分参数迁移
   *
   * @param oldName - 旧参数名
   * @param newNames - 新参数名数组
   * @param splitter - 拆分函数
   * @returns 迁移函数
   */
  static splitParameter(
    oldName: string,
    newNames: string[],
    splitter: (value: any) => any[]
  ): MigrationFunction {
    return (params: Record<string, any>) => {
      const newParams = { ...params };

      if (oldName in newParams) {
        const values = splitter(newParams[oldName]);
        delete newParams[oldName];

        newNames.forEach((name, index) => {
          if (index < values.length) {
            newParams[name] = values[index];
          }
        });
      }

      return newParams;
    };
  }

  /**
   * 合并参数迁移
   *
   * @param oldNames - 旧参数名数组
   * @param newName - 新参数名
   * @param merger - 合并函数
   * @returns 迁移函数
   */
  static mergeParameters(
    oldNames: string[],
    newName: string,
    merger: (...values: any[]) => any
  ): MigrationFunction {
    return (params: Record<string, any>) => {
      const newParams = { ...params };

      const values = oldNames.map(name => newParams[name]).filter(v => v !== undefined);

      if (values.length === oldNames.length) {
        newParams[newName] = merger(...values);
        oldNames.forEach(name => delete newParams[name]);
      }

      return newParams;
    };
  }
}
