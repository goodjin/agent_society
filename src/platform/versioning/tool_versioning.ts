// @ts-nocheck
/**
 * 工具版本管理模块
 *
 * 【职责】
 * - 定义工具版本类型
 * - 提供版本解析和比较功能
 * - 支持版本冲突检测
 * - 管理多版本工具
 *
 * 【设计原则】
 * - 遵循语义化版本规范 (Semantic Versioning 2.0.0)
 * - 支持预发布版本和构建元数据
 * - 提供高效的版本比较算法
 * - 支持版本范围选择
 */

/**
 * 工具版本接口
 *
 * 遵循 Semantic Versioning 2.0.0 规范
 * 格式: MAJOR.MINOR.PATCH-PRE+BUILD
 * 示例: 1.2.3-alpha.1+001
 */
export interface ToolVersion {
  /** 主版本号：不兼容的 API 修改 */
  major: number;
  /** 次版本号：向下兼容的功能性新增 */
  minor: number;
  /** 补丁号：向下兼容的问题修正 */
  patch: number;
  /** 预发布版本标识 (如 alpha, beta, rc) */
  preRelease?: string;
  /** 构建元数据 */
  build?: string;
}

/**
 * 版本比较结果
 */
export enum VersionComparison {
  /** v1 < v2 */
  LESS = -1,
  /** v1 == v2 */
  EQUAL = 0,
  /** v1 > v2 */
  GREATER = 1
}

/**
 * 版本选择器类型
 */
export type VersionSelector = string | ToolVersion | 'latest' | 'stable';

/**
 * 版本范围表达式
 *
 * 支持的格式:
 * - "1.2.3" - 精确版本
 * - ">=1.2.3" - 大于等于
 * - "^1.2.3" - 兼容版本 (~1.2.3 <= v < 2.0.0)
 * - "~1.2.3" - 补丁版本 (~1.2.3 <= v < 1.3.0)
 * - "1.2.3 - 2.0.0" - 版本范围
 */
export class VersionRange {
  constructor(public readonly expression: string) {}

  /**
   * 检查版本是否在范围内
   */
  matches(version: ToolVersion): boolean {
    // 精确版本
    const hasRangeOperators = [' ', '^', '~', '>', '<'].some(op => this.expression.includes(op));
    if (!hasRangeOperators) {
      const exact = parseVersion(this.expression);
      return compareVersions(exact, version) === VersionComparison.EQUAL;
    }

    // 兼容版本 (^1.2.3 => >=1.2.3 <2.0.0)
    if (this.expression.startsWith('^')) {
      const v = parseVersion(this.expression.slice(1));
      return (
        compareVersions(version, v) !== VersionComparison.LESS &&
        version.major === v.major
      );
    }

    // 补丁版本 (~1.2.3 => >=1.2.3 <1.3.0)
    if (this.expression.startsWith('~')) {
      const v = parseVersion(this.expression.slice(1));
      return (
        compareVersions(version, v) !== VersionComparison.LESS &&
        version.major === v.major &&
        version.minor === v.minor
      );
    }

    // 范围表达式 (>=1.2.3 <2.0.0)
    // TODO: 实现完整的范围解析

    return false;
  }
}

/**
 * 解析版本字符串
 *
 * @param versionString - 版本字符串 (如 "1.2.3-alpha.1+001")
 * @returns ToolVersion 对象
 * @throws {Error} 如果版本字符串格式无效
 */
export function parseVersion(versionString: string): ToolVersion {
  const versionRegex =
    /^(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z0-9.-]+))?(?:\+([a-zA-Z0-9.-]+))?$/;

  const match = versionString.match(versionRegex);
  if (!match) {
    throw new Error(`Invalid version string: ${versionString}`);
  }

  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    patch: parseInt(match[3], 10),
    preRelease: match[4],
    build: match[5]
  };
}

/**
 * 比较两个版本
 *
 * @param v1 - 版本1
 * @param v2 - 版本2
 * @returns 比较结果 (LESS | EQUAL | GREATER)
 */
