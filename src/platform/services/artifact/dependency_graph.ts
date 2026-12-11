// @ts-nocheck
import { createNoopModuleLogger } from "../../utils/logger/logger.js";

/**
 * 依赖接口
 */
interface Dependency {
  artifactId: string;
  versionRange: string;
  optional: boolean;
}

/**
 * 依赖树节点
 */
interface DependencyTreeNode {
  artifactId: string;
  version: string;
  dependencies: DependencyTreeNode[];
  resolved: boolean;
}

/**
 * 依赖树接口
 */
interface DependencyTree {
  root: DependencyTreeNode;
  allNodes: Map<string, DependencyTreeNode>;
}

/**
 * 冲突解决结果
 */
interface ConflictResolution {
  conflicts: Array<{
    artifactId: string;
    requirements: string[];
  }>;
  resolution: Map<string, string>;
}

/**
 * 依赖图类
 * 负责管理工件之间的依赖关系
 */
export class DependencyGraph {
  constructor(options = {}) {
    this.edges = new Map(); // artifactId -> Dependency[]
    this.log = options.logger ?? createNoopModuleLogger();
  }

  /**
   * 添加依赖关系
   */
  addDependency(artifactId, dependency) {
    if (!this.edges.has(artifactId)) {
      this.edges.set(artifactId, []);
    }

    const deps = this.edges.get(artifactId);
    deps.push(dependency);

    void this.log.debug("添加依赖关系", {
      artifactId,
      dependsOn: dependency.artifactId,
      versionRange: dependency.versionRange
    });
  }

  /**
   * 移除依赖关系
   */
  removeDependency(artifactId, dependencyArtifactId) {
    if (!this.edges.has(artifactId)) {
      return;
    }

    const deps = this.edges.get(artifactId);
    const filtered = deps.filter(d => d.artifactId !== dependencyArtifactId);

    if (filtered.length < deps.length) {
      this.edges.set(artifactId, filtered);
      void this.log.debug("移除依赖关系", { artifactId, dependencyArtifactId });
    }
  }

  /**
   * 获取工件的所有直接依赖
   */
  getDependencies(artifactId) {
    return this.edges.get(artifactId) || [];
  }

  /**
   * 解析依赖树
   */
  resolveDependencies(artifactId, versionLookup = new Map()) {
    const allNodes = new Map();
    const visited = new Set();

    const resolve = (id, version = "latest") => {
      if (visited.has(id)) {
        return;
      }
      visited.add(id);

      const deps = this.edges.get(id) || [];
      const children = [];

      for (const dep of deps) {
        const resolvedVersion = this._resolveVersion(dep.versionRange, versionLookup);
        const childNode = {
          artifactId: dep.artifactId,
          version: resolvedVersion,
          dependencies: [],
          resolved: true
        };

        resolve(dep.artifactId, resolvedVersion);

        if (!allNodes.has(dep.artifactId)) {
          allNodes.set(dep.artifactId, childNode);
        }

        children.push(allNodes.get(dep.artifactId));
      }

      if (!allNodes.has(id)) {
        allNodes.set(id, {
          artifactId: id,
          version,
          dependencies: children,
          resolved: true
        });
      } else {
        allNodes.get(id).dependencies = children;
      }
    };

    resolve(artifactId);

    const tree = {
      root: allNodes.get(artifactId),
      allNodes
    };

    void this.log.debug("解析依赖树", {
      root: artifactId,
      nodeCount: allNodes.size
    });

    return tree;
  }

  /**
   * 检测循环依赖
   */
  detectCycles() {
    const cycles = [];
    const visited = new Set();
    const recursionStack = new Set();
    const path = [];

    const dfs = (node) => {
      visited.add(node);
      recursionStack.add(node);
      path.push(node);

      const deps = this.edges.get(node) || [];
      for (const dep of deps) {
        const depId = dep.artifactId;

        if (!visited.has(depId)) {
          if (dfs(depId)) {
            return true;
          }
        } else if (recursionStack.has(depId)) {
          // 找到循环
          const cycleStart = path.indexOf(depId);
          const cycle = path.slice(cycleStart);
          cycle.push(depId);
          cycles.push([...cycle]);
        }
      }

      recursionStack.delete(node);
      path.pop();
      return false;
    };

    for (const node of this.edges.keys()) {
      if (!visited.has(node)) {
        dfs(node);
      }
    }

    if (cycles.length > 0) {
      void this.log.warn("检测到循环依赖", { count: cycles.length, cycles });
    } else {
      void this.log.debug("未检测到循环依赖");
    }

    return cycles;
  }

