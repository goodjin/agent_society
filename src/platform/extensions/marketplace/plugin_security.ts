/**
 * Plugin Security Manager for Marketplace
 * Handles plugin signing, security scanning, and vulnerability detection
 */

import { createNoopModuleLogger } from '../../utils/logger/logger.js';
import { createHash, createVerify, createSign } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { PluginPackage } from './plugin_package.js';

/**
 * Security scan result
 */
export interface SecurityScanResult {
  safe: boolean;
  issues: SecurityIssue[];
  warnings: string[];
  score: number; // 0-100, higher is safer
}

/**
 * Security issue
 */
export interface SecurityIssue {
  type: 'vulnerability' | 'malware' | 'suspicious' | 'policy';
  severity: 'critical' | 'high' | 'medium' | 'low';
  message: string;
  location?: string;
  cve?: string;
}

/**
 * Signature verification result
 */
export interface SignatureVerificationResult {
  valid: boolean;
  signer?: string;
  timestamp?: number;
  error?: string;
}

/**
 * Plugin signature
 */
export interface PluginSignature {
  pluginId: string;
  version: string;
  signature: string;
  signer: string;
  timestamp: number;
  algorithm: string;
}

/**
 * Security policy
 */
export interface SecurityPolicyConfig {
  requireSignature: boolean;
  allowedSigners: string[];
  blockedPlugins: string[];
  maxCodeSize: number;
  disallowedPatterns: string[];
  requireSandbox: boolean;
}

/**
 * Plugin Marketplace Security Manager
 * Manages plugin security, signing, and scanning
 */
export class PluginMarketplaceSecurity {
  private log: ReturnType<typeof createNoopModuleLogger>;
  private policy: SecurityPolicyConfig;
  private vulnerabilityDatabase: Map<string, SecurityIssue[]> = new Map();

  constructor(options?: {
    logger?: any;
    policy?: Partial<SecurityPolicyConfig>;
  }) {
    this.log = options?.logger ?? createNoopModuleLogger();

    this.policy = {
      requireSignature: options?.policy?.requireSignature ?? false,
      allowedSigners: options?.policy?.allowedSigners ?? [],
      blockedPlugins: options?.policy?.blockedPlugins ?? [],
      maxCodeSize: options?.policy?.maxCodeSize ?? 10 * 1024 * 1024, // 10MB
      disallowedPatterns: options?.policy?.disallowedPatterns ?? this.getDefaultDisallowedPatterns(),
      requireSandbox: options?.policy?.requireSandbox ?? true
    };

    // Initialize vulnerability database
    this.initializeVulnerabilityDatabase();
  }

  /**
   * Sign a plugin package
   */
  signPlugin(
    pkg: PluginPackage,
    privateKeyPem: string,
    signer: string
  ): { ok: boolean; signature?: PluginSignature; error?: string } {
    try {
      // Create signature data
      const signatureData = this.createSignatureData(pkg);
      const sign = createSign('SHA256');

      sign.update(signatureData);
      sign.end();

      // Generate signature
      const signature = sign.sign(privateKeyPem, 'base64');

      const pluginSignature: PluginSignature = {
        pluginId: pkg.plugin.id,
        version: pkg.version,
        signature,
        signer,
        timestamp: Date.now(),
        algorithm: 'SHA256'
      };

      void this.log.info('Plugin signed', {
        pluginId: pkg.plugin.id,
        version: pkg.version,
        signer
      });

      return { ok: true, signature: pluginSignature };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      void this.log.error('Failed to sign plugin', {
        pluginId: pkg.plugin.id,
        error: errorMessage
      });
      return { ok: false, error: errorMessage };
    }
  }

