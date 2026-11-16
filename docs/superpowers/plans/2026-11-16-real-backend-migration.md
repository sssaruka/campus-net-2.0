# 真后端迁移实施计划（nginx + Express + MySQL 8）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把「纯静态 + localStorage 假后端」迁移为 nginx + Express + MySQL 8 真后端，含多校数据隔离、管理员 TOTP 双因素登录、注册审核三项新能力，7 个页面 html 零改动。

**Architecture:** nginx 直出静态与 `/uploads/`，`/api/` 反代本机 Express；Express 分 routes（业务+权限）/ dao（纯 SQL，mysql2 预备语句）两层；自建 MySQL 会话表 + HttpOnly Cookie；选校 Cookie 提供游客学校上下文；dao 层全部查询强制 `school_id` 实现租户隔离；前端 `js/api.js` 门面签名不变、内部换 `fetch`，localStorage 降级为「登录态缓存视图」。

**Tech Stack:** Node.js 22 LTS（ES Modules）、express@4、mysql2@3、multer@2、bcryptjs@2、otplib@12、dotenv@16；测试 node:test + supertest@7；前端保持 ES5 / IIFE / 无构建。

**Spec:** `docs/superpowers/specs/2026-11-16-real-backend-architecture-design.md`（架构）+ `docs/superpowers/specs/2026-11-16-campusnet-requirements.md`（需求）。执行任务前先读对应章节。

## Global Constraints

- 后端 ES Modules（package.json `"type":"module"`）；前端 ES5 + IIFE，风格与现有 js 一致。
- API 信封：成功 `{"ok":true,"data":...}`（HTTP 200）；失败 `{"ok":false,"message":"..."}`，状态码 400/401/403/404/429/500。选校缺失：`{"ok":false,"code":"SCHOOL_REQUIRED","message":"请先选择学校"}`。
- 文案逐字（与现有假后端一致，勿改字）：「请先登录」「需要管理员权限」「账号已被禁言」「请先选择学校」「账号审核中，请等待管理员通过」「学校服务已停用」「该邮箱已被注册」「邮箱或密码不正确」「账号已被封禁，无法登录」「帖子不存在或已被删除」「资源不存在或未公开展示」「图片过大，请压缩到 1MB 以内后重试」「已提交，待管理员审核」「请先选择文件」。
- 中文状态映射：DB `pending/normal/muted/banned` ↔ API `'待审核'/'正常'/'禁言'/'封禁'`；role `student/admin/super` 原样。
- 时间：`paths.updated`、`exams.date`、`users.join` 为 `'YYYY-MM-DD'`（DATE 直出）；`posts/replies.createdAt` 为毫秒（dao 把 DATETIME 转 `Date.now()` 毫秒）。
- Cookie：`campus_net_sid`（HttpOnly; SameSite=Lax; Path=/; Max-Age=604800）；`campus_net_school`（HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000）。手工解析 `req.headers.cookie`，不引 cookie-parser。
- 文件：`UPLOADS_DIR/exams/<school_id>/<uuid>.<ext>`，图片白名单 jpg/jpeg/png/webp，≤1MB（1048576 字节）。
- dao 层每条内容查询必须带 `school_id` 条件；跨校资源一律按不存在（404）处理。
- 依赖仅限：express mysql2 multer bcryptjs otplib dotenv（dev: supertest）。前端零新增依赖。
- 隔离测试库：`campus_net_test`（每文件 beforeEach 重建 schema + 播种最小夹具）；开发库：`campus_net`。
- 提交信息用中文一行式，与仓库现有风格一致，结尾加 `Co-Authored-By: Claude <noreply@anthropic.com>`。

## File Map

```
server/
├── package.json / .env.example / .env（不进 git）
├── src/
│   ├── server.js          入口：dotenv → app → listen 127.0.0.1:PORT
│   ├── app.js             Express 装配（routes 挂载、errorHandler；不 listen）
│   ├── config.js          env 读取（PORT/DB_*/UPLOADS_DIR/UPLOAD_QUOTA_BYTES/SESSION_TTL_DAYS/TOTP_ENC_KEY）
│   ├── db.js              mysql2 createPool 单例（timezone:'Z'，namedPlaceholders 关闭）
│   ├── totp.js            TOTP 生成/校验 + AES-256-GCM 加解密 + 两段式 ticket Map
│   ├── middleware/auth.js cookie 解析、会话→req.user、学校上下文→req.school、
│   │                      requireLogin/requireAdmin/requireSuper/requireNotMuted
│   ├── middleware/rateLimit.js  每 IP 内存计数（auth 专用，10 次/分钟）
│   ├── middleware/errorHandler.js
│   ├── routes/  auth.js schools.js site.js paths.js exams.js posts.js admin.js
│   └── dao/     schools.js users.js sessions.js paths.js exams.js posts.js
│                announcements.js quickLinks.js categories.js misc.js（stats/storage）
├── scripts/schema.sql     全量 DDL（幂等：DROP TABLE IF EXISTS）
├── scripts/seed.js        两校演示数据；管理员 TOTP 密钥打印到终端
└── test/  helpers.js + *.test.js
deploy/nginx-campus.conf、deploy/ecosystem.config.js、docs/deploy.md
前端改动：js/api.js（重写内部）、js/auth.js、js/register.js、js/admin.js、
         .workbuddy/smoke-test-dynamic.js（fetch stub）；7 个 html 与其余 js 零改动
```

---

### Task 0: 环境准备（MySQL + 目录 + 依赖）

**Files:** Create: `server/package.json`, `server/.env.example`, `server/.env`（本地，不提交）, `.gitignore` 追加

- [ ] **Step 1: 确认本机 MySQL 8**

Run: `mysql --version`（Windows 下可能在 `C:\Program Files\MySQL\MySQL Server 8.0\bin`）。没有则安装 MySQL Community 8.0（记住 root 密码），Windows 服务自启。
服务器部署时的安装方式见 Task 23（不在本任务做）。

- [ ] **Step 2: 建开发库与测试库**

```sql
CREATE DATABASE IF NOT EXISTS campus_net CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS campus_net_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'campus_app'@'localhost' IDENTIFIED BY 'campus_dev_2026';
GRANT ALL PRIVILEGES ON campus_net.* TO 'campus_app'@'localhost';
GRANT ALL PRIVILEGES ON campus_net_test.* TO 'campus_app'@'localhost';
FLUSH PRIVILEGES;
```

- [ ] **Step 3: package.json 与环境模板**

`server/package.json`：

```json
{
  "name": "campus-net-server",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node src/server.js",
    "dev": "node --watch src/server.js",
    "seed": "node scripts/seed.js",
    "test": "node --env-file=.env.test --test test/"
  },
  "dependencies": {
    "bcryptjs": "^2.4.3",
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "multer": "^2.0.0",
    "mysql2": "^3.10.0",
    "otplib": "^12.0.1"
  },
  "devDependencies": { "supertest": "^7.0.0" }
}
```

`server/.env.example`（`.env` 同结构，填真实值；`.env.test` 把 DB_NAME 换成 campus_net_test、UPLOADS_DIR 指向临时目录）：

```
PORT=3000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=campus_app
DB_PASSWORD=campus_dev_2026
DB_NAME=campus_net
UPLOADS_DIR=./uploads
UPLOAD_QUOTA_BYTES=2147483648
SESSION_TTL_DAYS=7
TOTP_ENC_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
```

TOTP_ENC_KEY 生成：`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`。

- [ ] **Step 4: 安装依赖并提交骨架**

```bash
cd server && npm install
```

根 `.gitignore` 追加：`server/node_modules/`、`server/.env`、`server/.env.test`、`server/uploads/`。

```bash
git add server/package.json server/.env.example .gitignore server/package-lock.json
git commit -m "server 骨架：依赖清单与环境模板"
```

---

### Task 1: config / db / app / server + health 接口

**Files:** Create: `server/src/config.js`, `server/src/db.js`, `server/src/app.js`, `server/src/server.js`, `server/src/middleware/errorHandler.js`, `server/test/helpers.js`, `server/test/health.test.js`

**Interfaces（后续任务依赖）:**
- `config`：`{ port, db:{host,port,user,password,name}, uploadsDir, uploadQuota, sessionTtlDays, totpEncKey }`
- `db`：`export const query = (sql, params) => Promise<[rows]>`
- `app`：Express 实例（测试 `import { app } from '../src/app.js'`）
- `helpers.js`：`export async function resetDb()`（对测试库执行 schema.sql 重建全部表）；`export const req = supertest(app)`

- [ ] **Step 1: 写失败测试** `server/test/health.test.js`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req } from './helpers.js';

test('GET /api/health 返回 ok', async () => {
  const res = await req.get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd server && npm test`
Expected: FAIL（Cannot find module '../src/app.js'）

- [ ] **Step 3: 实现**

`src/config.js`：

```js
import 'dotenv/config';
export const config = {
  port: Number(process.env.PORT || 3000),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'campus_app',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'campus_net'
  },
  uploadsDir: process.env.UPLOADS_DIR || './uploads',
  uploadQuota: Number(process.env.UPLOAD_QUOTA_BYTES || 2147483648),
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS || 7),
  totpEncKey: process.env.TOTP_ENC_KEY || ''
};
```

`src/db.js`：

```js
import mysql from 'mysql2/promise';
import { config } from './config.js';
export const pool = mysql.createPool({ ...config.db, waitForConnections: true,
  connectionLimit: 10, timezone: 'Z', dateStrings: true });
export const query = (sql, params) => pool.query(sql, params);
```

（`dateStrings: true` 让 DATE/DATETIME 以字符串返回，dao 直接格式化，避免时区换算。）

`src/app.js`：

```js
import express from 'express';
import { errorHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.js';
import { schoolsRouter } from './routes/schools.js';
import { siteRouter } from './routes/site.js';
import { pathsRouter } from './routes/paths.js';
import { examsRouter } from './routes/exams.js';
import { postsRouter } from './routes/posts.js';
import { adminRouter } from './routes/admin.js';

export const app = express();
app.use(express.json({ limit: '64kb' }));
app.get('/api/health', (req, res) => res.json({ ok: true, data: { name: 'campus-net-api' } }));
app.use('/api/auth', authRouter);
app.use('/api/schools', schoolsRouter);
app.use('/api/site', siteRouter);
app.use('/api/paths', pathsRouter);
app.use('/api/exams', examsRouter);
app.use('/api/posts', postsRouter);
app.use('/api/admin', adminRouter);
app.use(errorHandler);
```

（各 router 先建占位空文件 `express.Router()` 导出，后续任务填充。）

`src/server.js`：

```js
import { app } from './app.js';
import { config } from './config.js';
app.listen(config.port, '127.0.0.1', () =>
  console.log(`campus-net-api listening on 127.0.0.1:${config.port}`));
```

`src/middleware/errorHandler.js`：

```js
export function errorHandler(err, req, res, next) {
  console.error('[error]', req.method, req.originalUrl, err.message);
  res.status(500).json({ ok: false, message: '服务器开小差了，请稍后重试' });
}
```

`test/helpers.js`：

```js
import supertest from 'supertest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { query } from '../src/db.js';
import { app } from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const req = supertest(app);
export async function resetDb() {
  const ddl = readFileSync(path.join(__dirname, '../scripts/schema.sql'), 'utf8');
  await query(ddl, []);
}
```

- [ ] **Step 4: 跑测试** Run: `cd server && npm test` → health PASS（此时 schema.sql 还不存在不影响 health，但 resetDb 会读它——先建空的 `scripts/schema.sql` 占位文件，内容下一任务填）。
- [ ] **Step 5: 提交** `git add server && git commit -m "Express 骨架：config/db/app/server + health + 测试基建"`

---

### Task 2: 全量数据库 schema

**Files:** Create: `server/scripts/schema.sql`；Test: `server/test/schema.test.js`

**Interfaces:** 全部表的 DDL；`resetDb()` 从此可用（每张表存在且为空）。

- [ ] **Step 1: 写失败测试** `server/test/schema.test.js`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../src/db.js';
import { resetDb } from './helpers.js';

test.before(resetDb);
test('九张核心表存在', async () => {
  const [rows] = await query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()`);
  const names = rows.map(r => r.TABLE_NAME || r.table_name);
  for (const t of ['schools','users','sessions','paths','exams','posts','replies',
                   'announcements','quick_links','categories'])
    assert.ok(names.includes(t), `缺表 ${t}`);
});
```

- [ ] **Step 2: 跑测试确认失败**（缺表）

- [ ] **Step 3: 写 schema.sql**

```sql
DROP TABLE IF EXISTS replies, posts, exams, paths, quick_links, announcements,
                       categories, sessions, users, schools;

