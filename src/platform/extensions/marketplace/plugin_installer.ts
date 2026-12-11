/**
 * Plugin Installer
 * Handles plugin installation, updates, and uninstallation
 */

import { createNoopModuleLogger } from '../../utils/logger/logger.js';
import { existsSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile, writeFile, copyFile, mkdir, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { PluginPackage } from './plugin_package.js';
import type { PluginRepositoryManager } from './plugin_repository.js';

/**
 * Installation state
 */
enum InstallationState {
  PENDING = 'pending',
  DOWNLOADING = 'downloading',
  INSTALLING = 'installing',
  INSTALLED = 'installed',
  UPDATING = 'updating',
  UNINSTALLING = 'uninstalling',
  FAILED = 'failed',
  CANCELLED = 'cancelled'
}

/**
 * Installation progress
 */
export interface InstallationProgress {
  pluginId: string;
  version: string;
  state: InstallationState;
  progress: number; // 0-100
  message: string;
  error?: string;
}

/**
 * Installation options
 */
export interface InstallationOptions {
  force?: boolean;
  skipDependencies?: boolean;
  autoUpdate?: boolean;
}

/**
 * Installed plugin info
 */
interface InstalledPlugin {
  manifest: PluginPackage;
  installPath: string;
  installedAt: number;
  lastUpdated?: number;
  autoUpdate: boolean;
}

/**
 * Plugin Installer
 * Manages plugin installation, updates, and removal
 */
export class PluginInstaller {
  private installPath: string;
  private log: ReturnType<typeof createNoopModuleLogger>;
  private installed: Map<string, InstalledPlugin> = new Map();
  private installations: Map<string, InstallationProgress> = new Map();
  private registryPath: string;
  private repositoryManager: PluginRepositoryManager;

  constructor(
    repositoryManager: PluginRepositoryManager,
    options?: {
      logger?: any;
      installPath?: string;
      registryPath?: string;
    }
  ) {
    this.repositoryManager = repositoryManager;
    this.log = options?.logger ?? createNoopModuleLogger();
    this.installPath = options?.installPath ?? path.join(process.cwd(), '.plugins', 'installed');
    this.registryPath = options?.registryPath ?? path.join(this.installPath, 'registry.json');

    // Ensure directories exist
    this.ensureDirectories();

    // Load installed plugins registry
    this.loadRegistry();
  }

  /**
   * Install a plugin
   */
  async install(
    name: string,
    version?: string,
    options: InstallationOptions = {}
  ): Promise<{ ok: boolean; error?: string; installed?: string }> {
    const installId = `${name}@${version || 'latest'}`;

    // Check if already installing
    if (this.installations.has(installId)) {
      return { ok: false, error: 'Installation already in progress' };
    }

    // Create installation progress
    const progress: InstallationProgress = {
      pluginId: name,
      version: version || 'latest',
      state: InstallationState.PENDING,
      progress: 0,
      message: 'Initializing installation'
    };
    this.installations.set(installId, progress);

    try {
      // Find plugin in repository
      const entry = this.repositoryManager.getPlugin(name, version);
      if (!entry) {
        throw new Error(`Plugin ${name}${version ? `@${version}` : ''} not found in repositories`);
      }

      progress.message = 'Plugin found in repository';
      progress.progress = 10;

      // Check if already installed
      const existing = this.installed.get(name);
      if (existing && !options.force) {
        throw new Error(`Plugin ${name} is already installed (use --force to reinstall)`);
      }

      progress.state = InstallationState.INSTALLING;
      progress.message = 'Installing plugin';
      progress.progress = 20;

      // Resolve dependencies
      if (!options.skipDependencies) {
        progress.message = 'Resolving dependencies';
        progress.progress = 30;

        const depResult = await this.resolveDependencies(entry.plugin);
        if (!depResult.ok) {
          throw new Error(`Failed to resolve dependencies: ${depResult.error}`);
        }
      }

      // Install plugin files
      const pluginPath = path.join(this.installPath, name);
      await this.installPluginFiles(entry.plugin, pluginPath);

      progress.progress = 80;
      progress.message = 'Registering plugin';

      // Register plugin
      const installedPlugin: InstalledPlugin = {
        manifest: entry.plugin,
        installPath: pluginPath,
        installedAt: Date.now(),
        autoUpdate: options.autoUpdate ?? false
      };

      this.installed.set(name, installedPlugin);
      await this.saveRegistry();

      // Update repository cache
      this.repositoryManager.markAsInstalled(name, entry.plugin.version);

      progress.state = InstallationState.INSTALLED;
      progress.progress = 100;
      progress.message = 'Installation complete';

      void this.log.info('Plugin installed successfully', {
        name,
        version: entry.plugin.version
      });

      return { ok: true, installed: name };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);

      progress.state = InstallationState.FAILED;
      progress.error = errorMessage;
      progress.message = `Installation failed: ${errorMessage}`;

      void this.log.error('Plugin installation failed', {
        name,
        version,
        error: errorMessage
      });

      return { ok: false, error: errorMessage };
    } finally {
      // Clean up installation progress after delay
      setTimeout(() => {
        this.installations.delete(installId);
      }, 5000);
    }
  }

  /**
   * Update a plugin
   */
  async update(
    name: string,
    version?: string,
    options: InstallationOptions = {}
  ): Promise<{ ok: boolean; error?: string; updated?: string; fromVersion?: string; toVersion?: string }> {
    const installId = `${name}@${version || 'latest'}`;

    // Check if plugin is installed
    const existing = this.installed.get(name);
    if (!existing) {
      return { ok: false, error: `Plugin ${name} is not installed` };
    }

    // Create installation progress
    const progress: InstallationProgress = {
      pluginId: name,
      version: version || 'latest',
      state: InstallationState.PENDING,
      progress: 0,
      message: 'Initializing update'
    };
    this.installations.set(installId, progress);

    try {
      progress.message = 'Checking for updates';
      progress.progress = 10;

      // Find plugin update in repository
      const targetVersion = version || this.findLatestVersion(name);
      const entry = this.repositoryManager.getPlugin(name, targetVersion);

      if (!entry) {
        throw new Error(`Plugin ${name}@${targetVersion} not found in repositories`);
      }

      // Check if already up to date
      if (entry.plugin.version === existing.manifest.version) {
        return { ok: true, updated: name, fromVersion: existing.manifest.version, toVersion: existing.manifest.version };
      }

      progress.state = InstallationState.UPDATING;
      progress.message = 'Updating plugin';
      progress.progress = 20;

      const fromVersion = existing.manifest.version;
      const toVersion = entry.plugin.version;

      // Resolve dependencies
      if (!options.skipDependencies) {
        progress.message = 'Resolving dependencies';
        progress.progress = 30;

        const depResult = await this.resolveDependencies(entry.plugin);
        if (!depResult.ok) {
          throw new Error(`Failed to resolve dependencies: ${depResult.error}`);
        }
      }

      // Install updated plugin files
      await this.installPluginFiles(entry.plugin, existing.installPath);

      progress.progress = 80;
      progress.message = 'Registering update';

      // Update registry
      existing.manifest = entry.plugin;
      existing.lastUpdated = Date.now();
      await this.saveRegistry();

      // Update repository cache
      this.repositoryManager.markAsInstalled(name, entry.plugin.version);

      progress.state = InstallationState.INSTALLED;
      progress.progress = 100;
      progress.message = 'Update complete';

      void this.log.info('Plugin updated successfully', {
        name,
        fromVersion,
        toVersion
      });

      return { ok: true, updated: name, fromVersion, toVersion };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);

      progress.state = InstallationState.FAILED;
      progress.error = errorMessage;
      progress.message = `Update failed: ${errorMessage}`;

      void this.log.error('Plugin update failed', {
        name,
        error: errorMessage
      });

      return { ok: false, error: errorMessage };
    } finally {
      // Clean up installation progress after delay
      setTimeout(() => {
        this.installations.delete(installId);
      }, 5000);
    }
  }

  /**
   * Uninstall a plugin
   */
  async uninstall(name: string): Promise<{ ok: boolean; error?: string; uninstalled?: string }> {
    // Check if plugin is installed
    const existing = this.installed.get(name);
    if (!existing) {
      return { ok: false, error: `Plugin ${name} is not installed` };
    }

    try {
      // Remove plugin files
      if (existsSync(existing.installPath)) {
        await rm(existing.installPath, { recursive: true, force: true });
      }

      // Remove from registry
      this.installed.delete(name);
      await this.saveRegistry();

      // Update repository cache
      this.repositoryManager.markAsUninstalled(name);

      void this.log.info('Plugin uninstalled successfully', { name });

      return { ok: true, uninstalled: name };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      void this.log.error('Plugin uninstallation failed', {
        name,
        error: errorMessage
      });
      return { ok: false, error: errorMessage };
    }
  }

  /**
   * Get installation progress
   */
  getProgress(pluginId: string, version?: string): InstallationProgress | null {
    const installId = `${pluginId}@${version || 'latest'}`;
    return this.installations.get(installId) ?? null;
  }

  /**
   * List all installed plugins
   */
  listInstalled(): Array<{
    name: string;
    version: string;
    displayName: string;
    description: string;
    installedAt: number;
    lastUpdated?: number;
    autoUpdate: boolean;
  }> {
    return Array.from(this.installed.values()).map(plugin => ({
      name: plugin.manifest.name,
      version: plugin.manifest.version,
      displayName: plugin.manifest.plugin.displayName,
      description: plugin.manifest.description,
      installedAt: plugin.installedAt,
      lastUpdated: plugin.lastUpdated,
      autoUpdate: plugin.autoUpdate
    }));
  }

  /**
   * Get installed plugin info
   */
  getInstalled(name: string): {
    manifest: PluginPackage;
    installPath: string;
    installedAt: number;
    lastUpdated?: number;
    autoUpdate: boolean;
  } | null {
    const plugin = this.installed.get(name);
    if (!plugin) {
      return null;
    }

    return {
      manifest: plugin.manifest,
      installPath: plugin.installPath,
      installedAt: plugin.installedAt,
      lastUpdated: plugin.lastUpdated,
      autoUpdate: plugin.autoUpdate
    };
  }

  /**
   * Check for available updates
   */
  checkUpdates(): Array<{
    name: string;
    currentVersion: string;
    availableVersion: string;
    updateAvailable: boolean;
  }> {
    const updates: Array<{
      name: string;
      currentVersion: string;
      availableVersion: string;
      updateAvailable: boolean;
    }> = [];

    for (const [name, installed] of this.installed) {
      const latestVersion = this.findLatestVersion(name);
      const entry = this.repositoryManager.getPlugin(name, latestVersion);

      if (entry) {
        updates.push({
          name,
          currentVersion: installed.manifest.version,
          availableVersion: entry.plugin.version,
          updateAvailable: entry.plugin.version !== installed.manifest.version
        });
      }
    }

    return updates;
  }

  /**
   * Resolve plugin dependencies
   */
  private async resolveDependencies(
    plugin: PluginPackage
  ): Promise<{ ok: boolean; error?: string; installed?: string[] }> {
    const dependencies = plugin.dependencies;
    const installed: string[] = [];

    for (const [depName, depVersion] of Object.entries(dependencies)) {
      // Check if dependency is already installed
      const existing = this.installed.get(depName);
      if (existing) {
        // Check if version matches
        if (this.satisfiesVersion(existing.manifest.version, depVersion)) {
          continue;
        }
      }

      // Install dependency
      const result = await this.install(depName, depVersion, { skipDependencies: true });
      if (!result.ok) {
        return { ok: false, error: `Failed to install dependency ${depName}: ${result.error}` };
      }

      installed.push(depName);
    }

    return { ok: true, installed };
  }

  /**
   * Install plugin files to directory
   */
  private async installPluginFiles(plugin: PluginPackage, targetPath: string): Promise<void> {
    // Create target directory
    if (!existsSync(targetPath)) {
      await mkdir(targetPath, { recursive: true });
    }

    // For now, we assume the plugin files are in the repository
    // In a full implementation, this would download files from remote repository
    // or copy from local repository

    const repoPath = path.join(process.cwd(), '.plugins', 'repository', plugin.name);

    if (existsSync(repoPath)) {
      // Copy files from local repository
      await this.copyDirectory(repoPath, targetPath);
    } else {
      // Create minimal plugin structure
      await this.createMinimalPlugin(plugin, targetPath);
    }
  }

  /**
   * Copy directory recursively
   */
  private async copyDirectory(src: string, dest: string): Promise<void> {
    if (!existsSync(dest)) {
      await mkdir(dest, { recursive: true });
    }

    const entries = await readdir(src, { withFileTypes: true });

    for (const entry of entries) {
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);

      if (entry.isDirectory()) {
        await this.copyDirectory(srcPath, destPath);
      } else {
        await copyFile(srcPath, destPath);
      }
    }
  }

  /**
   * Create minimal plugin structure
   */
  private async createMinimalPlugin(plugin: PluginPackage, targetPath: string): Promise<void> {
    // Write plugin manifest
    await writeFile(
      path.join(targetPath, 'plugin.json'),
      JSON.stringify(plugin, null, 2),
      'utf-8'
    );

    // Create placeholder for main entry point
    const mainPath = path.join(targetPath, plugin.main);
    const mainDir = path.dirname(mainPath);

    if (!existsSync(mainDir)) {
      await mkdir(mainDir, { recursive: true });
    }

    if (!existsSync(mainPath)) {
      await writeFile(
        mainPath,
        `// Placeholder for ${plugin.name} v${plugin.version}\n`,
        'utf-8'
      );
    }
  }

  /**
   * Find latest version of a plugin
   */
  private findLatestVersion(name: string): string {
    const allPlugins = this.repositoryManager.listPlugins();
    const versions = allPlugins
      .filter(p => p.plugin.name === name)
      .map(p => p.plugin.version)
      .sort((a, b) => {
        const aVer = parseVersion(a);
        const bVer = parseVersion(b);
        return compareVersions(aVer, bVer) * -1; // Descending
      });

    return versions[0] || 'latest';
  }

  /**
   * Check if version satisfies semver requirement
   */
  private satisfiesVersion(version: string, requirement: string): boolean {
    // Simplified semver matching
    if (requirement === '*') {
      return true;
    }

    if (requirement.startsWith('^')) {
      const reqVer = parseVersion(requirement.slice(1));
      const instVer = parseVersion(version);
      return (
        instVer.major === reqVer.major &&
        compareVersions(instVer, reqVer) >= 0
      );
    }

    if (requirement.startsWith('~')) {
      const reqVer = parseVersion(requirement.slice(1));
      const instVer = parseVersion(version);
      return (
        instVer.major === reqVer.major &&
        instVer.minor === reqVer.minor &&
        instVer.patch >= reqVer.patch
      );
    }

    return version === requirement;
  }

  /**
   * Ensure required directories exist
   */
  private ensureDirectories(): void {
    if (!existsSync(this.installPath)) {
      mkdirSync(this.installPath, { recursive: true });
    }
  }

  /**
   * Load installed plugins registry
   */
  private loadRegistry(): void {
    if (existsSync(this.registryPath)) {
      try {
        const content = readFileSync(this.registryPath, 'utf-8');
        const data = JSON.parse(content);

        for (const [name, plugin] of Object.entries(data)) {
          this.installed.set(name, plugin as InstalledPlugin);
        }

        void this.log.info('Plugin registry loaded', {
          count: this.installed.size
        });
      } catch (err) {
        void this.log.error('Failed to load plugin registry', {
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  }

  /**
   * Save installed plugins registry
   */
  private async saveRegistry(): Promise<void> {
    try {
      const data = Object.fromEntries(this.installed);
      await writeFile(this.registryPath, JSON.stringify(data, null, 2), 'utf-8');
    } catch (err) {
      void this.log.error('Failed to save plugin registry', {
        error: err instanceof Error ? err.message : String(err)
      });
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
