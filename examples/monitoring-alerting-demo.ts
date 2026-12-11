/**
 * Monitoring and Alerting System Demo
 *
 * Demonstrates how to use the complete monitoring and alerting system.
 */

import {
  // Resource monitoring
  ResourceMonitor,
  InMemoryMetricsStorage,

  // Metrics collection
  MetricsCollector,
  createMetricsCollector,
  createDefaultAggregationWindows,

  // Dashboards
  GrafanaDashboardProvider,
  createGrafanaDashboardProvider,
  RealtimeMonitor,
  createRealtimeMonitor,

  // Alerting
  AlertRuleEngine,
  createAlertRuleEngine,
  AlertHistoryManager,
  createAlertHistoryManager,
  AlertReporter,
  createAlertReporter,
  NotificationManager,
  createNotificationManager,

  // Types
  type AlertRule,
  type AlertNotification,

  // Config
  createDefaultAlertRules,
  validateMonitoringConfig,
  mergeMonitoringConfig,
  DEFAULT_MONITORING_CONFIG
} from '../src/platform/services/monitoring/index.js';

async function main() {
  console.log('=== Monitoring and Alerting System Demo ===\n');

  // 1. Initialize resource monitoring
  console.log('1. Initializing Resource Monitoring...');
  const storage = new InMemoryMetricsStorage();
  const resourceMonitor = new ResourceMonitor({ storage });
  await resourceMonitor.start();
  console.log('   ✓ Resource monitoring started\n');

  // 2. Initialize metrics aggregation
  console.log('2. Initializing Metrics Aggregation...');
  const metricsCollector = createMetricsCollector({
    aggregationWindows: createDefaultAggregationWindows(),
    compressionThreshold: 1000,
    retentionDays: 7,
    storage
  });

  // Collect some sample metrics
  const sampleMetrics = await resourceMonitor.getMetrics();
  metricsCollector.collect(sampleMetrics as any);
  console.log('   ✓ Metrics aggregation initialized\n');

  // 3. Initialize dashboards
  console.log('3. Initializing Dashboards...');
  const dashboardProvider = createGrafanaDashboardProvider({
    datasource: 'Prometheus'
  });

  // Create all default dashboards
  const systemDashboard = dashboardProvider.createSystemOverviewDashboard();
  const performanceDashboard = dashboardProvider.createPerformanceDashboard();
  const businessDashboard = dashboardProvider.createBusinessDashboard();
  const alertsDashboard = dashboardProvider.createAlertsDashboard();

  console.log(`   ✓ Created ${dashboardProvider.getAllDashboards().length} dashboards:`);
  console.log(`     - ${systemDashboard.title}`);
  console.log(`     - ${performanceDashboard.title}`);
  console.log(`     - ${businessDashboard.title}`);
  console.log(`     - ${alertsDashboard.title}\n`);

  // 4. Initialize real-time monitoring
  console.log('4. Initializing Real-time Monitoring...');
  const realtimeMonitor = createRealtimeMonitor({
    bufferSize: 1000
  });

  realtimeMonitor.start();

  // Subscribe to real-time metrics
  const unsubscribe = realtimeMonitor.subscribe(
    'demo-subscriber',
    (metric) => {
      console.log(`   [REALTIME] ${metric.type}: ${JSON.stringify(metric.data).slice(0, 100)}...`);
    },
    (metric) => metric.type === 'cpu' // Filter CPU metrics only
  );

  // Push some real-time metrics
  const cpuMetrics = sampleMetrics.filter(m => m.type === 'cpu');
  for (const metric of cpuMetrics) {
    await realtimeMonitor.pushMetric(metric);
  }

  const stats = realtimeMonitor.getStats();
  console.log(`   ✓ Real-time monitoring active (${stats.subscriberCount} subscribers)\n`);

  // 5. Initialize alert rule engine
  console.log('5. Initializing Alert Rule Engine...');
  const ruleEngine = createAlertRuleEngine({
    evaluationInterval: 30000
  });

  // Add default alert rules
  const defaultRules = createDefaultAlertRules();
  for (const rule of defaultRules) {
    ruleEngine.addRule(rule);
  }

  console.log(`   ✓ Added ${ruleEngine.getAllRules().length} alert rules`);

  // Evaluate some sample metrics
  await ruleEngine.evaluate('high-cpu-usage', {
    'cpu.usage': 85,
    'cpu.load': 2.5
  });

  const activeAlerts = ruleEngine.getActiveAlerts();
  console.log(`   ✓ Active alerts: ${activeAlerts.length}\n`);

  // 6. Initialize alert history
  console.log('6. Initializing Alert History Manager...');
  const historyManager = createAlertHistoryManager({
    maxHistorySize: 10000
  });

  // Add some sample alerts to history
  const sampleAlert: AlertNotification = {
    id: 'alert-001',
    ruleId: 'high-cpu-usage',
    ruleName: 'High CPU Usage',
    severity: 'warning',
    message: 'CPU usage exceeded 80%',
    timestamp: new Date().toISOString(),
    data: {
      value: 85,
      labels: { host: 'server-1' }
    },
    acknowledged: false
  };

  historyManager.add(sampleAlert);

  const historyStats = historyManager.getStatistics();
  console.log(`   ✓ Alert history initialized (${historyStats.total} alerts)\n`);

  // 7. Initialize notification manager
  console.log('7. Initializing Notification Manager...');

  // Validate configuration
  const validation = validateMonitoringConfig(DEFAULT_MONITORING_CONFIG);
  if (!validation.valid) {
    console.log('   ⚠ Configuration validation failed:');
    for (const error of validation.errors) {
      console.log(`     - ${error}`);
    }
    console.log('');
  }

  const notificationManager = createNotificationManager({
    email: {
      enabled: false, // Disabled for demo
      smtp: {
        host: 'localhost',
        port: 587,
        secure: false,
        auth: { user: '', pass: '' }
      },
      from: 'alerts@example.com',
      to: ['admin@example.com']
    },
    chat: {
      enabled: false, // Disabled for demo
      platform: 'dingtalk',
      webhook: 'https://oapi.dingtalk.com/robot/send?access_token=xxx'
    }
  });

  console.log('   ✓ Notification manager initialized\n');

  // 8. Generate alert report
  console.log('8. Generating Alert Report...');
  const reporter = createAlertReporter();

  const report = reporter.generateReport(
    historyManager.query({ limit: 100 }),
    {
      timeRange: 'day',
      format: 'markdown',
      includeDetails: true
    }
  );

  console.log('   ✓ Report generated:');
  console.log(`     - Total alerts: ${report.summary.total}`);
  console.log(`     - Critical: ${report.summary.critical}`);
  console.log(`     - Warning: ${report.summary.warning}`);
  console.log(`     - Info: ${report.summary.info}\n`);

  // Cleanup
  console.log('9. Cleanup...');
  unsubscribe();
  realtimeMonitor.stop();
  await resourceMonitor.stop();
  ruleEngine.clearAlerts();

  console.log('   ✓ Cleanup complete\n');

  console.log('=== Demo Complete ===');
  console.log('\nKey Features Demonstrated:');
  console.log('✓ Resource monitoring (CPU, memory, disk, network)');
  console.log('✓ Metrics aggregation and compression');
  console.log('✓ Grafana dashboard generation');
  console.log('✓ Real-time metric streaming');
  console.log('✓ Alert rule evaluation');
  console.log('✓ Alert history management');
  console.log('✓ Multi-channel notifications');
  console.log('✓ Alert reporting and statistics');
}

// Run the demo
main().catch(console.error);