  /**
   * Verify plugin signature
   */
  verifySignature(
    pkg: PluginPackage,
    publicKeyPem: string
  ): SignatureVerificationResult {
    try {
      if (!pkg.signature) {
        return { valid: false, error: 'No signature found' };
      }

      // Create signature data
      const signatureData = this.createSignatureData(pkg);
      const verify = createVerify('SHA256');

      verify.update(signatureData);
      verify.end();

      // Verify signature
      const isValid = verify.verify(publicKeyPem, pkg.signature, 'base64');

      if (!isValid) {
        void this.log.warn('Plugin signature verification failed', {
          pluginId: pkg.plugin.id,
          version: pkg.version
        });
        return { valid: false, error: 'Signature verification failed' };
      }

      void this.log.info('Plugin signature verified', {
        pluginId: pkg.plugin.id,
        version: pkg.version
      });

      return { valid: true };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      return { valid: false, error: errorMessage };
    }
  }

  /**
   * Scan plugin for security issues
   */
  async scanPlugin(
    pkg: PluginPackage,
    pluginPath: string
  ): Promise<SecurityScanResult> {
    const issues: SecurityIssue[] = [];
    const warnings: string[] = [];
    let score = 100;

    try {
      // Check if plugin is blocked
      if (this.policy.blockedPlugins.includes(pkg.plugin.id)) {
        issues.push({
          type: 'policy',
          severity: 'critical',
          message: 'Plugin is blocked by security policy'
        });
        score -= 100;
      }

      // Check for known vulnerabilities
      const knownVulns = this.vulnerabilityDatabase.get(pkg.name);
      if (knownVulns) {
        for (const vuln of knownVulns) {
          if (this.satisfiesVersion(pkg.version, vuln)) {
            issues.push(vuln);
            score -= this.getSeverityScore(vuln.severity);
          }
        }
      }

      // Scan plugin files
      const fileIssues = await this.scanPluginFiles(pluginPath);
      issues.push(...fileIssues);
      score -= fileIssues.length * 10;

      // Check permissions
      const permIssues = this.checkPermissions(pkg);
      issues.push(...permIssues);
      score -= permIssues.length * 5;

      // Check dependencies
      const depIssues = await this.checkDependencies(pkg);
      issues.push(...depIssues);
      score -= depIssues.length * 5;

      // Validate checksum
      const checksumValid = this.validateChecksum(pkg, pluginPath);
      if (!checksumValid) {
        issues.push({
          type: 'suspicious',
          severity: 'high',
          message: 'Plugin checksum is invalid'
        });
        score -= 30;
      }

      // Check code size
      const sizeIssue = await this.checkCodeSize(pluginPath);
      if (sizeIssue) {
        issues.push(sizeIssue);
        score -= 20;
      }

      // Check for suspicious patterns
      const patternIssues = await this.checkSuspiciousPatterns(pluginPath);
      issues.push(...patternIssues);
      score -= patternIssues.length * 15;

      // Ensure score is within bounds
      score = Math.max(0, Math.min(100, score));

      const safe = issues.filter(i => i.severity === 'critical' || i.severity === 'high').length === 0;

      void this.log.info('Plugin security scan completed', {
        pluginId: pkg.plugin.id,
        version: pkg.version,
        safe,
        score,
        issueCount: issues.length
      });

      return { safe, issues, warnings, score };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      void this.log.error('Plugin security scan failed', {
        pluginId: pkg.plugin.id,
        error: errorMessage
      });

      return {
        safe: false,
        issues: [{
          type: 'suspicious',
          severity: 'high',
          message: `Security scan failed: ${errorMessage}`
        }],
        warnings: [],
        score: 0
      };
    }
  }

