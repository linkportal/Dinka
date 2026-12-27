module.exports = {
  apps: [{
    name: 'dinka01',
    script: 'api/servidor.cjs',
    cwd: 'C:\\Dados\\OneDrive\\Codigo\\MeuCodigo\\Dinka\\Dinka01',
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    watch: false,
    max_memory_restart: '256M',
    env: {
      NODE_ENV: 'production',
      PORT: 3123
    },
    error_file: 'logs/error.log',
    out_file: 'logs/out.log',
    log_date_format: 'YYYY-MM-DD HH:mm:ss',
    merge_logs: true
  }]
};
