# 校园网 2.0 · 真后端架构设计（nginx + Express + MySQL 8）

日期：2026-11-16
状态：已确认方案 A（nginx 服务静态 + 反代 API），细节待需求方审阅本文档
前置文档：`2026-11-09-dynamic-campus-design.md`（功能设计，本轮功能行为不变）

## 1. 目标与范围

把现有「纯静态 + localStorage 假后端」升级为真实三层服务架构：

- **前端零改动**：7 个页面（index / paths / exams / community / post / register / admin）与其 js 不动；`js/api.js` 门面签名不变，内部把 localStorage 读写替换为 `fetch('/api/...')`——兑现前置文档预留的迁移路径。
- 顺带解决前置文档遗留的三件事：密码服务端哈希、会话 token 化、文件落盘存储。
- **不加新功能**：功能需求以现有线上行为为准，固化为《需求文档》（另一份文档）。

技术栈（已定）：前端 HTML/CSS/原生 JS；后端 Node.js 22 LTS + Express；前置代理 nginx；数据库 MySQL 8；数据访问 mysql2 手写 SQL + 预备语句。

## 2. 决策记录

| 决策点 | 结论 | 理由 |
| --- | --- | --- |
| 部署形态 | Linux 云服务器单机，nginx + Express + MySQL 同机 | 课程项目体量，单机足够 |
| 静态资源 | nginx 直出（`/` 与 `/uploads/`），Express 只处理 `/api/` | 静态 IO 不占 Node 事件循环；nginx 前置的本来意义 |
| 网络隔离 | Express 只监听 127.0.0.1:3000；MySQL 只监听 127.0.0.1:3306 | 公网只暴露 nginx 80/443，攻击面最小 |
| 数据访问 | mysql2 连接池 + 手写 SQL + 预备语句 | 延续「代码从零讲起」定位，SQL 全程可见 |
| 后端分层 | routes（业务+权限）→ dao（纯 SQL）两层 | 与前端「页面 js + api 门面」呼应，教学可讲 |
| 认证 | Cookie 会话：自建 MySQL 会话表 | 方案讨论时提过 express-session，细化后改为约 40 行自建实现（登录发随机 token 入库、Cookie HttpOnly），少 2 个依赖、逻辑全程可见；封禁/禁言/退出即时生效 |
| 密码 | bcryptjs 哈希（cost 10） | 纯 JS 实现免原生编译；真实高并发场景可换原生 bcrypt |
| 文件存储 | 磁盘目录 + DB 存元数据；预览图 nginx 公开服务，下载动作走鉴权接口计数 | 图片不再转 base64 入库；保持「游客可看预览、登录才能下载」现有行为 |
| 数据迁移 | 不迁移 localStorage，种子脚本重新播种 MySQL | 旧数据为演示种子 |
| 进程管理 | pm2 守护 + 开机自启 | 崩溃自动重启，免手写 systemd 单元 |

## 3. 总体架构

```
用户浏览器
   │  :80（有域名后 certbot 升级 :443 + TLS）
   ▼
nginx（前置代理，唯一公网入口）
   ├── /             → /var/www/campus-net（静态站：html/css/js/美术资源）
   ├── /uploads/     → alias /var/www/campus-net-uploads/（已审核真题图片，带缓存头）
   └── /api/         → proxy_pass http://127.0.0.1:3000（仅动态请求）
                          │
                          ▼
                  Express（pm2 守护，127.0.0.1:3000）
                  routes（业务+权限闸门）→ dao（mysql2 连接池+预备语句）
                          │
                          ▼
                  MySQL 8（127.0.0.1:3306，库 campus_net，账号仅授权本库）
```

上传目录与代码目录分离：部署/升级覆盖代码不伤用户文件，备份策略独立。

## 4. 仓库结构（新增标 ★，改动标 改）

