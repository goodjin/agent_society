/**
 * API Gateway Version Management
 * @module http/middleware/version_manager
 *
 * Provides comprehensive API version management:
 * - Version routing
 * - Version deprecation
 * - Version transformation
 * - Version documentation
 */

/**
 * API version format enum
 */
export enum VersionFormat {
  HEADER = 'header',           // Version in header (e.g., API-Version: 2)
  PATH = 'path',               // Version in path (e.g., /v2/users)
  QUERY = 'query',             // Version in query (e.g., ?version=2)
  CONTENT_TYPE = 'content_type' // Version in content-type
}

/**
 * Version status enum
 */
export enum VersionStatus {
  ACTIVE = 'active',           // Currently supported
  DEPRECATED = 'deprecated',   // Will be removed
  SUNSET = 'sunset',           // No longer supported
  BETA = 'beta',               // Testing phase
  ALPHA = 'alpha'              // Early development
}

/**
 * Version configuration
 */
export interface VersionConfig {
  /** Version number */
  version: string;
  /** Version format */
  format: VersionFormat;
  /** Version status */
  status: VersionStatus;
  /** Sunset date (if deprecated) */
  sunsetDate?: Date;
  /** Deprecation date */
  deprecationDate?: Date;
  /** Release date */
  releaseDate: Date;
  /** Minimum supported version */
  minVersion?: string;
  /** Maximum supported version */
  maxVersion?: string;
  /** Endpoint mappings */
  endpoints?: Record<string, string>;
  /** Transformation rules */
  transformations?: VersionTransform[];
}

/**
 * Version transform
 */
export interface VersionTransform {
  /** Source version */
  from: string;
  /** Target version */
  to: string;
  /** Request transformer */
  requestTransformer?: (req: any) => any;
  /** Response transformer */
  responseTransformer?: (res: any) => any;
}

/**
 * Version documentation
 */
export interface VersionDocumentation {
  /** Version number */
  version: string;
  /** Version description */
  description: string;
  /** Changes from previous version */
  changes: {
    /** Added features */
    added?: string[];
    /** Removed features */
    removed?: string[];
    /** Modified features */
    modified?: string[];
    /** Deprecated features */
    deprecated?: string[];
  };
  /** Migration guide */
  migrationGuide?: string;
  /** Examples */
  examples?: {
    /** Request examples */
    requests?: any[];
    /** Response examples */
    responses?: any[];
  };
}

/**
 * Gateway request interface
 */
export interface GatewayRequest {
  /** Request headers */
  headers?: Record<string, string>;
  /** Request path */
  path?: string;
  /** Request method */
  method?: string;
  /** Request body */
  body?: any;
  /** Query parameters */
  query?: Record<string, string>;
  /** Original path (before version routing) */
  originalPath?: string;
}

/**
 * Gateway response interface
 */
export interface GatewayResponse {
  /** Status code */
  statusCode: number;
  /** Response body */
  body: any;
  /** Response headers */
  headers?: Record<string, string>;
}

/**
 * Next function type
 */
export type NextFunction = () => Promise<GatewayResponse>;

/**
 * Middleware function type
 */
export type MiddlewareFunction = (
  req: GatewayRequest,
  next: NextFunction
) => Promise<GatewayResponse>;

/**
 * Parse version from string
 */
function parseVersion(versionStr: string): number[] {
  return versionStr.split('.').map(v => parseInt(v, 10));
}

/**
 * Compare versions
 * Returns: -1 if v1 < v2, 0 if v1 == v2, 1 if v1 > v2
 */
function compareVersions(v1: string, v2: string): number {
  const parts1 = parseVersion(v1);
  const parts2 = parseVersion(v2);

  const maxLength = Math.max(parts1.length, parts2.length);

  for (let i = 0; i < maxLength; i++) {
    const part1 = parts1[i] || 0;
    const part2 = parts2[i] || 0;

    if (part1 < part2) return -1;
    if (part1 > part2) return 1;
  }

  return 0;
}

/**
 * Extract version from request
 */