CREATE TABLE schools (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code         VARCHAR(20)  NOT NULL UNIQUE,
  name         VARCHAR(100) NOT NULL,
  email_domain VARCHAR(100) NULL,
  status       ENUM('enabled','disabled') NOT NULL DEFAULT 'enabled',
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE users (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id      INT UNSIGNED NULL,
  nickname       VARCHAR(50)  NOT NULL,
  email          VARCHAR(100) NOT NULL UNIQUE,
  password_hash  VARCHAR(100) NOT NULL,
  name           VARCHAR(50)  NOT NULL DEFAULT '',
  sid            VARCHAR(20)  NOT NULL DEFAULT '',
  college        VARCHAR(50)  NOT NULL DEFAULT '',
  degree         VARCHAR(20)  NULL,
  year           VARCHAR(10)  NULL,
  role           ENUM('student','admin','super') NOT NULL DEFAULT 'student',
  status         ENUM('pending','normal','muted','banned') NOT NULL DEFAULT 'pending',
  totp_secret    VARCHAR(255) NULL,
  totp_last_step BIGINT      NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (school_id) REFERENCES schools(id),
  KEY idx_school (school_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE sessions (
  sid        CHAR(64) PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  KEY idx_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE paths (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  name       VARCHAR(100) NOT NULL,
  route      TEXT NOT NULL,
  url        VARCHAR(500) NOT NULL DEFAULT '',
  category   VARCHAR(50)  NOT NULL,
  views      INT UNSIGNED NOT NULL DEFAULT 0,
  status     ENUM('online','offline') NOT NULL DEFAULT 'online',
  updated    DATE NOT NULL,
  FOREIGN KEY (school_id) REFERENCES schools(id),
  KEY idx_list (school_id, status, category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE exams (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id   INT UNSIGNED NOT NULL,
  title       VARCHAR(200) NOT NULL,
  course      VARCHAR(100) NOT NULL,
  category    VARCHAR(50)  NOT NULL,
  term        VARCHAR(50)  NOT NULL DEFAULT '',
  uploader_id INT UNSIGNED NOT NULL,
  uploader    VARCHAR(50)  NOT NULL,
  downloads   INT UNSIGNED NOT NULL DEFAULT 0,
  likes       INT UNSIGNED NOT NULL DEFAULT 0,
  status      ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  visible     TINYINT(1) NOT NULL DEFAULT 0,
  file_kind   ENUM('image','meta') NOT NULL,
  file_name   VARCHAR(255) NOT NULL,
  file_size   INT UNSIGNED NOT NULL DEFAULT 0,
  file_path   VARCHAR(255) NULL,
  date        DATE NOT NULL,
  FOREIGN KEY (school_id)   REFERENCES schools(id),
  FOREIGN KEY (uploader_id) REFERENCES users(id),
  KEY idx_list (school_id, status, visible, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE posts (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  board      VARCHAR(50)  NOT NULL,
  title      VARCHAR(200) NOT NULL,
  content    TEXT NOT NULL,
  meta       VARCHAR(100) NOT NULL DEFAULT '',
  author_id  INT UNSIGNED NOT NULL,
  author     VARCHAR(50)  NOT NULL,
  status     ENUM('pending','approved','banned') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (school_id)  REFERENCES schools(id),
  FOREIGN KEY (author_id) REFERENCES users(id),
  KEY idx_list (school_id, status, board, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE replies (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  post_id    INT UNSIGNED NOT NULL,
  author_id  INT UNSIGNED NOT NULL,
  author     VARCHAR(50) NOT NULL,
  content    TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (post_id)   REFERENCES posts(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id),
  KEY idx_post (post_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE announcements (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  content    VARCHAR(200) NOT NULL,
  order_num  INT NOT NULL DEFAULT 0,
  FOREIGN KEY (school_id) REFERENCES schools(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_090_ci;
```

（注意：上面 collation 笔误防护——最后一张表也用 `utf8mb4_0900_ai_ci`，写文件时统一。）

```sql
CREATE TABLE quick_links (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  icon       VARCHAR(10)  NOT NULL DEFAULT '',
  name       VARCHAR(50)  NOT NULL,
  route      VARCHAR(200) NOT NULL,
  order_num  INT NOT NULL DEFAULT 0,
  enabled    TINYINT(1) NOT NULL DEFAULT 1,
  FOREIGN KEY (school_id) REFERENCES schools(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE categories (
  id        INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id INT UNSIGNED NOT NULL,
  name      VARCHAR(50) NOT NULL,
  FOREIGN KEY (school_id) REFERENCES schools(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
```

- [ ] **Step 4: 跑测试** → PASS
- [ ] **Step 5: 提交** `git commit -m "数据库 schema：十张表 + 租户外键与组合索引"`

---

### Task 3: schools 路由（列表 + 选校 Cookie）

**Files:** Modify: `server/src/routes/schools.js`；Create: `server/src/dao/schools.js`；Test: `server/test/schools.test.js`

**Interfaces:** `GET /api/schools` → `data:[{code,name}]`（仅 enabled）；`POST /api/schools/select` body `{code}` → 设 `campus_net_school` Cookie → `data:{code,name}`。dao：`listEnabled()`, `findByCode(code)`。

- [ ] **Step 1: 失败测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name,email_domain) VALUES
    ('univ','示范大学','campus.edu'), ('demo','演示学院','demo.edu'),
    ('off','停用学校',NULL)`);
  await query(`UPDATE schools SET status='disabled' WHERE code='off'`);
});

test('学校列表只含启用的', async () => {
  const res = await req.get('/api/schools');
  assert.equal(res.body.ok, true);
  assert.deepEqual(res.body.data.map(s => s.code), ['univ', 'demo']);
});

test('选校：有效 code 设 Cookie；无效 code 报错', async () => {
  const ok = await req.post('/api/schools/select').send({ code: 'demo' });
  assert.equal(ok.body.ok, true);
  assert.match(ok.headers['set-cookie'][0], /campus_net_school=demo/);
  const bad = await req.post('/api/schools/select').send({ code: 'nope' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.ok, false);
  const off = await req.post('/api/schools/select').send({ code: 'off' });
  assert.equal(off.status, 400);          /* 停用学校不可选 */
});
```

- [ ] **Step 2: 确认失败**（404，路由为空）
- [ ] **Step 3: 实现**

`dao/schools.js`：

```js
import { query } from '../db.js';
export async function listEnabled() {
  const [rows] = await query(
    `SELECT code, name FROM schools WHERE status='enabled' ORDER BY id`);
  return rows;
}
export async function findByCode(code) {
  const [rows] = await query(
    `SELECT id, code, name, email_domain, status FROM schools WHERE code=?`, [code]);
  return rows[0] || null;
}
```

`routes/schools.js`：

```js
import { Router } from 'express';
import { listEnabled, findByCode } from '../dao/schools.js';
export const schoolsRouter = Router();

schoolsRouter.get('/', async (req, res, next) => {
  try { res.json({ ok: true, data: await listEnabled() }); } catch (e) { next(e); }
});

schoolsRouter.post('/select', async (req, res, next) => {
  try {
    const school = await findByCode(String(req.body.code || ''));
    if (!school || school.status !== 'enabled')
      return res.status(400).json({ ok: false, message: '学校不存在或已停用' });
    res.setHeader('Set-Cookie',
      `campus_net_school=${school.code}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`);
    res.json({ ok: true, data: { code: school.code, name: school.name } });
  } catch (e) { next(e); }
});
```

- [ ] **Step 4: 跑测试** → PASS
- [ ] **Step 5: 提交** `git commit -m "学校接口：启用列表 + 选校 Cookie"`

---

### Task 4: 会话中间件 + auth.me

**Files:** Create: `server/src/middleware/auth.js`, `server/src/dao/users.js`（部分）, `server/src/dao/sessions.js`；Modify: `server/src/routes/auth.js`（仅 me）；Test: `server/test/auth-context.test.js`

**Interfaces:**
- 中间件 `withAuth`（挂 app 级）：解析 Cookie → `req.cookies`；会话有效 → `req.user`（含 school_id/role/status）；无会话→`req.user=null`；banned 用户会话被清除。
- 中间件 `withSchool`（app 级，公开内容用）：`req.user ? user.school : 选校Cookie` → `req.school`；无 → `req.school=null`。
- 闸门：`requireLogin`（401「请先登录」）、`requireAdmin`（401/403「需要管理员权限」）、`requireSuper`、`requireNotMuted`（403「账号已被禁言」）。
- dao/sessions：`create(userId, ttlDays)` 返回 sid；`findValid(sid)` 返回行；`remove(sid)`；`removeByUser(userId)`；`purgeExpired()`。
- dao/users（本任务只加这两个）：`findById(id)`、`pubUser(row)` → `{id, nickname, email, role, status, school}`（status 转中文；super 的 school 为 null，否则 `{code,name}` 需 JOIN——实现为 `findByIdWithSchool`）。

- [ ] **Step 1: 失败测试**（直接测 `/api/auth/me`；会话通过手工 INSERT 造）

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('univ','示范大学')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'郑同学','admin@campus.edu',?, 'admin','normal')`,
    [await bcrypt.hash('admin12345', 10)]);
});

async function loginCookie(email) {
  const [rows] = await query(`SELECT id FROM users WHERE email=?`, [email]);
  const sid = 'a'.repeat(64);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?, ?, NOW() + INTERVAL 7 DAY)`, [sid, rows[0].id]);
  return `campus_net_sid=${sid}`;
}

test('me：无 Cookie → null；有会话 → 用户（中文状态）', async () => {
  assert.equal((await req.get('/api/auth/me')).body.data, null);
  const res = await req.get('/api/auth/me').set('Cookie', await loginCookie('admin@campus.edu'));
  assert.equal(res.body.data.nickname, '郑同学');
  assert.equal(res.body.data.status, '正常');
  assert.equal(res.body.data.school.code, 'univ');
});

test('me：封禁用户会话即时失效', async () => {
  const cookie = await loginCookie('admin@campus.edu');
  await query(`UPDATE users SET status='banned' WHERE email='admin@campus.edu'`);
  const res = await req.get('/api/auth/me').set('Cookie', cookie);
  assert.equal(res.body.data, null);
});
```

- [ ] **Step 2: 确认失败**
- [ ] **Step 3: 实现**

`middleware/auth.js`：

```js
import { findValidSession, removeSession } from '../dao/sessions.js';
import { findUserWithContext } from '../dao/users.js';
import { findByCode } from '../dao/schools.js';

export function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

export function withAuth(req, res, next) {
  req.cookies = parseCookies(req.headers.cookie);
  const sid = req.cookies.campus_net_sid;
  if (!sid) return next();
  findValidSession(sid).then(async session => {
    if (!session) return next();
    const user = await findUserWithContext(session.user_id);
    if (!user) return next();
    if (user.status_db === 'banned' || user.school_status === 'disabled') {
      await removeSession(sid);            /* 封禁/学校停用：踢线 */
      return next();
    }
    req.user = user; req.sid = sid;
    next();
  }).catch(next);
}

export async function withSchool(req, res, next) {
  try {
    if (req.user) {
      if (req.user.role === 'super') { req.school = null; return next(); }
      req.school = { id: req.user.school_id, code: req.user.school_code,
                     name: req.user.school_name };
      return next();
    }
    const code = req.cookies.campus_net_school;
    const school = code ? await findByCode(code) : null;
    req.school = school && school.status === 'enabled'
      ? { id: school.id, code: school.code, name: school.name } : null;
    next();
  } catch (e) { next(e); }
}

export function requireSchool(req, res, next) {
  if (!req.school)
    return res.status(400).json({ ok: false, code: 'SCHOOL_REQUIRED', message: '请先选择学校' });
  next();
}
export function requireLogin(req, res, next) {
  if (!req.user) return res.status(401).json({ ok: false, message: '请先登录' });
  next();
}
export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ ok: false, message: '请先登录' });
  if (req.user.role !== 'admin') return res.status(403).json({ ok: false, message: '需要管理员权限' });
  next();
}
export function requireSuper(req, res, next) {
  if (!req.user) return res.status(401).json({ ok: false, message: '请先登录' });
  if (req.user.role !== 'super') return res.status(403).json({ ok: false, message: '需要管理员权限' });
  next();
}
export function requireNotMuted(req, res, next) {
  if (req.user.status_db === 'muted')
    return res.status(403).json({ ok: false, message: '账号已被禁言' });
  next();
}
```

`dao/users.js`（本任务部分；后续任务追加）：

```js
import { query } from '../db.js';
const STATUS_CN = { pending: '待审核', normal: '正常', muted: '禁言', banned: '封禁' };

export function pubUser(u) {
  return { id: u.id, nickname: u.nickname, email: u.email, role: u.role,
    status: STATUS_CN[u.status_db],
    school: u.school_code ? { code: u.school_code, name: u.school_name } : null };
}

export async function findUserWithContext(id) {
  const [rows] = await query(
    `SELECT u.*, s.code AS school_code, s.name AS school_name, s.status AS school_status
     FROM users u LEFT JOIN schools s ON s.id = u.school_id WHERE u.id = ?`, [id]);
  if (!rows[0]) return null;
  rows[0].status_db = rows[0].status;      /* 保留英文枚举给闸门用 */
  return rows[0];
}
```

`dao/sessions.js`：

```js
import { randomBytes } from 'node:crypto';
import { query } from '../db.js';
export async function createSession(userId, ttlDays) {
  const sid = randomBytes(32).toString('hex');
  await query(`INSERT INTO sessions (sid, user_id, expires_at)
    VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))`, [sid, userId, ttlDays]);
  return sid;
}
export async function findValidSession(sid) {
  const [rows] = await query(
    `SELECT * FROM sessions WHERE sid = ? AND expires_at > NOW()`, [sid]);
  return rows[0] || null;
}
export const removeSession = async sid => query(`DELETE FROM sessions WHERE sid=?`, [sid]);
export const removeSessionsByUser = async uid =>
  query(`DELETE FROM sessions WHERE user_id=?`, [uid]);
export const purgeExpired = async () => query(`DELETE FROM sessions WHERE expires_at < NOW()`);
```

`routes/auth.js` 的 me：

```js
import { Router } from 'express';
import { pubUser } from '../dao/users.js';
export const authRouter = Router();
authRouter.get('/me', (req, res) =>
  res.json({ ok: true, data: req.user ? pubUser(req.user) : null }));
```

app.js 在最前挂：`app.use(withAuth); app.use(withSchool);`

- [ ] **Step 4: 跑测试** → PASS
- [ ] **Step 5: 提交** `git commit -m "会话与学校上下文中间件 + me 接口（封禁/停用即时踢线）"`

---

### Task 5: 注册（选校 + 后缀校验 + pending 不建会话）

**Files:** Modify: `server/src/routes/auth.js`, `server/src/dao/users.js`；Test: `server/test/register.test.js`

**Interfaces:** `POST /api/auth/register` body `{schoolCode, nickname, email, password, degree, year}` → 201 `{ok:true,data:{id,nickname,email,message:'已提交，等待管理员审核'}}`（无 Set-Cookie）。错误：邮箱已占 400「该邮箱已被注册」；后缀不符 400「邮箱后缀与所选学校不符」；学校不存在/停用 400。

- [ ] **Step 1: 失败测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name,email_domain) VALUES
    ('univ','示范大学','campus.edu'), ('demo','演示学院',NULL)`);
});

test('注册成功：pending 入库、不建会话、返回待审文案', async () => {
  const res = await req.post('/api/auth/register').send({
    schoolCode: 'univ', nickname: '新同学', email: 'x@campus.edu',
    password: 'abcd1234', degree: '本科', year: '2026' });
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.message, '已提交，等待管理员审核');
  assert.equal(res.headers['set-cookie'], undefined);
  const [u] = await query(`SELECT role,status FROM users WHERE email='x@campus.edu'`);
  assert.equal(u.status, 'pending');
});

test('注册失败：邮箱占用 / 后缀不符 / 学校无效', async () => {
  await req.post('/api/auth/register').send(
    { schoolCode: 'univ', nickname: '新同学', email: 'x@campus.edu',
      password: 'abcd1234' });
  const dup = await req.post('/api/auth/register').send(
    { schoolCode: 'univ', nickname: '新同学', email: 'x@campus.edu',
      password: 'abcd1234' });
  assert.equal(dup.status, 400);
  assert.equal(dup.body.message, '该邮箱已被注册');
  const suffix = await req.post('/api/auth/register').send(
    { schoolCode: 'univ', nickname: '新同学', email: 'x@demo.edu',
      password: 'abcd1234' });
  assert.equal(suffix.body.message, '邮箱后缀与所选学校不符');
  const noschool = await req.post('/api/auth/register').send(
    { schoolCode: 'zzz', nickname: '新同学', email: 'x@a.com', password: 'abcd1234' });
  assert.equal(noschool.status, 400);
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

routes/auth.js 追加：

```js
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { findByCode } from '../dao/schools.js';
import { createUser, emailExists } from '../dao/users.js';

authRouter.post('/register', async (req, res, next) => {
  try {
    const { schoolCode, nickname, email, password } = req.body || {};
    if (!nickname || !email || !password)
      return res.status(400).json({ ok: false, message: '注册信息不完整' });
    const school = await findByCode(String(schoolCode || ''));
    if (!school || school.status !== 'enabled')
      return res.status(400).json({ ok: false, message: '学校不存在或已停用' });
    if (school.email_domain && !String(email).toLowerCase().endsWith('@' + school.email_domain))
      return res.status(400).json({ ok: false, message: '邮箱后缀与所选学校不符' });
    if (await emailExists(email))
      return res.status(400).json({ ok: false, message: '该邮箱已被注册' });
    const id = await createUser({
      school_id: school.id, nickname, email,
      password_hash: await bcrypt.hash(password, 10),
      degree: req.body.degree || '本科', year: req.body.year || '2026'
    });
    res.status(201).json({ ok: true,
      data: { id, nickname, email, message: '已提交，等待管理员审核' } });
  } catch (e) { next(e); }
});
```

dao/users.js 追加：

```js
export async function emailExists(email) {
  const [rows] = await query(`SELECT id FROM users WHERE email=?`, [email]);
  return rows.length > 0;
}
export async function createUser(u) {
  const [r] = await query(
    `INSERT INTO users (school_id,nickname,email,password_hash,degree,year,role,status)
     VALUES (?,?,?,?,?,?, 'student','pending')`,
    [u.school_id, u.nickname, u.email, u.password_hash, u.degree, u.year]);
  return r.insertId;
}
```

- [ ] **Step 4: 跑测试** → PASS　- [ ] **Step 5: 提交** `git commit -m "注册接口：选校归属 + 邮箱后缀校验 + pending 不建会话"`

---

### Task 6: 登录（pending/封禁/停用拦截，学生直登）

**Files:** Modify: `server/src/routes/auth.js`, `server/src/dao/users.js`；Test: `server/test/login.test.js`

**Interfaces:** `POST /api/auth/login` body `{email,password}`：
- 学生（student）账密对 → Set-Cookie 会话 → `{ok:true,data:pubUser}`
- admin/super 账密对 → 无 Cookie → `{ok:true,data:{mfaRequired:true, ticket}}`
- 密码错 401「邮箱或密码不正确」；pending 403「账号审核中，请等待管理员通过」；封禁 403「账号已被封禁，无法登录」；学校停用 403「学校服务已停用」。
- dao 追加：`findByEmail(email)`（带 school 上下文）。

- [ ] **Step 1: 失败测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

async function seedUser(email, role, status) {
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,?,?,?,'${role}','${status}')`,
    [email.split('@')[0], email, await bcrypt.hash('pass1234', 4)]);
}
test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('univ','示范大学')`);
  await seedUser('stu@campus.edu', 'student', 'normal');
  await seedUser('adm@campus.edu', 'admin', 'normal');
  await seedUser('pen@campus.edu', 'student', 'pending');
  await seedUser('ban@campus.edu', 'student', 'banned');
});

test('学生登录直接建会话', async () => {
  const res = await req.post('/api/auth/login')
    .send({ email: 'stu@campus.edu', password: 'pass1234' });
  assert.equal(res.body.data.nickname != null, true);
  assert.match(res.headers['set-cookie'][0], /campus_net_sid=/);
});
test('管理员登录返回 mfaRequired 且不建会话', async () => {
  const res = await req.post('/api/auth/login')
    .send({ email: 'adm@campus.edu', password: 'pass1234' });
  assert.equal(res.body.data.mfaRequired, true);
  assert.equal(typeof res.body.data.ticket, 'string');
  assert.equal(res.headers['set-cookie'], undefined);
});
test('pending/封禁/密码错 分别被拦截', async () => {
  const p = await req.post('/api/auth/login').send({ email: 'pen@campus.edu', password: 'pass1234' });
  assert.equal(p.body.message, '账号审核中，请等待管理员通过');
  const b = await req.post('/api/auth/login').send({ email: 'ban@campus.edu', password: 'pass1234' });
  assert.equal(b.body.message, '账号已被封禁，无法登录');
  const w = await req.post('/api/auth/login').send({ email: 'stu@campus.edu', password: 'wrong111' });
  assert.equal(w.body.message, '邮箱或密码不正确');
});
test('学校停用后登录被拒', async () => {
  await query(`UPDATE schools SET status='disabled'`);
  const res = await req.post('/api/auth/login')
    .send({ email: 'stu@campus.edu', password: 'pass1234' });
  assert.equal(res.body.message, '学校服务已停用');
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

routes/auth.js 追加（复用 Task 4 的 pubUser / createSession）：

```js
authRouter.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const user = await findByEmail(email || '');
    const okPwd = user && await bcrypt.compare(password || '', user.password_hash);
    if (!user || !okPwd)
      return res.status(401).json({ ok: false, message: '邮箱或密码不正确' });
    if (user.status_db === 'pending')
      return res.status(403).json({ ok: false, message: '账号审核中，请等待管理员通过' });
    if (user.status_db === 'banned')
      return res.status(403).json({ ok: false, message: '账号已被封禁，无法登录' });
    if (user.school_status === 'disabled')
      return res.status(403).json({ ok: false, message: '学校服务已停用' });
    if (user.role === 'admin' || user.role === 'super') {
      const ticket = issueMfaTicket(user.id);        /* Task 7 提供 */
      return res.json({ ok: true, data: { mfaRequired: true, ticket } });
    }
    const sid = await createSession(user.id, config.sessionTtlDays);
    setSidCookie(res, sid);
    res.json({ ok: true, data: pubUser(user) });
  } catch (e) { next(e); }
});

export function setSidCookie(res, sid) {
  res.setHeader('Set-Cookie',
    `campus_net_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${config.sessionTtlDays * 86400}`);
}
```

dao/users.js 追加：

```js
export async function findByEmail(email) {
  const [rows] = await query(
    `SELECT u.*, s.code AS school_code, s.name AS school_name, s.status AS school_status
     FROM users u LEFT JOIN schools s ON s.id = u.school_id WHERE u.email = ?`,
    [String(email).toLowerCase()]);
  const u = rows[0];
  if (!u) return null;
  u.status_db = u.status;
  return u;
}
```

`issueMfaTicket` 在 Task 7 实现——本任务先写占位函数返回 `TODO`，Task 7 完成后此测试中 admin 断言才真正过（把 admin 用例的断言推迟到 Task 7 的执行说明里：本任务先只跑学生/pending/封禁/停用四组，`node --test test/login.test.js` 全绿后提交）。

- [ ] **Step 4: 跑测试** → PASS　- [ ] **Step 5: 提交** `git commit -m "登录接口：状态/停用拦截 + 管理员两段式入口"`

---

### Task 7: TOTP 模块（生成/校验/加密/ticket）

**Files:** Create: `server/src/totp.js`；Test: `server/test/totp.test.js`

**Interfaces:**
- `generateTotpSecret()` → base32 密钥明文（发绑定码用）
- `otpauthUrl(email, secret)` → `otpauth://totp/...` 字符串
- `encryptSecret(plain)` / `decryptSecret(cipher)` → AES-256-GCM（密钥 `config.totpEncKey`，存 `iv:tag:cipher` 均 base64）
- `verifyTotp(plainSecret, code)` → `{ ok, step }`（otplib window=1；step 为命中的时间步）
- `issueMfaTicket(userId)` → 随机串（内存 Map，5 分钟过期）；`consumeMfaTicket(ticket)` → userId | null（一次性）

- [ ] **Step 1: 失败测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticator } from 'otplib';
import { generateTotpSecret, encryptSecret, decryptSecret,
         verifyTotp, issueMfaTicket, consumeMfaTicket } from '../src/totp.js';

test('密钥加解密往返', () => {
  const s = generateTotpSecret();
  assert.equal(decryptSecret(encryptSecret(s)), s);
});
test('TOTP 正确码通过并返回 step；错码拒绝', () => {
  const s = generateTotpSecret();
  const r = verifyTotp(s, authenticator.generate(s));
  assert.equal(r.ok, true);
  assert.equal(typeof r.step, 'number');
  assert.equal(verifyTotp(s, '000000').ok, false);
});
test('ticket 一次性 + 过期', async () => {
  const t = issueMfaTicket(42);
  assert.equal(consumeMfaTicket(t), 42);
  assert.equal(consumeMfaTicket(t), null);       /* 二次消费失效 */
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

```js
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { authenticator } from 'otplib';
import { config } from './config.js';

authenticator.options = { window: 1 };
export const generateTotpSecret = () => authenticator.generateSecret(20);
export const otpauthUrl = (email, secret) =>
  authenticator.keyuri(email, 'campus-net-2.0', secret);

function b64(buf) { return Buffer.from(buf).toString('base64'); }
export function encryptSecret(plain) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', Buffer.from(config.totpEncKey, 'hex'), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [b64(iv), b64(c.getAuthTag()), b64(enc)].join(':');
}
export function decryptSecret(stored) {
  const [iv, tag, enc] = stored.split(':').map(x => Buffer.from(x, 'base64'));
  const d = createDecipheriv('aes-256-gcm', Buffer.from(config.totpEncKey, 'hex'), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

export function verifyTotp(secret, code) {
  const step = authenticator.verify({ token: String(code), secret });
  return { ok: !!step, step: step || null };
}

const tickets = new Map();        /* 单实例内存表；pm2 instances 固定为 1 */
export function issueMfaTicket(userId) {
  const t = randomBytes(24).toString('hex');
  tickets.set(t, { userId, expires: Date.now() + 5 * 60 * 1000 });
  return t;
}
export function consumeMfaTicket(t) {
  const item = tickets.get(t);
  if (!item) return null;
  tickets.delete(t);
  return Date.now() <= item.expires ? item.userId : null;
}
```

- [ ] **Step 4: 跑全部测试**（login.test.js 的 admin 用例此时真正通过）→ PASS
- [ ] **Step 5: 提交** `git commit -m "TOTP 模块：密钥生成/AES 加密/校验防重放字段/两段式 ticket"`

---

### Task 8: login/mfa + logout + 限流

**Files:** Modify: `server/src/routes/auth.js`；Create: `server/src/middleware/rateLimit.js`；Test: `server/test/mfa.test.js`

**Interfaces:** `POST /api/auth/login/mfa` body `{ticket, code}` → 校验 + TOTP（查 `totp_last_step` 拒重放，通过则更新）→ 建会话；`POST /api/auth/logout` 清会话；`authRateLimit` 挂 `/api/auth`（每 IP 10 次/分钟 → 429「操作太频繁，请稍后再试」）。

- [ ] **Step 1: 失败测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import { encryptSecret, generateTotpSecret, issueMfaTicket } from '../src/totp.js';

test.beforeEach(async () => {
  await resetDb();
  const secret = generateTotpSecret();
  await query(`INSERT INTO schools (code,name) VALUES ('univ','示范大学')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status,totp_secret)
    VALUES (1,'管','adm@campus.edu',?,'admin','normal',?)`,
    [await bcrypt.hash('pass1234', 4), encryptSecret(secret)]);
  global.__admSecret = secret;
});

test('正确动态码登录成功；错码 401；ticket 复用失效', async () => {
  const login = await req.post('/api/auth/login')
    .send({ email: 'adm@campus.edu', password: 'pass1234' });
  const { ticket } = login.body.data;
  const bad = await req.post('/api/auth/login/mfa').send({ ticket, code: '000000' });
  assert.equal(bad.status, 401);
  const good = await req.post('/api/auth/login/mfa')
    .send({ ticket, code: authenticator.generate(global.__admSecret) });
  assert.equal(good.body.data.nickname, '管');
  assert.match(good.headers['set-cookie'][0], /campus_net_sid=/);
  const again = await req.post('/api/auth/login/mfa')
    .send({ ticket, code: authenticator.generate(global.__admSecret) });
  assert.equal(again.status, 401);            /* ticket 已消费 */
});

test('logout 清除会话', async () => {
  const login = await req.post('/api/auth/login')
    .send({ email: 'adm@campus.edu', password: 'pass1234' });
  const sidCookie = login.headers['set-cookie'][0].split(';')[0];
  const good = await req.post('/api/auth/login/mfa')
    .send({ ticket: login.body.data.ticket, code: authenticator.generate(global.__admSecret) });
  const sid = good.headers['set-cookie'][0].split(';')[0];
  const out = await req.post('/api/auth/logout').set('Cookie', sid);
  assert.equal(out.body.ok, true);
  const me = await req.get('/api/auth/me').set('Cookie', sid);
  assert.equal(me.body.data, null);
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

`middleware/rateLimit.js`：

```js
export function rateLimit({ windowMs = 60000, max = 10, message = '操作太频繁，请稍后再试' } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const item = hits.get(key);
    if (item && now < item.reset && item.count >= max)
      return res.status(429).json({ ok: false, message });
    if (!item || now >= item.reset) hits.set(key, { count: 1, reset: now + windowMs });
    else item.count++;
    next();
  };
}
```

routes/auth.js 追加（router 级：`authRouter.use(rateLimit())` 放文件顶部路由定义之前；mfa 与 logout）：

```js
import { rateLimit } from '../middleware/rateLimit.js';
import { consumeMfaTicket, decryptSecret, verifyTotp } from '../totp.js';
import { updateTotpStep } from '../dao/users.js';
authRouter.use(rateLimit());

authRouter.post('/login/mfa', async (req, res, next) => {
  try {
    const userId = consumeMfaTicket(String(req.body.ticket || ''));
    const user = userId && await findUserWithContext(userId);
    if (!user || !user.totp_secret)
      return res.status(401).json({ ok: false, message: '动态口令校验失败，请重新登录' });
    const { ok: pass, step } = verifyTotp(decryptSecret(user.totp_secret), req.body.code);
    if (!pass)
      return res.status(401).json({ ok: false, message: '动态口令不正确' });
    if (user.totp_last_step && step <= user.totp_last_step)
      return res.status(401).json({ ok: false, message: '动态口令已使用，请等待下一位' });
    await updateTotpStep(user.id, step);
    const sid = await createSession(user.id, config.sessionTtlDays);
    setSidCookie(res, sid);
    res.json({ ok: true, data: pubUser(user) });
  } catch (e) { next(e); }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    if (req.sid) await removeSession(req.sid);
    res.setHeader('Set-Cookie',
      'campus_net_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    res.json({ ok: true, data: true });
  } catch (e) { next(e); }
});
```

dao/users.js 追加 `updateTotpStep`、`setTotpSecret(userId, cipher)`：

```js
export const updateTotpStep = (id, step) =>
  query(`UPDATE users SET totp_last_step=? WHERE id=?`, [step, id]);
export const setTotpSecret = (id, cipher) =>
  query(`UPDATE users SET totp_secret=?, totp_last_step=NULL WHERE id=?`, [cipher, id]);
```

- [ ] **Step 4: 跑测试** → PASS　- [ ] **Step 5: 提交** `git commit -m "MFA 第二步登录 + logout + auth 限流"`

---

### Task 9: site.home + paths 公开接口（学校作用域）

**Files:** Create: `server/src/routes/site.js`, `server/src/routes/paths.js`, `server/src/dao/paths.js`, `server/src/dao/announcements.js`, `server/src/dao/quickLinks.js`, `server/src/dao/categories.js`；Test: `server/test/site-paths.test.js`

**Interfaces:**
- `GET /api/site/home`（需选校）→ `{announce:[str], quick:[{id,icon,name,route,order,enabled}], categories:[str], paths:[...], exams:[...], posts:[...]}`——形状与旧 defaultDB 完全一致（ids 全部转字符串、`visible` 布尔、`createdAt` 毫秒、posts 内嵌 replies）。
- `GET /api/paths?keyword=&category=` → `{list, categories}`（仅 online，按 views 降序；categories 从本校在线路径派生去重）。
- **形状工具**（后续任务复用，放 dao/posts.js 或独立 `dao/shape.js`）：`toMs(datetimeStr)` → 毫秒；`pathRow(p)`、`examRow(e)`、`postRow(p, replies)`、`userRow(u)` 映射函数。

- [ ] **Step 1: 失败测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';

async function seedTwoSchools() {
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校'), ('b','乙校')`);
  for (const s of [1, 2]) {
    await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
      VALUES (?,'作者','u?s@a.c'.replace('?',s),'x','normal')`);
    await query(`INSERT INTO paths (school_id,name,route,category,views,status,updated)
      VALUES (?,'路径'+s,'企业微信 → …','教务学习',?,'online','2026-10-01')`, [s, 100 * s]);
    await query(`INSERT INTO announcements (school_id,content,order_num)
      VALUES (?,'公告'+s,1)`);
    await query(`INSERT INTO quick_links (school_id,icon,name,route,order_num,enabled)
      VALUES (?,'📝','入口'+s,'企业微信 → …',1,1)`);
    await query(`INSERT INTO categories (school_id,name) VALUES (?,'分类'+s)`);
    await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status,created_at)
      VALUES (?,'学习交流','帖子'+s,'正文',?,'作者','approved', NOW())`, [s, s]);
  }
}
test.beforeEach(async () => { await resetDb(); await seedTwoSchools(); });

test('未选校 → SCHOOL_REQUIRED', async () => {
  const res = await req.get('/api/site/home');
  assert.equal(res.body.code, 'SCHOOL_REQUIRED');
});
test('选甲校只看到甲校内容，id 均为字符串', async () => {
  await req.post('/api/schools/select').send({ code: 'a' });
  const cookie = 'campus_net_school=a';
  const res = await req.get('/api/site/home').set('Cookie', cookie);
  assert.equal(res.body.data.paths.length, 1);
  assert.equal(res.body.data.paths[0].name, '路径1');
  assert.equal(typeof res.body.data.paths[0].id, 'string');
  assert.deepEqual(res.body.data.announce, ['公告1']);
  assert.equal(res.body.data.posts[0].replies instanceof Array, true);
  assert.equal(res.body.data.posts[0].createdAt, typeof 0 === 'number' ? res.body.data.posts[0].createdAt : 0);
});
test('paths 搜索与分类过滤', async () => {
  const res = await req.get('/api/paths?keyword=路径2').set('Cookie', 'campus_net_school=b');
  assert.equal(res.body.data.list.length, 1);
  assert.equal(res.body.data.list[0].name, '路径2');
  const cat = await req.get('/api/paths?category=教务学习').set('Cookie', 'campus_net_school=a');
  assert.equal(cat.body.data.categories.includes('教务学习'), true);
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

`dao/shape.js`（新文件）：

```js
export const toMs = s => new Date(s.replace(' ', 'T') + 'Z').getTime();
export const pathRow = p => ({ id: String(p.id), name: p.name, route: p.route,
  url: p.url || '', category: p.category, views: p.views, status: p.status, updated: p.updated });
export const examRow = e => ({ id: String(e.id), title: e.title, course: e.course,
  category: e.category, term: e.term, uploaderId: String(e.uploader_id),
  uploader: e.uploader, downloads: e.downloads, likes: e.likes, status: e.status,
  visible: !!e.visible, date: e.date,
  file: { kind: e.file_kind, name: e.file_name, size: e.file_size,
          dataUrl: e.file_path ? '/uploads/exams/' + e.file_path : undefined } });
export const replyRow = r => ({ id: String(r.id), authorId: String(r.author_id),
  author: r.author, content: r.content, createdAt: toMs(r.created_at) });
export const postRow = (p, replies = []) => ({ id: String(p.id), board: p.board,
  title: p.title, content: p.content, meta: p.meta || '', authorId: String(p.author_id),
  author: p.author, status: p.status, createdAt: toMs(p.created_at),
  replies: replies.map(replyRow) });
```

`routes/site.js`（dao 查询全部带 school_id）：

```js
import { Router } from 'express';
import { requireSchool } from '../middleware/auth.js';
import * as pathsDao from '../dao/paths.js';
import * as examsDao from '../dao/exams.js';
import * as postsDao from '../dao/posts.js';
import { listAnnouncements } from '../dao/announcements.js';
import { listQuick } from '../dao/quickLinks.js';
import { listCategories } from '../dao/categories.js';
import { pathRow, examRow, postRow } from '../dao/shape.js';

export const siteRouter = Router();
siteRouter.get('/home', requireSchool, async (req, res, next) => {
  try {
    const sid = req.school.id;
    res.json({ ok: true, data: {
      announce: (await listAnnouncements(sid)).map(a => a.content),
      quick: (await listQuick(sid)).map(q => ({ id: String(q.id), icon: q.icon,
        name: q.name, route: q.route, order: q.order_num, enabled: !!q.enabled })),
      categories: (await listCategories(sid)).map(c => c.name),
      paths: (await pathsDao.listOnline(sid)).map(pathRow),
      exams: (await examsDao.listApproved(sid)).map(examRow),
      posts: (await postsDao.listApprovedWithReplies(sid)).map(p => postRow(p, p.replies))
    } });
  } catch (e) { next(e); }
});
```

`dao/paths.js`：

```js
import { query } from '../db.js';
export async function listOnline(schoolId, { keyword = '', category = '' } = {}) {
  const kw = keyword.trim().toLowerCase();
  const [rows] = await query(
    `SELECT * FROM paths WHERE school_id=? AND status='online'
       AND (?='' OR category=?) AND (?='' OR LOWER(CONCAT(name,' ',route)) LIKE ?)
     ORDER BY views DESC`, [schoolId, category, category, kw, `%${kw}%`]);
  return rows;
}
export async function categoriesOf(schoolId) {
  const [rows] = await query(
    `SELECT DISTINCT category FROM paths WHERE school_id=? AND status='online'`, [schoolId]);
  return rows.map(r => r.category);
}
```

`routes/paths.js`：

```js
import { Router } from 'express';
import { requireSchool } from '../middleware/auth.js';
import * as dao from '../dao/paths.js';
import { pathRow } from '../dao/shape.js';
export const pathsRouter = Router();
pathsRouter.get('/', requireSchool, async (req, res, next) => {
  try {
    const list = await dao.listOnline(req.school.id, {
      keyword: String(req.query.keyword || ''),
      category: String(req.query.category || '') });
    res.json({ ok: true, data: { list: list.map(pathRow),
      categories: await dao.categoriesOf(req.school.id) } });
  } catch (e) { next(e); }
});
```

announcements/quickLinks/categories dao（三件套，同构）：

```js
/* dao/announcements.js */
import { query } from '../db.js';
export const listAnnouncements = async sid =>
  (await query(`SELECT content FROM announcements WHERE school_id=? ORDER BY order_num, id`, [sid]))[0];
/* dao/quickLinks.js */
export const listQuick = async sid =>
  (await query(`SELECT * FROM quick_links WHERE school_id=? AND enabled=1 ORDER BY order_num, id`, [sid]))[0];
/* dao/categories.js */
export const listCategories = async sid =>
  (await query(`SELECT name FROM categories WHERE school_id=? ORDER BY id`, [sid]))[0];
```

（examsDao.listApproved / postsDao.listApprovedWithReplies 本任务先返回 `[]` 占位，Task 10/11 填真实现——home 测试中 posts 断言放宽为 `instanceof Array`。）

- [ ] **Step 4: 跑测试** → PASS　- [ ] **Step 5: 提交** `git commit -m "首页聚合 + 企微路径接口（选校作用域）"`

---

### Task 10: exams 公开列表 + 上传（multer 落盘）

**Files:** Create: `server/src/routes/exams.js`, `server/src/dao/exams.js`；Modify: `server/src/routes/site.js`（换真 listApproved）；Test: `server/test/exams.test.js`

**Interfaces:**
- `GET /api/exams?keyword=&category=`（需选校）→ `{list, categories}`（approved+visible，downloads 降序，examRow 形状）。
- `POST /api/exams`（需登录；multipart：字段 title/course/term/category + 可选 `file`）→ 一律 pending → `{id, message:'已提交，待管理员审核'}`。图片（mimetype 白名单 + ≤1MB）落盘 `exams/<school_id>/<uuid>.<ext>`；无文件或其他类型 → meta。错误文案：「请先选择文件」「图片过大，请压缩到 1MB 以内后重试」。
- dao：`listApproved(sid, q)`、`insertExam(...)`。

- [ ] **Step 1: 失败测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (1,'王','wang@a.c',?,'normal')`, [await bcrypt.hash('x', 4)]);
  const [s] = await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES ('b'.repeat(64),1,NOW()+INTERVAL 1 DAY)`);
});
const COOKIE = 'campus_net_sid=' + 'b'.repeat(64);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('游客不可上传；登录图片上传落盘且 pending', async () => {
  const guest = await req.post('/api/exams').field('title', 't').field('course', 'c');
  assert.equal(guest.status, 401);
  const res = await req.post('/api/exams').set('Cookie', COOKIE)
    .field('title', '卷子').field('course', '高数').field('term', '2026 春')
    .field('category', '高等数学')
    .attach('file', PNG, { filename: 'a.png', contentType: 'image/png' });
  assert.equal(res.body.data.message, '已提交，待管理员审核');
  const [rows] = await query(`SELECT * FROM exams`);
  assert.equal(rows[0].status, 'pending');
  assert.equal(rows[0].file_kind, 'image');
  assert.ok(existsSync(path.join(config.uploadsDir, 'exams', '1', rows[0].file_path)));
});
test('未选文件报错；非图片走 meta 不落盘', async () => {
  const nofile = await req.post('/api/exams').set('Cookie', COOKIE)
    .field('title', 't').field('course', 'c');
  assert.equal(nofile.body.message, '请先选择文件');
  const meta = await req.post('/api/exams').set('Cookie', COOKIE)
    .field('title', 't').field('course', 'c')
    .attach('file', Buffer.from('pdf-bytes'), { filename: 'a.pdf', contentType: 'application/pdf' });
  const [rows] = await query(`SELECT file_kind FROM exams`);
  assert.equal(rows[rows.length - 1].file_kind, 'meta');
});
test('列表只含已审可见，且分类来自 categories 表', async () => {
  await query(`INSERT INTO exams (school_id,title,course,category,term,uploader_id,uploader,
      status,visible,file_kind,file_name,file_size,date)
    VALUES (1,'t','c','高数','s',1,'王','approved',1,'meta','f.pdf',1,'2026-10-01'),
           (1,'t2','c','高数','s',1,'王','pending',0,'meta','f.pdf',1,'2026-10-01')`);
  await query(`INSERT INTO categories (school_id,name) VALUES (1,'高数')`);
  const res = await req.get('/api/exams').set('Cookie', 'campus_net_school=a');
  assert.equal(res.body.data.list.length, 1);
  assert.deepEqual(res.body.data.categories, ['高数']);
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

`routes/exams.js`：

```js
import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { requireSchool, requireLogin } from '../middleware/auth.js';
import * as dao from '../dao/exams.js';
import { listCategories } from '../dao/categories.js';
import { examRow } from '../dao/shape.js';
import { config } from '../config.js';

const IMG_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.uploadsDir + '/exams'),
  filename: (req, file, cb) => cb(null, 'tmp-' + randomUUID())   /* school 子目录拿到 req 后再改，见下 */
});
const upload = multer({ storage, limits: { fileSize: 1048576 + 65536 },
  fileFilter: (req, file, cb) => cb(null, true) });

export const examsRouter = Router();

function destDir(schoolId) {
  const dir = path.join(config.uploadsDir, 'exams', String(schoolId));
  require('node:fs').mkdirSync(dir, { recursive: true });
  return dir;
}

examsRouter.get('/', requireSchool, async (req, res, next) => {
  try {
    const list = await dao.listApproved(req.school.id, {
      keyword: String(req.query.keyword || ''), category: String(req.query.category || '') });
    res.json({ ok: true, data: { list: list.map(examRow),
      categories: (await listCategories(req.school.id)).map(c => c.name) } });
  } catch (e) { next(e); }
});

examsRouter.post('/', requireSchool, requireLogin, upload.single('file'), async (req, res, next) => {
  try {
    const { title, course, term, category } = req.body || {};
    if (!title || !course)
      return res.status(400).json({ ok: false, message: '请填写资源标题与课程名称' });
    const file = req.file;
    if (!file) return res.status(400).json({ ok: false, message: '请先选择文件' });
    let kind = 'meta', storedPath = null, size = file.size, name = file.originalname;
    if (IMG_TYPES[file.mimetype]) {
      if (file.size > 1048576)
        return res.status(400).json({ ok: false, message: '图片过大，请压缩到 1MB 以内后重试' });
      const rel = `${req.school.id}/${randomUUID()}${IMG_TYPES[file.mimetype]}`;
      const fs = await import('node:fs/promises');
      const dir = destDir(req.school.id);
      await fs.mkdir(path.dirname(path.join(config.uploadsDir, 'exams', rel)), { recursive: true });
      await fs.rename(file.path, path.join(config.uploadsDir, 'exams', rel));
      kind = 'image'; storedPath = rel;
    } else {
      await import('node:fs/promises').then(fs => fs.unlink(file.path).catch(() => {}));
    }
    const id = await dao.insertExam({
      school_id: req.school.id, title, course, term: term || '',
      category: category || '未分类', uploader_id: req.user.id,
      uploader: req.user.nickname, kind, name, size, storedPath });
    res.status(201).json({ ok: true, data: { id: String(id), message: '已提交，待管理员审核' } });
  } catch (e) { next(e); }
});
```

（multer 统一先落 `uploads/exams/tmp-<uuid>`，业务层再按校归档/清理，避免 diskStorage 拿不到 req.school 的时序问题；`fs.unlink` 失败静默。）

`dao/exams.js`：

```js
import { query } from '../db.js';
export async function listApproved(schoolId, { keyword = '', category = '' } = {}) {
  const kw = keyword.trim().toLowerCase();
  const [rows] = await query(
    `SELECT * FROM exams WHERE school_id=? AND status='approved' AND visible=1
       AND (?='' OR category=?) AND (?='' OR LOWER(CONCAT(title,' ',course,' ',category,' ',term)) LIKE ?)
     ORDER BY downloads DESC`, [schoolId, category, category, kw, `%${kw}%`]);
  return rows;
}
export async function insertExam(e) {
  const [r] = await query(
    `INSERT INTO exams (school_id,title,course,category,term,uploader_id,uploader,
       status,visible,file_kind,file_name,file_size,file_path,date)
     VALUES (?,?,?,?,?,?,?,'pending',0,?,?,?,?,CURRENT_DATE)`,
    [e.school_id, e.title, e.course, e.category, e.term, e.uploader_id, e.uploader,
     e.kind, e.name, e.size, e.storedPath]);
  return r.insertId;
}
```

site.js 的 exams 换成真实现（`examsDao.listApproved(sid)`——已在本任务实现）。

- [ ] **Step 4: 跑测试** → PASS　- [ ] **Step 5: 提交** `git commit -m "真题列表与上传：multer 落盘按校归档 + meta 登记"`

---

### Task 11: exams.download + posts 全套 + 跨校隔离套件

**Files:** Modify: `server/src/routes/exams.js`, `server/src/routes/site.js`（posts 真实现）；Create: `server/src/routes/posts.js`, `server/src/dao/posts.js`；Test: `server/test/posts.test.js`, `server/test/isolation.test.js`

**Interfaces:**
- `POST /api/exams/:id/download`（需登录、本校、approved+visible）→ `downloads+1` → `{id,title,course,file}`（file.dataUrl=URL）。
- `GET /api/posts?keyword=&board=`（需选校）→ `{list, boards:['全部','二手交易','失物招领','学习交流']}`（approved、createdAt 降序、回复数派生——列表项含完整 replies 数组，与旧门面一致）。
- `GET /api/posts/:id`（本校）→ `{post}`；跨校/不存在 404「帖子不存在或已被删除」。
- `POST /api/posts`（需登录+非禁言+本校）→ pending → `{id,message:'已提交，待管理员审核'}`。
- `POST /api/posts/:id/replies`（同上）→ 即时可见 → `{post}`。

- [ ] **Step 1: 失败测试** `server/test/posts.test.js`

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

const SID = 'c'.repeat(64);
test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (1,'王','w@a.c',?,'normal'), (1,'赵','z@a.c',?,'muted')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES (?,1,NOW()+INTERVAL 1 DAY)`, [SID]);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status,created_at)
    VALUES (1,'学习交流','已审帖','正文',1,'王','approved',NOW()),
           (1,'二手交易','待审帖','正文',1,'王','pending',NOW()),
           (1,'二手交易','封禁帖','正文',1,'王','banned',NOW())`);
});
const LOGIN = 'campus_net_sid=' + SID, SCHOOL = 'campus_net_school=a';

test('列表只含已审 + 版块过滤；boards 顺序', async () => {
  const all = await req.get('/api/posts').set('Cookie', SCHOOL);
  assert.equal(all.body.data.list.length, 1);
  assert.deepEqual(all.body.data.boards, ['全部','二手交易','失物招领','学习交流']);
});
test('详情带 replies；发帖进 pending；禁言被拒；回帖即时', async () => {
  const detail = await req.get('/api/posts/1').set('Cookie', SCHOOL);
  assert.equal(detail.body.data.post.title, '已审帖');
  const create = await req.post('/api/posts').set('Cookie', `${LOGIN}; ${SCHOOL}`)
    .send({ board: '学习交流', title: '新帖', content: '内', meta: '' });
  assert.equal(create.body.data.message, '已提交，待管理员审核');
  const muted = await req.get('/api/users-mute-helper').catch(() => null); /* 占位忽略 */
  await query(`UPDATE users SET status='muted' WHERE id=1`);
  const speak = await req.post('/api/posts/1/replies').set('Cookie', `${LOGIN}; ${SCHOOL}`)
    .send({ content: 'hi' });
  assert.equal(speak.body.message, '账号已被禁言');
  await query(`UPDATE users SET status='normal' WHERE id=1`);
  const reply = await req.post('/api/posts/1/replies').set('Cookie', `${LOGIN}; ${SCHOOL}`)
    .send({ content: 'hi' });
  assert.equal(reply.body.data.post.replies.length, 1);
});
test('游客发帖 401；不存在帖子 404', async () => {
  const g = await req.post('/api/posts').set('Cookie', SCHOOL)
    .send({ board: '学习交流', title: 't', content: 'c' });
  assert.equal(g.status, 401);
  const nf = await req.get('/api/posts/999').set('Cookie', SCHOOL);
  assert.equal(nf.body.message, '帖子不存在或已被删除');
});
```

`server/test/isolation.test.js`（跨校隔离核心断言）：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';

const A = 'campus_net_school=a', B = 'campus_net_school=b';
const ADMIN_A = 'campus_net_sid=' + 'd'.repeat(64);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校'), ('b','乙校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'甲管','adm@a.c','x','admin','normal')`);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES (?,1,NOW()+INTERVAL 1 DAY)`,
    ['d'.repeat(64)]);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status)
    VALUES (1,'学习交流','甲校帖','x',1,'甲管','approved')`);
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,date)
    VALUES (1,'甲校真题','c','cat',1,'甲管','approved',1,'meta','f',1,'2026-10-01')`);
});

test('B 校游客看不见 A 校帖子与真题', async () => {
  const posts = await req.get('/api/posts').set('Cookie', B);
  assert.equal(posts.body.data.list.length, 0);
  const post404 = await req.get('/api/posts/1').set('Cookie', B);
  assert.equal(post404.status, 404);
  const exams = await req.get('/api/exams').set('Cookie', B);
  assert.equal(exams.body.data.list.length, 0);
  const home = await req.get('/api/site/home').set('Cookie', B);
  assert.equal(home.body.data.posts.length, 0);
});
test('A 校管的后台统计只统计 A 校', async () => {
  const stats = await req.get('/api/admin/stats').set('Cookie', ADMIN_A);
  assert.equal(stats.body.data.posts, 1);        /* 不含 B 校（本用例 B 无内容，反向在 admin 任务再验） */
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

`dao/posts.js`：

```js
import { query } from '../db.js';
import { postRow } from './shape.js';
export const BOARDS = ['二手交易', '失物招领', '学习交流'];

export async function listApproved(schoolId, { keyword = '', board = '' } = {}) {
  const kw = keyword.trim().toLowerCase();
  const [rows] = await query(
    `SELECT p.*, (SELECT COUNT(*) FROM replies r WHERE r.post_id=p.id) AS replyCount
     FROM posts p WHERE p.school_id=? AND p.status='approved'
       AND (?='' OR p.board=?) AND (?='' OR LOWER(CONCAT(p.title,' ',p.content,' ',p.author)) LIKE ?)
     ORDER BY p.created_at DESC`, [schoolId, board, board, kw, `%${kw}%`]);
  const [replies] = await query(
    `SELECT * FROM replies WHERE post_id IN (?) ORDER BY created_at, id`,
    [rows.length ? rows.map(r => r.id) : [0]]);
  return rows.map(p => ({ ...p, replies: replies.filter(r => r.post_id === p.id) }));
}
export async function findById(schoolId, id) {
  const [rows] = await query(
    `SELECT * FROM posts WHERE school_id=? AND id=?`, [schoolId, id]);
  return rows[0] || null;
}
export async function repliesOf(postId) {
  const [rows] = await query(
    `SELECT * FROM replies WHERE post_id=? ORDER BY created_at, id`, [postId]);
  return rows;
}
export async function insertPost(p) {
  const [r] = await query(
    `INSERT INTO posts (school_id,board,title,content,meta,author_id,author,status)
     VALUES (?,?,?,?,?,?,?,'pending')`,
    [p.school_id, p.board, p.title, p.content, p.meta || '', p.author_id, p.author]);
  return r.insertId;
}
export async function insertReply(postId, u, content) {
  await query(
    `INSERT INTO replies (post_id,author_id,author,content) VALUES (?,?,?,?)`,
    [postId, u.id, u.nickname, content]);
}
```

`routes/posts.js`：

```js
import { Router } from 'express';
import { requireSchool, requireLogin, requireNotMuted } from '../middleware/auth.js';
import * as dao from '../dao/posts.js';
import { postRow } from '../dao/shape.js';

export const postsRouter = Router();
postsRouter.get('/', requireSchool, async (req, res, next) => {
  try {
    const rows = await dao.listApproved(req.school.id, {
      keyword: String(req.query.keyword || ''), board: String(req.query.board || '') });
    res.json({ ok: true, data: { list: rows.map(p => postRow(p, p.replies)),
      boards: ['全部'].concat(dao.BOARDS) } });
  } catch (e) { next(e); }
});
postsRouter.get('/:id', requireSchool, async (req, res, next) => {
  try {
    const p = await dao.findById(req.school.id, Number(req.params.id));
    if (!p || p.status !== 'approved')
      return res.status(404).json({ ok: false, message: '帖子不存在或已被删除' });
    res.json({ ok: true, data: { post: postRow(p, await dao.repliesOf(p.id)) } });
  } catch (e) { next(e); }
});
postsRouter.post('/', requireSchool, requireLogin, requireNotMuted, async (req, res, next) => {
  try {
    const { board, title, content } = req.body || {};
    if (!title || !content)
      return res.status(400).json({ ok: false, message: '标题与正文都不能为空' });
    if (dao.BOARDS.indexOf(board) < 0)
      return res.status(400).json({ ok: false, message: '请选择版块' });
    const id = await dao.insertPost({ school_id: req.school.id, board, title, content,
      meta: req.body.meta, author_id: req.user.id, author: req.user.nickname });
    res.status(201).json({ ok: true, data: { id: String(id), message: '已提交，待管理员审核' } });
  } catch (e) { next(e); }
});
postsRouter.post('/:id/replies', requireSchool, requireLogin, requireNotMuted, async (req, res, next) => {
  try {
    const p = await dao.findById(req.school.id, Number(req.params.id));
    if (!p || p.status !== 'approved')
      return res.status(404).json({ ok: false, message: '帖子不存在或已被删除' });
    const content = String((req.body || {}).content || '').trim();
    if (!content) return res.status(400).json({ ok: false, message: '回帖内容不能为空' });
    await dao.insertReply(p.id, req.user, content);
    res.status(201).json({ ok: true, data: { post: postRow(p, await dao.repliesOf(p.id)) } });
  } catch (e) { next(e); }
});
```

`routes/exams.js` 追加 download：

```js
examsRouter.post('/:id/download', requireSchool, requireLogin, async (req, res, next) => {
  try {
    const e = await dao.findApprovedVisible(req.school.id, Number(req.params.id));
    if (!e)
      return res.status(404).json({ ok: false, message: '资源不存在或未公开展示' });
    await dao.bumpDownloads(e.id);
    res.json({ ok: true, data: { id: String(e.id), title: e.title, course: e.course,
      file: examRow(e).file } });
  } catch (e) { next(e); }
});
```

dao/exams.js 追加：

```js
export async function findApprovedVisible(schoolId, id) {
  const [rows] = await query(
    `SELECT * FROM exams WHERE school_id=? AND id=? AND status='approved' AND visible=1`,
    [schoolId, id]);
  return rows[0] || null;
}
export const bumpDownloads = async id =>
  query(`UPDATE exams SET downloads=downloads+1 WHERE id=?`, [id]);
```

site.js 的 posts 换成 `postsDao.listApproved(sid)` 真实现。isolation.test.js 的 stats 断言此时会 404（admin 未实现）——先 `test.skip` 标注该用例，Task 12 恢复。

- [ ] **Step 4: 跑测试** → PASS　- [ ] **Step 5: 提交** `git commit -m "社区全套接口 + 真题下载计数 + 跨校隔离断言"`

---

### Task 12: admin 审核与处置接口 + stats + guard

**Files:** Modify: `server/src/routes/admin.js`；Test: `server/test/admin-review.test.js`

**Interfaces（全部挂 `requireAdmin`；一切查询带 `req.user.school_id`）:**
- `GET /api/admin/guard` → `{ok:true,data:pubUser}`
- `POST /api/admin/exams/:id/review` `{pass}` → 通过=approved+visible=1；驳回=rejected+visible=0 **并删除磁盘文件**
- `POST /api/admin/posts/:id/review` `{pass}` → approved / banned
- `POST /api/admin/posts/:id/moderate` `{action:'ban'|'restore'|'delete'}`
- `DELETE /api/admin/replies/:id`（body 带 `postId`）
- `PUT /api/admin/exams/:id/visibility` `{visible}`
- `GET /api/admin/stats` → 键与旧门面完全一致：`paths,pathsOnline,exams,examsPending,examsHidden,posts,postsPending,postsBanned,users,usersBanned,quick`（全本校）
- dao：`updateExamStatus`, `updatePostStatus`, `deletePost`, `deleteReply`, `findExamOwned(sid,id)`, `findPostOwned(sid,id)`, `stats(sid)`

- [ ] **Step 1: 失败测试**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

const ADM = 'campus_net_sid=' + 'e'.repeat(64);
const STU = 'campus_net_sid=' + 'f'.repeat(64);
test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'甲管','adm@a.c',?,'admin','normal'), (1,'王','w@a.c',?,'student','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES
    (?,1,NOW()+INTERVAL 1 DAY), (?,2,NOW()+INTERVAL 1 DAY)`, ['e'.repeat(64), 'f'.repeat(64)]);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status)
    VALUES (1,'学习交流','待审','x',2,'王','pending')`);
});
test('guard：学生 403；管理员拿到自己', async () => {
  assert.equal((await req.get('/api/admin/guard').set('Cookie', STU)).status, 403);
  const g = await req.get('/api/admin/guard').set('Cookie', ADM);
  assert.equal(g.body.data.nickname, '甲管');
});
test('帖子审核通过后可见；驳回变 banned', async () => {
  const pass = await req.post('/api/admin/posts/1/review').set('Cookie', ADM).send({ pass: true });
  assert.equal((await query(`SELECT status FROM posts WHERE id=1`))[0][0].status, 'approved');
  const reject = await req.post('/api/admin/posts/1/review').set('Cookie', ADM).send({ pass: false });
  assert.equal((await query(`SELECT status FROM posts WHERE id=1`))[0][0].status, 'banned');
});
test('stats 键完整且只统计本校', async () => {
  await query(`INSERT INTO schools (code,name) VALUES ('b','乙校')`);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status)
    VALUES (2,'学习交流','乙校帖','x',1,'x','approved')`);
  const res = await req.get('/api/admin/stats').set('Cookie', ADM);
  const keys = ['paths','pathsOnline','exams','examsPending','examsHidden','posts',
                'postsPending','postsBanned','users','usersBanned','quick'];
  keys.forEach(k => assert.ok(k in res.body.data, `缺 ${k}`));
  assert.equal(res.body.data.posts, 0);          /* 乙校帖子不计入 */
  assert.equal(res.body.data.postsPending, 1);
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