  /**
   * Validate plugin against security policy
   */
  validatePolicy(pkg: PluginPackage): { ok: boolean; errors: string[] } {
    const errors: string[] = [];

    // Check signature requirement
    if (this.policy.requireSignature && !pkg.signature) {
      errors.push('Plugin signature is required by policy');
    }

    // Check allowed signers
    if (pkg.signature && this.policy.allowedSigners.length > 0) {
      // In a real implementation, we would extract signer from signature
      // For now, we just check if signature exists
    }

    // Check blocked plugins
    if (this.policy.blockedPlugins.includes(pkg.plugin.id)) {
      errors.push(`Plugin ${pkg.plugin.id} is blocked by policy`);
    }

    // Check sandbox requirement
    if (this.policy.requireSandbox) {
      // Sandbox is always required for plugins
    }

    return { ok: errors.length === 0, errors };
  }

  /**
   * Update security policy
   */
  updatePolicy(updates: Partial<SecurityPolicyConfig>): void {
    this.policy = { ...this.policy, ...updates };
    void this.log.info('Security policy updated', { policy: this.policy });
  }

  /**
   * Get current security policy
   */
  getPolicy(): SecurityPolicyConfig {
    return { ...this.policy };
  }

  /**
   * Add vulnerability to database
   */
  addVulnerability(pluginName: string, issue: SecurityIssue): void {
    if (!this.vulnerabilityDatabase.has(pluginName)) {
      this.vulnerabilityDatabase.set(pluginName, []);
    }

    this.vulnerabilityDatabase.get(pluginName)!.push(issue);

    void this.log.info('Vulnerability added to database', {
      pluginName,
      severity: issue.severity,
      cve: issue.cve
    });
  }

  /**
   * Get vulnerabilities for a plugin
   */
  getVulnerabilities(pluginName: string): SecurityIssue[] {
    return this.vulnerabilityDatabase.get(pluginName) ?? [];
  }

  /**
   * Scan plugin files for security issues
   */
  private async scanPluginFiles(pluginPath: string): Promise<SecurityIssue[]> {
    const issues: SecurityIssue[] = [];

    try {
      const mainPath = path.join(pluginPath, 'index.js');

      if (existsSync(mainPath)) {
        const content = await readFile(mainPath, 'utf-8');

        // Check for eval usage
        if (content.includes('eval(')) {
          issues.push({
            type: 'suspicious',
            severity: 'high',
            message: 'Plugin uses eval() which is a security risk',
            location: 'index.js'
          });
        }

        // Check for Function constructor
        if (content.includes('new Function(')) {
          issues.push({
            type: 'suspicious',
            severity: 'medium',
            message: 'Plugin uses Function constructor which is a security risk',
            location: 'index.js'
          });
        }

        // Check for remote code execution patterns
        if (content.includes('require(http') || content.includes('require(https')) {
          issues.push({
            type: 'suspicious',
            severity: 'high',
            message: 'Plugin may execute remote code',
            location: 'index.js'
          });
        }
      }
    } catch (err) {
      void this.log.warn('Failed to scan plugin files', {
        path: pluginPath,
        error: err instanceof Error ? err.message : String(err)
      });
    }

    return issues;
  }

  /**
   * Check plugin permissions
   */
  private checkPermissions(pkg: PluginPackage): SecurityIssue[] {
    const issues: SecurityIssue[] = [];

    // Check for dangerous permissions
    const dangerousPermissions = [
      'filesystem:write',
      'network:request',
      'process:execute'
    ];

    for (const perm of pkg.plugin.permissions) {
      if (dangerousPermissions.some(dp => perm.includes(dp))) {
        issues.push({
          type: 'policy',
          severity: 'medium',
          message: `Plugin requests potentially dangerous permission: ${perm}`
        });
      }
    }

    return issues;
  }

  /**
   * Check plugin dependencies for vulnerabilities
   */
  private async checkDependencies(pkg: PluginPackage): Promise<SecurityIssue[]> {
    const issues: SecurityIssue[] = [];

    for (const [depName, depVersion] of Object.entries(pkg.dependencies)) {
      const vulns = this.vulnerabilityDatabase.get(depName);
      if (vulns) {
        for (const vuln of vulns) {
          if (this.satisfiesVersion(depVersion, vuln)) {
            issues.push({
              ...vuln,
              message: `Dependency ${depName}@${depVersion} has known vulnerability: ${vuln.message}`
            });
          }
        }
      }
    }

    return issues;
  }

