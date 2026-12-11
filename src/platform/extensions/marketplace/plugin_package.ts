/**
 * Plugin Package Management
 * Defines plugin package format and implements packaging, parsing, and validation
 */

import { createHash } from 'node:crypto';
import { createNoopModuleLogger } from '../../utils/logger/logger.js';
import { readFileSync, existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * Plugin package metadata
 */
export interface PluginPackage {
  // Basic information
  name: string;
  version: string;
  description: string;
  author?: string;
  license?: string;
  homepage?: string;

  // Dependencies
  dependencies: Record<string, string>;
  peerDependencies?: Record<string, string>;

  // Entry points
  main: string;
  types?: string;

  // Assets
  assets: string[];

  // Plugin configuration
  plugin: {
    id: string;
    displayName: string;
    category: string;
    keywords: string[];
    permissions: string[];
    minPlatformVersion?: string;
  };

  // Security
  signature?: string;
  checksum: string;

  // Documentation
  readme?: string;
  changelog?: string;

  // Repository information
  repository?: {
    type: string;
    url: string;
  };

  // Bugs
  bugs?: {
    url?: string;
    email?: string;
  };
}

/**
 * Plugin package manifest (plugin.json)
 */
interface PluginManifest {
  name: string;
  version: string;
  description: string;
  author?: string;
  license?: string;
  homepage?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  main: string;
  types?: string;
  assets?: string[];
  plugin: {
    id: string;
    displayName: string;
    category: string;
    keywords?: string[];
    permissions?: string[];
    minPlatformVersion?: string;
  };
  readme?: string;
  changelog?: string;
  repository?: {
    type: string;
    url: string;
  };
  bugs?: {
    url?: string;
    email?: string;
  };
}

/**
 * Packed plugin bundle
 */
export interface PackedPlugin {
  manifest: PluginPackage;
  files: Map<string, Buffer>;
  checksum: string;
}

/**
 * Plugin validation result
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Plugin Package Manager
 * Handles plugin packaging, parsing, and validation
 */
export class PluginPackageManager {
  private log: ReturnType<typeof createNoopModuleLogger>;

  constructor(options?: { logger?: any }) {
    this.log = options?.logger ?? createNoopModuleLogger();
  }

  /**
   * Pack a plugin directory into a plugin bundle
   */
  async pack(pluginDir: string): Promise<{ ok: boolean; packed?: PackedPlugin; error?: string }> {
    try {
      // Check if plugin directory exists
      if (!existsSync(pluginDir)) {
        return { ok: false, error: `Plugin directory does not exist: ${pluginDir}` };
      }

      // Read plugin manifest
      const manifestPath = path.join(pluginDir, 'plugin.json');
      if (!existsSync(manifestPath)) {
        return { ok: false, error: 'plugin.json not found in plugin directory' };
      }

      const manifestContent = readFileSync(manifestPath, 'utf-8');
      const manifest: PluginManifest = JSON.parse(manifestContent);

      // Validate manifest
      const validation = this.validateManifest(manifest);
      if (!validation.valid) {
        return { ok: false, error: `Invalid manifest: ${validation.errors.join(', ')}` };
      }

      // Collect all plugin files
      const files = await this.collectFiles(pluginDir, manifest);

      // Calculate checksum
      const checksum = this.calculateChecksum(files);

      // Create full package with checksum
      const pluginPackage: PluginPackage = {
        ...manifest,
        assets: manifest.assets ?? [],
        dependencies: manifest.dependencies ?? {},
        plugin: {
          ...manifest.plugin,
          keywords: manifest.plugin.keywords ?? [],
          permissions: manifest.plugin.permissions ?? []
        },
        checksum
      };

      const packed: PackedPlugin = {
        manifest: pluginPackage,
        files,
        checksum
      };

      void this.log.info('Plugin packed successfully', {
        name: pluginPackage.name,
        version: pluginPackage.version,
        fileCount: files.size,
        checksum
      });

      return { ok: true, packed };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      void this.log.error('Failed to pack plugin', { error: errorMessage });
      return { ok: false, error: errorMessage };
    }
  }

  /**
   * Parse a plugin package from buffer
   */
  async parse(data: Buffer): Promise<{ ok: boolean; pkg?: PluginPackage; files?: Map<string, Buffer>; error?: string }> {
    try {
      // Parse JSON package
      const pkg: PluginPackage = JSON.parse(data.toString('utf-8'));

      // Validate package
      const validation = this.validatePackage(pkg);
      if (!validation.valid) {
        return { ok: false, error: `Invalid package: ${validation.errors.join(', ')}` };
      }

      void this.log.info('Plugin parsed successfully', {
        name: pkg.name,
        version: pkg.version
      });

      return { ok: true, pkg, files: new Map() };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      void this.log.error('Failed to parse plugin', { error: errorMessage });
      return { ok: false, error: errorMessage };
    }
  }

  /**
   * Validate a plugin package
   */
  validatePackage(pkg: PluginPackage): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Validate required fields
    if (!pkg.name || typeof pkg.name !== 'string') {
      errors.push('Invalid or missing name');
    }

    if (!pkg.version || typeof pkg.version !== 'string') {
      errors.push('Invalid or missing version');
    } else if (!this.isValidVersion(pkg.version)) {
      errors.push('Invalid version format (expected semver)');
    }

    if (!pkg.description || typeof pkg.description !== 'string') {
      errors.push('Invalid or missing description');
    }

    if (!pkg.main || typeof pkg.main !== 'string') {
      errors.push('Invalid or missing main entry point');
    }

    // Validate plugin metadata
    if (!pkg.plugin) {
      errors.push('Missing plugin metadata');
    } else {
      if (!pkg.plugin.id || typeof pkg.plugin.id !== 'string') {
        errors.push('Invalid or missing plugin ID');
      }

      if (!pkg.plugin.displayName || typeof pkg.plugin.displayName !== 'string') {
        errors.push('Invalid or missing plugin display name');
      }

      if (!pkg.plugin.category || typeof pkg.plugin.category !== 'string') {
        errors.push('Invalid or missing plugin category');
      }

      if (!Array.isArray(pkg.plugin.keywords)) {
        warnings.push('Keywords should be an array');
      }

      if (!Array.isArray(pkg.plugin.permissions)) {
        warnings.push('Permissions should be an array');
      }
    }

    // Validate dependencies
    if (pkg.dependencies && typeof pkg.dependencies !== 'object') {
      errors.push('Dependencies must be an object');
    }

    // Validate checksum
    if (!pkg.checksum || typeof pkg.checksum !== 'string') {
      errors.push('Invalid or missing checksum');
    }

    // Validate assets
    if (!Array.isArray(pkg.assets)) {
      warnings.push('Assets should be an array');
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Validate plugin manifest
   */
  private validateManifest(manifest: PluginManifest): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Validate required fields
    if (!manifest.name || typeof manifest.name !== 'string') {
      errors.push('Invalid or missing name');
    }

    if (!manifest.version || typeof manifest.version !== 'string') {
      errors.push('Invalid or missing version');
    } else if (!this.isValidVersion(manifest.version)) {
      errors.push('Invalid version format (expected semver)');
    }

    if (!manifest.description || typeof manifest.description !== 'string') {
      errors.push('Invalid or missing description');
    }

    if (!manifest.main || typeof manifest.main !== 'string') {
      errors.push('Invalid or missing main entry point');
    }

    // Validate plugin metadata
    if (!manifest.plugin) {
      errors.push('Missing plugin metadata');
    } else {
      if (!manifest.plugin.id || typeof manifest.plugin.id !== 'string') {
        errors.push('Invalid or missing plugin ID');
      }

      if (!manifest.plugin.displayName || typeof manifest.plugin.displayName !== 'string') {
        errors.push('Invalid or missing plugin display name');
      }

      if (!manifest.plugin.category || typeof manifest.plugin.category !== 'string') {
        errors.push('Invalid or missing plugin category');
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Verify plugin checksum
   */
  verifyChecksum(pkg: PluginPackage, files: Map<string, Buffer>): boolean {
    const calculatedChecksum = this.calculateChecksum(files);
    return calculatedChecksum === pkg.checksum;
  }

  /**
   * Calculate checksum for plugin files
   */
  private calculateChecksum(files: Map<string, Buffer>): string {
    const hash = createHash('sha256');

    // Sort files by path for consistent checksums
    const sortedPaths = Array.from(files.keys()).sort();

    for (const filePath of sortedPaths) {
      const content = files.get(filePath)!;
      hash.update(filePath);
      hash.update(content);
    }

    return hash.digest('hex');
  }

  /**
   * Collect all files from plugin directory
   */
  private async collectFiles(pluginDir: string, manifest: PluginManifest): Promise<Map<string, Buffer>> {
    const files = new Map<string, Buffer>();

    // Always include plugin.json
    const manifestPath = path.join(pluginDir, 'plugin.json');
    files.set('plugin.json', readFileSync(manifestPath));

    // Include main entry point
    const mainPath = path.join(pluginDir, manifest.main);
    if (existsSync(mainPath)) {
      files.set(manifest.main, readFileSync(mainPath));
    }

    // Include types definition if specified
    if (manifest.types) {
      const typesPath = path.join(pluginDir, manifest.types);
      if (existsSync(typesPath)) {
        files.set(manifest.types, readFileSync(typesPath));
      }
    }

    // Include assets
    if (manifest.assets) {
      for (const asset of manifest.assets) {
        const assetPath = path.join(pluginDir, asset);
        if (existsSync(assetPath)) {
          files.set(asset, readFileSync(assetPath));
        }
      }
    }

    // Include documentation
    if (manifest.readme) {
      const readmePath = path.join(pluginDir, manifest.readme);
      if (existsSync(readmePath)) {
        files.set(manifest.readme, readFileSync(readmePath));
      }
    }

    if (manifest.changelog) {
      const changelogPath = path.join(pluginDir, manifest.changelog);
      if (existsSync(changelogPath)) {
        files.set(manifest.changelog, readFileSync(changelogPath));
      }
    }

    // Recursively include all .js and .ts files in subdirectories
    await this.collectSourceFiles(pluginDir, files);

    return files;
  }

  /**
   * Recursively collect source files
   */
  private async collectSourceFiles(dir: string, files: Map<string, Buffer>): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(dir, fullPath);

      // Skip node_modules and common ignore patterns
      if (entry.name === 'node_modules' ||
          entry.name === '.git' ||
          entry.name === 'dist' ||
          entry.name === 'build') {
        continue;
      }

      if (entry.isDirectory()) {
        await this.collectSourceFiles(fullPath, files);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name);
        if (['.js', '.ts', '.json', '.md'].includes(ext)) {
          files.set(relativePath, readFileSync(fullPath));
        }
      }
    }
  }

  /**
   * Validate semantic version
   */
  private isValidVersion(version: string): boolean {
    const semverRegex = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?(\+[a-zA-Z0-9.]+)?$/;
    return semverRegex.test(version);
  }

  /**
   * Get plugin package info
   */
  getPackageInfo(pkg: PluginPackage): {
    name: string;
    version: string;
    displayName: string;
    description: string;
    author?: string;
    category: string;
    keywords: string[];
    permissions: string[];
  } {
    return {
      name: pkg.name,
      version: pkg.version,
      displayName: pkg.plugin.displayName,
      description: pkg.description,
      author: pkg.author,
      category: pkg.plugin.category,
      keywords: pkg.plugin.keywords,
      permissions: pkg.plugin.permissions
    };
  }
}