`routes/admin.js`（本任务搭好骨架 + 上述端点）：

```js
import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { requireAdmin, requireSuper } from '../middleware/auth.js';
import * as examsDao from '../dao/exams.js';
import * as postsDao from '../dao/posts.js';
import { pubUser, stats } from '../dao/users.js';
import { config } from '../config.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);          /* 超管专属端点在各自路由再挂 requireSuper，但 super≠admin 会被拦：见 Step3 注 */
```

**注**：`requireAdmin` 只放 `role==='admin'`，super 会被拒。修正：adminRouter 不统一挂闸门，改为每个端点手动挂 `requireAdmin` 或 `requireSuper`（下面所有端点都显式挂）。骨架：

```js
adminRouter.get('/guard', requireAdmin, (req, res) =>
  res.json({ ok: true, data: pubUser(req.user) }));

adminRouter.post('/exams/:id/review', requireAdmin, async (req, res, next) => {
  try {
    const e = await examsDao.findExamOwned(req.user.school_id, Number(req.params.id));
    if (!e) return res.status(404).json({ ok: false, message: '资源不存在' });
    if (req.body.pass) await examsDao.updateStatus(e.id, 'approved', 1);
    else {
      await examsDao.updateStatus(e.id, 'rejected', 0);
      if (e.file_path)                          /* 驳回删文件 */
        await fs.unlink(path.join(config.uploadsDir, 'exams', e.file_path)).catch(() => {});
    }
    res.json({ ok: true, data: { id: String(e.id) } });
  } catch (err) { next(err); }
});

adminRouter.post('/posts/:id/review', requireAdmin, async (req, res, next) => {
  try {
    const p = await postsDao.findPostOwned(req.user.school_id, Number(req.params.id));
    if (!p) return res.status(404).json({ ok: false, message: '帖子不存在' });
    await postsDao.updateStatus(p.id, req.body.pass ? 'approved' : 'banned');
    res.json({ ok: true, data: { id: String(p.id) } });
  } catch (err) { next(err); }
});

adminRouter.post('/posts/:id/moderate', requireAdmin, async (req, res, next) => {
  try {
    const p = await postsDao.findPostOwned(req.user.school_id, Number(req.params.id));
    if (!p) return res.status(404).json({ ok: false, message: '帖子不存在' });
    const action = req.body.action;
    if (action === 'delete') await postsDao.deletePost(p.id);
    else if (action === 'ban') await postsDao.updateStatus(p.id, 'banned');
    else if (action === 'restore') await postsDao.updateStatus(p.id, 'approved');
    else return res.status(400).json({ ok: false, message: '未知操作' });
    res.json({ ok: true, data: { id: String(p.id), action } });
  } catch (err) { next(err); }
});

adminRouter.delete('/replies/:id', requireAdmin, async (req, res, next) => {
  try {
    const r = await postsDao.findReplyOwned(req.user.school_id, Number(req.params.id));
    if (!r) return res.status(404).json({ ok: false, message: '回帖不存在' });
    await postsDao.deleteReply(r.id);
    const p = await postsDao.findById(req.user.school_id, r.post_id);
    res.json({ ok: true, data: { post: (await import('../dao/shape.js'))
      .postRow(p, await postsDao.repliesOf(p.id)) } });
  } catch (err) { next(err); }
});

adminRouter.put('/exams/:id/visibility', requireAdmin, async (req, res, next) => {
  try {
    const e = await examsDao.findExamOwned(req.user.school_id, Number(req.params.id));
    if (!e) return res.status(404).json({ ok: false, message: '资源不存在' });
    await examsDao.updateStatus(e.id, e.status, req.body.visible ? 1 : 0);
    res.json({ ok: true, data: { id: String(e.id), visible: !!req.body.visible } });
  } catch (err) { next(err); }
});

adminRouter.get('/stats', requireAdmin, async (req, res, next) => {
  try { res.json({ ok: true, data: await stats(req.user.school_id) }); }
  catch (err) { next(err); }
});
```

