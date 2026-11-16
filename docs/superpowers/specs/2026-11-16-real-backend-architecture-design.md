# 校园网 2.0 · 真后端架构设计（nginx + Express + MySQL 8）

日期：2026-11-16
状态：已确认方案 A；已确认三项新增需求（多校数据隔离 / 管理员 TOTP 动态密码 / 注册审核），细节待需求方审阅本文档
前置文档：`2026-11-09-dynamic-campus-design.md`（功能设计，既有功能行为不变）

## 1. 目标与范围

把现有「纯静态 + localStorage 假后端」升级为真实三层服务架构：

- **前端尽量零改动**：7 个页面 html 不动；`js/api.js` 门面签名不变，内部把 localStorage 读写替换为 `fetch('/api/...')`——兑现前置文档预留的迁移路径。新增需求（选校 / 注册待审 / 管理员动态口令）允许增量修改 `auth.js / register.js / admin.js`。
- 顺带解决前置文档遗留的三件事：密码服务端哈希、会话 token 化、文件落盘存储。
- **三项新增需求**：
  1. **多校数据隔离（多租户）**：一套系统服务多所学校，校际数据互不可见；选校 Cookie + 顶部切换器方案。
  2. **管理员动态密码**：admin / super 登录强制 TOTP 双因素，用「腾讯身份验证器」微信小程序绑定（标准 TOTP 协议）。
  3. **注册用户审核**：注册即待审（pending 不能登录），校管在后台通过 / 驳回。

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
| 多租户选校 | **选校 Cookie + 顶部切换器**（`auth.js` 动态注入） | 免泛域名 DNS / 泛域名证书；子域名与 URL 路径前缀方案已评估弃用 |
| 租户隔离手段 | dao 层全部查询强制 `school_id` 条件，会话锁定本校 | 隔离是硬保证，不依赖前端自觉 |
| 管理员 MFA | 标准 TOTP（otplib）；「腾讯身份验证器」小程序扫码绑定 | 标准协议免腾讯云商务对接；密钥兼容任意标准令牌 App（Google/Microsoft Authenticator），小程序受限时有退路 |
| 两段式登录票据 | 管理员账密通过后发 5 分钟一次性 ticket，第二步凭 ticket + 动态码建会话 | 防「只凭动态码绕过密码」 |
| 注册审核 | pending 不能登录；驳回 = 删除记录可重注；管理员不开放注册，由超管任命 | pending 用户无关联数据，删除无副作用 |
| 密码 | bcryptjs 哈希（cost 10） | 纯 JS 实现免原生编译；真实高并发场景可换原生 bcrypt |
| 文件存储 | 磁盘目录 + DB 存元数据，按校分目录；预览图 nginx 公开服务，下载动作走鉴权接口计数 | 图片不再转 base64 入库；保持「游客可看预览、登录才能下载」现有行为 |
| 数据迁移 | 不迁移 localStorage，种子脚本重新播种 MySQL（含两所演示学校） | 旧数据为演示种子 |
| 进程管理 | pm2 守护 + 开机自启 | 崩溃自动重启，免手写 systemd 单元 |

## 3. 总体架构

```
用户浏览器
   │  :80（有域名后 certbot 升级 :443 + TLS）
   ▼
nginx（前置代理，唯一公网入口）
   ├── /             → /var/www/campus-net（静态站：html/css/js/美术资源）
   ├── /uploads/     → alias /var/www/campus-net-uploads/（已审核真题图片，按校分目录，带缓存头）
   └── /api/         → proxy_pass http://127.0.0.1:3000（仅动态请求）
                          │
                          ▼
                  Express（pm2 守护，127.0.0.1:3000）
                  routes（业务+权限闸门）→ dao（mysql2 连接池+预备语句）
                          │
                          ▼
                  MySQL 8（127.0.0.1:3306，库 campus_net，账号仅授权本库）
```

- 上传目录与代码目录分离：部署/升级覆盖代码不伤用户文件，备份策略独立。
- 学校上下文是**应用层概念**（Cookie + 会话），nginx 与域名层不感知学校——多租户不增加任何运维负担。

