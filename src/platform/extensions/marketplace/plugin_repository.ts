/**
 * Plugin Repository Management
 * Manages local and remote plugin repositories
 */

import { createNoopModuleLogger } from '../../utils/logger/logger.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { readdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { PluginPackage } from './plugin_package.js';

/**
 * Repository type
 */
export enum RepositoryType {
  LOCAL = 'local',
  REMOTE = 'remote'
}

/**
 * Repository configuration
 */
export interface RepositoryConfig {
  name: string;
  type: RepositoryType;
  url?: string;
  enabled: boolean;
  priority: number;
  lastSync?: number;
}

/**
 * Repository entry
 */
export interface RepositoryEntry {
  plugin: PluginPackage;
  repository: string;
  installed: boolean;
  installedVersion?: string;
  updateAvailable?: boolean;
  cachedAt?: number;
}

/**
 * Repository cache
 */
export interface RepositoryCache {
  plugins: Map<string, RepositoryEntry>;
  lastUpdate: number;
  size: number;
}

/**
 * Plugin Repository Manager
 * Manages plugin repositories (local and remote)
 */
export class PluginRepositoryManager {
  private repositories: Map<string, RepositoryConfig> = new Map();
  private cache: Map<string, RepositoryCache> = new Map();
  private localRepoPath: string;
  private cachePath: string;
  private log: ReturnType<typeof createNoopModuleLogger>;
  private readonly defaultCacheExpiry = 3600000; // 1 hour in ms

  constructor(options?: {
    logger?: any;
    localRepoPath?: string;
    cachePath?: string;
  }) {
    this.log = options?.logger ?? createNoopModuleLogger();
    this.localRepoPath = options?.localRepoPath ?? path.join(process.cwd(), '.plugins', 'repository');
    this.cachePath = options?.cachePath ?? path.join(process.cwd(), '.plugins', 'cache');

    // Ensure directories exist
    this.ensureDirectories();

    // Initialize with default local repository
    this.addRepository({
      name: 'local',
      type: RepositoryType.LOCAL,
      enabled: true,
      priority: 0
    });
  }

  /**
   * Add a repository
   */
  addRepository(config: RepositoryConfig): { ok: boolean; error?: string } {
    if (this.repositories.has(config.name)) {
      return { ok: false, error: `Repository ${config.name} already exists` };
    }

    this.repositories.set(config.name, config);
    this.cache.set(config.name, {
      plugins: new Map(),
      lastUpdate: 0,
      size: 0
    });

    void this.log.info('Repository added', { name: config.name, type: config.type });
    return { ok: true };
  }

  /**
   * Remove a repository
   */
  removeRepository(name: string): { ok: boolean; error?: string } {
    if (!this.repositories.has(name)) {
      return { ok: false, error: `Repository ${name} not found` };
    }

    if (name === 'local') {
      return { ok: false, error: 'Cannot remove local repository' };
    }

    this.repositories.delete(name);
    this.cache.delete(name);

    void this.log.info('Repository removed', { name });
    return { ok: true };
  }

  /**
   * Get repository configuration
   */
  getRepository(name: string): RepositoryConfig | null {
    return this.repositories.get(name) ?? null;
  }

  /**
   * List all repositories
   */
  listRepositories(): RepositoryConfig[] {
    return Array.from(this.repositories.values())
      .sort((a, b) => a.priority - b.priority);
  }

  /**
   * Enable a repository
   */
  enableRepository(name: string): { ok: boolean; error?: string } {
    const repo = this.repositories.get(name);
    if (!repo) {
      return { ok: false, error: `Repository ${name} not found` };
    }

    repo.enabled = true;
    void this.log.info('Repository enabled', { name });
    return { ok: true };
  }

  /**
   * Disable a repository
   */
  disableRepository(name: string): { ok: boolean; error?: string } {
    const repo = this.repositories.get(name);
    if (!repo) {
      return { ok: false, error: `Repository ${name} not found` };
    }

    if (name === 'local') {
      return { ok: false, error: 'Cannot disable local repository' };
    }

    repo.enabled = false;
    void this.log.info('Repository disabled', { name });
    return { ok: true };
  }

  /**
   * Sync repository cache
   */
  async syncRepository(name: string): Promise<{ ok: boolean; error?: string; pluginCount?: number }> {
    const repo = this.repositories.get(name);
    if (!repo) {
      return { ok: false, error: `Repository ${name} not found` };
    }

    if (!repo.enabled) {
      return { ok: false, error: `Repository ${name} is disabled` };
    }

    try {
      if (repo.type === RepositoryType.LOCAL) {
        const result = await this.syncLocalRepository();
        return result;
      } else if (repo.type === RepositoryType.REMOTE) {
        const result = await this.syncRemoteRepository(repo);
        return result;
      }

      return { ok: false, error: 'Unknown repository type' };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      void this.log.error('Failed to sync repository', { name, error: errorMessage });
      return { ok: false, error: errorMessage };
    }
  }

