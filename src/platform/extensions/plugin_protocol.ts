/**
 * Plugin Communication Protocol
 * Defines serialization, versioning, and compatibility handling
 */

import type {
  ProtocolVersion,
  SerializedMessage,
  PluginEvent
} from './plugin_types.js';
import { createNoopModuleLogger } from '../utils/logger/logger.js';

/**
 * Current protocol version
 */
const CURRENT_PROTOCOL_VERSION: ProtocolVersion = {
  major: 1,
  minor: 0,
  patch: 0
};

/**
 * Protocol compatibility matrix
 */
interface CompatibilityRule {
  /** Source version range */
  from: { min: ProtocolVersion; max: ProtocolVersion };
  /** Target version */
  to: ProtocolVersion;
  /** Conversion function */
  convert: (data: unknown) => unknown;
}

/**
 * Encoding format
 */
enum EncodingFormat {
  JSON = 'json',
  MSGPACK = 'msgpack',
  CBOR = 'cbor'
}

/**
 * Compression format
 */
enum CompressionFormat {
  NONE = 'none',
  GZIP = 'gzip',
  BROTLI = 'brotli'
}

/**
 * Plugin Communication Protocol Manager
 * Handles message serialization, version compatibility, and protocol upgrades
 */
export class PluginProtocolManager {
  private currentVersion: ProtocolVersion = CURRENT_PROTOCOL_VERSION;
  private compatibilityRules: Map<string, CompatibilityRule[]> = new Map();
  private log: ReturnType<typeof createNoopModuleLogger>;
  private supportedEncodings = new Set<EncodingFormat>([EncodingFormat.JSON]);
  private supportedCompressions = new Set<CompressionFormat>([CompressionFormat.NONE]);

  constructor(options?: { logger?: any }) {
    this.log = options?.logger ?? createNoopModuleLogger();
    this.initializeCompatibilityRules();
  }

  /**
   * Serialize a message
   */
  async serialize(
    message: PluginEvent,
    options?: {
      encoding?: 'json' | 'msgpack' | 'cbor';
      compression?: 'none' | 'gzip' | 'brotli';
    }
  ): Promise<SerializedMessage> {
    const encoding = (options?.encoding ?? 'json') as EncodingFormat;
    const compression = (options?.compression ?? 'none') as CompressionFormat;

    // Validate encoding
    if (!this.supportedEncodings.has(encoding)) {
      throw new Error(`Unsupported encoding: ${encoding}`);
    }

    // Validate compression
    if (!this.supportedCompressions.has(compression)) {
      throw new Error(`Unsupported compression: ${compression}`);
    }

    // Encode payload
    let payload: string;
    switch (encoding) {
      case EncodingFormat.JSON:
        payload = JSON.stringify(message);
        break;
      default:
        throw new Error(`Encoding not implemented: ${encoding}`);
    }

    // Compress if requested
    if (compression !== 'none') {
      payload = await this.compress(payload, compression);
    }

    const serialized: SerializedMessage = {
      protocol: this.currentVersion,
      type: message.type,
      payload,
      compression,
      encoding
    };

    void this.log.debug('Message serialized', {
      type: message.type,
      encoding,
      compression,
      size: payload.length
    });

    return serialized;
  }

  /**
   * Deserialize a message
   */
  async deserialize(serialized: SerializedMessage): Promise<PluginEvent> {
    // Validate protocol version
    if (!this.isVersionCompatible(serialized.protocol)) {
      throw new Error(`Incompatible protocol version: ${this.formatVersion(serialized.protocol)}`);
    }

    // Decompress if needed
    let payload = serialized.payload;
    if (serialized.compression && serialized.compression !== 'none') {
      payload = await this.decompress(payload, serialized.compression as CompressionFormat);
    }

    // Decode payload
    let message: PluginEvent;
    switch (serialized.encoding) {
      case EncodingFormat.JSON:
        message = JSON.parse(payload) as PluginEvent;
        break;
      default:
        throw new Error(`Encoding not implemented: ${serialized.encoding}`);
    }

    // Apply version conversion if needed
    message = this.applyVersionConversion(message, serialized.protocol);

    void this.log.debug('Message deserialized', {
      type: message.type,
      encoding: serialized.encoding,
      compression: serialized.compression
    });

    return message;
  }

