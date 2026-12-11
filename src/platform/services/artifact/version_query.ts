// @ts-nocheck
import { createNoopModuleLogger } from "../../utils/logger/logger.js";

/**
 * 语义化版本范围解析器
 * 支持 ^1.2.3, ~1.2.3, >=1.2.3, >1.2.3, <1.2.3, <=1.2.3, 1.2.3 - 2.3.4, *
 */
class SemverRange {
  constructor(range) {
    this.raw = range;
    this.requirements = this._parseRange(range);
  }

  /**
   * 解析版本范围
   */
  _parseRange(range) {
    const requirements = [];

    // 空范围或 * 表示任意版本
    if (!range || range === "*" || range === "latest" || range === "any") {
      return [{ operator: ">=", version: "0.0.0" }];
    }

    // 解析多个范围（用 || 连接）
    const orRanges = range.split("||").map(r => r.trim());

    for (const orRange of orRanges) {
      // 解析连字符范围 1.2.3 - 2.3.4
      const hyphenMatch = orRange.match(/^(\d+\.\d+\.\d+)\s*-\s*(\d+\.\d+\.\d+)$/);
      if (hyphenMatch) {
        requirements.push({ operator: ">=", version: hyphenMatch[1] });
        requirements.push({ operator: "<=", version: hyphenMatch[2] });
        continue;
      }

      // 解析操作符范围 >=1.2.3, >1.2.3, <1.2.3, <=1.2.3, =1.2.3
      const operatorMatch = orRange.match(/^(>=|>|<=|<|=)?\s*(\d+\.\d+\.\d+)$/);
      if (operatorMatch) {
        const operator = operatorMatch[1] || "=";
        requirements.push({ operator, version: operatorMatch[2] });
        continue;
      }

      // 解析脱字符 ^1.2.3（兼容更新，不修改最左边的非零数字）
      const caretMatch = orRange.match(/^\^(\d+\.\d+\.\d+)$/);
      if (caretMatch) {
        const version = caretMatch[1].split(".").map(Number);
        if (version[0] === 0) {
          // 0.x.x: 只允许 patch 更新
          if (version[1] === 0) {
            requirements.push({ operator: ">=", version: caretMatch[1] });
            requirements.push({ operator: "<", version: `${version[0]}.${version[1]}.${version[2] + 1}` });
          } else {
            // 0.1.x: 允许 minor 更新
            requirements.push({ operator: ">=", version: caretMatch[1] });
            requirements.push({ operator: "<", version: `${version[0]}.${version[1] + 1}.0` });
          }
        } else {
          // 1.2.3: 允许 minor 和 patch 更新
          requirements.push({ operator: ">=", version: caretMatch[1] });
          requirements.push({ operator: "<", version: `${version[0] + 1}.0.0` });
        }
        continue;
      }

      // 解析波浪号 ~1.2.3（只允许 patch 更新）
      const tildeMatch = orRange.match(/^~(\d+\.\d+\.\d+)$/);
      if (tildeMatch) {
        const version = tildeMatch[1].split(".").map(Number);
        requirements.push({ operator: ">=", version: tildeMatch[1] });
        requirements.push({ operator: "<", version: `${version[0]}.${version[1]}.${version[2] + 1}` });
        continue;
      }

      // 如果都不匹配，当作精确匹配
      const simpleMatch = orRange.match(/^(\d+\.\d+\.\d+)$/);
      if (simpleMatch) {
        requirements.push({ operator: "=", version: simpleMatch[1] });
      }
    }

    return requirements;
  }

  /**
   * 测试版本是否满足范围
   */
  test(version) {
    const parsed = this._parseVersion(version);

    return this.requirements.every(req => {
      const reqVersion = this._parseVersion(req.version);

      switch (req.operator) {
        case "=":
          return this._compare(parsed, reqVersion) === 0;
        case ">":
          return this._compare(parsed, reqVersion) > 0;
        case ">=":
          return this._compare(parsed, reqVersion) >= 0;
        case "<":
          return this._compare(parsed, reqVersion) < 0;
        case "<=":
          return this._compare(parsed, reqVersion) <= 0;
        default:
          return false;
      }
    });
  }

  /**
   * 比较两个版本
   */
  _compare(v1, v2) {
    if (v1.major !== v2.major) {
      return v1.major - v2.major;
    }
    if (v1.minor !== v2.minor) {
      return v1.minor - v2.minor;
    }
    return v1.patch - v2.patch;
  }

  /**
   * 解析版本字符串
   */
  _parseVersion(versionStr) {
    const match = versionStr.match(/^(\d+)\.(\d+)\.(\d+)/);

    if (!match) {
      return { major: 0, minor: 0, patch: 0 };
    }

    return {
      major: parseInt(match[1], 10),
      minor: parseInt(match[2], 10),
      patch: parseInt(match[3], 10)
    };
  }

  /**
   * 获取最大满足版本
   */
  maxSatisfying(versions) {
    const satisfied = versions.filter(v => this.test(v));
    if (satisfied.length === 0) {
      return null;
    }

    return satisfied.sort((a, b) => {
      const va = this._parseVersion(a);
      const vb = this._parseVersion(b);
      return this._compare(vb, va);
    })[0];
  }
}

/**
 * 版本查询接口
 */
interface VersionQuery {
  exact(version: string): Promise<ArtifactVersion | null>;
  range(range: string): Promise<ArtifactVersion[]>;
  latest(preRelease?: boolean): Promise<ArtifactVersion | null>;
  compatible(version: string): Promise<ArtifactVersion[]>;
}

/**
 * 版本查询类
 * 提供语义化版本查询功能
 */