  /**
   * 拓扑排序
   */
  topologicalSort() {
    const inDegree = new Map();
    const allNodes = new Set();

    // 初始化
    for (const [from, deps] of this.edges.entries()) {
      allNodes.add(from);
      if (!inDegree.has(from)) {
        inDegree.set(from, 0);
      }

      for (const dep of deps) {
        allNodes.add(dep.artifactId);
        inDegree.set(dep.artifactId, (inDegree.get(dep.artifactId) || 0) + 1);
      }
    }

    // 零入度队列
    const queue = [];
    for (const node of allNodes) {
      if (inDegree.get(node) === 0) {
        queue.push(node);
      }
    }

    // 拓扑排序
    const result = [];
    while (queue.length > 0) {
      const node = queue.shift();
      result.push(node);

      const deps = this.edges.get(node) || [];
      for (const dep of deps) {
        inDegree.set(dep.artifactId, inDegree.get(dep.artifactId) - 1);
        if (inDegree.get(dep.artifactId) === 0) {
          queue.push(dep.artifactId);
        }
      }
    }

    // 检查是否有环
    if (result.length !== allNodes.size) {
      void this.log.warn("拓扑排序失败：存在循环依赖");
      return [];
    }

    void this.log.debug("拓扑排序完成", { order: result });
    return result;
  }

  /**
   * 检测依赖冲突
   */
  detectConflicts() {
    const conflicts = [];
    const requirements = new Map(); // artifactId -> Set<versionRange>

    for (const [artifactId, deps] of this.edges.entries()) {
      for (const dep of deps) {
        if (!requirements.has(dep.artifactId)) {
          requirements.set(dep.artifactId, new Set());
        }
        requirements.get(dep.artifactId).add(dep.versionRange);
      }
    }

    // 检查每个依赖的版本范围是否冲突
    for (const [depId, ranges] of requirements.entries()) {
      if (ranges.size > 1) {
        const rangeArray = Array.from(ranges);
        conflicts.push({
          artifactId: depId,
          requirements: rangeArray
        });
      }
    }

    if (conflicts.length > 0) {
      void this.log.warn("检测到依赖冲突", { count: conflicts.length, conflicts });
    } else {
      void this.log.debug("未检测到依赖冲突");
    }

    return conflicts;
  }

  /**
   * 解析版本范围到具体版本
   */
  _resolveVersion(versionRange, versionLookup) {
    if (versionRange === "latest" || versionRange === "*") {
      return "latest";
    }

    // 简单的版本范围解析
    // 实际实现可以使用 semver 库
    const match = versionRange.match(/^(\d+)\.(\d+)\.(\d+)/);
    if (match) {
      return versionRange;
    }

    // 从查找表中获取版本
    if (versionLookup && versionLookup.has(versionRange)) {
      return versionLookup.get(versionRange);
    }

    return versionRange;
  }

  /**
   * 获取反向依赖（哪些工件依赖了指定的工件）
   */
  getReverseDependencies(artifactId) {
    const reverseDeps = [];

    for (const [from, deps] of this.edges.entries()) {
      for (const dep of deps) {
        if (dep.artifactId === artifactId) {
          reverseDeps.push({
            artifactId: from,
            optional: dep.optional
          });
        }
      }
    }

    void this.log.debug("获取反向依赖", {
      artifactId,
      count: reverseDeps.length
    });

    return reverseDeps;
  }

  /**
   * 检查工件是否可以被安全删除
   * （没有任何其他工件依赖它）
   */
  canSafelyDelete(artifactId) {
    const reverseDeps = this.getReverseDependencies(artifactId);
    const canDelete = reverseDeps.filter(d => !d.optional).length === 0;

    void this.log.debug("检查是否可安全删除", {
      artifactId,
      canDelete,
      reverseDeps: reverseDeps.length
    });

    return canDelete;
  }

  /**
   * 清除所有依赖关系
   */
  clear() {
    this.edges.clear();
    void this.log.debug("清除所有依赖关系");
  }

  /**
   * 获取图的统计信息
   */
  getStats() {
    let totalDeps = 0;
    for (const deps of this.edges.values()) {
      totalDeps += deps.length;
    }

    return {
      nodeCount: this.edges.size,
      edgeCount: totalDeps,
      avgDepsPerNode: this.edges.size > 0 ? totalDeps / this.edges.size : 0
    };
  }
}

export { Dependency, DependencyTreeNode, DependencyTree, ConflictResolution };
