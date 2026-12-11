/**
 * Frontend type definitions index file
 * Exports all type definitions for easy importing
 */

export * from './agent';
export * from './task';
export * from './artifact';
export * from './message';
export * from './monitoring';
export * from './config';

/**
 * Common API response wrapper
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

/**
 * Paginated response
 */
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Error response
 */
export interface ErrorResponse {
  error: string;
  detail?: string;
  timestamp?: string;
}
