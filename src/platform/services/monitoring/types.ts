/**
 * Performance Monitoring System Type Definitions
 */

/**
 * Metric data types
 */
export type MetricType = 'cpu' | 'memory' | 'disk' | 'network';

/**
 * CPU metric data
 */
export interface CPUMetricData {
  type: 'cpu';
  timestamp: string;
  usage: number; // Overall CPU usage (0-100)
  loadAverage: {
    '1min': number;
    '5min': number;
    '15min': number;
  };
  processUsage: number; // Current process CPU usage (0-100)
  coreCount?: number;
  cores?: Array<{
    core: number;
    usage: number;
  }>;
}

/**
 * Memory metric data
 */
export interface MemoryMetricData {
  type: 'memory';
  timestamp: string;
  total: number; // Total memory in bytes
  used: number; // Used memory in bytes
  free: number; // Free memory in bytes
  usage: number; // Usage percentage (0-100)
  heap?: {
    total: number;
    used: number;
    limit: number;
  };
  swap?: {
    total: number;
    used: number;
    free: number;
  };
}

/**
 * Disk metric data
 */
export interface DiskMetricData {
  type: 'disk';
  timestamp: string;
  path: string;
  total: number; // Total disk space in bytes
  used: number; // Used disk space in bytes
  free: number; // Free disk space in bytes
  usage: number; // Usage percentage (0-100)
  io?: {
    readBytes: number;
    writeBytes: number;
    readCount: number;
    writeCount: number;
  };
}

/**
 * Network metric data
 */
export interface NetworkMetricData {
  type: 'network';
  timestamp: string;
  interface: string;
  stats?: {
    rxBytes: number; // Received bytes
    txBytes: number; // Transmitted bytes
    rxPackets: number;
    txPackets: number;
    rxErrors: number;
    txErrors: number;
  };
  connections?: {
    total: number;
    established: number;
    listening: number;
    timeWait: number;
  };
  latency?: {
    min: number;
    max: number;
    avg: number;
  };
}

/**
 * Union type for all metric data
 */
export type MetricData = CPUMetricData | MemoryMetricData | DiskMetricData | NetworkMetricData;

/**
 * Alert severity levels
 */
export type AlertSeverity = 'info' | 'warning' | 'critical';

/**
 * Alert data
 */
export interface Alert {
  id: string;
  type: MetricType;
  severity: AlertSeverity;
  message: string;
  timestamp: string;
  data: MetricData;
  threshold: number;
  currentValue: number;
}

/**
 * Alert callback function type
 */
export type AlertCallback = (alert: Alert) => void | Promise<void>;

/**
 * Metrics collector interface
 */
export interface MetricsCollector {
  readonly name: string;
  readonly interval: number;
  collect(): Promise<MetricData[]>;
}

/**
 * Metrics storage interface
 */
export interface MetricsStorage {
  save(metrics: MetricData[]): Promise<void>;
  query(type: MetricType, startTime: Date, endTime: Date): Promise<MetricData[]>;
  getLatest(type: MetricType, count?: number): Promise<MetricData[]>;
}