## 4. 仓库结构（新增标 ★，改动标 改）

```
campus-net-2.0/
├── index.html … admin.html        # 现有 7 页面：零改动
├── js/api.js                      # 改：门面签名不变，内部换 fetch + 响应重塑（见 6.3）
├── js/auth.js                     # 改：注入选校弹层 + 导航栏学校切换器（游客可切，登录固定）
├── js/register.js                 # 改：注册表单加学校下拉；提交后提示待审核（不自动登录）
├── js/admin.js                    # 改：用户审核队列；超管的学校管理视图
├── css/  美术资源/                  # 不动（新增样式并入现有文件）
├── server/                        # ★ 后端
│   ├── package.json  .env.example # ★ 依赖：express mysql2 multer bcryptjs otplib dotenv（dev: supertest）
│   ├── src/
│   │   ├── server.js              # ★ 入口：读 .env → 建服务监听 127.0.0.1:3000
│   │   ├── app.js                 # ★ Express 装配（不监听端口，供 supertest import）
│   │   ├── config.js              # ★ 环境变量集中读取
│   │   ├── db.js                  # ★ mysql2 连接池单例（timezone:'Z'）
│   │   ├── totp.js                # ★ TOTP 生成/校验 + AES-256-GCM 密钥加解密 + 两段式 ticket
│   │   ├── middleware/
│   │   │   ├── auth.js            # ★ 会话+学校上下文解析；requireLogin/requireAdmin/requireSuper/requireNotMuted
│   │   │   ├── rateLimit.js       # ★ 内存计数限流（挂 /api/auth/*）
│   │   │   └── errorHandler.js    # ★ 统一 { ok:false, message }，不泄露堆栈
│   │   ├── routes/                # ★ auth / schools / site / paths / exams / posts / admin
│   │   └── dao/                   # ★ schools / users / sessions / paths / exams / posts
│   │                              #    / announcements / quickLinks / categories（一表一文件，
│   │                              #      含 school_id 强制条件与形状映射）
│   ├── scripts/seed.js            # ★ 种子：两所演示学校 + 各角色演示账号 + 演示内容；
│   │                              #    管理员账号的 TOTP 绑定密钥打印到终端供部署者绑定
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
CREATE TABLE schools (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code         VARCHAR(20)  NOT NULL UNIQUE,       -- 短码，选校 Cookie 存 code
  name         VARCHAR(100) NOT NULL,
  email_domain VARCHAR(100) NULL,                  -- 注册邮箱后缀校验；NULL 不校验
  status       ENUM('enabled','disabled') NOT NULL DEFAULT 'enabled',
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE users (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id      INT UNSIGNED NULL,                -- super 无归属学校 → NULL
  nickname       VARCHAR(50)  NOT NULL,
  email          VARCHAR(100) NOT NULL UNIQUE,     -- 全局唯一（配合后缀校验归属）
  password_hash  VARCHAR(100) NOT NULL,            -- bcryptjs
  degree         VARCHAR(20)  NULL,
  year           VARCHAR(10)  NULL,
  role           ENUM('student','admin','super') NOT NULL DEFAULT 'student',
  status         ENUM('pending','normal','muted','banned')
                 NOT NULL DEFAULT 'pending',       -- 注册即待审核
  totp_secret    VARCHAR(255) NULL,                -- AES-256-GCM 密文(base64)，仅 admin/super
  totp_last_step BIGINT      NULL,                 -- 最近成功通过的 TOTP 时间步，防重放
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (school_id) REFERENCES schools(id),
  KEY idx_school (school_id, status)
);

CREATE TABLE sessions (
  sid        CHAR(64) PRIMARY KEY,                 -- crypto.randomBytes(32).hex()
  user_id    INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  KEY idx_expires (expires_at)
);
-- 学校上下文经 sessions JOIN users.school_id 获得，sessions 不冗余存

CREATE TABLE paths (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  name       VARCHAR(100) NOT NULL,
  route      TEXT NOT NULL,                        -- 完整路径文本
  url        VARCHAR(500) NULL,                    -- 有则可点直达
  category   VARCHAR(50)  NOT NULL,
  views      INT UNSIGNED NOT NULL DEFAULT 0,
  status     ENUM('online','offline') NOT NULL DEFAULT 'online',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (school_id) REFERENCES schools(id),
  KEY idx_list (school_id, status, category)
);

CREATE TABLE exams (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id   INT UNSIGNED NOT NULL,
  title       VARCHAR(200) NOT NULL,
  course      VARCHAR(100) NOT NULL,
  category    VARCHAR(50)  NOT NULL,
  term        VARCHAR(50)  NOT NULL,
  uploader_id INT UNSIGNED NOT NULL,
  uploader    VARCHAR(50)  NOT NULL,               -- 昵称快照（改昵称不追改历史）
  downloads   INT UNSIGNED NOT NULL DEFAULT 0,
  likes       INT UNSIGNED NOT NULL DEFAULT 0,
  status      ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  visible     TINYINT(1) NOT NULL DEFAULT 1,       -- 审核通过后的前台展示开关
  file_kind   ENUM('image','meta') NOT NULL,       -- image=实存图片；meta=仅登记元信息
  file_name   VARCHAR(255) NOT NULL,
  file_size   INT UNSIGNED NOT NULL,
  file_path   VARCHAR(255) NULL,                   -- uploads 下相对路径，仅 image
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (school_id)   REFERENCES schools(id),
  FOREIGN KEY (uploader_id) REFERENCES users(id),
  KEY idx_list (school_id, status, visible, created_at)
);

CREATE TABLE posts (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  school_id  INT UNSIGNED NOT NULL,
  board      VARCHAR(50)  NOT NULL,
  title      VARCHAR(200) NOT NULL,
  content    TEXT NOT NULL,
  author_id  INT UNSIGNED NOT NULL,
  author     VARCHAR(50)  NOT NULL,                -- 昵称快照
  status     ENUM('pending','approved','banned') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (school_id)  REFERENCES schools(id),
  FOREIGN KEY (author_id) REFERENCES users(id),
  KEY idx_list (school_id, status, board, created_at)
);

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
);
-- replies 不加 school_id：经 post_id 关联自然继承学校归属（避免冗余不一致）

-- announcements / quick_links / categories 三张字典表同样加 school_id 外键；
-- 其余字段以现有 defaultDB() 种子结构为准（id + 内容字段 + created_at/排序），
-- 建表 SQL 在实施时对照种子数据确定。
```