```
campus-net-2.0/
├── index.html … admin.html        # 现有 7 页面：零改动
├── js/api.js                      # 改：门面签名不变，内部换 fetch + 响应重塑（见 6.3）
├── css/  美术资源/                  # 不动
├── server/                        # ★ 后端
│   ├── package.json  .env.example # ★ 依赖：express mysql2 multer bcryptjs dotenv（dev: supertest）
│   ├── src/
│   │   ├── server.js              # ★ 入口：读 .env → 建服务监听 127.0.0.1:3000
│   │   ├── app.js                 # ★ Express 装配（不监听端口，供 supertest import）
│   │   ├── config.js              # ★ 环境变量集中读取
│   │   ├── db.js                  # ★ mysql2 连接池单例（timezone:'Z'）
│   │   ├── middleware/
│   │   │   ├── auth.js            # ★ 会话解析 + requireLogin/requireAdmin/requireNotMuted
│   │   │   ├── rateLimit.js       # ★ 内存计数限流（挂 /api/auth/*）
│   │   │   └── errorHandler.js    # ★ 统一 { ok:false, message }，不泄露堆栈
│   │   ├── routes/                # ★ auth / site / paths / exams / posts / admin
│   │   └── dao/                   # ★ users / sessions / paths / exams / posts / announcements
│   │                              #    / quickLinks / categories（一表一文件，含形状映射）
│   ├── scripts/seed.js            # ★ 演示种子数据播种（含 admin@campus.edu 等 4 个演示账号）
│   └── test/                      # ★ node:test + supertest 接口测试（连 campus_net_test 库）
├── deploy/
│   ├── nginx-campus.conf          # ★ nginx 站点配置
│   └── ecosystem.config.js        # ★ pm2 配置
└── docs/                          # ★ 本文档 + 需求文档
```

## 5. 数据库设计

库 `campus_net`，utf8mb4 / utf8mb4_0900_ai_ci，InnoDB。

### 5.1 表结构

```sql
CREATE TABLE users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nickname      VARCHAR(50)  NOT NULL,
  email         VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,              -- bcryptjs
  degree        VARCHAR(20)  NULL,                  -- 注册表单现有字段
  year          VARCHAR(10)  NULL,
  role          ENUM('student','admin')     NOT NULL DEFAULT 'student',
  status        ENUM('normal','muted','banned') NOT NULL DEFAULT 'normal',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sessions (
  sid        CHAR(64) PRIMARY KEY,                  -- crypto.randomBytes(32).hex()
  user_id    INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  KEY idx_expires (expires_at)
);

CREATE TABLE paths (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(100) NOT NULL,
  route      TEXT NOT NULL,                         -- 完整路径文本
  url        VARCHAR(500) NULL,                     -- 有则可点直达
  category   VARCHAR(50)  NOT NULL,
  views      INT UNSIGNED NOT NULL DEFAULT 0,
  status     ENUM('online','offline') NOT NULL DEFAULT 'online',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_list (status, category)
);

CREATE TABLE exams (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title       VARCHAR(200) NOT NULL,
  course      VARCHAR(100) NOT NULL,
  category    VARCHAR(50)  NOT NULL,
  term        VARCHAR(50)  NOT NULL,
  uploader_id INT UNSIGNED NOT NULL,
  uploader    VARCHAR(50)  NOT NULL,                -- 昵称快照（改昵称不追改历史）
  downloads   INT UNSIGNED NOT NULL DEFAULT 0,
  likes       INT UNSIGNED NOT NULL DEFAULT 0,
  status      ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  visible     TINYINT(1) NOT NULL DEFAULT 1,        -- 审核通过后的前台展示开关
  file_kind   ENUM('image','meta') NOT NULL,        -- image=实存图片；meta=仅登记元信息
  file_name   VARCHAR(255) NOT NULL,
  file_size   INT UNSIGNED NOT NULL,
  file_path   VARCHAR(255) NULL,                    -- uploads 下相对路径，仅 image
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (uploader_id) REFERENCES users(id),
  KEY idx_list (status, visible, created_at)
);

CREATE TABLE posts (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  board      VARCHAR(50)  NOT NULL,
  title      VARCHAR(200) NOT NULL,
  content    TEXT NOT NULL,
  author_id  INT UNSIGNED NOT NULL,
  author     VARCHAR(50)  NOT NULL,                 -- 昵称快照
  status     ENUM('pending','approved','banned') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (author_id) REFERENCES users(id),
  KEY idx_list (status, board, created_at)
);

CREATE TABLE replies (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  post_id    INT UNSIGNED NOT NULL,
  author_id  INT UNSIGNED NOT NULL,
  author     VARCHAR(50) NOT NULL,
  content    TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (post_id)  REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id),
  KEY idx_post (post_id, created_at)
);

-- announcements / quick_links / categories 三张字典表：
-- 字段以现有 defaultDB() 种子结构为准（id + 内容字段 + created_at/排序），
-- dao 层负责映射成现有 API 形状；建表 SQL 在实施时对照种子数据确定。
```

设计说明：