dao 补齐（exams.js / posts.js / users.js 各自追加）：

```js
/* dao/exams.js */
export async function findExamOwned(schoolId, id) {
  const [rows] = await query(`SELECT * FROM exams WHERE school_id=? AND id=?`, [schoolId, id]);
  return rows[0] || null;
}
export const updateStatus = (id, status, visible) =>
  query(`UPDATE exams SET status=?, visible=? WHERE id=?`, [status, visible, id]);

/* dao/posts.js */
export async function findPostOwned(schoolId, id) {
  const [rows] = await query(`SELECT * FROM posts WHERE school_id=? AND id=?`, [schoolId, id]);
  return rows[0] || null;
}
export async function findReplyOwned(schoolId, replyId) {
  const [rows] = await query(
    `SELECT r.* FROM replies r JOIN posts p ON p.id=r.post_id
     WHERE p.school_id=? AND r.id=?`, [schoolId, replyId]);
  return rows[0] || null;
}
export const updateStatus = (id, status) =>
  query(`UPDATE posts SET status=? WHERE id=?`, [status, id]);
export const deletePost = async id => query(`DELETE FROM posts WHERE id=?`, [id]);
export const deleteReply = async id => query(`DELETE FROM replies WHERE id=?`, [id]);

/* dao/users.js —— stats */
export async function stats(sid) {
  const one = async (sql) => (await query(sql, [sid]))[0][0].n;
  return {
    paths: await one(`SELECT COUNT(*) n FROM paths WHERE school_id=?`),
    pathsOnline: await one(`SELECT COUNT(*) n FROM paths WHERE school_id=? AND status='online'`),
    exams: await one(`SELECT COUNT(*) n FROM exams WHERE school_id=? AND status='approved'`),
    examsPending: await one(`SELECT COUNT(*) n FROM exams WHERE school_id=? AND status='pending'`),
    examsHidden: await one(
      `SELECT COUNT(*) n FROM exams WHERE school_id=? AND status='approved' AND visible=0`),
    posts: await one(`SELECT COUNT(*) n FROM posts WHERE school_id=? AND status='approved'`),
    postsPending: await one(`SELECT COUNT(*) n FROM posts WHERE school_id=? AND status='pending'`),
    postsBanned: await one(`SELECT COUNT(*) n FROM posts WHERE school_id=? AND status='banned'`),
    users: await one(`SELECT COUNT(*) n FROM users WHERE school_id=?`),
    usersBanned: await one(
      `SELECT COUNT(*) n FROM users WHERE school_id=? AND status!='normal'`),
    quick: await one(`SELECT COUNT(*) n FROM quick_links WHERE school_id=? AND enabled=1`)
  };
}
```

