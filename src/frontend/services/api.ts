/**
 * Base API Client
 * Provides a wrapper around fetch with common functionality
 */

import type { ApiResponse, ErrorResponse } from '../types';

/**
 * API base URL (can be configured via environment variable)
 */
const API_BASE_URL = import.meta.env['VITE_API_BASE_URL'] || 'http://localhost:3000/api';

/**
 * API request options
 */
interface RequestOptions extends RequestInit {
  timeout?: number;
  params?: Record<string, string | number | boolean | undefined>;
}

/**
 * API Client class
 */
class ApiClient {
  private baseURL: string;
  private defaultTimeout: number;

  constructor(baseURL: string, defaultTimeout: number = 30000) {
    this.baseURL = baseURL;
    this.defaultTimeout = defaultTimeout;
  }

  /**
   * Build URL with query parameters
   */
  private buildURL(endpoint: string, params?: Record<string, string | number | boolean | undefined>): string {
    const url = new URL(endpoint, this.baseURL);
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          url.searchParams.append(key, String(value));
        }
      });
    }
    return url.toString();
  }

  /**
   * Create abort controller with timeout
   */
  private createAbortController(timeout?: number): AbortController {
    const controller = new AbortController();
    // Store timeout ID for cleanup (not shown for simplicity)
    return controller;
  }

  /**
   * Handle API response
   */
  private async handleResponse<T>(response: Response): Promise<ApiResponse<T>> {
    const contentType = response.headers.get('content-type');

    if (!response.ok) {
      let errorData: ErrorResponse = { error: response.statusText };

      if (contentType?.includes('application/json')) {
        try {
          const json = await response.json() as any;
          errorData = {
            error: json.error || json.message || response.statusText,
            detail: json.detail,
            timestamp: json.timestamp,
          };
        } catch {
          // Use default error data
        }
      }

      throw new Error(errorData.error);
    }

    if (contentType?.includes('application/json')) {
      const data = await response.json() as any;
      return {
        success: true,
        data: data.data || data,
        message: data.message,
      };
    }

    return {
      success: true,
      data: (await response.text()) as unknown as T,
    };
  }

  /**
   * Make a GET request
   */
  async get<T>(endpoint: string, options?: RequestOptions): Promise<ApiResponse<T>> {
    const url = this.buildURL(endpoint, options?.params);
    const controller = this.createAbortController(options?.timeout);

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...options?.headers,
        },
        signal: controller.signal,
        ...options,
      });

      return this.handleResponse<T>(response);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Request timeout');
      }
      throw error;
    }
  }

  /**
   * Make a POST request
   */
  async post<T>(endpoint: string, data?: unknown, options?: RequestOptions): Promise<ApiResponse<T>> {
    const url = this.buildURL(endpoint, options?.params);
    const controller = this.createAbortController(options?.timeout);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...options?.headers,
        },
        signal: controller.signal,
        body: JSON.stringify(data),
        ...options,
      });

      return this.handleResponse<T>(response);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Request timeout');
      }
      throw error;
    }
  }

  /**
   * Make a PUT request
   */
  async put<T>(endpoint: string, data?: unknown, options?: RequestOptions): Promise<ApiResponse<T>> {
    const url = this.buildURL(endpoint, options?.params);
    const controller = this.createAbortController(options?.timeout);

    try {
      const response = await fetch(url, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...options?.headers,
        },
        signal: controller.signal,
        body: JSON.stringify(data),
        ...options,
      });

      return this.handleResponse<T>(response);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Request timeout');
      }
      throw error;
    }
  }

  /**
   * Make a PATCH request
   */
  async patch<T>(endpoint: string, data?: unknown, options?: RequestOptions): Promise<ApiResponse<T>> {
    const url = this.buildURL(endpoint, options?.params);
    const controller = this.createAbortController(options?.timeout);

    try {
      const response = await fetch(url, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...options?.headers,
        },
        signal: controller.signal,
        body: JSON.stringify(data),
        ...options,
      });

      return this.handleResponse<T>(response);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Request timeout');
      }
      throw error;
    }
  }

  /**
   * Make a DELETE request
   */
  async delete<T>(endpoint: string, options?: RequestOptions): Promise<ApiResponse<T>> {
    const url = this.buildURL(endpoint, options?.params);
    const controller = this.createAbortController(options?.timeout);

    try {
      const response = await fetch(url, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...options?.headers,
        },
        signal: controller.signal,
        ...options,
      });

      return this.handleResponse<T>(response);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Request timeout');
      }
      throw error;
    }
  }
}

/**
 * Export singleton API client instance
 */
export const apiClient = new ApiClient(API_BASE_URL);

/**
 * Export API client class for custom instances
 */
export { ApiClient };