- **回帖拆独立表**：localStorage 里 replies 内嵌在 posts 数组中，关系库中拆为 `replies` 表（`ON DELETE CASCADE` 随帖删除），列表页回复数由 `COUNT` 派生或列表查询 `LEFT JOIN COUNT` 一次带出。
- **昵称快照**：uploader/author 存发帖时昵称，用户后续改昵称不追改历史内容（与现有假后端行为一致）。
- **时间**：DB 存 `DATETIME`（UTC，连接层 `timezone:'Z'`），dao 层与 `Date.now()` 毫秒互转，API 输出毫秒——前端展示层逻辑零改动。
- **用户不物理删除**：现有后台以封禁代替删除，外键一律不设 CASCADE 删用户路径。

### 5.2 DB ↔ API 数据形状映射（保前端零改动的关键）

| DB | API（与现有假后端一致） |
| --- | --- |
| `users.status: normal/muted/banned` | `'正常' / '禁言' / '封禁'` |
| `users.role: student/admin` | `'student' / 'admin'` |
| `exams.file_kind/file_name/file_size/file_path` | `file: { kind, name, size, dataUrl }`，其中 `dataUrl` 字段填图片 URL（如 `/uploads/exams/xxx.jpg`），`<img src>` 与下载 `<a>` 均可直接用；meta 类无 dataUrl |
| `DATETIME` | `Date.now()` 毫秒数 |
| `replies` 表按 post_id 聚合 | 帖子详情内嵌 `replies: [...]` 数组 |

## 6. API 设计

### 6.1 约定

- 前缀 `/api`，全部 JSON（上传接口除外，multipart）；响应统一 `{ ok: true, data }` / `{ ok: false, message }`，与现有门面一致。
- HTTP 状态码：200 成功；400 参数错误；401 未登录；403 无权限/禁言；404 不存在；429 触发限流；500 服务器错误。门面对非 2xx 同样解析 JSON 取 `message` 展示。
- 权限文案沿用现有：「请先登录」「需要管理员权限」「账号已被禁言」。

### 6.2 端点映射（api.js 门面 → HTTP）

| 门面方法 | HTTP 端点 | 权限 | 行为要点 |
| --- | --- | --- | --- |
| `auth.register` | `POST /api/auth/register` | 公开 | 邮箱查重；bcrypt 入库；建会话；限流 |
| `auth.login` | `POST /api/auth/login` | 公开 | 核对账密；封禁拒绝登录；建会话；限流 |
| `auth.logout` | `POST /api/auth/logout` | 登录 | 删会话行 + 清 Cookie |
| `auth.me` | `GET /api/auth/me` | 公开 | 当前用户或 `null` |
| `site.home` | `GET /api/site/home` | 公开 | 公告 + 快捷入口 + 三板块预览一次返回 |
| `paths.list` | `GET /api/paths?keyword=&category=` | 公开 | 仅 `online`；匹配 name/route |
| `exams.list` | `GET /api/exams?keyword=&category=` | 公开 | 仅 `approved && visible`；匹配 title/course |
| `exams.upload` | `POST /api/exams`（multipart） | 登录 | 见 §7 文件处理；一律进 `pending` |
| `exams.download` | `POST /api/exams/:id/download` | 登录 | `downloads+1`；image 返回 `{url,name}`，meta 返回标记 |
| `posts.list` | `GET /api/posts?keyword=&board=` | 公开 | 仅 `approved`；匹配 title/content |
| `posts.get` | `GET /api/posts/:id` | 公开 | 帖子 + 回帖聚合；不存在/被封禁 → 404 形状失败 |
| `posts.create` | `POST /api/posts` | 登录、非禁言 | 进 `pending`，提示「已提交，待管理员审核」 |
| `posts.reply` | `POST /api/posts/:id/replies` | 登录、非禁言 | 立即可见 |
| `admin.reviewExam` | `POST /api/admin/exams/:id/review` | 管理员 | `{pass}` → approved/rejected；驳回删磁盘文件 |
| `admin.reviewPost` | `POST /api/admin/posts/:id/review` | 管理员 | `{pass}` → approved/rejected |
| `admin.moderatePost` | `POST /api/admin/posts/:id/moderate` | 管理员 | `{action: ban/restore/delete}` |
| `admin.deleteReply` | `DELETE /api/admin/replies/:id` | 管理员 | 删违规回帖 |
| `admin.toggleExamVisible` | `PUT /api/admin/exams/:id/visibility` | 管理员 | `{visible}` 展示开关，不动审核状态 |
| 路径/公告/快捷入口/分类 CRUD | `/api/admin/{paths,announcements,quick-links,categories}` | 管理员 | 对应现有后台各模块 |
| 用户状态/角色 | `PUT /api/admin/users/:id/status`、`/:id/role` | 管理员 | 封禁/禁言/恢复正常；封禁即时生效（§6.4） |
| `admin.stats` | `GET /api/admin/stats` | 管理员 | 概览统计（COUNT 聚合） |
| `admin.storageUsage` | `GET /api/admin/storage` | 管理员 | 语义升级：uploads 磁盘用量 + 配额（env 配置，默认 2GB）；返回形状不变 `{used,total}`，进度条逻辑沿用 |