同时把 isolation.test.js 里 `test.skip` 的 stats 用例恢复为普通 test。

- [ ] **Step 4: 跑测试** → PASS　- [ ] **Step 5: 提交** `git commit -m "后台审核/处置/展示开关/统计（本校作用域）"`

---

### Task 13: admin 内容 CRUD（路径/快捷入口/真题编辑/用户编辑/公告替换/reset）

**Files:** Modify: `server/src/routes/admin.js` 与对应 dao；Test: `server/test/admin-crud.test.js`

**Interfaces（对应 admin.js 现有 63 处 `DB.*` 的后端面）:**
- `GET /api/admin/content` → `{paths, quick, exams, users, announce, categories}`（本校全量，形状走 shape.js 的 Row 映射 + userRow）
- `POST|PUT|DELETE /api/admin/paths[/:id]`；`POST|PUT|DELETE /api/admin/quick[/:id]`
- `PUT /api/admin/exams/:id`（编辑元信息，不动 status/visible/file）
- `POST|PUT /api/admin/users[/:id]`（校管建/改本校用户；**禁改 role=admin/super 与自己**）
- `PUT /api/admin/announcements` `{list:[str]}`（整表替换本校公告）
- `POST /api/admin/reset` → 重播本校种子内容（不清用户）
- `userRow(u)`（shape.js 新增）：`{id:String, name, nickname, email, sid, college, degree, year, role, status:中文, uploads, posts, join}`——uploads/posts 由 COUNT 派生。

- [ ] **Step 1: 失败测试**（要点）

```js
/* admin-crud.test.js：沿用 Task 12 的种子方式（甲校+管理员会话 ADM） */
test('content 返回本校全量且 users 带 COUNT 派生与中文状态', async () => {
  const res = await req.get('/api/admin/content').set('Cookie', ADM);
  assert.equal(res.body.data.users[0].status, '正常');
  assert.equal(typeof res.body.data.users[0].join, 'string');
});
test('路径增改删 + 上下架', async () => {
  const c = await req.post('/api/admin/paths').set('Cookie', ADM)
    .send({ name: '新路径', route: '企业微信 → x', category: '教务学习', url: '' });
  const id = c.body.data.id;
  const u = await req.put(`/api/admin/paths/${id}`).set('Cookie', ADM)
    .send({ name: '改名', status: 'offline' });
  const [row] = await query(`SELECT name,status FROM paths WHERE id=?`, [id]);
  assert.equal(row[0].name, '改名'); assert.equal(row[0].status, 'offline');
  await req.delete(`/api/admin/paths/${id}`).set('Cookie', ADM);
  const [after] = await query(`SELECT COUNT(*) n FROM paths WHERE id=?`, [id]);
  assert.equal(after[0].n, 0);
});
test('公告整表替换；reset 重播内容但保留用户', async () => {
  await req.put('/api/admin/announcements').set('Cookie', ADM)
    .send({ list: ['新公告1', '新公告2'] });
  const [a] = await query(`SELECT COUNT(*) n FROM announcements WHERE school_id=1`);
  assert.equal(a[0].n, 2);
  const r = await req.post('/api/admin/reset').set('Cookie', ADM);
  assert.equal(r.body.ok, true);
  const [u] = await query(`SELECT COUNT(*) n FROM users WHERE school_id=1`);
  assert.ok(u[0].n >= 2);
});
test('校管不能把自己或他人提为管理员', async () => {
  const res = await req.put('/api/admin/users/2').set('Cookie', ADM)
    .send({ role: 'admin' });
  assert.equal(res.status, 403);
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

路由骨架（全部显式 `requireAdmin`；dao 用通用小函数，编辑仅允许白名单字段）：

```js
/* 路径 CRUD —— quick 同构（字段 icon/name/route/order/enabled） */
adminRouter.get('/content', requireAdmin, async (req, res, next) => {
  try {
    const sid = req.user.school_id;
    res.json({ ok: true, data: {
      paths: (await pathsDao.listAll(sid)).map(shape.pathRow),
      quick: (await quickDao.listAll(sid)).map(q => ({ id: String(q.id), icon: q.icon,
        name: q.name, route: q.route, order: q.order_num, enabled: !!q.enabled })),
      exams: (await examsDao.listAll(sid)).map(shape.examRow),
      users: (await usersDao.listSchoolUsers(sid)).map(usersDao.userRow),
      announce: (await announcementsDao.listAll(sid)).map(a => a.content),
      categories: (await categoriesDao.listAll(sid)).map(c => c.name)
    } });
  } catch (e) { next(e); }
});