设计说明：

- **隔离的实现纪律**：内容表全部带 `school_id` 且组合索引以它打头；**dao 层每条查询强制携带 school_id 条件**（来源：会话用户或选校 Cookie，绝不信客户端参数）。这是跨校不可见的硬保证，也是接口测试的重点断言。
- **回帖拆独立表**：localStorage 里 replies 内嵌在 posts 数组中，关系库中拆为 `replies` 表（`ON DELETE CASCADE` 随帖删除），列表页回复数由 `LEFT JOIN COUNT` 一次带出。
- **昵称快照**：uploader/author 存发帖时昵称，用户后续改昵称不追改历史内容（与现有假后端行为一致）。
- **时间**：DB 存 `DATETIME`（UTC，连接层 `timezone:'Z'`），dao 层与 `Date.now()` 毫秒互转，API 输出毫秒——前端展示层逻辑零改动。
- **用户不物理删除**：封禁代替删除；**唯一例外**是 pending 注册被驳回时删除记录（此时无任何关联数据）。
- **TOTP 密钥加密**：AES-256-GCM（密钥来自 env `TOTP_ENC_KEY`），`totp_last_step` 拒绝同一时间窗重复使用同一动态码（防重放）。

### 5.2 DB ↔ API 数据形状映射（保前端零改动的关键）