### 6.3 `js/api.js` 门面改造（唯一的「改」，页面代码零改动）

1. 内部删除 localStorage 读写，全部换 `fetch('/api/...', { credentials:'same-origin' })`。
2. **响应重塑**：后端形状按 §5.2 映射好后，门面基本透传；唯一适配点是把 `file.url` 装进 `file.dataUrl` 字段（img/a 标签直接可用）。
3. **上传**：页面仍传 `File` 对象，门面组装 `FormData` 提交（页面无感）。
4. **下载**：`download(id)` 拿 `{url,name}` 后门面内建 `<a download>` 触发浏览器下载（页面无感）。
5. 模拟延迟删除；`{ ok, data, message }` 的成功/失败分支处理保持原样。

### 6.4 会话与权限流

```
登录/注册成功
  → crypto.randomBytes(32).hex() 生成 sid
  → INSERT INTO sessions (sid, user_id, 7天后过期)
  → Set-Cookie: campus_net_sid=…; HttpOnly; SameSite=Lax; Path=/; Max-Age=7d
     （启用 HTTPS 后追加 Secure）

每个 /api 请求（auth 中间件）
  → 读 Cookie 查 sessions JOIN users → req.user
  → 过期：惰性删行，视为未登录
  → status=banned：删该用户全部会话，视为未登录（封禁即时踢下线）

写操作闸门（middleware）
  → 未登录 401「请先登录」
  → role≠admin 403「需要管理员权限」
  → status=muted 且发帖/回帖 403「账号已被禁言」
```

CSRF 应对：`SameSite=Lax` + 写接口只接受 `application/json`（multipart 上传例外）——跨站表单无法伪造这两种请求，课程项目量级够用，不引 token 方案。

过期会话清理：每日定时 `DELETE FROM sessions WHERE expires_at < NOW()`。

## 7. 文件存储（真题）

- **上传**：multer 落盘 `UPLOADS_DIR/exams/`（默认 `/var/www/campus-net-uploads`）。文件名 = `uuid + 白名单扩展名`（.jpg/.jpeg/.png/.webp）——防路径穿越、防覆盖、不可枚举。`limits.fileSize = 1MB`，超限报「图片过大，请压缩到 1MB 以内后重试」。非图片类型（pdf/zip 等）不落盘，`file_kind='meta'` 仅登记文件名与大小，卡片标注「仅登记」——与现有行为一致。
- **预览**：审核通过后，列表/详情 API 返回图片 URL；nginx `/uploads/` 公开静态服务。未审核图片的 URL 只出现在 admin 接口响应中，且文件名 uuid 不可猜测——不另做鉴权下载通道。
- **下载**：`POST /api/exams/:id/download` 校验登录 → `UPDATE downloads + 1` → 返回 `{url, name}`，浏览器端 `<a download>` 触发。游客点下载 → 401 → 前端引导登录（现有行为）。
- **清理**：管理员驳回或删除真题时删除对应磁盘文件，防孤儿文件占盘。

## 8. nginx 配置（deploy/nginx-campus.conf）