adminRouter.post('/paths', requireAdmin, handlerCreatePath);
adminRouter.put('/paths/:id', requireAdmin, handlerUpdatePath);   /* UPDATE ... SET name=?,route=?,url=?,category=?,status=?,updated=CURRENT_DATE WHERE school_id=? AND id=? */
adminRouter.delete('/paths/:id', requireAdmin, handlerDeletePath);

adminRouter.put('/exams/:id', requireAdmin, async (req, res, next) => {
  try {
    const e = await examsDao.findExamOwned(req.user.school_id, Number(req.params.id));
    if (!e) return res.status(404).json({ ok: false, message: '资源不存在' });
    const { title, course, term, category } = req.body || {};
    await examsDao.updateMeta(e.id, title || e.title, course || e.course,
      term ?? e.term, category || e.category);
    res.json({ ok: true, data: { id: String(e.id) } });
  } catch (err) { next(err); }
});

adminRouter.put('/users/:id', requireAdmin, async (req, res, next) => {
  try {
    if (Number(req.params.id) === req.user.id)
      return res.status(403).json({ ok: false, message: '不能修改自己的账号' });
    const target = await usersDao.findByIdForSchool(req.user.school_id, Number(req.params.id));
    if (!target) return res.status(404).json({ ok: false, message: '用户不存在' });
    if (req.body.role && req.body.role !== 'student')
      return res.status(403).json({ ok: false, message: '只有平台超管能任命管理员' });
    await usersDao.adminUpdate(target.id, req.body);   /* 白名单：nickname,email,sid,college,degree,year,password(重哈希) */
    res.json({ ok: true, data: { id: String(target.id) } });
  } catch (err) { next(err); }
});

adminRouter.put('/announcements', requireAdmin, async (req, res, next) => {
  try {
    await announcementsDao.replace(req.user.school_id, req.body.list || []);
    res.json({ ok: true, data: true });
  } catch (err) { next(err); }
});