| DB | API（与现有假后端一致） |
| --- | --- |
| `users.status: pending/normal/muted/banned` | `'待审核' / '正常' / '禁言' / '封禁'` |
| `users.role: student/admin/super` | `'student' / 'admin' / 'super'` |
| `exams.file_kind/file_name/file_size/file_path` | `file: { kind, name, size, dataUrl }`，其中 `dataUrl` 字段填图片 URL（如 `/uploads/exams/<school_id>/xxx.jpg`），`<img src>` 与下载 `<a>` 均可直接用；meta 类无 dataUrl |
| `DATETIME` | `Date.now()` 毫秒数 |
| `replies` 表按 post_id 聚合 | 帖子详情内嵌 `replies: [...]` 数组 |
| `schools` | 选校器 / 注册下拉用 `{ code, name }` 列表；登录用户与内容附带 `school: { code, name }` |

## 6. API 设计

### 6.1 约定

- 前缀 `/api`，全部 JSON（上传接口除外，multipart）；响应统一 `{ ok: true, data }` / `{ ok: false, message }`，与现有门面一致。选校缺失时公开内容接口返回 `{ ok:false, code:'SCHOOL_REQUIRED', message:'请先选择学校' }`。
- HTTP 状态码：200 成功；400 参数错误；401 未登录/动态口令错误；403 无权限/禁言/待审核；404 不存在；429 触发限流；500 服务器错误。门面对非 2xx 同样解析 JSON 取 `message` 展示。
- 权限文案沿用现有：「请先登录」「需要管理员权限」「账号已被禁言」，新增「账号审核中，请等待管理员通过」「学校服务已停用」。

### 6.2 端点映射（api.js 门面 → HTTP）

**公开接口**

| 门面方法 | HTTP 端点 | 行为要点 |
| --- | --- | --- |
| `schools.list` | `GET /api/schools` | 启用学校列表（选校器 + 注册下拉共用） |
| `schools.select` | `POST /api/schools/select` `{code}` | 校验启用 → 设置选校 Cookie（1 年，HttpOnly + SameSite=Lax） |
| `auth.register` | `POST /api/auth/register` `{schoolCode, nickname, email, password, degree, year}` | 学校启用校验；邮箱后缀匹配该校 `email_domain`（未配置不校验）；全局查重；入库 status=pending；**不建会话**；限流 |
| `auth.login` | `POST /api/auth/login` `{email, password}` | pending→403 待审核；banned→403；学校停用→403；学生通过→建会话；admin/super 通过→**不建会话**，返回 `{ mfa_required:true, ticket }`（5 分钟一次性） |
| `auth.loginMfa` | `POST /api/auth/login/mfa` `{ticket, code}` | 校验 ticket 有效 + TOTP 动态码（±1 时间窗 + 防重放）→ 建会话；限流 |
| `auth.logout` | `POST /api/auth/logout` | 删会话行 + 清 Cookie |
| `auth.me` | `GET /api/auth/me` | 当前用户（含 school）或 `null` |
| `site.home` | `GET /api/site/home` | 按学校上下文返回公告 + 快捷入口 + 三板块预览 |
| `paths.list` | `GET /api/paths?keyword=&category=` | 本校、仅 `online`；匹配 name/route |
| `exams.list` | `GET /api/exams?keyword=&category=` | 本校、仅 `approved && visible`；匹配 title/course |
| `exams.download` | `POST /api/exams/:id/download` | 需登录；本校资源；`downloads+1`；image 返回 `{url,name}`，meta 返回标记 |
| `posts.list` | `GET /api/posts?keyword=&board=` | 本校、仅 `approved`；匹配 title/content |
| `posts.get` | `GET /api/posts/:id` | 本校帖子 + 回帖聚合；不存在/跨校/被封禁 → 404 形状失败 |

**登录用户接口**

| 门面方法 | HTTP 端点 | 权限 | 行为要点 |
| --- | --- | --- | --- |
| `exams.upload` | `POST /api/exams`（multipart） | 登录 | 归入本校；见 §7 文件处理；一律进 `pending` |
| `posts.create` | `POST /api/posts` | 登录、非禁言 | 进 `pending`，提示「已提交，待管理员审核」 |
| `posts.reply` | `POST /api/posts/:id/replies` | 登录、非禁言 | 本校帖子；立即可见 |

**校管接口（admin，全部需 role=admin 且作用于本校）**

