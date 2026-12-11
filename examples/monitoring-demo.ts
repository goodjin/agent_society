// @ts-nocheck
/**
 * Performance Monitoring System Demo
 *
 * This script demonstrates the basic usage of the monitoring system.
 */

import { ResourceMonitor } from '../src/platform/services/monitoring/index.js';
import { createNoopModuleLogger } from '../src/platform/utils/logger/logger.js';
import path from 'node:path';
import { tmpdir } from 'node:os';

async function main() {
  console.log('=== Performance Monitoring System Demo ===\n');

  // Create monitor with temporary data directory
  const dataDir = path.join(tmpdir(), 'monitoring-demo');
  const monitor = new ResourceMonitor({
    logger: createNoopModuleLogger(),
    dataDir
  });

  // Register alert callback
  monitor.onAlert('cpu', (alert) => {
    console.log(`🚨 CPU Alert: ${alert.message} (${alert.severity})`);
  });

  monitor.onAlert('memory', (alert) => {
    console.log(`🚨 Memory Alert: ${alert.message} (${alert.severity})`);
  });

  monitor.onAlert('disk', (alert) => {
    console.log(`🚨 Disk Alert: ${alert.message} (${alert.severity})`);
  });

  // Start monitoring
  console.log('Starting monitoring...');
  await monitor.start();

  // Collect metrics for a few cycles
  console.log('Collecting metrics for 15 seconds...\n');

  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => setTimeout(resolve, 5000));

    // Get latest metrics
    const cpuMetrics = await monitor.getLatestMetrics('cpu', 1);
    const memoryMetrics = await monitor.getLatestMetrics('memory', 1);
    const diskMetrics = await monitor.getLatestMetrics('disk', 1);
    const networkMetrics = await monitor.getLatestMetrics('network', 1);

    if (cpuMetrics.length > 0) {
      const cpu = cpuMetrics[0] as any;
      console.log(`📊 CPU: ${cpu.usage.toFixed(1)}% | Load: ${cpu.loadAverage['1min'].toFixed(2)}`);
    }

    if (memoryMetrics.length > 0) {
      const mem = memoryMetrics[0] as any;
      const usedMB = (mem.used / 1024 / 1024).toFixed(0);
      const totalMB = (mem.total / 1024 / 1024).toFixed(0);
      console.log(`💾 Memory: ${mem.usage.toFixed(1)}% (${usedMB}MB / ${totalMB}MB)`);
    }

    if (diskMetrics.length > 0) {
      const disk = diskMetrics[0] as any;
      const usedGB = (disk.used / 1024 / 1024 / 1024).toFixed(1);
      const totalGB = (disk.total / 1024 / 1024 / 1024).toFixed(1);
      console.log(`💿 Disk: ${disk.usage.toFixed(1)}% (${usedGB}GB / ${totalGB}GB)`);
    }

    if (networkMetrics.length > 0) {
      const net = networkMetrics[0] as any;
      if (net.connections) {
        console.log(`🌐 Network: ${net.connections.total} connections`);
      }
    }

    console.log();
  }

  // Get statistics
  const stats = monitor.getStats();
  console.log('📈 Monitoring Statistics:');
  console.log(`   Started: ${stats.started}`);
  console.log(`   Collectors: ${stats.collectors.join(', ')}`);
  if (stats.stats) {
    console.log(`   Total Metrics: ${stats.stats.totalMetrics}`);
    console.log(`   CPU Metrics: ${stats.stats.metricsByType.cpu || 0}`);
    console.log(`   Memory Metrics: ${stats.stats.metricsByType.memory || 0}`);
    console.log(`   Disk Metrics: ${stats.stats.metricsByType.disk || 0}`);
    console.log(`   Network Metrics: ${stats.stats.metricsByType.network || 0}`);
  }

  // Stop monitoring
  console.log('\nStopping monitoring...');
  await monitor.stop();

  console.log('\n✅ Demo completed successfully!');
}

main().catch((err) => {
  console.error('Demo failed:', err);
  process.exit(1);
});
