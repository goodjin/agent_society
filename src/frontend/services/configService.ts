/**
 * Configuration Service
 * Handles all configuration-related API calls
 */

import { apiClient } from './api';
import type {
  AppConfig,
  LlmServiceConfig,
  ExternalModelCandidate,
  ExternalModelCopyConfigResult,
  ExternalModelImportResult,
  DataDirConfig,
  UpdateConfigInput,
} from '../types';

/**
 * Configuration service endpoints
 */
const CONFIG_ENDPOINTS = {
  GET_CONFIG: '/config',
  UPDATE_CONFIG: '/config',
  GET_LLM_SERVICES: '/config/llm-services',
  GET_LLM_SERVICE: (id: string) => `/config/llm-services/${id}`,
  CREATE_LLM_SERVICE: '/config/llm-services',
  UPDATE_LLM_SERVICE: (id: string) => `/config/llm-services/${id}`,
  DELETE_LLM_SERVICE: (id: string) => `/config/llm-services/${id}`,
  SCAN_EXTERNAL_MODELS: '/config/external-models/scan',
  IMPORT_EXTERNAL_MODELS: '/config/external-models/import',
  COPY_EXTERNAL_MODEL_CONFIGS: '/config/external-models/copy-config',
  GET_DATADIRS: '/config/datadirs',
  GET_DATADIR: (id: string) => `/config/datadirs/${id}`,
};

/**
 * Get application configuration
 */
export async function getConfig(): Promise<AppConfig> {
  const response = await apiClient.get<AppConfig>(CONFIG_ENDPOINTS.GET_CONFIG);
  return response.data as AppConfig;
}

/**
 * Update application configuration
 */
export async function updateConfig(input: UpdateConfigInput): Promise<AppConfig> {
  const response = await apiClient.put<AppConfig>(CONFIG_ENDPOINTS.UPDATE_CONFIG, input);
  return response.data as AppConfig;
}

/**
 * Get all LLM services
 */
export async function getLlmServices(): Promise<LlmServiceConfig[]> {
  const response = await apiClient.get<{ services: LlmServiceConfig[] }>(
    CONFIG_ENDPOINTS.GET_LLM_SERVICES
  );
  return response.data?.services || [];
}

/**
 * Get a single LLM service by ID
 */
export async function getLlmService(serviceId: string): Promise<LlmServiceConfig> {
  const response = await apiClient.get<LlmServiceConfig>(
    CONFIG_ENDPOINTS.GET_LLM_SERVICE(serviceId)
  );
  return response.data as LlmServiceConfig;
}

/**
 * Create a new LLM service
 */
export async function createLlmService(
  input: Omit<LlmServiceConfig, 'id'>
): Promise<LlmServiceConfig> {
  const response = await apiClient.post<LlmServiceConfig>(
    CONFIG_ENDPOINTS.CREATE_LLM_SERVICE,
    input
  );
  return response.data as LlmServiceConfig;
}

/**
 * Update an LLM service
 */
export async function updateLlmService(
  serviceId: string,
  input: Partial<LlmServiceConfig>
): Promise<LlmServiceConfig> {
  const response = await apiClient.put<LlmServiceConfig>(
    CONFIG_ENDPOINTS.UPDATE_LLM_SERVICE(serviceId),
    input
  );
  return response.data as LlmServiceConfig;
}

/**
 * Delete an LLM service
 */
export async function deleteLlmService(serviceId: string): Promise<{
  success: boolean;
  message: string;
}> {
  const response = await apiClient.delete<{
    success: boolean;
    message: string;
  }>(CONFIG_ENDPOINTS.DELETE_LLM_SERVICE(serviceId));
  return response.data as {
    success: boolean;
    message: string;
  };
}

/**
 * Scan model configs from local agent tools
 */
export async function scanExternalModelConfigs(): Promise<{
  candidates: ExternalModelCandidate[];
  errors: string[];
}> {
  const response = await apiClient.get<{
    candidates: ExternalModelCandidate[];
    errors: string[];
  }>(CONFIG_ENDPOINTS.SCAN_EXTERNAL_MODELS);
  return {
    candidates: response.data?.candidates || [],
    errors: response.data?.errors || [],
  };
}

/**
 * Import selected external model configs
 */
export async function importExternalModelConfigs(
  candidates: Array<Pick<ExternalModelCandidate, 'source' | 'id'>>
): Promise<ExternalModelImportResult> {
  const response = await apiClient.post<ExternalModelImportResult>(
    CONFIG_ENDPOINTS.IMPORT_EXTERNAL_MODELS,
    { candidates }
  );
  return response.data as ExternalModelImportResult;
}

/**
 * Copy selected external model configs with full API keys
 */
export async function copyExternalModelConfigs(
  candidates: Array<Pick<ExternalModelCandidate, 'source' | 'id'>>
): Promise<ExternalModelCopyConfigResult> {
  const response = await apiClient.post<ExternalModelCopyConfigResult>(
    CONFIG_ENDPOINTS.COPY_EXTERNAL_MODEL_CONFIGS,
    { candidates }
  );
  return response.data as ExternalModelCopyConfigResult;
}

/**
 * Get all data directories
 */
export async function getDataDirs(): Promise<DataDirConfig[]> {
  const response = await apiClient.get<{ dataDirs: DataDirConfig[] }>(
    CONFIG_ENDPOINTS.GET_DATADIRS
  );
  return response.data?.dataDirs || [];
}

/**
 * Get a single data directory by ID
 */
export async function getDataDir(dirId: string): Promise<DataDirConfig> {
  const response = await apiClient.get<DataDirConfig>(CONFIG_ENDPOINTS.GET_DATADIR(dirId));
  return response.data as DataDirConfig;
}

/**
 * Configuration service object
 */
export const configService = {
  getConfig,
  updateConfig,
  getLlmServices,
  getLlmService,
  createLlmService,
  updateLlmService,
  deleteLlmService,
  scanExternalModelConfigs,
  importExternalModelConfigs,
  copyExternalModelConfigs,
  getDataDirs,
  getDataDir,
};