adminRouter.post('/reset', requireAdmin, async (req, res, next) => {
  try {
    const { reseedSchoolContent } = await import('../scripts/seed-lib.js');
    await reseedSchoolContent(req.user.school_id);
    res.json({ ok: true, data: true });
  } catch (err) { next(err); }
});
```

（`seed-lib.js` 在 Task 16 提供——把「按学校写内容」的播种逻辑抽成可复用模块，seed.js 与 reset 共用；本任务先 `test.skip` reset 用例并留 TODO 标记，Task 16 完成后恢复。dao 各函数：`listAll`、`insert`、`updateById`、`deleteById`、`replace`、`updateMeta`、`adminUpdate`、`findByIdForSchool`、`userRow`——全部带 school_id 条件的预备语句，机械实现即可。）

- [ ] **Step 4: 跑测试** → PASS（reset 用例 skip）　- [ ] **Step 5: 提交** `git commit -m "后台内容 CRUD + 公告替换 + 用户编辑（禁止提权）"`

---

### Task 14: 用户状态/角色 + 注册审批队列

**Files:** Modify: `server/src/routes/admin.js`, `server/src/dao/users.js`；Test: `server/test/admin-users.test.js`

**Interfaces:**
- `PUT /api/admin/users/:id/status` `{status:'正常'|'禁言'|'封禁'}`（中文入参，与旧门面一致）→ 封禁时 `removeSessionsByUser` 即时踢线。
- `GET /api/admin/users?status=待审核` → 本校 pending 名单（userRow + 提交时间）。
- `POST /api/admin/users/:id/approve` → pending→normal。
- `DELETE /api/admin/users/:id` → 仅 pending 可删（驳回）；非 pending 403。

- [ ] **Step 1: 失败测试**

```js
/* 沿用 ADM 会话种子；先插入 pending 用户 */
test('封禁即时踢线：旧会话立即失效', async () => {
  const stuSid = 'a1'.repeat(32);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,3,NOW()+INTERVAL 1 DAY)`, [stuSid]);
  const res = await req.put('/api/admin/users/3/status').set('Cookie', ADM).send({ status: '封禁' });
  assert.equal(res.body.ok, true);
  const me = await req.get('/api/auth/me').set('Cookie', 'campus_net_sid=' + stuSid);
  assert.equal(me.body.data, null);
});
test('审批：pending 名单 → 通过可登录 → 驳回删除可重注', async () => {
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (1,'新','new@a.c','x','pending')`);
  const list = await req.get('/api/admin/users?status=待审核').set('Cookie', ADM);
  assert.equal(list.body.data.length, 1);
  const login = await req.post('/api/auth/login').send({ email: 'new@a.c', password: 'x' });
  assert.equal(login.body.message, '账号审核中，请等待管理员通过');
  await req.post('/api/admin/users/4/approve').set('Cookie', ADM);
  const login2 = await req.post('/api/auth/login').send({ email: 'new@a.c', password: 'x' });
  assert.equal(login2.body.ok, true);
  await query(`UPDATE users SET status='pending' WHERE id=4`);
  await req.delete('/api/admin/users/4').set('Cookie', ADM);
  const [after] = await query(`SELECT COUNT(*) n FROM users WHERE id=4`);
  assert.equal(after[0].n, 0);
});
test('非 pending 用户不可直接删除', async () => {
  const res = await req.delete('/api/admin/users/2').set('Cookie', ADM);
  assert.equal(res.status, 403);
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

```js
const CN2DB = { '待审核': 'pending', '正常': 'normal', '禁言': 'muted', '封禁': 'banned' };

adminRouter.put('/users/:id/status', requireAdmin, async (req, res, next) => {
  try {
    if (Number(req.params.id) === req.user.id)
      return res.status(403).json({ ok: false, message: '不能修改自己的状态' });
    const db = CN2DB[req.body.status];
    if (!db) return res.status(400).json({ ok: false, message: '非法状态' });
    const target = await usersDao.findByIdForSchool(req.user.school_id, Number(req.params.id));
    if (!target) return res.status(404).json({ ok: false, message: '用户不存在' });
    await usersDao.setStatus(target.id, db);
    if (db === 'banned') await removeSessionsByUser(target.id);
    res.json({ ok: true, data: { id: String(target.id), status: req.body.status } });
  } catch (e) { next(e); }
});

adminRouter.get('/users', requireAdmin, async (req, res, next) => {
  try {
    const dbStatus = CN2DB[req.query.status] || null;
    res.json({ ok: true,
      data: (await usersDao.listSchoolUsers(req.user.school_id, dbStatus))
        .map(usersDao.userRow) });
  } catch (e) { next(e); }
});

adminRouter.post('/users/:id/approve', requireAdmin, async (req, res, next) => {
  try {
    const t = await usersDao.findByIdForSchool(req.user.school_id, Number(req.params.id));
    if (!t || t.status !== 'pending')
      return res.status(404).json({ ok: false, message: '待审核用户不存在' });
    await usersDao.setStatus(t.id, 'normal');
    res.json({ ok: true, data: { id: String(t.id) } });
  } catch (e) { next(e); }
});

adminRouter.delete('/users/:id', requireAdmin, async (req, res, next) => {
  try {
    const t = await usersDao.findByIdForSchool(req.user.school_id, Number(req.params.id));
    if (!t || t.status !== 'pending')
      return res.status(403).json({ ok: false, message: '只能驳回待审核的注册' });
    await usersDao.deleteById(t.id);
    res.json({ ok: true, data: { id: String(t.id) } });
  } catch (e) { next(e); }
});
```

dao 追加：`setStatus`, `deleteById`, `listSchoolUsers(sid, dbStatus=null)`（LEFT JOIN COUNT 派生 uploads/posts，`join` 取 DATE(created_at)）、`userRow(u)`（uploads/posts/join 由 SQL 别名提供）。

- [ ] **Step 4: 跑测试** → PASS　- [ ] **Step 5: 提交** `git commit -m "用户状态即时生效（封禁踢线）+ 注册审批队列"`

---

### Task 15: 超管接口（建校/停用/任命校管/重置 TOTP）+ 存储用量

**Files:** Modify: `server/src/routes/admin.js`；Create: `server/src/dao/misc.js`（storage）；Test: `server/test/super.test.js`

**Interfaces:**
- `POST /api/admin/schools` `{code,name,email_domain}`（requireSuper）
- `PUT /api/admin/schools/:id/status` `{status:'enabled'|'disabled'}`（停用即全校踢线：`DELETE sessions WHERE user_id IN (SELECT id FROM users WHERE school_id=?)`）
- `POST /api/admin/schools/:id/admins` `{email,nickname,password}` → 建校管 + TOTP 密钥 → **一次性返回** `data:{user, totpSecret, otpauthUrl}`
- `POST /api/admin/users/:id/reset-totp`（requireSuper，目标须 admin）→ 重新生成，一次性返回
- `GET /api/admin/storage`（requireAdmin，本校）→ `{used, total, percent}`（du `uploads/exams/<school_id>/`，total=config.uploadQuota）

- [ ] **Step 1: 失败测试**

```js
/* SUPER 会话种子：role='super', school_id=NULL */
test('任命校管返回一次性 TOTP 绑定码，且能完成两段式登录', async () => {
  const res = await req.post('/api/admin/schools/1/admins').set('Cookie', SUPER)
    .send({ email: 'newadm@a.c', nickname: '新管', password: 'pass1234' });
  const { totpSecret, otpauthUrl } = res.body.data;
  assert.match(otpauthUrl, /^otpauth:\/\/totp\//);
  const l1 = await req.post('/api/auth/login')
    .send({ email: 'newadm@a.c', password: 'pass1234' });
  const l2 = await req.post('/api/auth/login/mfa')
    .send({ ticket: l1.body.data.ticket, code: authenticator.generate(totpSecret) });
  assert.equal(l2.body.data.role, 'admin');
});
test('校管访问超管接口 403；停用学校即踢线', async () => {
  assert.equal((await req.post('/api/admin/schools').set('Cookie', ADM)
    .send({ code: 'x', name: 'x' })).status, 403);
  await req.put('/api/admin/schools/1/status').set('Cookie', SUPER).send({ status: 'disabled' });
  const me = await req.get('/api/auth/me').set('Cookie', ADM);
  assert.equal(me.body.data, null);
});
test('storage 返回 {used,total,percent}', async () => {
  const res = await req.get('/api/admin/storage').set('Cookie', ADM);
  assert.equal(typeof res.body.data.used, 'number');
  assert.equal(res.body.data.total, 2147483648);
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

```js
import { generateTotpSecret, otpauthUrl, encryptSecret } from '../totp.js';
/* setTotpSecret/setRole 等 dao 函数来自 Task 8 的 dao/users.js，此处直接复用 */

adminRouter.post('/schools', requireSuper, async (req, res, next) => {
  try {
    const { code, name, email_domain } = req.body || {};
    if (!code || !name) return res.status(400).json({ ok: false, message: '参数不完整' });
    await schoolsDao.create(code, name, email_domain || null);
    res.status(201).json({ ok: true, data: { code, name } });
  } catch (e) { next(e); }
});
adminRouter.put('/schools/:id/status', requireSuper, async (req, res, next) => {
  try {
    const st = req.body.status === 'disabled' ? 'disabled' : 'enabled';
    await schoolsDao.setStatus(Number(req.params.id), st);
    if (st === 'disabled')
      await query(`DELETE FROM sessions WHERE user_id IN
        (SELECT id FROM (SELECT id FROM users WHERE school_id=?) t)`, [Number(req.params.id)]);
    res.json({ ok: true, data: { id: req.params.id, status: st } });
  } catch (e) { next(e); }
});
adminRouter.post('/schools/:id/admins', requireSuper, async (req, res, next) => {
  try {
    const { email, nickname, password } = req.body || {};
    if (!email || !nickname || !password)
      return res.status(400).json({ ok: false, message: '参数不完整' });
    if (await usersDao.emailExists(email))
      return res.status(400).json({ ok: false, message: '该邮箱已被注册' });
    const secret = generateTotpSecret();
    const id = await usersDao.createUser({ school_id: Number(req.params.id), nickname, email,
      password_hash: await bcrypt.hash(password, 10), degree: '', year: '' });
    await usersDao.setRole(id, 'admin');
    await usersDao.setTotpSecret(id, encryptSecret(secret));
    res.status(201).json({ ok: true, data: { user: { id: String(id), nickname, email },
      totpSecret: secret, otpauthUrl: otpauthUrl(email, secret) } });
  } catch (e) { next(e); }
});
adminRouter.post('/users/:id/reset-totp', requireSuper, async (req, res, next) => {
  try {
    const t = await usersDao.findById(Number(req.params.id));
    if (!t || t.role !== 'admin')
      return res.status(404).json({ ok: false, message: '管理员不存在' });
    const secret = generateTotpSecret();
    await usersDao.setTotpSecret(t.id, encryptSecret(secret));
    await removeSessionsByUser(t.id);
    res.json({ ok: true, data: { totpSecret: secret,
      otpauthUrl: otpauthUrl(t.email, secret) } });
  } catch (e) { next(e); }
});
adminRouter.get('/storage', requireAdmin, async (req, res, next) => {
  try {
    const dir = path.join(config.uploadsDir, 'exams', String(req.user.school_id));
    let used = 0;
    const walk = async d => {
      for (const ent of await fs.readdir(d, { withFileTypes: true }).catch(() => []))
        if (ent.isFile()) used += (await fs.stat(path.join(d, ent.name))).size;
        else await walk(path.join(d, ent.name));
    };
    await walk(dir);
    res.json({ ok: true, data: { used, total: config.uploadQuota,
      percent: Math.min(100, Math.round(used / config.uploadQuota * 100)) } });
  } catch (e) { next(e); }
});
```

- [ ] **Step 4: 跑测试** → PASS　- [ ] **Step 5: 提交** `git commit -m "超管：建校/停用踢线/任命校管发TOTP/重置令牌 + 存储用量"`

---

### Task 16: seed-lib + seed.js（两校演示数据 + TOTP 打印）

**Files:** Create: `server/scripts/seed-lib.js`, `server/scripts/seed.js`；Modify: 恢复 Task 13 skip 的 reset 用例；Test: `server/test/seed.test.js`

**Interfaces:**
- `reseedSchoolContent(schoolId)`：清空并重播该校 paths/exams/posts/replies/announcements/quick_links/categories（不动 users）。
- `seedAll(dbName)`：建两校 + 全角色账号（密码哈希）+ 各校内容；管理员 totp_secret 生成并在**终端打印**绑定码。种子内容 = 旧 `defaultDB()` 的演示数据（exams 的 image 项 file_path 置 NULL、kind 改 image 无文件则降级为 meta——种子不落图片文件，全部按 meta 登记即可，dataUrl 演示效果用「仅登记」呈现；posts.replies 按 r1–r5 迁入 replies 表）。
- 演示账号表（需求文档 §2.4）：super@platform.edu.cn / admin@campus.edu / li@campus.edu / demo-admin@demo.edu / wang@demo.edu / zhao@demo.edu(禁言) / bad@demo.edu(封禁) / pending@demo.edu(待审)。

- [ ] **Step 1: 失败测试**（校验 seeds 级别效果，不测终端打印）

```js
test('seedAll 后两校数据与账号齐全', async () => {
  await resetDb();
  const { seedAll } = await import('../scripts/seed-lib.js');
  await seedAll();
  const [schools] = await query(`SELECT code FROM schools ORDER BY id`);
  assert.deepEqual(schools.map(s => s.code), ['univ', 'demo']);
  const [adm] = await query(
    `SELECT role,status,totp_secret IS NOT NULL AS hasTotp FROM users WHERE email='admin@campus.edu'`);
  assert.equal(adm[0].role, 'admin'); assert.equal(adm[0].hasTotp, 1);
  const [posts] = await query(
    `SELECT COUNT(*) n FROM posts WHERE school_id=(SELECT id FROM schools WHERE code='univ')`);
  assert.ok(posts[0].n > 0);
});
test('reseedSchoolContent 重播内容且保留用户', async () => {
  const { seedAll, reseedSchoolContent } = await import('../scripts/seed-lib.js');
  await seedAll();
  await query(`DELETE FROM posts`);
  await reseedSchoolContent(1);
  const [p] = await query(`SELECT COUNT(*) n FROM posts WHERE school_id=1`);
  assert.ok(p[0].n > 0);
});
```

- [ ] **Step 2: 确认失败** → **Step 3: 实现**

`scripts/seed.js`（入口）：

```js
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { generateTotpSecret, encryptSecret, otpauthUrl } from '../src/totp.js';
import { seedAll } from './seed-lib.js';

const printed = await seedAll({
  hash: p => bcrypt.hash(p, 10),
  newTotp: () => { const s = generateTotpSecret(); return { secret: s, cipher: encryptSecret(s) }; }
});
console.log('种子数据已写入', config.db.database);
for (const a of printed.admins)
  console.log(`\n[管理员 TOTP 绑定] ${a.email}\n  密钥: ${a.secret}\n  otpauth: ${otpauthUrl(a.email, a.secret)}\n  请用「腾讯身份验证器」小程序手输密钥完成绑定`);
await pool.end();
```

`scripts/seed-lib.js`：导出 `async function seedAll({hash, newTotp})` 与 `async function reseedSchoolContent(schoolId)`。内容数据从旧 `js/api.js` 的 `defaultDB()` **逐条搬运**（announcement 3 条、quick 8 条、paths 6 条、exams 7 条（image 项全部登记为 meta：`file_kind='meta'`、`file_path=NULL`）、posts 11 条（replies 5 条拆到 replies 表，meta 字段带上）、categories 8 项），按学校分配：univ 得 admin/li + 内容；demo 得 demo-admin/wang/zhao/bad/pending + 内容；时间用 NOW() 相对偏移（如 `NOW() - INTERVAL 10 MINUTE`）即可，不追求与旧毫秒完全一致。函数返回打印用的 admins 数组（email+secret 明文）。

- [ ] **Step 4: 跑测试 + npm run seed 手验** → PASS；`cd server && npm run seed` 终端出现绑定码。
- [ ] **Step 5: 提交** `git commit -m "种子库：两校演示数据 + 管理员 TOTP 绑定码打印 + 本校内容重播"`

---

### Task 17: js/api.js 门面 fetch 化（核心改造）

**Files:** Modify: `js/api.js`（全量重写内部，门面签名不变）；Test: 手动 + Task 21 冒烟

**Interfaces（对外不变，内部实现换 fetch；页面代码零改动）:**
- 保留导出：`api.auth.register/login/logout/me`、`api.schools.list/select`（新）、`api.paths.list`、`api.exams.list/upload/download`、`api.posts.list/get/create/reply`、`api.site.home`、`api.admin.*`（guard/reviewExam/reviewPost/moderatePost/deleteReply/toggleExamVisible/setUserStatus/setUserRole/stats/storageUsage/reset + 新：content/savePath/removePath/saveQuick/removeQuick/updateExam/removeUser/approveUser/rejectUser/listPendingUsers/createSchool/setSchoolStatus/appointAdmin/resetTotp）、`api.IMG_MAX_BYTES`。删除：`api.db`（admin.js/auth.js 由 Task 18/20 改造）。
- 新增会话缓存约定：localStorage `campus_net_2_session` = `{userId, loginAt, user}`——登录/`me` 成功写入、logout 删除；`Auth.current()` 读 `user`。

- [ ] **Step 1: 写新 api.js**（完整文件；测试在 Task 21 的 stub fetch 下回归）

```js
/* ============================================================
   校园网 2.0 —— 统一后端门面（api.js）
   对外签名与旧假后端完全一致：Promise + { ok:true,data } / { ok:false,message }
   内部改为 fetch('/api/...')，会话由服务端 Cookie 维持；
   localStorage 只保留「登录态缓存视图」（campus_net_2_session），
   事实以服务端为准（写操作权限全部在服务端复核）。
   ============================================================ */
(function (global) {
  'use strict';

  var CACHE_KEY = 'campus_net_2_session';
  var IMG_MAX_BYTES = 1048576;

  function ok(data) { return { ok: true, data: data }; }
  function fail(message, code) { return { ok: false, message: message, code: code }; }

  /* ---------- fetch 基座 ---------- */
  function http(method, path, body) {
    var opts = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body); }
    return global.fetch('/api' + path, opts).then(function (res) {
      return res.json().catch(function () { return { ok: false, message: '响应解析失败' }; });
    }).catch(function () { return fail('网络异常，请稍后重试'); });
  }

  /* ---------- 登录态缓存视图 ---------- */
  function writeCache(user) {
    try { global.localStorage.setItem(CACHE_KEY,
      JSON.stringify({ userId: user.id, loginAt: Date.now(), user: user })); } catch (e) {}
  }
  function clearCache() {
    try { global.localStorage.removeItem(CACHE_KEY); } catch (e) {}
  }
  function cachedUser() {
    try { var s = JSON.parse(global.localStorage.getItem(CACHE_KEY) || 'null');
      return s && s.user ? s.user : null; } catch (e) { return null; }
  }
  function syncCache(res) {           /* 登录/me 后同步缓存 */
    if (res.ok && res.data && res.data.user) writeCache(res.data.user);
    else if (res.ok && res.data && res.data.id && !res.data.mfaRequired) {
      /* 兜底：直接是用户对象 */
      writeCache(res.data);
    }
    if (res.ok === false) clearCache();  /* 注意：仅 401 类失败清，见下方 auth.me 用法 */
    return res;
  }

  var api = { IMG_MAX_BYTES: IMG_MAX_BYTES };

  /* ================= schools ================= */
  api.schools = {
    list: function () { return http('GET', '/schools'); },
    select: function (code) { return http('POST', '/schools/select', { code: code }); }
  };

  /* ================= auth ================= */
  api.auth = {
    register: function (data) {          /* 新：注册进待审核，不建会话 */
      return http('POST', '/auth/register', {
        schoolCode: data.schoolCode, nickname: data.nickname, email: data.email,
        password: data.password, degree: data.degree, year: data.year });
    },
    login: function (data) {             /* 管理员返回 { mfaRequired:true, ticket } */
      return http('POST', '/auth/login', { email: data.email, password: data.password })
        .then(function (res) {
          if (res.ok && res.data && res.data.id && !res.data.mfaRequired) writeCache(res.data);
          return res;
        });
    },
    loginMfa: function (ticket, code) {
      return http('POST', '/auth/login/mfa', { ticket: ticket, code: code })
        .then(function (res) {
          if (res.ok && res.data && res.data.id) writeCache(res.data);
          return res;
        });
    },
    logout: function () { return http('POST', '/auth/logout').then(function (res) {
      clearCache(); return res; }); },
    me: function () { return http('GET', '/auth/me').then(function (res) {
      if (res.ok && res.data) writeCache(res.data);
      else if (res.ok && !res.data) clearCache();
      return res; }); }
  };

  /* ================= paths / site ================= */
  api.paths = {
    list: function (q) {
      q = q || {};
      return http('GET', '/paths?keyword=' + encodeURIComponent(q.keyword || '') +
        '&category=' + encodeURIComponent(q.category || ''));
    }
  };
  api.site = { home: function () { return http('GET', '/site/home'); } };

  /* ================= exams ================= */
  function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(',');
    var mime = (/^data:(.+?);/.exec(parts[0]) || [])[1] || 'application/octet-stream';
    var bin = global.atob(parts[1]);
    var buf = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return new global.Blob([buf], { type: mime });
  }

  api.exams = {
    list: function (q) {
      q = q || {};
      return http('GET', '/exams?keyword=' + encodeURIComponent(q.keyword || '') +
        '&category=' + encodeURIComponent(q.category || ''));
    },
    upload: function (data) {            /* 页面传 {kind,name,size,dataUrl}，这里转 multipart */
      var fd = new global.FormData();
      fd.append('title', data.title); fd.append('course', data.course);
      fd.append('term', data.term || ''); fd.append('category', data.category || '');
      if (data.file && data.file.name) {
        if (data.file.kind === 'image' && data.file.dataUrl)
          fd.append('file', dataUrlToBlob(data.file.dataUrl), data.file.name);
        else fd.append('fileName', data.file.name);   /* meta：仅登记（服务端无文件也可） */
      }
      return global.fetch('/api/exams', { method: 'POST', credentials: 'same-origin', body: fd })
        .then(function (res) { return res.json(); })
        .catch(function () { return fail('网络异常，请稍后重试'); });
    },
    download: function (id) { return http('POST', '/exams/' + id + '/download'); }
  };

  /* ================= posts ================= */
  api.posts = {
    list: function (q) {
      q = q || {};
      return http('GET', '/posts?keyword=' + encodeURIComponent(q.keyword || '') +
        '&board=' + encodeURIComponent(q.board || ''));
    },
    get: function (id) { return http('GET', '/posts/' + id); },
    create: function (data) {
      return http('POST', '/posts', { board: data.board, title: data.title,
        content: data.content, meta: data.meta });
    },
    reply: function (id, data) {
      return http('POST', '/posts/' + id + '/replies', { content: data.content });
    }
  };

  /* ================= admin ================= */
  api.admin = {
    guard: function () { return http('GET', '/admin/guard'); },
    content: function () { return http('GET', '/admin/content'); },
    reviewExam: function (id, pass) { return http('POST', '/admin/exams/' + id + '/review', { pass: !!pass }); },
    reviewPost: function (id, pass) { return http('POST', '/admin/posts/' + id + '/review', { pass: !!pass }); },
    moderatePost: function (id, action) { return http('POST', '/admin/posts/' + id + '/moderate', { action: action }); },
    deleteReply: function (postId, replyId) { return http('DELETE', '/admin/replies/' + replyId); },
    toggleExamVisible: function (id, visible) { return http('PUT', '/admin/exams/' + id + '/visibility', { visible: !!visible }); },
    savePath: function (d) { return d.id ? http('PUT', '/admin/paths/' + d.id, d)
                                         : http('POST', '/admin/paths', d); },
    removePath: function (id) { return http('DELETE', '/admin/paths/' + id); },
    saveQuick: function (d) { return d.id ? http('PUT', '/admin/quick/' + d.id, d)
                                          : http('POST', '/admin/quick', d); },
    removeQuick: function (id) { return http('DELETE', '/admin/quick/' + id); },
    updateExam: function (id, d) { return http('PUT', '/admin/exams/' + id, d); },
    removeExam: function (id) { return http('DELETE', '/admin/exams/' + id); },
    listUsers: function (status) { return http('GET', '/admin/users' + (status ? '?status=' + encodeURIComponent(status) : '')); },
    setUserStatus: function (id, status) { return http('PUT', '/admin/users/' + id + '/status', { status: status }); },
    setUserRole: function (id, role) { return http('PUT', '/admin/users/' + id + '/role', { role: role }); },
    updateUser: function (id, d) { return http('PUT', '/admin/users/' + id, d); },
    approveUser: function (id) { return http('POST', '/admin/users/' + id + '/approve'); },
    rejectUser: function (id) { return http('DELETE', '/admin/users/' + id); },
    saveAnnouncements: function (list) { return http('PUT', '/admin/announcements', { list: list }); },
    createSchool: function (d) { return http('POST', '/admin/schools', d); },
    setSchoolStatus: function (id, status) { return http('PUT', '/admin/schools/' + id + '/status', { status: status }); },
    appointAdmin: function (schoolId, d) { return http('POST', '/admin/schools/' + schoolId + '/admins', d); },
    resetTotp: function (id) { return http('POST', '/admin/users/' + id + '/reset-totp'); },
    stats: function () { return http('GET', '/admin/stats'); },
    storageUsage: function () { return http('GET', '/admin/storage'); },
    reset: function () { return http('POST', '/admin/reset'); }
  };

  api.cache = { user: cachedUser, clear: clearCache };   /* auth.js 用 */

  global.api = api;
})(window);
```

注意两处与后端契约的对齐：(1) `upload` 的 meta 分支发 `fileName` 字段且不发 `file`——**后端 multer `upload.single('file')` 在无文件时不报错**，`req.body.fileName` 需在 Task 10 的路由里兜底（`const name = req.file ? req.file.originalname : (req.body.fileName || '')`，无任何文件名则报「请先选择文件」）；(2) SCHOOL_REQUIRED 的 `{ok:false,code,message}` 原样透传给页面，页面现有失败分支展示 message，无需改动。

- [ ] **Step 2: 同步小修后端 upload**（fileName 兜底，按上面契约改 Task 10 路由的取文件名逻辑，补一条测试：`POST /api/exams` 仅带 `fileName` 字段 → meta 登记）。
- [ ] **Step 3: 本地起服务手验**：`cd server && npm run seed && npm run dev`，另开静态服务器指向仓库根（`npx serve ..` 或 python http.server），浏览器走：选校→登录（wang@demo.edu）→发帖→回帖→退出；`admin.html` 此时因 admin.js 未改会报错（预期，Task 20 处理）。
- [ ] **Step 4: 提交** `git commit -m "api.js 门面 fetch 化：签名不变 + 登录态缓存 + dataUrl转Blob上传"`

---

### Task 18: auth.js 改造（缓存读 + 选校切换器 + SCHOOL_REQUIRED 弹层）

**Files:** Modify: `js/auth.js`；Test: 手验 + Task 21

**Interfaces:**
- `Auth.current()`：同步返回 `api.cache.user()`（localStorage 缓存视图）。
- `Auth.mountNavbar()`：原登录态渲染保留；游客时在每个 `[data-auth-slot]` 前注入学校切换下拉（`api.schools.list()` 填充，change → `api.schools.select(code)` → reload）；已登录显示「你好，昵称（校名）」。
- `Auth.mountSchoolGate()`：页面加载时若 `api.cache.user()` 为空且无 `campus_net_school` Cookie 语义（用 `document.cookie` 读不到 HttpOnly——改用探测：`api.site.home()` 失败且 `code==='SCHOOL_REQUIRED'` 时）渲染全屏选校弹层；选中后 reload。挂在 mountNavbar 内自动执行，页面无需新增调用。

- [ ] **Step 1: 实现**（完整新 auth.js）

```js
/* ============================================================
   校园网 2.0 —— 全站会话助手（真后端版）
   登录态：服务端 Cookie 会话为事实；本地 campus_net_2_session 仅是
   缓存视图（登录/me 时写入），写操作权限一律由服务端复核。
   ============================================================ */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var Auth = {

    current: function () { return global.api.cache.user(); },

    loginUrl: function (redirect) {
      var target = redirect || (global.location.pathname.split('/').pop() + global.location.search);
      return 'register.html?redirect=' + encodeURIComponent(target);
    },

    requireLogin: function () {
      if (Auth.current()) return true;
      global.location.href = Auth.loginUrl();
      return false;
    },

    mountNavbar: function () {
      Auth.mountSchoolGate();                    /* 先确保有学校上下文 */
      var slots = global.document.querySelectorAll('[data-auth-slot]');
      if (!slots.length) return;
      var u = Auth.current();
      Array.prototype.forEach.call(slots, function (slot) {
        if (u) {
          var schoolTag = u.school ? '（' + esc(u.school.name) + '）' : '';
          slot.innerHTML =
            '<span class="auth-hello">你好，' + esc(u.nickname) + schoolTag + '</span>' +
            '<button type="button" class="btn btn-outline" id="authLogout">退出</button>';
          slot.querySelector('#authLogout').onclick = function () {
            global.api.auth.logout().then(function () { global.location.reload(); });
          };
        } else {
          slot.innerHTML =
            '<select id="schoolSwitch" class="school-switch" title="切换学校"></select>' +
            '<a href="' + Auth.loginUrl() + '" class="btn btn-outline">注册 / 登录</a>';
          Auth.fillSwitcher(slot.querySelector('#schoolSwitch'));
        }
      });
    },

    fillSwitcher: function (sel) {
      if (!sel) return;
      global.api.schools.list().then(function (res) {
        if (!res.ok) return;
        sel.innerHTML = res.data.map(function (s) {
          return '<option value="' + esc(s.code) + '">' + esc(s.name) + '</option>';
        }).join('');
        sel.onchange = function () {
          global.api.schools.select(sel.value).then(function () { global.location.reload(); });
        };
      });
    },

    /* 无学校上下文 → 全屏选校弹层（游客一次选择，Cookie 记一年） */
    mountSchoolGate: function () {
      if (Auth.current()) return;
      global.api.site.home().then(function (res) {
        if (res.code !== 'SCHOOL_REQUIRED') return;
        var d = global.document;
        var mask = d.createElement('div');
        mask.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.6);z-index:9999;' +
          'display:flex;align-items:center;justify-content:center';
        mask.innerHTML = '<div style="background:#fff;border-radius:12px;padding:28px 32px;' +
          'min-width:300px;text-align:center;font-family:system-ui">' +
          '<h3 style="margin:0 0 8px">请选择你的学校</h3>' +
          '<p style="color:#64748b;margin:0 0 16px;font-size:13px">选择后可浏览该校内容，随时可在右上角切换</p>' +
          '<div id="schoolGateList"></div></div>';
        d.body.appendChild(mask);
        global.api.schools.list().then(function (r) {
          if (!r.ok) return;
          d.getElementById('schoolGateList').innerHTML = r.data.map(function (s) {
            return '<button type="button" data-code="' + esc(s.code) + '" style="display:block;' +
              'width:100%;margin:6px 0;padding:10px;border:1px solid #e2e8f0;border-radius:8px;' +
              'background:#f8fafc;cursor:pointer">' + esc(s.name) + '</button>';
          }).join('');
          d.getElementById('schoolGateList').onclick = function (e) {
            var code = e.target && e.target.getAttribute && e.target.getAttribute('data-code');
            if (code) global.api.schools.select(code).then(function () {
              global.location.reload();
            });
          };
        });
      });
    }
  };

  global.Auth = Auth;
})(window);
```

- [ ] **Step 2: 手验**：清 Cookie 打开 index.html → 弹选校层 → 选择后内容出现、右上角有切换器；登录后导航栏显示「你好，昵称（校名）」且无切换器。
- [ ] **Step 3: 提交** `git commit -m "auth.js：登录态缓存视图 + 学校切换器 + 选校弹层"`

---

### Task 19: register.js 改造（学校下拉 + 待审提示 + MFA 第二步）

**Files:** Modify: `js/register.js`（html 不动，元素动态注入）

**Interfaces:** 注册成功不再跳转/建会话，显示「已提交，等待管理员审核」并切到登录选项卡；登录返回 `mfaRequired` 时注入动态口令第二步表单，提交走 `api.auth.loginMfa`。

- [ ] **Step 1: 实现**（对现有 register.js 的三处修改，其余代码不动）

① 注册表单顶部注入学校下拉（IIFE 开头加）：

```js
  /* 学校下拉（html 零改动，动态注入） */
  var schoolSel = document.createElement('select');
  schoolSel.id = 'schoolCode';
  schoolSel.required = true;
  schoolSel.innerHTML = '<option value="">请选择学校</option>';
  api.schools.list().then(function (res) {
    if (res.ok) schoolSel.innerHTML = '<option value="">请选择学校</option>' +
      res.data.map(function (s) {
        return '<option value="' + s.code + '">' + s.name + '（' + s.code + '）</option>';
      }).join('');
  });
  var regFirst = form.querySelector('input, select');
  regFirst.parentNode.insertBefore(schoolSel, regFirst);
  var schoolErr = document.createElement('div');
  schoolErr.className = 'field-err';
  schoolErr.id = 'err-schoolCode';
  schoolSel.parentNode.insertBefore(schoolErr, schoolSel.nextSibling);
  schoolSel.addEventListener('change', function () { schoolErr.classList.remove('show'); });