export function compareVersions(v1: ToolVersion, v2: ToolVersion): VersionComparison {
  // 比较主版本号
  if (v1.major !== v2.major) {
    return v1.major > v2.major ? VersionComparison.GREATER : VersionComparison.LESS;
  }

  // 比较次版本号
  if (v1.minor !== v2.minor) {
    return v1.minor > v2.minor ? VersionComparison.GREATER : VersionComparison.LESS;
  }

  // 比较补丁号
  if (v1.patch !== v2.patch) {
    return v1.patch > v2.patch ? VersionComparison.GREATER : VersionComparison.LESS;
  }

  // 比较预发布版本
  // 有预发布标识的版本 < 无预发布标识的版本
  if (!v1.preRelease && v2.preRelease) {
    return VersionComparison.GREATER;
  }
  if (v1.preRelease && !v2.preRelease) {
    return VersionComparison.LESS;
  }

  if (v1.preRelease && v2.preRelease) {
    const preCompare = comparePreRelease(v1.preRelease, v2.preRelease);
    if (preCompare !== 0) {
      return preCompare > 0 ? VersionComparison.GREATER : VersionComparison.LESS;
    }
  }

  return VersionComparison.EQUAL;
}

/**
 * 比较预发布版本标识
 *
 * @param pre1 - 预发布标识1
 * @param pre2 - 预发布标识2
 * @returns 比较结果 (0: 相等, >0: pre1 > pre2, <0: pre1 < pre2)
 * @private
 */
function comparePreRelease(pre1: string, pre2: string): number {
  const parts1 = pre1.split('.');
  const parts2 = pre2.split('.');

  const maxLength = Math.max(parts1.length, parts2.length);

  for (let i = 0; i < maxLength; i++) {
    const p1 = parts1[i];
    const p2 = parts2[i];

    // 缺失的部分 < 存在的部分
    if (!p1 && p2) return -1;
    if (p1 && !p2) return 1;

    // 数字比较
    const num1 = parseInt(p1, 10);
    const num2 = parseInt(p2, 10);

    if (!isNaN(num1) && !isNaN(num2)) {
      if (num1 !== num2) return num1 - num2;
    } else {
      // 字符串比较
      const strCompare = p1.localeCompare(p2);
      if (strCompare !== 0) return strCompare;
    }
  }

  return 0;
}

/**
 * 将版本对象转换为字符串
 *
 * @param version - 版本对象
 * @returns 版本字符串
 */
export function stringifyVersion(version: ToolVersion): string {
  let result = `${version.major}.${version.minor}.${version.patch}`;

  if (version.preRelease) {
    result += `-${version.preRelease}`;
  }

  if (version.build) {
    result += `+${version.build}`;
  }

  return result;
}

/**
 * 检查版本是否为预发布版本
 *
 * @param version - 版本对象
 * @returns 是否为预发布版本
 */
export function isPreRelease(version: ToolVersion): boolean {
  return !!version.preRelease;
}

/**
 * 版本冲突类型
 */
export enum VersionConflictType {
  /** 版本号冲突 - 同一工具的同一版本被多次注册 */
  DUPLICATE_VERSION,
  /** API 不兼容 - 工具的参数或返回值发生不兼容变化 */
  API_INCOMPATIBLE,
  /** 描述冲突 - 工具描述与实际实现不匹配 */
  DESCRIPTION_MISMATCH
}

/**
 * 版本冲突信息
 */
export interface VersionConflict {
  /** 冲突类型 */
  type: VersionConflictType;
  /** 冲突的工具名称 */
  toolName: string;
  /** 冲突的版本 */
  version: ToolVersion;
  /** 冲突描述 */
  message: string;
  /** 建议的解决方案 */
  suggestion: string;
}

/**
 * 版本管理器配置
 */
export interface VersioningConfig {
  /** 是否启用严格模式 (严格模式下版本冲突会抛出异常) */
  strict?: boolean;
  /** 是否允许预发布版本 */
  allowPreRelease?: boolean;
  /** 默认版本选择策略 */
  defaultSelector?: VersionSelector;
}

/**
 * 工具版本管理器
 *
 * 负责管理工具的多个版本，处理版本注册、选择和冲突检测。
 */
export class ToolVersioning {
  private config: Required<VersioningConfig>;
  private versionMap: Map<string, ToolVersion[]>;

  constructor(config: VersioningConfig = {}) {
    this.config = {
      strict: config.strict ?? false,
      allowPreRelease: config.allowPreRelease ?? true,
      defaultSelector: config.defaultSelector ?? 'latest'
    };
    this.versionMap = new Map();
  }