  /**
   * Sync all repositories
   */
  async syncAll(): Promise<{ synced: string[]; errors: Array<{ name: string; error: string }> }> {
    const synced: string[] = [];
    const errors: Array<{ name: string; error: string }> = [];

    for (const repo of this.repositories.values()) {
      if (!repo.enabled) {
        continue;
      }

      const result = await this.syncRepository(repo.name);
      if (result.ok) {
        synced.push(repo.name);
      } else {
        errors.push({ name: repo.name, error: result.error ?? 'Unknown error' });
      }
    }

    void this.log.info('Repository sync completed', {
      synced: synced.length,
      errors: errors.length
    });

    return { synced, errors };
  }

  /**
   * Search for plugins across all repositories
   */
  search(query: {
    keyword?: string;
    category?: string;
    author?: string;
    limit?: number;
  }): RepositoryEntry[] {
    const results: RepositoryEntry[] = [];
    const keyword = query.keyword?.toLowerCase();
    const limit = query.limit ?? 50;

    for (const [repoName, cache] of this.cache) {
      const repo = this.repositories.get(repoName);
      if (!repo || !repo.enabled) {
        continue;
      }

      for (const entry of cache.plugins.values()) {
        // Filter by keyword
        if (keyword) {
          const searchableText = [
            entry.plugin.name,
            entry.plugin.description,
            entry.plugin.plugin.displayName,
            ...entry.plugin.plugin.keywords
          ].join(' ').toLowerCase();

          if (!searchableText.includes(keyword)) {
            continue;
          }
        }

        // Filter by category
        if (query.category && entry.plugin.plugin.category !== query.category) {
          continue;
        }

        // Filter by author
        if (query.author && entry.plugin.author !== query.author) {
          continue;
        }

        results.push(entry);

        if (results.length >= limit) {
          break;
        }
      }

      if (results.length >= limit) {
        break;
      }
    }

    return results;
  }

  /**
   * Get plugin by name and version
   */
  getPlugin(name: string, version?: string): RepositoryEntry | null {
    for (const cache of this.cache.values()) {
      for (const entry of cache.plugins.values()) {
        if (entry.plugin.name === name) {
          if (!version || entry.plugin.version === version) {
            return entry;
          }
        }
      }
    }
    return null;
  }

  /**
   * List all plugins from all repositories
   */
  listPlugins(): RepositoryEntry[] {
    const plugins: RepositoryEntry[] = [];

    for (const [repoName, cache] of this.cache) {
      const repo = this.repositories.get(repoName);
      if (!repo || !repo.enabled) {
        continue;
      }

      for (const entry of cache.plugins.values()) {
        plugins.push(entry);
      }
    }

    return plugins;
  }

  /**
   * Get plugins by category
   */
  getPluginsByCategory(category: string): RepositoryEntry[] {
    return this.listPlugins().filter(
      entry => entry.plugin.plugin.category === category
    );
  }

  /**
   * Get all categories
   */
  getCategories(): string[] {
    const categories = new Set<string>();

    for (const cache of this.cache.values()) {
      for (const entry of cache.plugins.values()) {
        categories.add(entry.plugin.plugin.category);
      }
    }

    return Array.from(categories).sort();
  }

  /**
   * Update cache for a repository
   */
  updateCache(repoName: string, plugins: PluginPackage[]): void {
    const cache = this.cache.get(repoName);
    if (!cache) {
      return;
    }

    cache.plugins.clear();

    for (const plugin of plugins) {
      const entry: RepositoryEntry = {
        plugin,
        repository: repoName,
        installed: false,
        cachedAt: Date.now()
      };
      cache.plugins.set(`${plugin.name}@${plugin.version}`, entry);
    }

    cache.lastUpdate = Date.now();
    cache.size = cache.plugins.size;

    void this.log.info('Repository cache updated', {
      repository: repoName,
      pluginCount: plugins.length
    });
  }

  /**
   * Mark plugin as installed
   */
  markAsInstalled(name: string, version: string): void {
    for (const cache of this.cache.values()) {
      for (const [key, entry] of cache.plugins) {
        if (entry.plugin.name === name && entry.plugin.version === version) {
          entry.installed = true;
          entry.installedVersion = version;
        } else if (entry.plugin.name === name) {
          // Check for updates
          const current = parseVersion(version);
          const available = parseVersion(entry.plugin.version);
          if (compareVersions(current, available) < 0) {
            entry.updateAvailable = true;
          }
        }
      }
    }
  }

