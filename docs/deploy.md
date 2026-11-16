# 校园网 2.0 部署手册（Ubuntu · nginx + Express + MySQL 8 单机）

对应架构设计 §9；从零到可访问，逐条可复制粘贴。

## 0. 前置

- 一台 Ubuntu 22.04/24.04 云服务器（2C4G 起步），能 ssh 登录
- 仓库已推到 git 远端（或用 scp/rsync 上传）

## 1. 系统依赖

```bash
sudo apt update && sudo apt install -y nginx mysql-server git
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm i -g pm2
```

## 2. MySQL 8

```bash
sudo mysql_secure_installation          # 按提示设 root 密码、移除匿名库
sudo mysql <<'SQL'
CREATE DATABASE campus_net CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'campus_app'@'localhost' IDENTIFIED BY '换成强密码';
GRANT ALL PRIVILEGES ON campus_net.* TO 'campus_app'@'localhost';
FLUSH PRIVILEGES;
SQL
```

确认只监听本机：`/etc/mysql/mysql.conf.d/mysqld.cnf` 里 `bind-address = 127.0.0.1`（默认即是）。

## 3. 代码与环境

```bash
sudo mkdir -p /var/www && sudo chown $USER /var/www
git clone <你的仓库地址> /var/www/campus-net
cd /var/www/campus-net/server
npm ci --omit=dev
cp .env.example .env
nano .env
```

`.env` 必改三项：`DB_PASSWORD`、`TOTP_ENC_KEY`（生成：`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`）、`UPLOADS_DIR=/var/www/campus-net-uploads`。

```bash
mkdir -p /var/www/campus-net-uploads/exams
npm run seed
```

**⚠️ seed 终端会打印超管/校管的 TOTP 绑定密钥，当场用微信「腾讯身份验证器」小程序 → 添加令牌 → 手动输入密钥完成绑定，然后清空终端。此码不再展示，丢失只能用超管重置。**

## 4. pm2 守护

```bash
cd /var/www/campus-net
pm2 start deploy/ecosystem.config.js
pm2 save && pm2 startup            # 按提示执行输出的 sudo 命令
pm2 logs campus-net-api --lines 20 # 确认监听 127.0.0.1:3000
```

## 5. nginx

```bash
sudo cp deploy/nginx-campus.conf /etc/nginx/sites-available/campus-net
sudo ln -s /etc/nginx/sites-available/campus-net /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

## 6. 防火墙

```bash
sudo ufw allow 22 && sudo ufw allow 80 && sudo ufw --force enable
# 只开 22/80；3000/3306 不对公网开放（Express 与 MySQL 都只绑 127.0.0.1）
```

## 7. 验证

```bash
curl http://127.0.0.1/api/health                 # {"ok":true,...}
curl http://127.0.0.1/api/site/home              # SCHOOL_REQUIRED（未选校，属预期）
```

浏览器走一遍闭环：选校 → 注册（待审）→ 超管/校管后台审批 → 登录 → 上传真题 → 审核 → 前台可见 → 下载 → 发帖回帖 → 退出。管理员登录第二步输入小程序里的 6 位动态口令。

## 8. HTTPS（有域名后）

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d 你的域名
```

（certbot 自动改写 80→443 与证书续期；Cookie 的 Secure 由后续版本追加。）

## 9. 每日备份（cron）

```bash
crontab -e
# 每天 03:17 备份数据库与上传文件，保留 7 份
17 3 * * * mysqldump -ucampus_app -p'你的密码' campus_net | gzip > /var/backups/campus-db-$(date +\%u).sql.gz
23 3 * * * tar czf /var/backups/campus-uploads-$(date +\%u).tgz /var/www/campus-net-uploads
```

## 10. 常见问题

| 现象 | 处置 |
| --- | --- |
| 前台一直「请先选择学校」 | 首次访问应弹选校层；检查 `/api/schools` 是否 200 |
| 管理员登录无动态口令框 | 该账号 `totp_secret` 为空：超管后台「重置校管令牌」重新绑定 |
| 上传 413 | nginx `client_max_body_size` 未生效：确认站点配置已软链并 reload |
| 502 | `pm2 logs` 看 Express 是否在跑；确认只监听 127.0.0.1:3000 |
| 种子重播 | `cd server && npm run seed`（会清空全部数据重建演示态） |