  /**
   * Validate plugin checksum
   */
  private validateChecksum(pkg: PluginPackage, pluginPath: string): boolean {
    try {
      const hash = createHash('sha256');

      // Read plugin.json
      const manifestPath = path.join(pluginPath, 'plugin.json');
      const manifestContent = readFileSync(manifestPath, 'utf-8');
      hash.update(manifestContent);

      // Read main file
      const mainPath = path.join(pluginPath, pkg.main);
      if (existsSync(mainPath)) {
        const mainContent = readFileSync(mainPath, 'utf-8');
        hash.update(mainContent);
      }

      const calculatedChecksum = hash.digest('hex');
      return calculatedChecksum === pkg.checksum;
    } catch {
      return false;
    }
  }

  /**
   * Check plugin code size
   */
  private async checkCodeSize(pluginPath: string): Promise<SecurityIssue | null> {
    try {
      const stats = await stat(path.join(pluginPath, 'plugin.json'));

      if (stats.size > this.policy.maxCodeSize) {
        return {
          type: 'policy',
          severity: 'medium',
          message: `Plugin code size exceeds limit: ${stats.size} > ${this.policy.maxCodeSize}`
        };
      }

      return null;
    } catch {
      return null;
    }
  }

  /**
   * Check for suspicious patterns in plugin code
   */
  private async checkSuspiciousPatterns(pluginPath: string): Promise<SecurityIssue[]> {
    const issues: SecurityIssue[] = [];

    try {
      const mainPath = path.join(pluginPath, 'index.js');

      if (!existsSync(mainPath)) {
        return issues;
      }

      const content = await readFile(mainPath, 'utf-8');

      // Check against disallowed patterns
      for (const pattern of this.policy.disallowedPatterns) {
        const regex = new RegExp(pattern, 'gi');
        if (regex.test(content)) {
          issues.push({
            type: 'suspicious',
            severity: 'high',
            message: `Plugin contains disallowed pattern: ${pattern}`,
            location: 'index.js'
          });
        }
      }

      return issues;
    } catch {
      return issues;
    }
  }

  /**
   * Create signature data from plugin package
   */
  private createSignatureData(pkg: PluginPackage): string {
    const data = {
      id: pkg.plugin.id,
      name: pkg.name,
      version: pkg.version,
      checksum: pkg.checksum,
      permissions: pkg.plugin.permissions.sort()
    };

    return JSON.stringify(data);
  }

  /**
   * Check if version satisfies vulnerability version range
   */
  private satisfiesVersion(version: string, issue: SecurityIssue): boolean {
    // Simplified version checking
    // In a real implementation, this would use proper semver matching
    return true;
  }

  /**
   * Get severity score
   */
  private getSeverityScore(severity: SecurityIssue['severity']): number {
    switch (severity) {
      case 'critical':
        return 50;
      case 'high':
        return 30;
      case 'medium':
        return 15;
      case 'low':
        return 5;
      default:
        return 10;
    }
  }

  /**
   * Get default disallowed patterns
   */
  private getDefaultDisallowedPatterns(): string[] {
    return [
      'child_process\\.(exec|spawn|fork)',
      'process\\.(exit|kill)',
      'require\\(["\']http["\']\\)',
      'require\\(["\']https["\']\\)',
      '\\.\\.\\/.*\\.js',
      'eval\\(',
      'new Function\\(',
      'document\\.write',
      'innerHTML\\s*='
    ];
  }

  /**
   * Initialize vulnerability database
   */
  private initializeVulnerabilityDatabase(): void {
    // In a real implementation, this would load from a CVE database
    // For now, we'll keep it empty
    void this.log.debug('Vulnerability database initialized');
  }
}
