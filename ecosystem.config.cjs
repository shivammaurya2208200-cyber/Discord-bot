module.exports = {
  apps: [
    {
      name: 'notehub',
      script: 'src/index.js',
      cwd: __dirname,
      interpreter: 'node',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '750M',
      exp_backoff_restart_delay: 1000,
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
};