export class VersionQuery {
  constructor(versionControl, options = {}) {
    this.versionControl = versionControl;
    this.log = options.logger ?? createNoopModuleLogger();
  }

  /**
   * 为指定工件创建查询
   */
  for(artifactId) {
    return new ArtifactVersionQuery(artifactId, this.versionControl, this.log);
  }
}

/**
 * 工件版本查询类
 */
class ArtifactVersionQuery {
  constructor(artifactId, versionControl, log) {
    this.artifactId = artifactId;
    this.versionControl = versionControl;
    this.log = log;
    this._versionsCache = null;
  }

  /**
   * 获取所有版本（带缓存）
   */
  async _getAllVersions() {
    if (!this._versionsCache) {
      const history = await this.versionControl.getHistory(this.artifactId);
      this._versionsCache = history;
    }
    return this._versionsCache;
  }

  /**
   * 精确匹配版本
   */
  async exact(version) {
    const result = await this.versionControl.getVersion(this.artifactId, version);
    void this.log.debug("精确查询版本", { artifactId: this.artifactId, version, found: !!result });
    return result;
  }

  /**
   * 范围查询
   */
  async range(rangeStr) {
    const versions = await this._getAllVersions();
    const range = new SemverRange(rangeStr);

    const matched = [];
    for (const version of versions) {
      if (range.test(version.version)) {
        matched.push(version);
      }
    }

    void this.log.debug("范围查询版本", {
      artifactId: this.artifactId,
      range: rangeStr,
      count: matched.length
    });

    return matched;
  }

  /**
   * 获取最新版本
   */
  async latest(preRelease = false) {
    const versions = await this._getAllVersions();

    // 过滤预发布版本
    let filtered = versions;
    if (!preRelease) {
      filtered = versions.filter(v => !v.version.includes("-"));
    }

    if (filtered.length === 0) {
      return null;
    }

    // 找到最大的版本
    const sorted = filtered.sort((a, b) =>
      this.versionControl.compareVersions(b.version, a.version)
    );

    void this.log.debug("获取最新版本", {
      artifactId: this.artifactId,
      version: sorted[0].version
    });

    return sorted[0];
  }

  /**
   * 获取兼容版本（兼容更新）
   */
  async compatible(version) {
    const versions = await this._getAllVersions();
    const baseVersion = this.versionControl._parseVersion(version);

    const compatible = versions.filter(versionObj => {
      const parsedVersion = this.versionControl._parseVersion(versionObj.version);

      // 兼容规则：主版本号相同，次版本和补丁版本可以更新
      if (baseVersion.major === 0) {
        // 对于 0.x.x，只有次版本和补丁都相同才算兼容
        return parsedVersion.major === baseVersion.major &&
               parsedVersion.minor === baseVersion.minor;
      } else {
        // 对于 >=1.x.x，主版本相同即可
        return parsedVersion.major === baseVersion.major;
      }
    });

    void this.log.debug("获取兼容版本", {
      artifactId: this.artifactId,
      baseVersion: version,
      count: compatible.length
    });

    return compatible;
  }

  /**
   * 获取最大满足版本
   */
  async maxSatisfying(rangeStr) {
    const versions = await this._getAllVersions();
    const versionStrings = versions.map(v => v.version);
    const range = new SemverRange(rangeStr);

    const maxVersion = range.maxSatisfying(versionStrings);

    if (!maxVersion) {
      return null;
    }

    return await this.exact(maxVersion);
  }

  /**
   * 按标签查询版本
   */
  async byTag(tag) {
    const versions = await this._getAllVersions();

    const tagged = versions.filter(v => v.tags && v.tags.includes(tag));

    void this.log.debug("按标签查询版本", {
      artifactId: this.artifactId,
      tag,
      count: tagged.length
    });

    return tagged;
  }

  /**
   * 按时间范围查询版本
   */
  async byTimeRange(startTime, endTime) {
    const versions = await this._getAllVersions();

    const filtered = versions.filter(v => {
      const createdAt = v.createdAt.getTime();
      return createdAt >= startTime.getTime() && createdAt <= endTime.getTime();
    });

    void this.log.debug("按时间范围查询版本", {
      artifactId: this.artifactId,
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      count: filtered.length
    });

    return filtered;
  }

  /**
   * 获取版本列表（仅版本号）
   */
  async list() {
    const versions = await this._getAllVersions();
    return versions.map(v => v.version);
  }

  /**
   * 获取版本数量
   */
  async count() {
    const versions = await this._getAllVersions();
    return versions.length;
  }

  /**
   * 检查版本是否存在
   */
  async exists(version) {
    const v = await this.exact(version);
    return v !== null;
  }

  /**
   * 获取两个版本之间的所有版本
   */
  async between(fromVersion, toVersion) {
    const versions = await this._getAllVersions();

    const fromParsed = this.versionControl._parseVersion(fromVersion);
    const toParsed = this.versionControl._parseVersion(toVersion);

    const filtered = versions.filter(v => {
      const parsed = this.versionControl._parseVersion(v.version);
      return this._compare(parsed, fromParsed) >= 0 &&
             this._compare(parsed, toParsed) <= 0;
    });

    void this.log.debug("查询版本之间的版本", {
      artifactId: this.artifactId,
      fromVersion,
      toVersion,
      count: filtered.length
    });

    return filtered;
  }

  /**
   * 比较两个版本
   */
  _compare(v1, v2) {
    if (v1.major !== v2.major) {
      return v1.major - v2.major;
    }
    if (v1.minor !== v2.minor) {
      return v1.minor - v2.minor;
    }
    return v1.patch - v2.patch;
  }
}

export { SemverRange, ArtifactVersionQuery };