  /**
   * Get current protocol version
   */
  getCurrentVersion(): ProtocolVersion {
    return { ...this.currentVersion };
  }

  /**
   * Set protocol version
   */
  setProtocolVersion(version: ProtocolVersion): void {
    this.currentVersion = version;
    void this.log.info('Protocol version updated', { version: this.formatVersion(version) });
  }

  /**
   * Check if version is compatible
   */
  isVersionCompatible(version: ProtocolVersion): boolean {
    // Major version must match
    if (version.major !== this.currentVersion.major) {
      return false;
    }

    // Minor version must be <= current
    if (version.minor > this.currentVersion.minor) {
      return false;
    }

    return true;
  }

  /**
   * Get minimum compatible version
   */
  getMinCompatibleVersion(): ProtocolVersion {
    return {
      major: this.currentVersion.major,
      minor: 0,
      patch: 0
    };
  }

  /**
   * Register a compatibility rule
   */
  registerCompatibilityRule(messageType: string, rule: CompatibilityRule): void {
    if (!this.compatibilityRules.has(messageType)) {
      this.compatibilityRules.set(messageType, []);
    }
    this.compatibilityRules.get(messageType)!.push(rule);
    void this.log.debug('Compatibility rule registered', { messageType });
  }

  /**
   * Get protocol information
   */
  getProtocolInfo(): {
    currentVersion: string;
    minCompatibleVersion: string;
    supportedEncodings: string[];
    supportedCompressions: string[];
    compatibilityRules: number;
  } {
    return {
      currentVersion: this.formatVersion(this.currentVersion),
      minCompatibleVersion: this.formatVersion(this.getMinCompatibleVersion()),
      supportedEncodings: Array.from(this.supportedEncodings),
      supportedCompressions: Array.from(this.supportedCompressions),
      compatibilityRules: this.compatibilityRules.size
    };
  }

  /**
   * Handle protocol upgrade
   */
  async upgradeProtocol(newVersion: ProtocolVersion): Promise<{ ok: boolean; error?: string }> {
    // Validate new version
    if (newVersion.major < this.currentVersion.major) {
      return { ok: false, error: 'Cannot downgrade major version' };
    }

    if (newVersion.major === this.currentVersion.major &&
        newVersion.minor < this.currentVersion.minor) {
      return { ok: false, error: 'Cannot downgrade minor version' };
    }

    const oldVersion = { ...this.currentVersion };
    this.currentVersion = newVersion;

    void this.log.info('Protocol upgraded', {
      from: this.formatVersion(oldVersion),
      to: this.formatVersion(newVersion)
    });

    return { ok: true };
  }

  /**
   * Create version handshake message
   */
  createHandshake(): {
    protocol: ProtocolVersion;
    minVersion: ProtocolVersion;
    encodings: string[];
    compressions: string[];
  } {
    return {
      protocol: this.currentVersion,
      minVersion: this.getMinCompatibleVersion(),
      encodings: Array.from(this.supportedEncodings),
      compressions: Array.from(this.supportedCompressions)
    };
  }

  /**
   * Negotiate protocol with remote
   */
  negotiateProtocol(remoteHandshake: {
    protocol: ProtocolVersion;
    minVersion: ProtocolVersion;
    encodings: string[];
    compressions: string[];
  }): {
    ok: boolean;
    version?: ProtocolVersion;
    encoding?: string;
    compression?: string;
    error?: string;
  } {
    // Find compatible version
    const version = this.findCompatibleVersion(remoteHandshake.protocol, remoteHandshake.minVersion);
    if (!version) {
      return { ok: false, error: 'No compatible protocol version' };
    }

    // Find compatible encoding
    const encoding = Array.from(this.supportedEncodings).find(e =>
      remoteHandshake.encodings.includes(e)
    );
    if (!encoding) {
      return { ok: false, error: 'No compatible encoding' };
    }

    // Find compatible compression
    const compression = Array.from(this.supportedCompressions).find(c =>
      remoteHandshake.compressions.includes(c)
    );
    if (!compression) {
      return { ok: false, error: 'No compatible compression' };
    }

    return {
      ok: true,
      version,
      encoding,
      compression
    };
  }