| 门面方法 | HTTP 端点 | 行为要点 |
| --- | --- | --- |
| `admin.reviewExam` | `POST /api/admin/exams/:id/review` `{pass}` | 通过→approved；驳回→rejected 并删磁盘文件 |
| `admin.reviewPost` | `POST /api/admin/posts/:id/review` `{pass}` | 通过/驳回 |
| `admin.moderatePost` | `POST /api/admin/posts/:id/moderate` `{action}` | ban / restore / delete |
| `admin.deleteReply` | `DELETE /api/admin/replies/:id` | 删违规回帖 |
| `admin.toggleExamVisible` | `PUT /api/admin/exams/:id/visibility` `{visible}` | 展示开关，不动审核状态 |
| 内容管理 | `/api/admin/{paths,announcements,quick-links,categories}` CRUD | 全部落本校 |
| 用户状态/角色 | `PUT /api/admin/users/:id/status`、`/:id/role` | 封禁（即时踢线）/禁言/恢复；任命本校内容协管可后续扩展 |
| **用户审核（新）** | `GET /api/admin/users?status=pending`、`POST /api/admin/users/:id/approve`、`DELETE /api/admin/users/:id` | 本校待审名单（昵称/邮箱/学历/年级/提交时间）；通过→normal；驳回=删除 pending 记录（仅 pending 可删） |
| `admin.stats` | `GET /api/admin/stats` | 本校统计（COUNT 聚合） |
| `admin.storageUsage` | `GET /api/admin/storage` | 本校 `uploads/<school_id>/` 磁盘用量 / 配额；返回形状不变 `{used,total}` |

**超管接口（新，role=super，跨校但只管学校与校管账号，不涉内容）**

| 门面方法 | HTTP 端点 | 行为要点 |
| --- | --- | --- |
| `admin.createSchool` | `POST /api/admin/schools` `{code,name,email_domain}` | 建校 |
| `admin.setSchoolStatus` | `PUT /api/admin/schools/:id/status` `{status}` | 停用后：该校公开内容不可达、该校账号登录被拒 |
| `admin.appointAdmin` | `POST /api/admin/schools/:id/admins` `{email,nickname,password}` | 创建校管：初始密码 + 生成 TOTP 密钥 → **一次性返回绑定密钥/二维码内容**（不再次展示） |
| `admin.resetTotp` | `POST /api/admin/users/:id/reset-totp` | 重新生成该管理员的 TOTP 密钥，一次性返回绑定码 |

### 6.3 `js/api.js` 门面改造（唯一的「换实现」，页面代码增量见 §4）

1. 内部删除 localStorage 读写，全部换 `fetch('/api/...', { credentials:'same-origin' })`。
2. **响应重塑**：后端形状按 §5.2 映射好后，门面基本透传；唯一适配点是把 `file.url` 装进 `file.dataUrl` 字段（img/a 标签直接可用）。
3. **上传**：页面仍传 `File` 对象，门面组装 `FormData` 提交（页面无感）。
4. **下载**：`download(id)` 拿 `{url,name}` 后门面内建 `<a download>` 触发浏览器下载（页面无感）。
5. **登录两段式**：`login()` 一步拿不到会话且返回 `mfa_required` 时，门面暴露 `loginMfa(ticket, code)` 供登录页第二步调用；学生登录无感。
6. 模拟延迟删除；`{ ok, data, message }` 的成功/失败分支处理保持原样。

### 6.4 会话、学校上下文与登录流

