// @ts-nocheck
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { mkdir, rm, readFile } from "node:fs/promises";
import path from "node:path";
import { ArtifactVersionControl } from "../../../src/platform/services/artifact/version_control.ts";
import { DependencyGraph } from "../../../src/platform/services/artifact/dependency_graph.ts";
import { DeltaStorage } from "../../../src/platform/services/artifact/delta_storage.ts";
import { VersionQuery } from "../../../src/platform/services/artifact/version_query.ts";

describe("Artifact Version Control", () => {
  let testDir;
  let versionControl;
  let dependencyGraph;
  let deltaStorage;
  let versionQuery;

  beforeEach(async () => {
    // 创建临时测试目录
    testDir = path.join(process.cwd(), "test-temp", `test-${Date.now()}`);
    await mkdir(testDir, { recursive: true });

    // 初始化组件
    versionControl = new ArtifactVersionControl({
      baseDir: path.join(testDir, "versions")
    });

    dependencyGraph = new DependencyGraph();

    deltaStorage = new DeltaStorage({
      baseDir: path.join(testDir, "deltas")
    });

    versionQuery = new VersionQuery(versionControl);

    await versionControl.ensureReady();
    await deltaStorage.ensureReady();
  });

  afterEach(async () => {
    // 清理测试目录
    try {
      await rm(testDir, { recursive: true, force: true });
    } catch (err) {
      // 忽略清理错误
    }
  });

  describe("Version Control", () => {
    it("应该创建新版本", async () => {
      const artifactId = "test-artifact-1";
      const content = { message: "Hello, World!" };

      const version = await versionControl.createVersion(artifactId, content, {
        createdBy: "test-user",
        tags: ["initial", "test"]
      });

      expect(version).toBeDefined();
      expect(version.artifactId).toBe(artifactId);
      expect(version.version).toBe("0.0.1");
      expect(version.createdBy).toBe("test-user");
      expect(version.tags).toEqual(["initial", "test"]);
    });

    it("应该自动递增版本号", async () => {
      const artifactId = "test-artifact-2";

      const v1 = await versionControl.createVersion(artifactId, { v: 1 });
      expect(v1.version).toBe("0.0.1");

      const v2 = await versionControl.createVersion(artifactId, { v: 2 });
      expect(v2.version).toBe("0.0.2");

      const v3 = await versionControl.createVersion(artifactId, { v: 3 });
      expect(v3.version).toBe("0.0.3");
    });

    it("应该获取指定版本", async () => {
      const artifactId = "test-artifact-3";
      const content = { data: "test data" };

      await versionControl.createVersion(artifactId, content);
      const version = await versionControl.getVersion(artifactId, "0.0.1");

      expect(version).toBeDefined();
      expect(version.version).toBe("0.0.1");
      expect(version.content).toEqual(content);
    });

    it("应该获取版本历史", async () => {
      const artifactId = "test-artifact-4";

      await versionControl.createVersion(artifactId, { v: 1 });
      await versionControl.createVersion(artifactId, { v: 2 });
      await versionControl.createVersion(artifactId, { v: 3 });

      const history = await versionControl.getHistory(artifactId);

      expect(history).toHaveLength(3);
      expect(history[0].version).toBe("0.0.1");
      expect(history[1].version).toBe("0.0.2");
      expect(history[2].version).toBe("0.0.3");
    });

    it("应该比较版本", () => {
      expect(versionControl.compareVersions("1.0.0", "2.0.0")).toBe(-1);
      expect(versionControl.compareVersions("2.0.0", "1.0.0")).toBe(1);
      expect(versionControl.compareVersions("1.0.0", "1.0.0")).toBe(0);
      expect(versionControl.compareVersions("1.2.3", "1.2.4")).toBe(-1);
      expect(versionControl.compareVersions("1.2.4", "1.2.3")).toBe(1);
    });

    it("应该回滚到指定版本", async () => {
      const artifactId = "test-artifact-5";

      const v1 = await versionControl.createVersion(artifactId, { v: 1 });
      const v2 = await versionControl.createVersion(artifactId, { v: 2 });
      const v3 = await versionControl.createVersion(artifactId, { v: 3 });

      // 验证 getVersion 可以正确读取内容
      const retrievedV1 = await versionControl.getVersion(artifactId, "0.0.1");
      expect(retrievedV1).toBeDefined();
      expect(retrievedV1.content).toBeDefined();

      // 回滚到 v1
      const rollback = await versionControl.rollback(artifactId, "0.0.1");

      expect(rollback).toBeDefined();
      expect(rollback.version).toBe("0.0.4");
      expect(rollback.content).toBeDefined();
      expect(rollback.content).toEqual({ v: 1 });
      expect(rollback.tags).toContain("rollback");
    });

    it("应该删除非当前版本", async () => {
      const artifactId = "test-artifact-6";

      await versionControl.createVersion(artifactId, { v: 1 });
      await versionControl.createVersion(artifactId, { v: 2 });
      await versionControl.createVersion(artifactId, { v: 3 });

      // 删除中间版本
      await versionControl.deleteVersion(artifactId, "0.0.2");

      const history = await versionControl.getHistory(artifactId);
      expect(history).toHaveLength(2); // 应该只剩余 2 个版本
    });

    it("不能删除当前版本", async () => {
      const artifactId = "test-artifact-7";

      await versionControl.createVersion(artifactId, { v: 1 });

      await expect(versionControl.deleteVersion(artifactId, "0.0.1")).rejects.toThrow("不能删除当前版本");
    });
  });

  describe("Dependency Graph", () => {
    it("应该添加依赖关系", () => {
      dependencyGraph.addDependency("artifact-a", {
        artifactId: "artifact-b",
        versionRange: "^1.0.0",
        optional: false
      });

      const deps = dependencyGraph.getDependencies("artifact-a");
      expect(deps).toHaveLength(1);
      expect(deps[0].artifactId).toBe("artifact-b");
    });

    it("应该检测循环依赖", () => {
      dependencyGraph.addDependency("a", { artifactId: "b", versionRange: "1.0.0", optional: false });
      dependencyGraph.addDependency("b", { artifactId: "c", versionRange: "1.0.0", optional: false });
      dependencyGraph.addDependency("c", { artifactId: "a", versionRange: "1.0.0", optional: false });

      const cycles = dependencyGraph.detectCycles();
      expect(cycles.length).toBeGreaterThan(0);
    });

    it("应该进行拓扑排序", () => {
      dependencyGraph.addDependency("c", { artifactId: "b", versionRange: "1.0.0", optional: false });
      dependencyGraph.addDependency("b", { artifactId: "a", versionRange: "1.0.0", optional: false });

      const order = dependencyGraph.topologicalSort();

      expect(order).toContain("a");
      expect(order).toContain("b");
      expect(order).toContain("c");

      // 验证依赖关系：a 不依赖任何人，b 依赖 a，c 依赖 b
      // 拓扑排序返回的是处理顺序（c 最先处理，a 最后处理）
      const indexA = order.indexOf("a");
      const indexB = order.indexOf("b");
      const indexC = order.indexOf("c");

      expect(indexA).toBeGreaterThanOrEqual(0);
      expect(indexB).toBeGreaterThanOrEqual(0);
      expect(indexC).toBeGreaterThanOrEqual(0);

      // c 应该在 b 前面（c 先处理）
      expect(indexC).toBeLessThan(indexB);
      // b 应该在 a 前面（b 先处理）
      expect(indexB).toBeLessThan(indexA);

      // 验证没有循环依赖
      expect(order.length).toBe(3);
    });

    it("应该检测依赖冲突", () => {
      dependencyGraph.addDependency("a", { artifactId: "lib", versionRange: "^1.0.0", optional: false });
      dependencyGraph.addDependency("b", { artifactId: "lib", versionRange: "^2.0.0", optional: false });

      const conflicts = dependencyGraph.detectConflicts();
      expect(conflicts.length).toBeGreaterThan(0);
      expect(conflicts[0].artifactId).toBe("lib");
    });

    it("应该获取反向依赖", () => {
      dependencyGraph.addDependency("a", { artifactId: "lib", versionRange: "1.0.0", optional: false });
      dependencyGraph.addDependency("b", { artifactId: "lib", versionRange: "1.0.0", optional: false });

      const reverseDeps = dependencyGraph.getReverseDependencies("lib");
      expect(reverseDeps).toHaveLength(2);
    });

    it("应该检查是否可以安全删除", () => {
      dependencyGraph.addDependency("a", { artifactId: "lib", versionRange: "1.0.0", optional: false });

      expect(dependencyGraph.canSafelyDelete("lib")).toBe(false);
      expect(dependencyGraph.canSafelyDelete("unknown")).toBe(true);
    });
  });

  describe("Delta Storage", () => {
    it("应该计算差异", () => {
      const oldContent = { a: 1, b: 2, c: 3 };
      const newContent = { a: 1, b: 20, d: 4 };

      const diff = deltaStorage.computeDiff(oldContent, newContent);

      expect(diff).toBeDefined();
      expect(diff.length).toBeGreaterThan(0);

      // 应该有 b 的替换操作
      const replaceOp = diff.find(op => op.type === "replace" && op.path === "b");
      expect(replaceOp).toBeDefined();
      expect(replaceOp.oldValue).toBe(2);
      expect(replaceOp.value).toBe(20);

      // 应该有 c 的删除操作
      const removeOp = diff.find(op => op.type === "remove" && op.path === "c");
      expect(removeOp).toBeDefined();

      // 应该有 d 的添加操作
      const addOp = diff.find(op => op.type === "add" && op.path === "d");
      expect(addOp).toBeDefined();
    });

    it("应该应用差异", () => {
      const baseContent = { a: 1, b: 2 };
      const operations = [
        { type: "replace", path: "b", value: 20 },
        { type: "add", path: "c", value: 3 },
        { type: "remove", path: "a" }
      ];

      const delta = { operations };
      const result = deltaStorage.applyDelta(baseContent, delta);

      expect(result).toEqual({ b: 20, c: 3 });
    });

    it("应该保存和加载增量", async () => {
      const artifactId = "test-artifact-delta";
      const oldContent = { a: 1 };
      const newContent = { a: 1, b: 2 };

      const delta = await deltaStorage.saveDelta(
        artifactId,
        "0.0.1",
        "0.0.2",
        oldContent,
        newContent
      );

      expect(delta).toBeDefined();
      expect(delta.baseVersion).toBe("0.0.1");
      expect(delta.operations.length).toBeGreaterThan(0);

      const loaded = await deltaStorage.loadDelta(delta.deltaPath);
      expect(loaded.baseVersion).toBe("0.0.1");
    });

    it("应该进行内容去重", async () => {
      const content1 = { data: "same content" };
      const content2 = { data: "same content" };

      const stored1 = await deltaStorage.storeContent(content1);
      const stored2 = await deltaStorage.storeContent(content2);

      // 相同内容应该生成相同的哈希
      expect(stored1.hash).toBe(stored2.hash);
      expect(stored1.path).toBe(stored2.path);
    });

    it("应该存储和删除内容", async () => {
      const content = { data: "test" };

      // 存储两次相同的内容
      const { hash: hash1 } = await deltaStorage.storeContent(content);
      const { hash: hash2 } = await deltaStorage.storeContent(content);

      // 应该是相同的哈希
      expect(hash1).toBe(hash2);

      // 第一次删除应该减少引用计数
      let refCount = await deltaStorage.deleteContent(hash1);
      expect(refCount).toBeGreaterThan(0);

      // 第二次删除应该完全删除
      refCount = await deltaStorage.deleteContent(hash2);
      expect(refCount).toBe(0);
    });

    it("应该获取存储统计信息", async () => {
      await deltaStorage.storeContent({ data: "test1" });
      await deltaStorage.storeContent({ data: "test2" });

      const stats = await deltaStorage.getStats();

      expect(stats).toBeDefined();
      expect(stats.totalObjects).toBeGreaterThan(0);
    });
  });

  describe("Version Query", () => {
    beforeEach(async () => {
      // 创建一些测试版本
      const artifactId = "query-test";

      await versionControl.createVersion(artifactId, { v: "1.0.0" });
      await versionControl.createVersion(artifactId, { v: "1.1.0" });
      await versionControl.createVersion(artifactId, { v: "1.2.0" });
      await versionControl.createVersion(artifactId, { v: "2.0.0" });
    });

    it("应该精确匹配版本", async () => {
      const query = versionQuery.for("query-test");

      const version = await query.exact("0.0.2");

      expect(version).toBeDefined();
      expect(version.version).toBe("0.0.2");
    });

    it("应该范围查询版本", async () => {
      const query = versionQuery.for("query-test");

      const versions = await query.range(">=0.0.2 <0.0.4");

      expect(versions.length).toBeGreaterThanOrEqual(1);
    });

    it("应该获取最新版本", async () => {
      const query = versionQuery.for("query-test");

      const latest = await query.latest();

      expect(latest).toBeDefined();
      expect(latest.version).toBe("0.0.4");
    });

    it("应该按标签查询", async () => {
      const artifactId = "tag-test";

      await versionControl.createVersion(artifactId, { v: 1 }, { tags: ["stable"] });
      await versionControl.createVersion(artifactId, { v: 2 }, { tags: ["beta"] });

      const query = versionQuery.for(artifactId);
      const stableVersions = await query.byTag("stable");

      expect(stableVersions).toHaveLength(1);
      expect(stableVersions[0].tags).toContain("stable");
    });

    it("应该检查版本是否存在", async () => {
      const query = versionQuery.for("query-test");

      expect(await query.exists("0.0.1")).toBe(true);
      expect(await query.exists("9.9.9")).toBe(false);
    });

    it("应该获取版本列表", async () => {
      const query = versionQuery.for("query-test");

      const list = await query.list();

      expect(list).toBeDefined();
      expect(list.length).toBeGreaterThan(0);
    });

    it("应该获取版本数量", async () => {
      const query = versionQuery.for("query-test");

      const count = await query.count();

      expect(count).toBe(4);
    });
  });
});