  /**
   * Mark plugin as uninstalled
   */
  markAsUninstalled(name: string): void {
    for (const cache of this.cache.values()) {
      for (const entry of cache.plugins.values()) {
        if (entry.plugin.name === name) {
          entry.installed = false;
          entry.installedVersion = undefined;
          entry.updateAvailable = false;
        }
      }
    }
  }

  /**
   * Clear repository cache
   */
  clearCache(repoName?: string): void {
    if (repoName) {
      const cache = this.cache.get(repoName);
      if (cache) {
        cache.plugins.clear();
        cache.lastUpdate = 0;
        cache.size = 0;
      }
      void this.log.info('Repository cache cleared', { repository: repoName });
    } else {
      for (const cache of this.cache.values()) {
        cache.plugins.clear();
        cache.lastUpdate = 0;
        cache.size = 0;
      }
      void this.log.info('All repository caches cleared');
    }
  }

  /**
   * Get repository statistics
   */
  getStats(): {
    totalRepositories: number;
    enabledRepositories: number;
    totalPlugins: number;
    installedPlugins: number;
    updatesAvailable: number;
  } {
    let totalPlugins = 0;
    let installedPlugins = 0;
    let updatesAvailable = 0;

    for (const [repoName, cache] of this.cache) {
      const repo = this.repositories.get(repoName);
      if (!repo || !repo.enabled) {
        continue;
      }

      for (const entry of cache.plugins.values()) {
        totalPlugins++;
        if (entry.installed) {
          installedPlugins++;
        }
        if (entry.updateAvailable) {
          updatesAvailable++;
        }
      }
    }

    return {
      totalRepositories: this.repositories.size,
      enabledRepositories: Array.from(this.repositories.values()).filter(r => r.enabled).length,
      totalPlugins,
      installedPlugins,
      updatesAvailable
    };
  }

  /**
   * Shutdown repository manager
   */
  async shutdown(): Promise<void> {
    this.cache.clear();
    this.repositories.clear();
    void this.log.info('Repository manager shut down');
  }

  /**
   * Sync local repository
   */
  private async syncLocalRepository(): Promise<{ ok: boolean; error?: string; pluginCount?: number }> {
    if (!existsSync(this.localRepoPath)) {
      mkdirSync(this.localRepoPath, { recursive: true });
      return { ok: true, pluginCount: 0 };
    }

    const plugins: PluginPackage[] = [];

    try {
      const entries = await readdir(this.localRepoPath, { withFileTypes: true });

      for (const entry of entries) {
        if (!entry.isDirectory()) {
          continue;
        }

        const pluginPath = path.join(this.localRepoPath, entry.name);
        const manifestPath = path.join(pluginPath, 'plugin.json');

        if (existsSync(manifestPath)) {
          try {
            const content = readFileSync(manifestPath, 'utf-8');
            const manifest: PluginPackage = JSON.parse(content);
            plugins.push(manifest);
          } catch (err) {
            void this.log.warn('Failed to read plugin manifest', {
              plugin: entry.name,
              error: err instanceof Error ? err.message : String(err)
            });
          }
        }
      }

      this.updateCache('local', plugins);

      void this.log.info('Local repository synced', { pluginCount: plugins.length });
      return { ok: true, pluginCount: plugins.length };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      return { ok: false, error: errorMessage };
    }
  }

  /**
   * Sync remote repository
   */
  private async syncRemoteRepository(repo: RepositoryConfig): Promise<{ ok: boolean; error?: string; pluginCount?: number }> {
    // For now, remote repositories are not implemented
    // This would involve HTTP requests to fetch plugin indexes
    void this.log.warn('Remote repository sync not implemented', { repository: repo.name });
    return { ok: true, pluginCount: 0 };
  }

  /**
   * Ensure required directories exist
   */
  private ensureDirectories(): void {
    if (!existsSync(this.localRepoPath)) {
      mkdirSync(this.localRepoPath, { recursive: true });
    }

    if (!existsSync(this.cachePath)) {
      mkdirSync(this.cachePath, { recursive: true });
    }
  }
}

/**
 * Parse semantic version
 */
function parseVersion(version: string): { major: number; minor: number; patch: number } {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)/);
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
 * Compare two versions
 * Returns -1 if v1 < v2, 0 if v1 == v2, 1 if v1 > v2
 */
function compareVersions(
  v1: { major: number; minor: number; patch: number },
  v2: { major: number; minor: number; patch: number }
): number {
  if (v1.major !== v2.major) {
    return v1.major < v2.major ? -1 : 1;
  }

  if (v1.minor !== v2.minor) {
    return v1.minor < v2.minor ? -1 : 1;
  }

  if (v1.patch !== v2.patch) {
    return v1.patch < v2.patch ? -1 : 1;
  }

  return 0;
}