```
登录/注册流程
  注册：表单选校 → 校验归属 → status=pending → 提示待审核（无会话）
  学生登录：账密通过 → 建 7 天会话
  管理员登录：账密通过 → 发 5 分钟一次性 ticket（内存 Map，单实例）
            → 小程序「腾讯身份验证器」看 6 位实时动态口令
            → POST login/mfa（ticket + code）→ TOTP 校验（±1 窗 + totp_last_step 防重放）
            → 通过 → 建 7 天会话；密钥丢失找超管重置

会话 Cookie：campus_net_sid；HttpOnly; SameSite=Lax; Path=/; Max-Age=7d（HTTPS 后加 Secure）

学校上下文解析（每请求，auth 中间件）
  有会话        → users.school_id（登录用户固定本校，忽略选校 Cookie）
  无会话        → campus_net_school Cookie（code）→ 查启用学校
  两者皆无      → 公开内容接口返回 SCHOOL_REQUIRED，auth.js 弹选校层
  学校停用      → 上下文不可用（游客：要求重选；该校用户：登录被拒，**在线会话即时失效**——复用封禁踢线机制）

写操作闸门（middleware）
  未登录 401「请先登录」/ 非校管 403「需要管理员权限」/ 超管接口同样 403
  禁言且发帖回帖 403「账号已被禁言」
  封禁用户（会话中发现）→ 删除其全部会话，视为未登录（即时踢线）
```

CSRF 应对：`SameSite=Lax` + 写接口只接受 `application/json`（multipart 上传例外）——跨站表单无法伪造这两种请求，课程项目量级够用，不引 token 方案。

过期清理：每日定时 `DELETE FROM sessions WHERE expires_at < NOW()`；MFA ticket 内存 Map 惰性过期。

## 7. 文件存储（真题）

- **上传**：multer 落盘 `UPLOADS_DIR/exams/<school_id>/`（默认 `/var/www/campus-net-uploads/exams/<school_id>/`，按校分目录）。文件名 = `uuid + 白名单扩展名`（.jpg/.jpeg/.png/.webp）——防路径穿越、防覆盖、不可枚举。`limits.fileSize = 1MB`，超限报「图片过大，请压缩到 1MB 以内后重试」。非图片类型（pdf/zip 等）不落盘，`file_kind='meta'` 仅登记文件名与大小，卡片标注「仅登记」——与现有行为一致。
- **预览**：审核通过后，列表/详情 API 返回图片 URL；nginx `/uploads/` 公开静态服务。未审核图片的 URL 只出现在 admin 接口响应中，且文件名 uuid 不可猜测——不另做鉴权下载通道。
- **下载**：`POST /api/exams/:id/download` 校验登录 → `UPDATE downloads + 1` → 返回 `{url, name}`，浏览器端 `<a download>` 触发。游客点下载 → 401 → 前端引导登录（现有行为）。
- **清理**：驳回或删除真题时删除对应磁盘文件；学校仅停用不删除（文件与数据保留，可重新启用）。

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

注：`proxy_pass` 不带 URI 部分，原始路径（含 `/api` 前缀）原样透传，Express 端路由统一挂 `/api` 前缀，两端对齐。学校上下文在应用层（Cookie），nginx 无需按校配置。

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
TOTP_ENC_KEY=********                # 32 字节随机 hex，TOTP 密钥 AES-256-GCM 加密用
```

### 9.2 部署步骤（Ubuntu，从零到可访问）

1. `apt update && apt install -y nginx mysql-server`；Node 22 LTS（NodeSource 源）。
2. MySQL：`mysql_secure_installation`；建库 `CREATE DATABASE campus_net CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`；建专用账号 `campus_app`，仅 `GRANT ... ON campus_net.*`；确认 `bind-address=127.0.0.1`。
3. 代码：`git clone` 到 `/var/www/campus-net`；`cd server && npm ci --omit=dev`；`cp .env.example .env` 填密码与 `TOTP_ENC_KEY`；`node scripts/seed.js` 播种两所演示学校与演示账号——**终端会打印超管/校管的 TOTP 绑定密钥，部署者当场用「腾讯身份验证器」小程序绑定留存**。
4. pm2：`pm2 start deploy/ecosystem.config.js && pm2 save && pm2 startup`。
5. nginx：配置软链到 `sites-enabled`，`nginx -t && systemctl reload nginx`。
6. 防火墙：`ufw allow 22,80`（443 待 HTTPS）；**不开放** 3000/3306。
7. 验证：`curl http://127.0.0.1/api/site/home`（未选校返回 SCHOOL_REQUIRED 属预期）；浏览器走完整闭环。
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