  /**
   * 注册工具版本
   *
   * @param toolName - 工具名称
   * @param version - 工具版本
   * @returns 是否注册成功
   * @throws {Error} 严格模式下发生版本冲突时抛出异常
   */
  registerVersion(toolName: string, version: ToolVersion): boolean {
    const versions = this.versionMap.get(toolName) || [];

    // 检查版本是否已存在
    const exists = versions.some(v =>
      compareVersions(v, version) === VersionComparison.EQUAL
    );

    if (exists) {
      const conflict: VersionConflict = {
        type: VersionConflictType.DUPLICATE_VERSION,
        toolName,
        version,
        message: `版本 ${stringifyVersion(version)} 已存在`,
        suggestion: '请使用不同的版本号或更新现有版本'
      };

      if (this.config.strict) {
        throw new Error(conflict.message);
      }

      console.warn(`[VersionConflict] ${conflict.message}`);
      return false;
    }

    // 添加新版本
    versions.push(version);

    // 按版本号排序 (从高到低)
    versions.sort((a, b) => compareVersions(b, a));

    this.versionMap.set(toolName, versions);
    return true;
  }

  /**
   * 获取工具的所有版本
   *
   * @param toolName - 工具名称
   * @returns 版本列表 (从高到低排序)
   */
  getVersions(toolName: string): ToolVersion[] {
    return this.versionMap.get(toolName) || [];
  }

  /**
   * 选择版本
   *
   * @param toolName - 工具名称
   * @param selector - 版本选择器
   * @returns 选中的版本或 null
   */
  selectVersion(
    toolName: string,
    selector: VersionSelector = this.config.defaultSelector
  ): ToolVersion | null {
    const versions = this.getVersions(toolName);

    if (versions.length === 0) {
      return null;
    }

    // 获取最新版本
    if (selector === 'latest') {
      return versions[0];
    }

    // 获取最新稳定版本 (无 preRelease 标识)
    if (selector === 'stable') {
      return versions.find(v => !v.preRelease) || versions[0];
    }

    // 精确版本字符串
    if (typeof selector === 'string') {
      const target = parseVersion(selector);
      return versions.find(v =>
        compareVersions(v, target) === VersionComparison.EQUAL
      ) || null;
    }

    // 版本对象
    return versions.find(v =>
      compareVersions(v, selector) === VersionComparison.EQUAL
    ) || null;
  }

  /**
   * 获取最新版本
   *
   * @param toolName - 工具名称
   * @returns 最新版本或 null
   */
  getLatestVersion(toolName: string): ToolVersion | null {
    return this.selectVersion(toolName, 'latest');
  }

  /**
   * 获取最新稳定版本
   *
   * @param toolName - 工具名称
   * @returns 最新稳定版本或 null
   */
  getStableVersion(toolName: string): ToolVersion | null {
    return this.selectVersion(toolName, 'stable');
  }

  /**
   * 检查工具是否存在
   *
   * @param toolName - 工具名称
   * @returns 是否存在
   */
  hasTool(toolName: string): boolean {
    return this.versionMap.has(toolName) && this.getVersions(toolName).length > 0;
  }

  /**
   * 检测版本冲突
   *
   * @param toolName - 工具名称
   * @param newVersion - 新版本
   * @param existingVersions - 现有版本列表
   * @returns 冲突列表
   */
  detectConflicts(
    toolName: string,
    newVersion: ToolVersion,
    existingVersions?: ToolVersion[]
  ): VersionConflict[] {
    const versions = existingVersions || this.getVersions(toolName);
    const conflicts: VersionConflict[] = [];

    // 检查重复版本
    for (const v of versions) {
      if (compareVersions(v, newVersion) === VersionComparison.EQUAL) {
        conflicts.push({
          type: VersionConflictType.DUPLICATE_VERSION,
          toolName,
          version: newVersion,
          message: `版本 ${stringifyVersion(newVersion)} 已存在`,
          suggestion: '请使用不同的版本号'
        });
      }
    }

    return conflicts;
  }

  /**
   * 清除所有版本数据
   */
  clear(): void {
    this.versionMap.clear();
  }

  /**
   * 获取统计信息
   */
  getStats(): { toolCount: number; totalVersions: number } {
    let totalVersions = 0;

    for (const versions of this.versionMap.values()) {
      totalVersions += versions.length;
    }

    return {
      toolCount: this.versionMap.size,
      totalVersions
    };
  }
}