  /**
   * Shutdown the protocol manager
   */
  async shutdown(): Promise<void> {
    this.compatibilityRules.clear();
    void this.log.info('Protocol manager shut down');
  }

  /**
   * Initialize compatibility rules
   */
  private initializeCompatibilityRules(): void {
    // Add example compatibility rule for future versions
    // This is a placeholder for actual version conversion logic
  }

  /**
   * Apply version conversion to message
   */
  private applyVersionConversion(message: PluginEvent, sourceVersion: ProtocolVersion): PluginEvent {
    // If versions match, no conversion needed
    if (sourceVersion.major === this.currentVersion.major &&
        sourceVersion.minor === this.currentVersion.minor) {
      return message;
    }

    // Check for conversion rules
    const rules = this.compatibilityRules.get(message.type);
    if (!rules || rules.length === 0) {
      return message;
    }

    // Find applicable rule
    const rule = rules.find(r =>
      this.isVersionInRange(sourceVersion, r.from.min, r.from.max)
    );

    if (rule) {
      try {
        return { ...message, data: rule.convert(message.data) } as PluginEvent;
      } catch (error) {
        void this.log.error('Version conversion failed', {
          type: message.type,
          from: this.formatVersion(sourceVersion),
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }

    return message;
  }

  /**
   * Check if version is in range
   */
  private isVersionInRange(
    version: ProtocolVersion,
    min: ProtocolVersion,
    max: ProtocolVersion
  ): boolean {
    const v = this.versionToNumber(version);
    return v >= this.versionToNumber(min) && v <= this.versionToNumber(max);
  }

  /**
   * Find compatible version
   */
  private findCompatibleVersion(
    remoteVersion: ProtocolVersion,
    remoteMinVersion: ProtocolVersion
  ): ProtocolVersion | null {
    // Use the lower of the two versions
    const remoteNum = this.versionToNumber(remoteVersion);
    const localNum = this.versionToNumber(this.currentVersion);
    const remoteMinNum = this.versionToNumber(remoteMinVersion);
    const localMinNum = this.versionToNumber(this.getMinCompatibleVersion());

    const maxMin = Math.max(remoteMinNum, localMinNum);
    const minMax = Math.min(remoteNum, localNum);

    if (maxMin > minMax) {
      return null; // No overlap
    }

    return this.numberToVersion(Math.min(remoteNum, localNum));
  }

  /**
   * Convert version to number for comparison
   */
  private versionToNumber(version: ProtocolVersion): number {
    return version.major * 1000000 + version.minor * 1000 + version.patch;
  }

  /**
   * Convert number to version
   */
  private numberToVersion(num: number): ProtocolVersion {
    return {
      major: Math.floor(num / 1000000),
      minor: Math.floor((num % 1000000) / 1000),
      patch: num % 1000
    };
  }

  /**
   * Format version as string
   */
  private formatVersion(version: ProtocolVersion): string {
    return `${version.major}.${version.minor}.${version.patch}`;
  }

  /**
   * Compress data
   */
  private async compress(data: string, compression: CompressionFormat): Promise<string> {
    // Placeholder for compression implementation
    // In a real implementation, this would use zlib or similar
    if (compression === CompressionFormat.NONE) {
      return data;
    }
    throw new Error(`Compression not implemented: ${compression}`);
  }

  /**
   * Decompress data
   */
  private async decompress(data: string, compression: CompressionFormat): Promise<string> {
    // Placeholder for decompression implementation
    // In a real implementation, this would use zlib or similar
    if (compression === CompressionFormat.NONE) {
      return data;
    }
    throw new Error(`Decompression not implemented: ${compression}`);
  }
}

/**
 * Export current protocol version
 */
export function getCurrentProtocolVersion(): ProtocolVersion {
  return { ...CURRENT_PROTOCOL_VERSION };
}
