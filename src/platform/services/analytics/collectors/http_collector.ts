/**
 * HTTP Data Collector
 *
 * Collects data from HTTP endpoints via polling and webhooks.
 * Supports various authentication methods and request configurations.
 */

import { BaseCollector } from './base_collector.js';
import type { CollectedData, HttpCollectionConfig, ValidationResult } from '../types.js';
import type { ModuleLogger } from '../../../../types/global.js';

/**
 * HTTP Collector implementation
 */
export class HttpCollector extends BaseCollector {
  readonly name = 'http';
  readonly sourceType = 'http' as const;

  private config: HttpCollectionConfig;
  private lastModified: number | null = null;
  private etag: string | null = null;

  /**
   * @param {string} id - Unique identifier for this collector
   * @param {HttpCollectionConfig} config
   * @param {{logger?: ModuleLogger}} options
   */
  constructor(
    public id: string,
    config: HttpCollectionConfig,
    options: { logger?: ModuleLogger } = {}
  ) {
    super(options);
    this.config = config;
  }

  /**
   * Collect data from HTTP endpoint
   * @returns {Promise<CollectedData[]>}
   */
  async collect(): Promise<CollectedData[]> {
    const results: CollectedData[] = [];

    try {
      const headers = this._buildHeaders();
      const requestOptions: RequestInit = {
        method: this.config.method || 'GET',
        headers,
        signal: AbortSignal.timeout(this.config.timeout || 30000),
      };

      const response = await fetch(this.config.url, requestOptions);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      // Check for conditional request results
      if (response.status === 304) {
        void this.log?.debug?.('No new data available (304 Not Modified)');
        return results;
      }

      // Store ETag and Last-Modified for conditional requests
      this.etag = response.headers.get('ETag');
      const lastModified = response.headers.get('Last-Modified');
      if (lastModified) {
        this.lastModified = new Date(lastModified).getTime();
      }

      const contentType = response.headers.get('content-type') || 'application/json';
      const rawData = await response.text();

      // Parse response based on content type
      let parsedData: unknown;
      if (contentType.includes('application/json')) {
        parsedData = JSON.parse(rawData);
      } else {
        parsedData = rawData;
      }

      const collectedData: CollectedData = {
        source: this.id,
        type: this.sourceType,
        timestamp: new Date().toISOString(),
        data: parsedData,
        metadata: {
          url: this.config.url,
          contentType,
          statusCode: response.status,
          etag: this.etag,
        },
      };

      results.push(collectedData);
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error?.('HTTP collection failed', { url: this.config.url, error: message });
      throw err;
    }

    return results;
  }

  /**
   * Validate HTTP response data
   * @param {unknown} data
   * @returns {ValidationResult}
   */
  override validate(data: unknown): ValidationResult {
    const baseValidation = super.validate(data);
    if (!baseValidation.valid) {
      return baseValidation;
    }

    const errors: string[] = [];

    // Validate response data structure
    if (typeof data !== 'object' || data === null) {
      errors.push('Data must be an object');
    }

    // Validate expected fields if configured
    if (this.config.expectedFields) {
      for (const field of this.config.expectedFields) {
        if (!(field in (data as object))) {
          errors.push(`Missing expected field: ${field}`);
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined,
    };
  }

  /**
   * Build request headers with authentication
   * @returns {Record<string, string>}
   * @private
   */
  private _buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      ...this.config.headers,
      'Accept': 'application/json',
    };

    // Add conditional request headers
    if (this.etag) {
      headers['If-None-Match'] = this.etag;
    }
    if (this.lastModified) {
      headers['If-Modified-Since'] = new Date(this.lastModified).toUTCString();
    }

    // Add authentication
    if (this.config.auth) {
      switch (this.config.auth.type) {
        case 'basic':
          const credentials = `${this.config.auth.credentials.username}:${this.config.auth.credentials.password}`;
          headers['Authorization'] = `Basic ${Buffer.from(credentials).toString('base64')}`;
          break;

        case 'bearer':
          headers['Authorization'] = `Bearer ${this.config.auth.credentials.token}`;
          break;

        case 'apiKey':
          const keyName = this.config.auth.credentials.headerName || 'X-API-Key';
          headers[keyName] = this.config.auth.credentials.key;
          break;
      }
    }

    return headers;
  }

  /**
   * Update collector configuration
   * @param {HttpCollectionConfig} config
   * @returns {void}
   */
  updateConfig(config: Partial<HttpCollectionConfig>): void {
    this.config = { ...this.config, ...config };
    void this.log?.info?.('HTTP collector configuration updated');
  }
}

/**
 * Webhook Handler - Manages incoming webhook data
 */
export class WebhookHandler {
  private log: ModuleLogger | Console;
  private endpoints = new Map<string, WebhookEndpoint>();
  private pendingData: Array<{ webhookId: string; data: CollectedData; timestamp: number }> = [];

