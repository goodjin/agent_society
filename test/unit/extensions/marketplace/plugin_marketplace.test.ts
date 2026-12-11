/**
 * Unit tests for Plugin Marketplace functionality
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { PluginPackageManager } from '../../../../src/platform/extensions/marketplace/plugin_package.js';
import { PluginRepositoryManager, RepositoryType } from '../../../../src/platform/extensions/marketplace/plugin_repository.js';
import { PluginInstaller } from '../../../../src/platform/extensions/marketplace/plugin_installer.js';
import { PluginMarketplaceSecurity } from '../../../../src/platform/extensions/marketplace/plugin_security.js';
import { PluginDocumentationGenerator } from '../../../../src/platform/extensions/marketplace/plugin_documentation.js';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('Plugin Package Manager', () => {
  let packageManager: PluginPackageManager;
  let tempDir: string;

  beforeEach(() => {
    packageManager = new PluginPackageManager();
    tempDir = mkdtempSync(path.join(tmpdir(), 'plugin-test-'));
  });

  afterEach(() => {
    try {
      rmdirSync(tempDir, { recursive: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('Package Validation', () => {
    it('should validate a correct plugin package', () => {
      const pkg = {
        name: 'test-plugin',
        version: '1.0.0',
        description: 'Test plugin',
        main: 'index.js',
        plugin: {
          id: 'test-plugin',
          displayName: 'Test Plugin',
          category: 'test',
          keywords: ['test'],
          permissions: []
        },
        dependencies: {},
        assets: [],
        checksum: 'abc123'
      };

      const result = packageManager.validatePackage(pkg);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject package with invalid version', () => {
      const pkg = {
        name: 'test-plugin',
        version: 'invalid',
        description: 'Test plugin',
        main: 'index.js',
        plugin: {
          id: 'test-plugin',
          displayName: 'Test Plugin',
          category: 'test'
        },
        dependencies: {},
        assets: [],
        checksum: 'abc123'
      };

      const result = packageManager.validatePackage(pkg);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('version'))).toBe(true);
    });

    it('should reject package without required fields', () => {
      const pkg = {
        name: 'test-plugin',
        version: '1.0.0',
        description: 'Test plugin'
      };

      const result = packageManager.validatePackage(pkg as any);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  describe('Package Info', () => {
    it('should extract package info correctly', () => {
      const pkg = {
        name: 'test-plugin',
        version: '1.0.0',
        description: 'Test plugin description',
        author: 'Test Author',
        main: 'index.js',
        plugin: {
          id: 'test-plugin',
          displayName: 'Test Plugin Display',
          category: 'test',
          keywords: ['test', 'example'],
          permissions: ['read:data']
        },
        dependencies: {},
        assets: [],
        checksum: 'abc123'
      };

      const info = packageManager.getPackageInfo(pkg);

      expect(info.name).toBe('test-plugin');
      expect(info.version).toBe('1.0.0');
      expect(info.displayName).toBe('Test Plugin Display');
      expect(info.description).toBe('Test plugin description');
      expect(info.author).toBe('Test Author');
      expect(info.category).toBe('test');
      expect(info.keywords).toEqual(['test', 'example']);
      expect(info.permissions).toEqual(['read:data']);
    });
  });
});

describe('Plugin Repository Manager', () => {
  let repoManager: PluginRepositoryManager;

  beforeEach(() => {
    repoManager = new PluginRepositoryManager();
  });

  describe('Repository Management', () => {
    it('should create a local repository by default', () => {
      const repos = repoManager.listRepositories();
      expect(repos.length).toBeGreaterThan(0);
      expect(repos.some(r => r.name === 'local' && r.type === RepositoryType.LOCAL)).toBe(true);
    });

    it('should add a new repository', () => {
      const result = repoManager.addRepository({
        name: 'test-repo',
        type: RepositoryType.REMOTE,
        url: 'https://example.com/plugins',
        enabled: true,
        priority: 10
      });

      expect(result.ok).toBe(true);

      const repos = repoManager.listRepositories();
      expect(repos.some(r => r.name === 'test-repo')).toBe(true);
    });

    it('should not add duplicate repository', () => {
      repoManager.addRepository({
        name: 'test-repo',
        type: RepositoryType.LOCAL,
        enabled: true,
        priority: 10
      });

      const result = repoManager.addRepository({
        name: 'test-repo',
        type: RepositoryType.LOCAL,
        enabled: true,
        priority: 10
      });

      expect(result.ok).toBe(false);
      expect(result.error).toContain('already exists');
    });

    it('should remove a repository', () => {
      repoManager.addRepository({
        name: 'test-repo',
        type: RepositoryType.REMOTE,
        enabled: true,
        priority: 10
      });

      const result = repoManager.removeRepository('test-repo');
      expect(result.ok).toBe(true);

      const repos = repoManager.listRepositories();
      expect(repos.some(r => r.name === 'test-repo')).toBe(false);
    });

    it('should not remove local repository', () => {
      const result = repoManager.removeRepository('local');
      expect(result.ok).toBe(false);
      expect(result.error).toContain('Cannot remove');
    });

    it('should enable and disable repositories', () => {
      repoManager.addRepository({
        name: 'test-repo',
        type: RepositoryType.REMOTE,
        enabled: true,
        priority: 10
      });

      const disableResult = repoManager.disableRepository('test-repo');
      expect(disableResult.ok).toBe(true);

      let repo = repoManager.getRepository('test-repo');
      expect(repo?.enabled).toBe(false);

      const enableResult = repoManager.enableRepository('test-repo');
      expect(enableResult.ok).toBe(true);

      repo = repoManager.getRepository('test-repo');
      expect(repo?.enabled).toBe(true);
    });
  });

  describe('Statistics', () => {
    it('should return repository statistics', () => {
      const stats = repoManager.getStats();

      expect(stats).toHaveProperty('totalRepositories');
      expect(stats).toHaveProperty('enabledRepositories');
      expect(stats).toHaveProperty('totalPlugins');
      expect(stats).toHaveProperty('installedPlugins');
      expect(stats).toHaveProperty('updatesAvailable');

      expect(stats.totalRepositories).toBeGreaterThan(0);
      expect(stats.enabledRepositories).toBeGreaterThan(0);
    });
  });
});

describe('Plugin Marketplace Security', () => {
  let security: PluginMarketplaceSecurity;

  beforeEach(() => {
    security = new PluginMarketplaceSecurity();
  });

  describe('Security Policy', () => {
    it('should have default security policy', () => {
      const policy = security.getPolicy();

      expect(policy).toHaveProperty('requireSignature');
      expect(policy).toHaveProperty('allowedSigners');
      expect(policy).toHaveProperty('blockedPlugins');
      expect(policy).toHaveProperty('maxCodeSize');
      expect(policy).toHaveProperty('disallowedPatterns');
      expect(policy).toHaveProperty('requireSandbox');
    });

    it('should update security policy', () => {
      security.updatePolicy({
        requireSignature: true,
        maxCodeSize: 5 * 1024 * 1024
      });

      const policy = security.getPolicy();
      expect(policy.requireSignature).toBe(true);
      expect(policy.maxCodeSize).toBe(5 * 1024 * 1024);
    });
  });

  describe('Vulnerability Database', () => {
    it('should add vulnerability to database', () => {
      security.addVulnerability('test-plugin', {
        type: 'vulnerability',
        severity: 'high',
        message: 'Test vulnerability',
        cve: 'CVE-2024-1234'
      });

      const vulns = security.getVulnerabilities('test-plugin');
      expect(vulns.length).toBe(1);
      expect(vulns[0].cve).toBe('CVE-2024-1234');
    });

    it('should return empty array for plugin without vulnerabilities', () => {
      const vulns = security.getVulnerabilities('nonexistent-plugin');
      expect(vulns).toEqual([]);
    });
  });

  describe('Policy Validation', () => {
    it('should validate plugin against policy', () => {
      const pkg = {
        name: 'test-plugin',
        version: '1.0.0',
        description: 'Test',
        main: 'index.js',
        plugin: {
          id: 'test-plugin',
          displayName: 'Test',
          category: 'test',
          keywords: [],
          permissions: []
        },
        dependencies: {},
        assets: [],
        checksum: 'abc123'
      };

      const result = security.validatePolicy(pkg);
      expect(result.ok).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject blocked plugin', () => {
      security.updatePolicy({
        blockedPlugins: ['blocked-plugin']
      });

      const pkg = {
        name: 'blocked-plugin',
        version: '1.0.0',
        description: 'Test',
        main: 'index.js',
        plugin: {
          id: 'blocked-plugin',
          displayName: 'Blocked',
          category: 'test',
          keywords: [],
          permissions: []
        },
        dependencies: {},
        assets: [],
        checksum: 'abc123'
      };

      const result = security.validatePolicy(pkg);
      expect(result.ok).toBe(false);
      expect(result.errors.some(e => e.includes('blocked'))).toBe(true);
    });

    it('should require signature when policy demands it', () => {
      security.updatePolicy({
        requireSignature: true
      });

      const pkg = {
        name: 'test-plugin',
        version: '1.0.0',
        description: 'Test',
        main: 'index.js',
        plugin: {
          id: 'test-plugin',
          displayName: 'Test',
          category: 'test',
          keywords: [],
          permissions: []
        },
        dependencies: {},
        assets: [],
        checksum: 'abc123'
      };

      const result = security.validatePolicy(pkg);
      expect(result.ok).toBe(false);
      expect(result.errors.some(e => e.includes('signature'))).toBe(true);
    });
  });
});

describe('Plugin Documentation Generator', () => {
  let generator: PluginDocumentationGenerator;

  beforeEach(() => {
    generator = new PluginDocumentationGenerator();
  });

  describe('Documentation Generation', () => {
    it('should generate documentation structure', async () => {
      const pkg = {
        name: 'test-plugin',
        version: '1.0.0',
        description: 'Test plugin for documentation',
        author: 'Test Author',
        license: 'MIT',
        main: 'index.js',
        plugin: {
          id: 'test-plugin',
          displayName: 'Test Plugin',
          category: 'test',
          keywords: ['test', 'docs'],
          permissions: ['read:data']
        },
        dependencies: { 'dep1': '^1.0.0' },
        assets: [],
        checksum: 'abc123'
      };

      const result = await generator.generate(pkg, '/fake/path');

      expect(result.ok).toBe(true);
      expect(result.documentation).toBeDefined();
      expect(result.documentation!.plugin.name).toBe('test-plugin');
      expect(result.documentation!.sections.length).toBeGreaterThan(0);
      expect(result.documentation!.apiDocs.length).toBeGreaterThan(0);
      expect(result.documentation!.examples.length).toBeGreaterThan(0);
    });

    it('should generate markdown documentation', async () => {
      const pkg = {
        name: 'test-plugin',
        version: '1.0.0',
        description: 'Test plugin',
        main: 'index.js',
        plugin: {
          id: 'test-plugin',
          displayName: 'Test Plugin',
          category: 'test',
          keywords: [],
          permissions: []
        },
        dependencies: {},
        assets: [],
        checksum: 'abc123'
      };

      const result = await generator.generateMarkdown(pkg, '/fake/path');

      expect(result.ok).toBe(true);
      expect(result.markdown).toBeDefined();
      expect(result.markdown).toContain('# test-plugin');
      expect(result.markdown).toContain('## Overview');
      expect(result.markdown).toContain('## Installation');
    });
  });
});