```nginx
server {
    listen 80;
    server_name _;                    # 有域名后替换并 certbot --nginx 升级 HTTPS
    server_tokens off;

    client_max_body_size 4m;          # 覆盖 1MB 图片 + multipart 余量
    gzip on;
    gzip_types text/css application/javascript image/svg+xml;

    root /var/www/campus-net;
    index index.html;

    location / { try_files $uri $uri/ =404; }

    location ~* \.(css|js|jpg|jpeg|png|webp|svg|ico)$ {
        expires 7d;
        try_files $uri =404;
    }

    location /uploads/ {
        alias /var/www/campus-net-uploads/;
        expires 30d;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

注：`proxy_pass` 不带 URI 部分，原始路径（含 `/api` 前缀）原样透传，Express 端路由统一挂 `/api` 前缀，两端对齐。

## 9. 部署与运维

### 9.1 环境变量（server/.env，不进 git；.env.example 提供模板）

```
PORT=3000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=campus_app
DB_PASSWORD=********
DB_NAME=campus_net
UPLOADS_DIR=/var/www/campus-net-uploads
UPLOAD_QUOTA_BYTES=2147483648        # 后台存储用量进度条的总量
SESSION_TTL_DAYS=7
```

### 9.2 部署步骤（Ubuntu，从零到可访问）

1. `apt update && apt install -y nginx mysql-server`；Node 22 LTS（NodeSource 源）。
2. MySQL：`mysql_secure_installation`；建库 `CREATE DATABASE campus_net CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`；建专用账号 `campus_app`，仅 `GRANT ... ON campus_net.*`；确认 `bind-address=127.0.0.1`。
3. 代码：`git clone` 到 `/var/www/campus-net`；`cd server && npm ci --omit=dev`；`cp .env.example .env` 填密码；`node scripts/seed.js` 播种演示数据。
4. pm2：`pm2 start deploy/ecosystem.config.js && pm2 save && pm2 startup`。
5. nginx：配置软链到 `sites-enabled`，`nginx -t && systemctl reload nginx`。
6. 防火墙：`ufw allow 22,80`（443 待 HTTPS）；**不开放** 3000/3306。
7. 验证：`curl http://127.0.0.1/api/site/home` 返回 JSON；浏览器走一遍完整闭环。
8. HTTPS（有域名后）：`certbot --nginx -d 域名`，同时在 Cookie 追加 `Secure`。
9. 备份：cron 每日 `mysqldump campus_net` + tar 打包 uploads 目录，保留 7 份。

### 9.3 pm2 配置（deploy/ecosystem.config.js）

```js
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
}
```

单实例：会话在 MySQL、无内存态依赖，未来需要时可平滑加 `instances` / 机群。

## 10. 安全设计

| 面 | 措施 |
| --- | --- |
| 密码 | bcryptjs cost 10；不存明文（修正假后端遗留） |
| 注入 | 全部预备语句；dao 是唯一 SQL 出口 |
| 会话 | HttpOnly + SameSite=Lax（+HTTPS 后 Secure）；sid 256 位随机；封禁即时踢线 |
| 上传 | 类型白名单 + 1MB 限制 + uuid 文件名（防穿越/覆盖/枚举） |
| XSS | 前端 `esc()` 转义已有；后端只出 JSON，无 HTML 拼接面 |
| 暴力破解 | `/api/auth/*` 内存限流（每 IP 每分钟 10 次） |
| 信息泄露 | 统一 errorHandler 不回堆栈；nginx `server_tokens off` |
| 网络 | 仅 nginx 对公网；Express/MySQL 绑 127.0.0.1；DB 专用最小权限账号 |

## 11. 测试策略

- **接口测试**（`server/test/`，node:test + supertest，连 `campus_net_test` 库，每文件 beforeEach 清表重播种）：
  - auth：注册→登录→me；封禁拒登；会话过期；限流触发 429。
  - 闸门：未登录 401 / 非管理员 403 / 禁言 403，文案精确匹配。
  - exams：图片上传→pending 不可见→审核通过→可见→下载计数 +1；超 1MB 拒绝；非图片走 meta 登记。
  - posts：发帖→待审→通过→可见；回帖即时；版块/关键词过滤。
  - admin：审核/封禁（封禁后已有会话立即失效）/展示开关/统计。
- **前端冒烟**：`.workbuddy/smoke-test-dynamic.js` 改造——JSDOM 里 stub 全局 `fetch` 返回固定 JSON，原有 T1–T4 及全链路验收点全部保留，验证门面改造后页面行为不变。
- **手动验收**：部署后完整闭环（注册→登录→上传→后台审核→前台可见→下载→发帖回帖→退出），加 curl 冒烟（/api/site/home、401、404）。

## 12. 实施顺序（供排期，每阶段前端可验）

1. 骨架：server/ 装配 + db + `GET /api/health` + nginx 本机转发跑通。
2. auth 全套 + 会话 + 门面 fetch 化（auth 部分）。
3. site/paths/posts 公开读接口 + 门面对接。
4. exams 上传/下载/文件落盘 + `/uploads/` 静态服务。
5. admin 全套 + stats/storage。
6. seed + 接口测试补全 + 部署文档落地，上云验收。

## 13. 明确不做

高可用/集群、Redis、Docker、JWT、对象存储、CDN、个人中心/点赞/收藏（沿用上轮「明确不做」清单）、localStorage 旧数据迁移、找回密码。
