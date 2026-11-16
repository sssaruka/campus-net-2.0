/* pm2 配置：单实例（MFA ticket 在内存），崩溃自动重启 */
module.exports = {
  apps: [{
    name: 'campus-net-api',
    cwd: '/var/www/campus-net/server',
    script: 'src/server.js',
    instances: 1,
    autorestart: true,
    max_memory_restart: '300M',
    env: { NODE_ENV: 'production' }
  }]
};
