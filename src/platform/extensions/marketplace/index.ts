/**
 * Plugin Marketplace Module
 * Provides plugin package management, repository, installation, security, and documentation
 */

export { PluginPackageManager } from './plugin_package.js';
export type { PluginPackage, PackedPlugin, ValidationResult } from './plugin_package.js';

export { PluginRepositoryManager, RepositoryType } from './plugin_repository.js';
export type {
  RepositoryConfig,
  RepositoryEntry,
  RepositoryCache
} from './plugin_repository.js';

export { PluginInstaller } from './plugin_installer.js';
export type {
  InstallationProgress,
  InstallationOptions
} from './plugin_installer.js';

export { PluginMarketplaceSecurity } from './plugin_security.js';
export type {
  SecurityScanResult,
  SecurityIssue,
  SignatureVerificationResult,
  PluginSignature,
  SecurityPolicyConfig
} from './plugin_security.js';

export { PluginDocumentationGenerator } from './plugin_documentation.js';
export type {
  DocumentationSection,
  ApiDocumentation,
  UsageExample,
  GeneratedDocumentation,
  DocumentationGeneratorOptions
} from './plugin_documentation.js';
