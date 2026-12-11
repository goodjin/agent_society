/**
 * PM2 Ecosystem Configuration for Agent Society
 *
 * Usage:
 *   pm2 start ecosystem.config.js              # Start with production environment
 *   pm2 start ecosystem.config.js --env development  # Start with development environment
 *   pm2 stop agent-society                    # Stop the application
 *   pm2 restart agent-society                 # Restart the application
 *   pm2 logs agent-society                    # View logs
 *   pm2 monit                                 # Monitor all processes
 *   pm2 save                                  # Save process list
 *   pm2 startup                               # Generate startup script
 *
 * For more information: https://pm2.keymetrics.io/docs/usage/cluster-mode/
 */

module.exports = {
  apps: [
    {
      // Application name
      name: 'agent-society',

      // Script to run
      script: './start.js',

      // Interpreter to use (node, bun, etc.)
      interpreter: 'node',

      // Number of instances to run (1 for single instance, 'max' for cluster mode)
      instances: 1,

      // Execution mode: 'fork' or 'cluster'
      exec_mode: 'fork',

      // Auto-restart configuration
      autorestart: true,

      // Watch for file changes and restart (only for development)
      watch: false,

      // Ignore specific files/directories when watching
      ignore_watch: [
        'node_modules',
        'logs',
        'data',
        'workspaces',
        '.git',
        'test',
        'dist'
      ],

      // Maximum memory limit before restart (e.g., '1G', '500M')
      max_memory_restart: '1G',

      // Minimum uptime to consider app as alive (in milliseconds)
      min_uptime: '10s',

      // Maximum restart attempts before giving up
      max_restarts: 10,

      // Time to wait before restarting (in milliseconds)
      restart_delay: 4000,

      // Environment variables for production
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        LOG_LEVEL: 'info',
        LOG_CONSOLE: false,
        LOG_FILE: true,
        AUTO_OPEN_BROWSER: false,
        MONITORING_ENABLED: true,
        RATE_LIMIT_ENABLED: true
      },

      // Environment variables for development
      env_development: {
        NODE_ENV: 'development',
        PORT: 3000,
        LOG_LEVEL: 'debug',
        LOG_CONSOLE: true,
        LOG_FILE: true,
        AUTO_OPEN_BROWSER: false,
        MONITORING_ENABLED: true,
        RATE_LIMIT_ENABLED: false,
        DEBUG: true,
        HOT_RELOAD: true
      },

      // Error log file path
      error_file: './logs/pm2-error.log',

      // Output log file path
      out_file: './logs/pm2-out.log',

      // Log date format
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',

      // Merge logs from all instances
      merge_logs: true,

      // Rotate logs when they exceed size
      log_file_size: '100M',

      // Rotate logs when they become too old
      log_file_count: 30,

      // Enable log rotation
      rotate_logs: true,

      // Time to wait before force killing the app (in milliseconds)
      kill_timeout: 5000,

      // Wait for ready signal before considering app as online
      wait_ready: true,

      // Listen on port to detect if app is ready
      listen_timeout: 10000,

      // Graceful shutdown configuration
      shutdown_with_message: true,

      // Source map support for debugging
      source_map_support: true,

      // Disable tracing for better performance
      disable_trace: false,

      // Enable instance auto-padding for better readability
      instance_var: 'INSTANCE_ID',

      // Cron restart pattern (optional)
      // cron_restart: '0 2 * * *',  // Restart every day at 2 AM

      // Advanced configuration
      cron_restart: '',

      // Disable trace for better performance
      disable_trace: false,

      // Arguments to pass to the script
      args: '',

      // Additional node options
      node_args: '--max-old-space-size=1024',

      // Error handling
      exp_backoff_restart_delay: 100,

      // Windows specific options
      windowsHide: true,

      // PM2 IO configuration
      pmx: true,

      // Automatic monitoring
      automation: false,

      // Tree kill
      tree_kill: true,

      // Port binding check
      port: 3000
    }
  ],

  /**
   * Deployment Configuration (optional)
   * Uncomment and configure for automated deployment
   */
  // deploy: {
  //   production: {
  //     user: 'node',
  //     host: 'your-server.com',
  //     ref: 'origin/main',
  //     repo: 'git@github.com:your-repo/agent-society.git',
  //     path: '/var/www/agent-society',
  //     'post-deploy': 'npm install && pm2 reload ecosystem.config.js --env production'
  //   }
  // }
};