单实例：会话在 MySQL、MFA ticket 在内存（单实例约束已注明），无其他内存态依赖。

## 10. 安全设计

| 面 | 措施 |
| --- | --- |
| 密码 | bcryptjs cost 10；不存明文（修正假后端遗留） |
| 注入 | 全部预备语句；dao 是唯一 SQL 出口 |
| 租户隔离 | dao 查询强制 school_id；跨校资源一律 404；文件按校分目录 |
| 会话 | HttpOnly + SameSite=Lax（+HTTPS 后 Secure）；sid 256 位随机；封禁即时踢线 |
| 管理员 MFA | 登录强制 TOTP；两段式 ticket 防「只凭码绕过密码」；`totp_last_step` 防重放；密钥 AES-256-GCM 加密存储；绑定码仅一次性展示 |
| 上传 | 类型白名单 + 1MB 限制 + uuid 文件名（防穿越/覆盖/枚举） |
| XSS | 前端 `esc()` 转义已有；后端只出 JSON，无 HTML 拼接面 |
| 暴力破解 | `/api/auth/*`（含 login/mfa）内存限流（每 IP 每分钟 10 次） |
| 信息泄露 | 统一 errorHandler 不回堆栈；nginx `server_tokens off` |
| 网络 | 仅 nginx 对公网；Express/MySQL 绑 127.0.0.1；DB 专用最小权限账号 |

## 11. 测试策略

- **接口测试**（`server/test/`，node:test + supertest，连 `campus_net_test` 库，每文件 beforeEach 清表重播种）：
  - 选校与隔离：无 Cookie → SCHOOL_REQUIRED；切换学校内容随切；**B 校上下文（游客 Cookie / B 校管会话）取不到 A 校任何内容**（列表/详情/下载/后台/统计全断言）；停用学校内容不可达、登录被拒。
  - auth：注册→pending 登录被拒→校管通过→可登录；驳回删除后同邮箱可重注；封禁拒登；会话过期；限流 429。
  - MFA：学生一步登录；管理员仅账密**不**建会话；错码 401；ticket 过期失效；同一动态码二次使用被拒；重置后旧码失效。
  - 闸门：未登录 401 / 非校管 403 / 校管访问超管接口 403 / 禁言 403，文案精确匹配。
  - exams：上传→pending 本校不可见→审核通过→可见→下载计数 +1；超 1MB 拒绝；非图片走 meta 登记；文件落 `exams/<school_id>/`。
  - posts：发帖→待审→通过→可见；回帖即时；版块/关键词过滤。
  - admin：审核/封禁（封禁后已有会话立即失效）/展示开关/用户审核队列/统计。
- **前端冒烟**：`.workbuddy/smoke-test-dynamic.js` 改造——JSDOM 里 stub 全局 `fetch` 返回固定 JSON，原有 T1–T4 及全链路验收点全部保留，验证门面改造后页面行为不变。
- **手动验收**：部署后完整闭环（选校→注册→后台通过→登录→上传→审核→前台可见→下载→发帖回帖→退出；管理员两段式登录；跨校互相看不见），加 curl 冒烟。

## 12. 实施顺序（供排期，每阶段前端可验）

1. 骨架：server/ 装配 + db + `GET /api/health` + nginx 本机转发跑通。
2. schools + 选校上下文 + auth 全套（注册待审 / 登录 pending 拒绝 / 两段式 MFA / 会话）+ 门面 fetch 化。
3. site/paths/posts 公开读接口（含 school 过滤）+ 门面对接。
4. exams 上传/下载/文件落盘（按校分目录）+ `/uploads/` 静态服务。
5. admin 校管全套（含用户审核队列）+ super 学校管理（建校/停用/任命校管/重置令牌）。
6. seed（两校演示数据）+ 接口测试补全 + 部署文档落地，上云验收。

## 13. 明确不做

高可用/集群、Redis、Docker、JWT、子域名/泛域名多租户路由、对象存储、CDN、个人中心/点赞/收藏（沿用上轮「明确不做」清单）、localStorage 旧数据迁移、找回密码、学生端 MFA、超管直接运营各校内容。