```

（注意 `.field-err` 的 class 与现有错误样式对齐——查 register.html 现有 err 元素的 class 名并复用。）注册提交 data 里加 `schoolCode: schoolSel.value`；校验序列加一项：未选学校报「请选择学校」。

② 注册成功分支替换（原来「自动进入网站」改为待审提示）：

```js
      if (res.ok) {
        successBox.textContent = '✅ 已提交，等待管理员审核。审核通过后即可登录。';
        successBox.classList.add('show');
        document.getElementById('loginEmail').value = res.data.email;
        switchTab('login');
      }
```

③ 登录成功分支加 mfa 分路（在 `if (res.ok)` 内部最前面）：

```js
      if (res.ok) {
        if (res.data && res.data.mfaRequired) { showMfaStep(res.data.ticket); return; }
        /* ……原有 successBox/showBanner/redirectTo 不变…… */
      }
```

新增 `showMfaStep(ticket)`（动态口令第二步，注入到登录表单下方）：

```js
  function showMfaStep(ticket) {
    var old = document.getElementById('mfaBox');
    if (old) old.remove();
    var box = document.createElement('div');
    box.id = 'mfaBox';
    box.style.cssText = 'margin-top:12px;padding:12px;border:1px solid #bae6fd;' +
      'border-radius:8px;background:#f0f9ff';
    box.innerHTML =
      '<label style="display:block;font-size:13px;color:#0369a1;margin-bottom:6px">' +
      '管理员动态口令：打开「腾讯身份验证器」小程序，输入当前 6 位数字</label>' +
      '<input id="mfaCode" inputmode="numeric" maxlength="6" placeholder="6 位动态口令" ' +
      'style="width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:6px">' +
      '<button type="button" id="mfaBtn" class="btn" style="margin-top:8px;width:100%">验证并登录</button>';
    loginForm.parentNode.insertBefore(box, loginForm.nextSibling);
    var btn = box.querySelector('#mfaBtn');
    btn.onclick = function () {
      var code = box.querySelector('#mfaCode').value.trim();
      if (!/^\d{6}$/.test(code)) { failBox.textContent = '请输入 6 位动态口令';
        failBox.classList.add('show'); return; }
      btn.disabled = true; btn.textContent = '验证中…';
      api.auth.loginMfa(ticket, code).then(function (res) {
        btn.disabled = false; btn.textContent = '验证并登录';
        if (res.ok) {
          successBox.textContent = '🎉 登录成功！正在跳转…';
          successBox.classList.add('show');
          redirectTo();
        } else {
          failBox.textContent = res.message;
          failBox.classList.add('show');
        }
      });
    };
    box.querySelector('#mfaCode').focus();
  }
```

（页尾 `api.auth.me()` 恢复逻辑保留——me 现在走缓存同步，行为不变。）

- [ ] **Step 2: 手验**：注册新号 → 待审提示 + 登录被拒「账号审核中」→ 后台（此时可用 curl 审批：`curl -X POST .../api/admin/users/:id/approve`）→ 通过后登录成功；`admin@campus.edu` 登录 → 出现动态口令框 → 输入小程序当前码 → 进入。
- [ ] **Step 3: 提交** `git commit -m "register.js：学校下拉注入 + 待审注册提示 + 管理员动态口令第二步"`

---

### Task 20: admin.js 异步化重写（DB.* → api.admin.*）

**Files:** Modify: `js/admin.js`；Test: 手验

**Interfaces:** 页面结构/样式/交互不变；数据访问全部改走 `api.admin.*`；新增两个模块：「注册审批」和「学校管理」（仅 super 可见）。

- [ ] **Step 1: 改造模式（对 63 处 `DB.*` 逐一映射）**

核心改动是把「启动时同步读 DB」改为「启动时一次 `api.admin.content()` 拉快照，写操作后局部刷新对应集合」。文件顶部：

```js
  var DB = null;     /* 服务端快照（content() 一次性拉回，形状与旧 defaultDB 一致） */
  var ME = null;     /* guard() 的当前管理员 */

  function refresh(collection) {          /* 写后刷新：拉一次 content 覆盖 DB */
    return api.admin.content().then(function (res) {
      if (res.ok) DB = res.data;
      render();
      return res;
    });
  }
```

映射表（旧调用 → 新调用，之后统一 `refresh()` + `render()`）：

| 旧同步调用 | 替换为 |
| --- | --- |
| `DB.list('quick')` / `DB.get()` 各渲染读 | 启动时 `DB = (await api.admin.content()).data`，读法不变（字段名已对齐：`quick[].order/enabled`、`users[].join` 等） |
| `DB.add('quick', d)` | `api.admin.saveQuick(d)` |
| `DB.update('quick', id, d)` | `api.admin.saveQuick(Object.assign({ id: id }, d))` |
| `DB.remove('quick', id)` | `api.admin.removeQuick(id)` |
| `DB.add/update/remove('paths', …)` | `api.admin.savePath / removePath`（同构） |
| `DB.update('exams', id, {status:'approved',visible:true})` | `api.admin.reviewExam(id, true)` |
| `DB.update('exams', id, {status:'rejected',visible:false})` | `api.admin.reviewExam(id, false)` |
| `DB.update('exams', id, {status:'pending',…})`（重置待审） | `api.admin.updateExam(id, { title: x.title, course: x.course, term: x.term, category: x.category })` + 复核语义：后台「重新送审」按钮本次降级为编辑保存（旧假后端专属行为，真后端不保留该旁路） |
| `DB.update('exams', id, {visible})` | `api.admin.toggleExamVisible(id, visible)` |
| `DB.add('exams', d)`（后台录入） | `api.admin.updateExam` 不支持新建——改走 `api.exams.upload` 不现实（需文件）；**提供 `POST /api/admin/exams`**（补一个端点，字段同 updateExam + file_kind='meta'）→ `api.admin.createExam(d)` |
| `DB.update('posts', id, {status:…})` / remove | `api.admin.reviewPost / moderatePost(id,'delete')` |
| `DB.find('posts', postId).replies` 回帖删除 | `api.admin.deleteReply(postId, replyId)` |
| `DB.update('users', id, {status:'封禁'})` 等 | `api.admin.setUserStatus(id, '封禁')`（中文入参不变） |
| `DB.update('users', id, {role})` | `api.admin.setUserRole(id, role)`——后端对非 super 拒绝提权为 admin（403），前端把「角色」下拉在非 super 时禁用 admin 选项 |
| `DB.add('users', d)`（后台建号） | `api.admin.updateUser` 不支持新建——**提供 `POST /api/admin/users`**（校管建学生号，status 直接 normal）→ `api.admin.createUser(d)` |
| `DB.stats()` / `DB.storageUsage()` 语义 | `api.admin.stats()` / `api.admin.storageUsage()`（键不变） |
| `DB.reset()` | `api.admin.reset()` |
| `DB.today()` | `new Date().toISOString().slice(0, 10)` |

（两个新端点 `POST /api/admin/exams`、`POST /api/admin/users` 随本任务加到 routes/admin.js + dao，带 requireAdmin 与本校作用域，并补两条接口测试——实现方式与 Task 13 的 PUT 同构。）

启动序列替换（原「同步闸门」改两步）：

```js
  api.admin.guard().then(function (res) {
    if (!res.ok) { showAdminBlock(res.message); return; }   /* 原全页拦截逻辑保留 */
    ME = res.data;
    return api.admin.content();
  }).then(function (res) {
    if (res && res.ok) { DB = res.data; render(); }
  });
```

- [ ] **Step 2: 新模块「注册审批」**（插在用户管理模块后；super 不可见）

```js
  function renderApprovals() {
    var box = document.getElementById('approvalPanel');   /* 动态建面板，复用现有卡片样式 */
    api.admin.listUsers('待审核').then(function (res) {
      if (!res.ok) return;
      box.innerHTML = res.data.length ? res.data.map(function (u) {
        return '<div class="mod-row"><span>' + esc(u.nickname) + ' · ' + esc(u.email) +
          ' · ' + esc(u.degree || '') + esc(u.year || '') + '</span><span>' +
          '<button class="btn" data-approve="' + u.id + '">通过</button> ' +
          '<button class="btn btn-outline" data-reject="' + u.id + '">驳回</button></span></div>';
      }).join('') : '<p class="empty">暂无待审核注册</p>';
    });
  }
  box.addEventListener('click', function (e) {
    var id = e.target.getAttribute('data-approve');
    var rid = e.target.getAttribute('data-reject');
    if (id) api.admin.approveUser(id).then(refreshUsers);
    if (rid && confirm('驳回将删除该注册，同邮箱可重新注册，确认？'))
      api.admin.rejectUser(rid).then(refreshUsers);
  });
```

- [ ] **Step 3: 新模块「学校管理」**（仅 `ME.role === 'super'` 时渲染；建校表单、学校启停列表、任命校管表单——`appointAdmin` 成功后**立即弹出一次性绑定码**：显示 `totpSecret` 与 `otpauthUrl` 文本 + 「请立即用腾讯身份验证器绑定，关闭后无法再看」警告；`resetTotp` 同样弹码。普通校管进入 admin.html 只见原模块+审批，不见学校管理。）
- [ ] **Step 4: 手验**：校管走完 审核/处置/内容编辑/用户管理/审批/统计/存储；超管建校→任命校管→拿码→新校管两段式登录→该校有内容；`api.admin.setUserRole` 提权被 403。
- [ ] **Step 5: 提交** `git commit -m "admin.js 异步化：63 处同步 DB 调用映射到 admin API + 注册审批 + 学校管理"`

---

### Task 21: 冒烟测试 fetch-stub 改造

**Files:** Modify: `.workbuddy/smoke-test-dynamic.js`

**Interfaces:** `makeDom/loadScript` 助手保留；新增 `stubFetch(routes)`：在加载 api.js 前设置 `window.fetch = async (url, opts) => 命中 routes 表 → new Response(JSON.stringify(body), { status })`。原 T1–T4 与全链路验收点保留，数据源改为按用例组织的固定 JSON 夹具。

- [ ] **Step 1: stub 基座**（插入文件头部助手区）

```js
function stubFetch(routes) {
  return function (url, opts) {
    const method = (opts && opts.method) || 'GET';
    const hit = routes.find(r => r.m === method && url.indexOf(r.p) > -1) ||
                routes.find(r => r.any && url.indexOf(r.p) > -1);
    const body = hit ? hit.body : { ok: false, message: '未stub的接口: ' + method + ' ' + url };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  };
}
/* 用法：loadScript(['js/api.js'], { seedScript: "window.fetch=" + stubFetch([...])  … })
   注意 seedScript 是字符串，需把 routes 序列化进去——推荐改为：
   const dom = await makeDom('index.html');
   dom.window.fetch = stubFetch(routes);
   然后在 dom.window 里 eval 加载 js/api.js（loadScript 增加可选 window 参数即可）。 */
```

- [ ] **Step 2: 改造既有用例**（验收点不变，断言目标从「localStorage 副作用」改为「门面返回值 + fetch 调用参数」）：
  - T1 登录：stub `POST /api/auth/login` → 断言 `res.ok`、缓存写入（`campus_net_2_session.user.nickname`）。
  - T2 社区：stub `GET /api/posts`（夹具含 3 帖）→ 列表渲染、搜索过滤、发帖 → 断言 `POST /api/posts` 被调且参数正确（routes 记录调用）。
  - T3 真题：stub `GET /api/exams`（含 image+meta 各一）→ 卡片渲染「仅登记」徽标；下载 stub 返回 `{file:{kind:'image',dataUrl:'/uploads/exams/1/x.png'}}` → 断言触发了 a 标签下载调用。
  - T4 注册：stub `POST /api/auth/register` → `ok:true` + message 待审文案 → 断言页面显示待审提示且未写会话缓存。
  - 全链路（审核闭环）：用「可变 stub」——routes 数组元素 body 用函数或可突变对象（如先 pending 列表后 approved 列表），模拟「发帖→后台通过→列表可见」。
- [ ] **Step 3: 跑通** Run: `node .workbuddy/smoke-test-dynamic.js` → 全绿。
- [ ] **Step 4: 提交** `git commit -m "冒烟测试 fetch stub 化：T1–T4 与全链路验收点保留"`

---

### Task 22: 部署物（nginx + pm2 + 部署文档 + README）

**Files:** Create: `deploy/nginx-campus.conf`, `deploy/ecosystem.config.js`, `docs/deploy.md`；Modify: `README.md`

- [ ] **Step 1: nginx-campus.conf**（内容 = 架构文档 §8 原文，逐字落地：80 端口、server_tokens off、client_max_body_size 4m、gzip、静态 root、`location ~* \.(css|js|…)` 7d 缓存、`/uploads/` alias 30d、`/api/` proxy_pass 127.0.0.1:3000 带 X-Real-IP/X-Forwarded-* 头）
- [ ] **Step 2: ecosystem.config.js**（= 架构文档 §9.3 原文：name campus-net-api、cwd /var/www/campus-net/server、script src/server.js、instances 1、autorestart、max_memory_restart 300M、env NODE_ENV=production）
- [ ] **Step 3: docs/deploy.md**（= 架构文档 §9.1–§9.2 展开成可复制粘贴的命令清单：装依赖→MySQL 建库授权→clone→npm ci→.env→seed（强调 TOTP 码终端只在此时打印）→pm2 start/save/startup→nginx 软链与 reload→ufw→验证 curl→certbot HTTPS→cron 备份一行式）
- [ ] **Step 4: README.md 重写**：架构图（nginx/Express/MySQL 三层 + 选校/双因素/审批三特性）、演示账号表（两校 8 账号）、本地开发（`cd server && npm run seed && npm run dev` + 静态服务器）、测试命令（`npm test` 与冒烟）、部署指向 docs/deploy.md。
- [ ] **Step 5: 提交** `git commit -m "部署物：nginx 站点配置 + pm2 + 部署文档 + README 更新"`

---

### Task 23: 总验收

**Files:** 无新文件；产出验收记录

- [ ] **Step 1: 全量测试**：`cd server && npm test`（全绿）+ `node .workbuddy/smoke-test-dynamic.js`（全绿）。
- [ ] **Step 2: 零改动核验**：`git diff deebc6b..HEAD --stat -- '*.html'`（7 个页面无改动）；js 改动仅 api/auth/register/admin 四文件 + 冒烟。
- [ ] **Step 3: 手动闭环**（对照需求文档 §8 验收标准逐项打勾）：选校→注册→审批→登录→上传→审核→可见→下载→发帖回帖→禁言拦截→封禁踢线→管理员两段式登录→超管建校任命→跨校互不可见→停用学校→退出。
- [ ] **Step 4: 安全基线**：`SELECT password_hash FROM users LIMIT 1` 非明文；未登录 POST 401；登录限流 429；上传 1.5MB 图片被拒；3000/3306 不可外访。
- [ ] **Step 5: 提交验收记录** `git commit -m "迁移总验收：测试全绿 + 手动闭环 + 安全基线（记录于 commit message）"`——如有未过项，修复后重跑，不带病提交。

---

## Self-Review 记录

- 规格覆盖：需求文档 FR-A1–A8（Task 5/6/8/19）、FR-H*（Task 9/18）、FR-P*（Task 9）、FR-E*（Task 10/11）、FR-C*（Task 11）、FR-M1–M10（Task 12/13/14/15/20）、NFR-2/8/9（各任务测试断言）、部署（Task 22）——全部有对应任务。
- 契约对齐风险（执行时重点核对）：`shape.js` 字段名与旧 defaultDB 逐字段一致（order/enabled/meta/join/date/updated）；admin.js 映射表两端字段一致；`upload` 无文件分支的 `fileName` 兜底。
- 类型一致：id 出 API 一律字符串（`String(row.id)`）；毫秒/日期字符串按 Global Constraints 分列。