function extractVersion(req: GatewayRequest, format: VersionFormat): string | null {
  switch (format) {
    case VersionFormat.HEADER:
      const headerVersion = req.headers?.['api-version'] || req.headers?.['API-Version'];
      return headerVersion || null;

    case VersionFormat.PATH:
      const pathMatch = req.path?.match(/^\/v(\d+(?:\.\d+)*)\//);
      return pathMatch ? pathMatch[1] : null;

    case VersionFormat.QUERY:
      return req.query?.['version'] || null;

    case VersionFormat.CONTENT_TYPE: {
      const contentType = req.headers?.['content-type'] || req.headers?.['Content-Type'];
      const versionMatch = contentType?.match(/v=(\d+(?:\.\d+)*)/);
      return versionMatch ? versionMatch[1] : null;
    }

    default:
      return null;
  }
}

/**
 * API Version Manager
 */
export class APIVersionManager {
  private versions: Map<string, VersionConfig> = new Map();
  private documentation: Map<string, VersionDocumentation> = new Map();
  private defaultVersion: string = '1.0';
  private versionFormats: VersionFormat[] = [
    VersionFormat.PATH,
    VersionFormat.HEADER,
    VersionFormat.QUERY
  ];

  /**
   * Add version
   */
  addVersion(config: VersionConfig): void {
    this.versions.set(config.version, config);
  }

  /**
   * Remove version
   */
  removeVersion(version: string): boolean {
    return this.versions.delete(version);
  }

  /**
   * Get version configuration
   */
  getVersion(version: string): VersionConfig | undefined {
    return this.versions.get(version);
  }

  /**
   * Get all versions
   */
  getAllVersions(): VersionConfig[] {
    return Array.from(this.versions.values()).sort((a, b) =>
      compareVersions(b.version, a.version)
    );
  }

  /**
   * Get active versions
   */
  getActiveVersions(): VersionConfig[] {
    return this.getAllVersions().filter(v => v.status === VersionStatus.ACTIVE);
  }

  /**
   * Set default version
   */
  setDefaultVersion(version: string): void {
    if (this.versions.has(version)) {
      this.defaultVersion = version;
    }
  }

  /**
   * Get default version
   */
  getDefaultVersion(): string {
    return this.defaultVersion;
  }

  /**
   * Set supported version formats
   */
  setVersionFormats(formats: VersionFormat[]): void {
    this.versionFormats = formats;
  }

  /**
   * Add documentation
   */
  addDocumentation(version: string, docs: VersionDocumentation): void {
    this.documentation.set(version, docs);
  }

  /**
   * Get documentation
   */
  getDocumentation(version: string): VersionDocumentation | undefined {
    return this.documentation.get(version);
  }

  /**
   * Resolve version from request
   */
  resolveVersion(req: GatewayRequest): string {
    // Try each format in priority order
    for (const format of this.versionFormats) {
      const version = extractVersion(req, format);
      if (version && this.versions.has(version)) {
        return version;
      }
    }

    // Return default version
    return this.defaultVersion;
  }

  /**
   * Check if version is supported
   */
  isVersionSupported(version: string): boolean {
    const config = this.versions.get(version);
    return config?.status === VersionStatus.ACTIVE || config?.status === VersionStatus.DEPRECATED;
  }

  /**
   * Check if version is deprecated
   */
  isVersionDeprecated(version: string): boolean {
    const config = this.versions.get(version);
    return config?.status === VersionStatus.DEPRECATED;
  }

  /**
   * Transform request to target version
   */
  transformRequest(req: GatewayRequest, targetVersion: string): GatewayRequest {
    const sourceVersion = this.resolveVersion(req);

    if (sourceVersion === targetVersion) {
      return req;
    }

    const config = this.versions.get(sourceVersion);
    if (!config?.transformations) {
      return req;
    }

    // Find applicable transformation
    const transform = config.transformations.find(t => t.to === targetVersion);
    if (transform?.requestTransformer) {
      return transform.requestTransformer(req);
    }

    return req;
  }

  /**
   * Transform response to source version
   */
  transformResponse(res: GatewayResponse, sourceVersion: string, targetVersion: string): GatewayResponse {
    if (sourceVersion === targetVersion) {
      return res;
    }

    const config = this.versions.get(sourceVersion);
    if (!config?.transformations) {
      return res;
    }

    // Find applicable transformation
    const transform = config.transformations.find(t => t.to === targetVersion);
    if (transform?.responseTransformer) {
      return transform.responseTransformer(res);
    }

    return res;
  }

  /**
   * Map endpoint for version
   */
  mapEndpoint(version: string, originalPath: string): string {
    const config = this.versions.get(version);
    if (!config?.endpoints) {
      return originalPath;
    }

    return config.endpoints[originalPath] || originalPath;
  }
}

/**
 * Version Manager Middleware configuration
 */
export interface VersionManagerMiddlewareConfig {
  /** Version manager instance */
  versionManager?: APIVersionManager;
  /** Default version */
  defaultVersion?: string;
  /** Supported version formats */
  versionFormats?: VersionFormat[];
  /** Whether to add version headers */
  addVersionHeaders?: boolean;
  /** Whether to add deprecation warnings */
  addDeprecationWarnings?: boolean;
  /** Custom version resolver */
  versionResolver?: (req: GatewayRequest) => string;
  /** Target version (for transformation) */
  targetVersion?: string;
}

/**
 * API Gateway Version Manager Middleware
 */
export class VersionManagerMiddleware {
  private config: {
    versionManager: APIVersionManager;
    addVersionHeaders: boolean;
    addDeprecationWarnings: boolean;
    versionResolver?: (req: GatewayRequest) => string;
    targetVersion?: string;
    defaultVersion: string;
    versionFormats: VersionFormat[];
  };

  constructor(config: VersionManagerMiddlewareConfig = {}) {
    // Create or use provided version manager
    const versionManager = config.versionManager || new APIVersionManager();

    // Set default version if provided
    if (config.defaultVersion) {
      versionManager.setDefaultVersion(config.defaultVersion);
    }

    // Set version formats if provided
    if (config.versionFormats) {
      versionManager.setVersionFormats(config.versionFormats);
    }

    this.config = {
      versionManager,
      addVersionHeaders: config.addVersionHeaders ?? true,
      addDeprecationWarnings: config.addDeprecationWarnings ?? true,
      versionResolver: config.versionResolver,
      targetVersion: config.targetVersion,
      defaultVersion: config.defaultVersion ?? versionManager.getDefaultVersion(),
      versionFormats: config.versionFormats ?? [VersionFormat.PATH, VersionFormat.HEADER, VersionFormat.QUERY]
    };
  }

  /**
   * Create middleware function
   */
  createMiddleware(): MiddlewareFunction {
    return async (req: GatewayRequest, next: NextFunction): Promise<GatewayResponse> => {
      // Resolve version
      const version = this.config.versionResolver
        ? this.config.versionResolver(req)
        : this.config.versionManager.resolveVersion(req);

      // Check if version is supported
      if (!this.config.versionManager.isVersionSupported(version)) {
        return this.createErrorResponse(
          400,
          `Unsupported API version: ${version}`,
          'UNSUPPORTED_VERSION',
          {
            supportedVersions: this.config.versionManager.getActiveVersions().map(v => v.version),
            defaultVersion: this.config.versionManager.getDefaultVersion()
          }
        );
      }

      // Store original path and version in request
      req.originalPath = req.path;
      (req as any).version = version;

      // Map endpoint for version
      const mappedPath = this.config.versionManager.mapEndpoint(version, req.path!);
      if (mappedPath !== req.path) {
        req.path = mappedPath;
      }

      // Transform request if target version specified
      if (this.config.targetVersion && this.config.targetVersion !== version) {
        this.config.versionManager.transformRequest(req, this.config.targetVersion);
      }

      // Execute request
      const response = await next();

      // Transform response if target version specified
      let finalResponse = response;
      if (this.config.targetVersion && this.config.targetVersion !== version) {
        finalResponse = this.config.versionManager.transformResponse(
          response,
          this.config.targetVersion,
          version
        );
      }

      // Add version headers
      if (this.config.addVersionHeaders) {
        finalResponse.headers = {
          ...finalResponse.headers,
          'API-Version': version,
          'API-Default-Version': this.config.versionManager.getDefaultVersion()
        };
      }

      // Add deprecation warnings
      if (this.config.addDeprecationWarnings && this.config.versionManager.isVersionDeprecated(version)) {
        const versionConfig = this.config.versionManager.getVersion(version);

        finalResponse.headers = {
          ...finalResponse.headers,
          'Deprecation': 'true',
          'Sunset': versionConfig?.sunsetDate?.toISOString() || '',
          'Link': this.buildVersionLinkHeader(version)
        };

        // Add warning body
        if (finalResponse.body && typeof finalResponse.body === 'object') {
          finalResponse.body = {
            ...finalResponse.body,
            _warning: {
              message: `API version ${version} is deprecated`,
              sunsetDate: versionConfig?.sunsetDate,
              recommendedVersion: this.config.versionManager.getDefaultVersion(),
              migrationGuide: versionConfig?.endpoints?.['/migration']
            }
          };
        }
      }

      return finalResponse;
    };
  }

  /**
   * Build link header for version information
   */
  private buildVersionLinkHeader(currentVersion: string): string {
    const activeVersions = this.config.versionManager.getActiveVersions();
    const links: string[] = [];

    for (const version of activeVersions) {
      if (version.version !== currentVersion) {
        links.push(`<${version.version}>; rel="alternate"; title="Version ${version.version}"`);
      }
    }

    return links.join(', ');
  }

  /**
   * Create error response
   */
  private createErrorResponse(
    statusCode: number,
    message: string,
    errorCode: string,
    details?: any
  ): GatewayResponse {
    return {
      statusCode,
      body: {
        error: message,
        errorCode,
        ...details
      },
      headers: {
        'Content-Type': 'application/json'
      }
    };
  }

  /**
   * Get version manager
   */
  getVersionManager(): APIVersionManager {
    return this.config.versionManager;
  }
}

/**
 * Factory function to create version manager middleware
 */
export function createVersionManagerMiddleware(
  config?: VersionManagerMiddlewareConfig
): VersionManagerMiddleware {
  return new VersionManagerMiddleware(config);
}

/**
 * Create path-based version routing middleware
 */
export function createPathVersionMiddleware(
  versions: string[],
  defaultVersion: string = '1.0'
): VersionManagerMiddleware {
  const manager = new VersionManagerMiddleware({
    defaultVersion,
    versionFormats: [VersionFormat.PATH]
  });

  const versionManager = manager.getVersionManager();
  for (const version of versions) {
    versionManager.addVersion({
      version,
      format: VersionFormat.PATH,
      status: VersionStatus.ACTIVE,
      releaseDate: new Date()
    });
  }

  return manager;
}

/**
 * Create header-based version routing middleware
 */
export function createHeaderVersionMiddleware(
  versions: string[],
  defaultVersion: string = '1.0'
): VersionManagerMiddleware {
  const manager = new VersionManagerMiddleware({
    defaultVersion,
    versionFormats: [VersionFormat.HEADER, VersionFormat.PATH]
  });

  const versionManager = manager.getVersionManager();
  for (const version of versions) {
    versionManager.addVersion({
      version,
      format: VersionFormat.HEADER,
      status: VersionStatus.ACTIVE,
      releaseDate: new Date()
    });
  }

  return manager;
}

/**
 * Version documentation endpoint
 */
export function createVersionDocumentationEndpoint(versionManager: APIVersionManager) {
  return async (req: GatewayRequest): Promise<GatewayResponse> => {
    const version = req.query?.['version'] || versionManager.getDefaultVersion();

    const docs = versionManager.getDocumentation(version);
    const config = versionManager.getVersion(version);

    if (!docs || !config) {
      return {
        statusCode: 404,
        body: {
          error: 'Version documentation not found',
          version
        },
        headers: {
          'Content-Type': 'application/json'
        }
      };
    }

    return {
      statusCode: 200,
      body: {
        version,
        status: config.status,
        releaseDate: config.releaseDate,
        deprecationDate: config.deprecationDate,
        sunsetDate: config.sunsetDate,
        documentation: docs
      },
      headers: {
        'Content-Type': 'application/json'
      }
    };
  };
}