  constructor(options: { logger?: ModuleLogger } = {}) {
    this.log = options.logger || console;
  }

  /**
   * Register a webhook endpoint
   * @param {string} webhookId
   * @param {{path?: string, secret?: string, validateSignature?: boolean}} config
   * @returns {void}
   */
  registerEndpoint(
    webhookId: string,
    config: {
      path?: string;
      secret?: string;
      validateSignature?: boolean;
    } = {}
  ): void {
    const endpoint: WebhookEndpoint = {
      webhookId,
      path: config.path || `/webhook/${webhookId}`,
      secret: config.secret,
      validateSignature: config.validateSignature || false,
      receiveCount: 0,
      lastReceived: undefined,
    };

    this.endpoints.set(webhookId, endpoint);
    void this.log?.info?.(`Registered webhook endpoint: ${webhookId} at ${endpoint.path}`);
  }

  /**
   * Unregister a webhook endpoint
   * @param {string} webhookId
   * @returns {boolean}
   */
  unregisterEndpoint(webhookId: string): boolean {
    const result = this.endpoints.delete(webhookId);
    if (result) {
      void this.log?.info?.(`Unregistered webhook endpoint: ${webhookId}`);
    }
    return result;
  }

  /**
   * Handle incoming webhook data
   * @param {string} webhookId
   * @param {unknown} data
   * @param {{signature?: string, headers?: Record<string, string>}} options
   * @returns {Promise<CollectedData>}
   */
  async handleWebhook(
    webhookId: string,
    data: unknown,
    options: {
      signature?: string;
      headers?: Record<string, string>;
    } = {}
  ): Promise<CollectedData> {
    const endpoint = this.endpoints.get(webhookId);
    if (!endpoint) {
      throw new Error(`Webhook endpoint not found: ${webhookId}`);
    }

    // Validate signature if required
    if (endpoint.validateSignature && endpoint.secret) {
      if (!options.signature || !this._validateSignature(data, options.signature, endpoint.secret)) {
        throw new Error('Invalid webhook signature');
      }
    }

    // Update endpoint stats
    endpoint.receiveCount++;
    endpoint.lastReceived = new Date().toISOString();

    const collectedData: CollectedData = {
      source: `webhook:${webhookId}`,
      type: 'webhook',
      timestamp: new Date().toISOString(),
      data,
      metadata: {
        webhookId,
        headers: options.headers,
      },
    };

    this.pendingData.push({
      webhookId,
      data: collectedData,
      timestamp: Date.now(),
    });

    void this.log?.debug?.(`Received webhook data from ${webhookId}`);
    return collectedData;
  }

  /**
   * Get pending data from webhooks
   * @returns {CollectedData[]}
   */
  getPendingData(): CollectedData[] {
    const data = this.pendingData.map((item) => item.data);
    this.pendingData = [];
    return data;
  }

  /**
   * Get endpoint statistics
   * @param {string} webhookId
   * @returns {{receiveCount: number, lastReceived: string | undefined} | undefined}
   */
  getEndpointStats(webhookId: string): {
    receiveCount: number;
    lastReceived: string | undefined;
  } | undefined {
    const endpoint = this.endpoints.get(webhookId);
    if (!endpoint) {
      return undefined;
    }

    return {
      receiveCount: endpoint.receiveCount,
      lastReceived: endpoint.lastReceived,
    };
  }

  /**
   * Get all endpoints
   * @returns {Array<{webhookId: string, path: string, receiveCount: number, lastReceived: string | undefined}>}
   */
  getAllEndpoints(): Array<{
    webhookId: string;
    path: string;
    receiveCount: number;
    lastReceived: string | undefined;
  }> {
    return Array.from(this.endpoints.values()).map((ep) => ({
      webhookId: ep.webhookId,
      path: ep.path,
      receiveCount: ep.receiveCount,
      lastReceived: ep.lastReceived,
    }));
  }

  /**
   * Validate webhook signature
   * @param {unknown} data
   * @param {string} signature
   * @param {string} secret
   * @returns {boolean}
   * @private
   */
  private _validateSignature(data: unknown, signature: string, secret: string): boolean {
    // Simple HMAC validation - can be enhanced
    const crypto = require('node:crypto');
    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(JSON.stringify(data));
    const expectedSignature = hmac.digest('hex');
    return signature === expectedSignature;
  }

  /**
   * Clean up resources
   * @returns {void}
   */
  cleanup(): void {
    this.endpoints.clear();
    this.pendingData = [];
    void this.log?.info('Webhook handler cleaned up');
  }
}

/**
 * Webhook endpoint structure
 */
interface WebhookEndpoint {
  webhookId: string;
  path: string;
  secret?: string;
  validateSignature: boolean;
  receiveCount: number;
  lastReceived?: string;
}

/**
 * Extended HTTP collection config with expected fields
 */
interface ExtendedHttpConfig extends HttpCollectionConfig {
  expectedFields?: string[];
}
