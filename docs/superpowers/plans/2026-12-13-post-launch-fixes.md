# Post-Launch Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复上线后反馈的 10 项体验问题：下载提示、社区布局、个人中心、审核进度、首页导航、假数据、学校固定、公告详情、后台登录区分、登录页多余链接。

**Architecture:** 先收紧后端学校上下文并补齐「个人资料 / 我的上传 / 我的帖子」接口，再统一前端会话刷新、学校只读显示、移除假指标，最后重排社区、个人中心与登录页。全程不改数据库表结构，下载保持登录要求。

**Tech Stack:** Node 24 + Express 4 + MySQL 8；原生 HTML/CSS/JS（无构建）；后端 `node:test` + supertest；前端 JSDOM 冒烟测试。

**Spec:** `docs/superpowers/specs/2026-12-13-post-launch-fixes-design.md`

## Global Constraints

- **不新增/不修改数据库表结构**；`paths.views`、`exams.downloads`、`exams.likes` 保留字段但不展示。
- 真题下载**保持登录要求**；上传仍需登录。
- 学校固定：登录用户锁定注册学校；游客始终使用默认启用学校（首个），任何页面都不能手动切换。
- 审核未通过只显示状态，不新增驳回理由。
- 个人中心只做资料 + 我的上传 + 我的帖子；不做改密码/头像。
- 保留现有 DOM id 与接口路径，避免不必要的前端回归。
- 所有新增接口沿用 `{ ok:true, data }` / `{ ok:false, message, code? }` 约定。
- 后端测试必须先写失败测试再实现（TDD）；前端用 JSDOM 冒烟测试和线上验收。

## Prerequisites

- 测试库：本机 MySQL 8（README 里的 Docker 命令）监听 `127.0.0.1:3306`，并创建 `campus_net_test` 库；`server/.env.test` 已指向它。
- 若 Docker 未启动，先启动 Docker Desktop 并执行：
  ```bash
  docker run -d --name campus-mysql -p 127.0.0.1:3306:3306 \
    -e MYSQL_ROOT_PASSWORD=rootcampus -e MYSQL_USER=campus_app \
    -e MYSQL_PASSWORD=campus_dev_2026 -e MYSQL_DATABASE=campus_net \
    mysql:8 --character-set-server=utf8mb4 --collation-server=utf8mb4_0900_ai_ci
  docker exec campus-mysql mysql -uroot -prootcampus -e \
    "CREATE DATABASE IF NOT EXISTS campus_net_test CHARACTER SET utf8mb4; \
     GRANT ALL ON campus_net_test.* TO 'campus_app'@'%';"
  ```
- 部署凭据：服务器 SSH 密码 `lele2007` 当前被拒，部署任务前需用户提供新密码或 SSH 密钥。

---

### Task 1: 后端学校上下文固定 + `/api/schools/current`

**Files:**
- Modify: `server/src/middleware/auth.js:34-50`
- Modify: `server/src/routes/schools.js`
- Modify: `server/src/routes/site.js:13-26`
- Test: `server/test/schools.test.js` (replace)
- Test: `server/test/site-paths.test.js` (replace)
- Test: `server/test/isolation.test.js` (replace)

**Interfaces:**
- Consumes: `firstEnabled()` from `server/src/dao/schools.js`; `postsDao.BOARDS`.
- Produces: `GET /api/schools/current` → `{ ok:true, data:{code,name}|null }`; `withSchool` no longer reads `campus_net_school`; `GET /api/site/home` includes `boards: string[]`.

- [ ] **Step 1: 用新测试替换三个测试文件**

`server/test/schools.test.js`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const SID = 's'.repeat(64);
const LOGIN = 'campus_net_sid=' + SID;

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name,email_domain) VALUES
    ('univ','示范大学','campus.edu'), ('demo','演示学院','demo.edu'),
    ('off','停用学校',NULL)`);
  await query(`UPDATE schools SET status='disabled' WHERE code='off'`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (2,'演示生','d@demo.edu',?,'normal')`, [await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,1,NOW() + INTERVAL 1 DAY)`, [SID]);
});

test('学校列表只含启用的', async () => {
  const res = await req.get('/api/schools');
  assert.equal(res.body.ok, true);
  assert.deepEqual(res.body.data.map(s => s.code), ['univ', 'demo']);
});

test('选校接口固定：403 且不写 Cookie', async () => {
  const res = await req.post('/api/schools/select').send({ code: 'demo' });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'SCHOOL_FIXED');
  assert.equal(res.headers['set-cookie'], undefined);
});

test('current：游客返回默认首个启用学校', async () => {
  const res = await req.get('/api/schools/current');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, { code: 'univ', name: '示范大学' });
});

test('current：登录用户返回注册学校', async () => {
  const res = await req.get('/api/schools/current').set('Cookie', LOGIN);
  assert.deepEqual(res.body.data, { code: 'demo', name: '演示学院' });
});

test('游客带选校 Cookie 仍返回默认学校', async () => {
  const res = await req.get('/api/schools/current')
    .set('Cookie', 'campus_net_school=demo');
  assert.equal(res.body.data.code, 'univ');
});
```

`server/test/site-paths.test.js`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';

test.after(teardownPool);

const B_SID = 'b'.repeat(64);
const B_LOGIN = 'campus_net_sid=' + B_SID;

async function seedTwoSchools() {
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校'), ('b','乙校')`);
  for (const s of [1, 2]) {
    await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
      VALUES (?,'作者',?,'x','normal')`, [s, `u${s}@a.c`]);
    await query(`INSERT INTO paths (school_id,name,route,category,views,status,updated)
      VALUES (?,?, '企业微信 → …','教务学习',?, 'online','2026-10-01')`,
      [s, `路径${s}`, 100 * s]);
    await query(`INSERT INTO announcements (school_id,content,order_num) VALUES (?,?,1)`,
      [s, `公告${s}`]);
    await query(`INSERT INTO quick_links (school_id,icon,name,route,order_num,enabled)
      VALUES (?,'📝',?, '企业微信 → …',1,1)`, [s, `入口${s}`]);
    await query(`INSERT INTO categories (school_id,name) VALUES (?,?)`, [s, `分类${s}`]);
    await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status,created_at)
      VALUES (?,'学习交流',?, '正文',?, '作者','approved', NOW())`, [s, `帖子${s}`, s]);
  }
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,2,NOW() + INTERVAL 1 DAY)`, [B_SID]);
}

test.beforeEach(async () => {
  await resetDb();
  await seedTwoSchools();
});

test('游客固定默认学校（首个启用），开屏即有内容', async () => {
  const res = await req.get('/api/site/home');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.paths[0].name, '路径1');
  assert.deepEqual(res.body.data.boards, ['全部', '二手交易', '失物招领', '学习交流']);
});

test('游客带选校 Cookie 也只看默认学校', async () => {
  const res = await req.get('/api/site/home').set('Cookie', 'campus_net_school=b');
  assert.equal(res.body.data.paths[0].name, '路径1');
  assert.deepEqual(res.body.data.announce, ['公告1']);
});

test('登录 B 校用户只看到 B 校内容', async () => {
  const res = await req.get('/api/site/home').set('Cookie', B_LOGIN);
  assert.equal(res.body.data.paths.length, 1);
  assert.equal(res.body.data.paths[0].name, '路径2');
  assert.deepEqual(res.body.data.announce, ['公告2']);
});

test('paths 搜索与分类过滤、离线不显示（默认校）', async () => {
  const res = await req.get('/api/paths?keyword=路径1');
  assert.equal(res.body.data.list.length, 1);
  assert.equal(res.body.data.list[0].name, '路径1');
  const cat = await req.get('/api/paths?category=教务学习');
  assert.equal(cat.body.data.list.length, 1);
  assert.ok(cat.body.data.categories.includes('教务学习'));
  await query(`UPDATE paths SET status='offline' WHERE school_id=1`);
  const off = await req.get('/api/paths');
  assert.equal(off.body.data.list.length, 0);
});

test('默认学校停用 → 游客回落下一个启用学校', async () => {
  await query(`UPDATE schools SET status='disabled' WHERE code='a'`);
  const res = await req.get('/api/site/home');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.paths.length, 1);
  assert.equal(res.body.data.paths[0].name, '路径2');
});
```

`server/test/isolation.test.js`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const ADMIN_A = 'campus_net_sid=' + 'd'.repeat(64);
const STU_A = 'campus_net_sid=' + 'e'.repeat(64);
const STU_B = 'campus_net_sid=' + 'f'.repeat(64);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校'), ('b','乙校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'甲管','adm@a.c',?,'admin','normal'),
           (1,'甲生','stu@a.c',?,'student','normal'),
           (2,'乙生','stu@b.c',?,'student','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES
    (?,1,NOW()+INTERVAL 1 DAY), (?,2,NOW()+INTERVAL 1 DAY), (?,3,NOW()+INTERVAL 1 DAY)`,
    ['d'.repeat(64), 'e'.repeat(64), 'f'.repeat(64)]);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status)
    VALUES (1,'学习交流','甲校帖','x',2,'甲生','approved')`);
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,date)
    VALUES (1,'甲校真题','c','cat',2,'甲生','approved',1,'meta','f',1,'2026-10-01')`);
});

test('B 校学生看不见 A 校帖子与真题（列表/详情/首页聚合）', async () => {
  const posts = await req.get('/api/posts').set('Cookie', STU_B);
  assert.equal(posts.body.data.list.length, 0);
  const post404 = await req.get('/api/posts/1').set('Cookie', STU_B);
  assert.equal(post404.status, 404);
  const exams = await req.get('/api/exams').set('Cookie', STU_B);
  assert.equal(exams.body.data.list.length, 0);
  const home = await req.get('/api/site/home').set('Cookie', STU_B);
  assert.equal(home.body.data.posts.length, 0);
  assert.equal(home.body.data.exams.length, 0);
});

test('B 校学生下载不到 A 校真题资源（404）', async () => {
  const res = await req.post('/api/exams/1/download').set('Cookie', STU_B);
  assert.equal(res.status, 404);
});

test('登录用户学校上下文锁定本校（忽略选校 Cookie）', async () => {
  const res = await req.get('/api/site/home')
    .set('Cookie', `campus_net_school=b; ${STU_A}`);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.posts.length, 1);
  assert.equal(res.body.data.posts[0].title, '甲校帖');
});

test('A 校管的后台统计只统计 A 校', async () => {
  const stats = await req.get('/api/admin/stats').set('Cookie', ADMIN_A);
  assert.equal(stats.body.data.posts, 1);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd server && node --env-file=.env.test --test-concurrency=1 --test test/schools.test.js test/site-paths.test.js test/isolation.test.js`

Expected: `GET /api/schools/current` 404；`POST /api/schools/select` 返回 200 而不是 403；游客选校 Cookie 仍生效导致隔离测试失败。

- [ ] **Step 3: 修改 `server/src/middleware/auth.js` 的 `withSchool`**

把整个 `withSchool` 替换为：

```js
export async function withSchool(req, res, next) {
  try {
    if (req.user) {
      if (req.user.role === 'super') { req.school = null; return next(); }
      req.school = { id: req.user.school_id, code: req.user.school_code,
                     name: req.user.school_name };
      return next();
    }
    /* 游客：固定默认启用学校，忽略 campus_net_school Cookie */
    const s = await firstEnabled();
    req.school = s ? { id: s.id, code: s.code, name: s.name } : null;
    next();
  } catch (e) { next(e); }
}
```

把顶部 import 改为：

```js
import { firstEnabled } from '../dao/schools.js';
```

- [ ] **Step 4: 修改 `server/src/routes/schools.js`**

```js
import { Router } from 'express';
import { listEnabled } from '../dao/schools.js';

export const schoolsRouter = Router();

schoolsRouter.get('/', async (req, res, next) => {
  try { res.json({ ok: true, data: await listEnabled() }); }
  catch (e) { next(e); }
});

/* 当前学校：登录用户为注册学校；游客为默认启用学校。只读。 */
schoolsRouter.get('/current', (req, res) => {
  res.json({ ok: true, data: req.school
    ? { code: req.school.code, name: req.school.name } : null });
});

/* 兼容旧客户端：学校由注册信息决定，不允许手动切换 */
schoolsRouter.post('/select', (req, res) => {
  res.status(403).json({ ok: false, code: 'SCHOOL_FIXED',
    message: '学校由注册信息决定，不能切换' });
});
```

- [ ] **Step 5: 修改 `server/src/routes/site.js` 的 `/home` 响应**

在 `posts: ...` 之后增加：

```js
      posts: (await postsDao.listApproved(sid)).map(p => postRow(p, p.replies)),
      boards: ['全部'].concat(postsDao.BOARDS)
```

- [ ] **Step 6: 运行测试确认通过**

Run: `cd server && node --env-file=.env.test --test-concurrency=1 --test test/schools.test.js test/site-paths.test.js test/isolation.test.js`

Expected: 全部 PASS。

- [ ] **Step 7: 提交**

```bash
git add server/src/middleware/auth.js server/src/routes/schools.js server/src/routes/site.js \
  server/test/schools.test.js server/test/site-paths.test.js server/test/isolation.test.js
git commit -m "后端：学校上下文固定 + 学校只读接口"
```

---

### Task 2: 后端个人资料 + 我的上传/帖子

**Files:**
- Modify: `server/src/dao/users.js`
- Modify: `server/src/dao/exams.js`
- Modify: `server/src/dao/posts.js`
- Modify: `server/src/routes/auth.js`
- Modify: `server/src/routes/exams.js`
- Modify: `server/src/routes/posts.js`
- Test: `server/test/profile.test.js` (create)
- Test: `server/test/mine.test.js` (create)

**Interfaces:**
- Produces:
  - `profileUser(u)` → `{ id, nickname, email, name, sid, college, degree, year, role, status, school }`
  - `updateProfile(id, d)` → `Promise<void>`
  - `GET/PUT /api/auth/profile`
  - `GET /api/exams/mine` → `examRow[]`
  - `GET /api/posts/mine` → `postRow[]`
- Route order: `GET /api/posts/mine` **必须注册在** `GET /api/posts/:id` 之前；`GET /api/exams/mine` 注册在 `GET /api/exams/:id/download` 之前。

- [ ] **Step 1: 写失败测试**

`server/test/profile.test.js`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { authLimiter } from '../src/routes/auth.js';

test.after(teardownPool);

const SID = 'p'.repeat(64);
const LOGIN = 'campus_net_sid=' + SID;

test.beforeEach(async () => {
  authLimiter.reset();
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users
    (school_id,nickname,email,password_hash,name,sid,college,degree,year,status)
    VALUES (1,'小王','w@a.c',?,'王五','2024001','计算机学院','本科','2024','normal')`,
    [await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,1,NOW() + INTERVAL 1 DAY)`, [SID]);
});

test('profile 需要登录', async () => {
  assert.equal((await req.get('/api/auth/profile')).status, 401);
});

test('profile 返回资料与学校', async () => {
  const res = await req.get('/api/auth/profile').set('Cookie', LOGIN);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.name, '王五');
  assert.equal(res.body.data.sid, '2024001');
  assert.equal(res.body.data.school.name, '甲校');
  assert.equal(res.body.data.email, 'w@a.c');
});

test('profile 可更新白名单字段，邮箱/学校不可改', async () => {
  const res = await req.put('/api/auth/profile').set('Cookie', LOGIN)
    .send({ nickname: '新昵称', name: '王六', sid: '2024002', college: '软件学院',
      degree: '硕士', year: '2023', email: 'hack@x.c', school_id: 999 });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.nickname, '新昵称');
  const [u] = await query(
    `SELECT nickname,name,sid,college,degree,year,email,school_id FROM users WHERE id=1`);
  assert.equal(u[0].name, '王六');
  assert.equal(u[0].email, 'w@a.c');
  assert.equal(u[0].school_id, 1);
});

test('profile 校验昵称、年份和空更新', async () => {
  const bad = await req.put('/api/auth/profile').set('Cookie', LOGIN).send({ nickname: 'x' });
  assert.equal(bad.status, 400);
  const badYear = await req.put('/api/auth/profile').set('Cookie', LOGIN).send({ year: '24' });
  assert.equal(badYear.status, 400);
  const empty = await req.put('/api/auth/profile').set('Cookie', LOGIN).send({});
  assert.equal(empty.status, 400);
});
```

`server/test/mine.test.js`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const U1 = 'campus_net_sid=' + '1'.repeat(64);
const U2 = 'campus_net_sid=' + '2'.repeat(64);
const SU = 'campus_net_sid=' + '3'.repeat(64);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status) VALUES
    (1,'甲一','u1@a.c',?,'student','normal'),
    (1,'甲二','u2@a.c',?,'student','normal'),
    (NULL,'超管','su@x.c',?,'super','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES
    (?,1,NOW()+INTERVAL 1 DAY), (?,2,NOW()+INTERVAL 1 DAY), (?,3,NOW()+INTERVAL 1 DAY)`,
    ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64)]);
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,date) VALUES
    (1,'一待审','c','cat',1,'甲一','pending',0,'meta','f',1,'2026-10-01'),
    (1,'一通过','c','cat',1,'甲一','approved',1,'meta','f',1,'2026-10-02'),
    (1,'一驳回','c','cat',1,'甲一','rejected',0,'meta','f',1,'2026-10-03'),
    (1,'二通过','c','cat',2,'甲二','approved',1,'meta','f',1,'2026-10-04')`);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status,created_at) VALUES
    (1,'学习交流','一待审帖','x',1,'甲一','pending','2026-10-01 10:00:00'),
    (1,'学习交流','一发布帖','x',1,'甲一','approved','2026-10-02 10:00:00'),
    (1,'学习交流','一下架帖','x',1,'甲一','banned','2026-10-03 10:00:00'),
    (1,'学习交流','二发布帖','x',2,'甲二','approved','2026-10-04 10:00:00')`);
});

test('exams/mine 只返回本人全部状态，按日期倒序', async () => {
  const res = await req.get('/api/exams/mine').set('Cookie', U1);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(e => e.title), ['一驳回', '一通过', '一待审']);
  assert.deepEqual(res.body.data.map(e => e.status), ['rejected', 'approved', 'pending']);
  const other = await req.get('/api/exams/mine').set('Cookie', U2);
  assert.deepEqual(other.body.data.map(e => e.title), ['二通过']);
});

test('exams/mine 未登录 401；超管无学校返回空数组', async () => {
  assert.equal((await req.get('/api/exams/mine')).status, 401);
  const su = await req.get('/api/exams/mine').set('Cookie', SU);
  assert.equal(su.status, 200);
  assert.deepEqual(su.body.data, []);
});

test('posts/mine 只返回本人全部状态，按时间倒序', async () => {
  const res = await req.get('/api/posts/mine').set('Cookie', U1);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(p => p.title), ['一下架帖', '一发布帖', '一待审帖']);
  assert.deepEqual(res.body.data.map(p => p.status), ['banned', 'approved', 'pending']);
  const other = await req.get('/api/posts/mine').set('Cookie', U2);
  assert.deepEqual(other.body.data.map(p => p.title), ['二发布帖']);
});

test('posts/mine 未登录 401；超管无学校返回空数组', async () => {
  assert.equal((await req.get('/api/posts/mine')).status, 401);
  const su = await req.get('/api/posts/mine').set('Cookie', SU);
  assert.equal(su.status, 200);
  assert.deepEqual(su.body.data, []);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd server && node --env-file=.env.test --test-concurrency=1 --test test/profile.test.js test/mine.test.js`

Expected: `/api/auth/profile`、`/api/exams/mine`、`/api/posts/mine` 均 404。

- [ ] **Step 3: 在 `server/src/dao/users.js` 增加资料函数**

在文件末尾追加：

```js
/* 个人中心：可编辑字段与只读上下文的合并视图 */
export function profileUser(u) {
  return { id: u.id, nickname: u.nickname, email: u.email, name: u.name || '',
    sid: u.sid || '', college: u.college || '', degree: u.degree || '',
    year: u.year || '', role: u.role,
    status: STATUS_CN[u.status_db] || STATUS_CN[u.status],
    school: u.school_code ? { code: u.school_code, name: u.school_name } : null };
}

/* 自改资料：只允许 nickname/name/sid/college/degree/year */
export async function updateProfile(id, d) {
  const fields = [], vals = [];
  for (const k of ['nickname', 'name', 'sid', 'college', 'degree', 'year']) {
    if (d[k] !== undefined) { fields.push(`${k}=?`); vals.push(d[k]); }
  }
  if (!fields.length) return;
  vals.push(id);
  await query(`UPDATE users SET ${fields.join(', ')} WHERE id=?`, vals);
}
```

- [ ] **Step 4: 在 `server/src/dao/exams.js` 增加 `listMine`**

```js
export async function listMine(schoolId, uploaderId) {
  if (!schoolId) return [];
  const [rows] = await query(
    `SELECT * FROM exams WHERE school_id=? AND uploader_id=?
     ORDER BY date DESC, id DESC`, [schoolId, uploaderId]);
  return rows;
}
```

- [ ] **Step 5: 在 `server/src/dao/posts.js` 增加 `listMine`**

```js
export async function listMine(schoolId, authorId) {
  if (!schoolId) return [];
  const [rows] = await query(
    `SELECT * FROM posts WHERE school_id=? AND author_id=?
     ORDER BY created_at DESC, id DESC`, [schoolId, authorId]);
  return rows;
}
```

- [ ] **Step 6: 在 `server/src/routes/auth.js` 增加资料接口**

顶部 import 改为：

```js
import { requireLogin } from '../middleware/auth.js';
import { pubUser, findUserWithContext, findByEmail, createUser, emailExists,
         updateTotpStep, profileUser, updateProfile } from '../dao/users.js';
```

在 `/me` 路由之后增加：

```js
authRouter.get('/profile', requireLogin, (req, res) => {
  res.json({ ok: true, data: profileUser(req.user) });
});

authRouter.put('/profile', requireLogin, async (req, res, next) => {
  try {
    const src = req.body || {};
    const d = {};
    if (src.nickname !== undefined) {
      const v = String(src.nickname).trim();
      if (v.length < 2 || v.length > 16)
        return res.status(400).json({ ok: false, message: '昵称需要 2～16 个字符' });
      d.nickname = v;
    }
    for (const [key, max] of [['name', 50], ['sid', 20], ['college', 50]]) {
      if (src[key] !== undefined) {
        const v = String(src[key]).trim();
        if (v.length > max)
          return res.status(400).json({ ok: false, message: `${key} 过长` });
        d[key] = v;
      }
    }
    if (src.degree !== undefined) {
      const v = String(src.degree).trim();
      if (v && ['本科', '硕士', '博士'].indexOf(v) < 0)
        return res.status(400).json({ ok: false, message: '学历不合法' });
      d.degree = v;
    }
    if (src.year !== undefined) {
      const v = String(src.year).trim();
      if (v && !/^\d{4}$/.test(v))
        return res.status(400).json({ ok: false, message: '入学年份需为 4 位数字' });
      d.year = v;
    }
    if (!Object.keys(d).length)
      return res.status(400).json({ ok: false, message: '没有可更新的字段' });
    await updateProfile(req.user.id, d);
    const user = await findUserWithContext(req.user.id);
    res.json({ ok: true, data: profileUser(user) });
  } catch (e) { next(e); }
});
```

- [ ] **Step 7: 在 `server/src/routes/exams.js` 增加 `GET /mine`**

放在 `GET /` 之后、`POST /:id/download` 之前：

```js
examsRouter.get('/mine', requireLogin, async (req, res, next) => {
  try {
    const rows = req.school ? await dao.listMine(req.school.id, req.user.id) : [];
    res.json({ ok: true, data: rows.map(examRow) });
  } catch (e) { next(e); }
});
```

- [ ] **Step 8: 在 `server/src/routes/posts.js` 增加 `GET /mine`**

**必须放在 `GET /:id` 之前**（否则 `mine` 会被当成 id）：

```js
postsRouter.get('/mine', requireLogin, async (req, res, next) => {
  try {
    const rows = req.school ? await dao.listMine(req.school.id, req.user.id) : [];
    res.json({ ok: true, data: rows.map(p => postRow(p, [])) });
  } catch (e) { next(e); }
});
```

- [ ] **Step 9: 运行测试确认通过**

Run: `cd server && node --env-file=.env.test --test-concurrency=1 --test test/profile.test.js test/mine.test.js`

Expected: 全部 PASS。

- [ ] **Step 10: 提交**

```bash
git add server/src/dao/users.js server/src/dao/exams.js server/src/dao/posts.js \
  server/src/routes/auth.js server/src/routes/exams.js server/src/routes/posts.js \
  server/test/profile.test.js server/test/mine.test.js
git commit -m "后端：个人资料与我的上传/帖子接口"
```

---

### Task 3: 后端列表排序改为日期/更新时间

**Files:**
- Modify: `server/src/dao/exams.js:3-10`
- Modify: `server/src/dao/paths.js:3-10`
- Test: `server/test/exams.test.js` (append)
- Test: `server/test/site-paths.test.js` (append)

**Interfaces:**
- Consumes: 现有 `GET /api/exams`、`GET /api/paths`。
- Produces: 真题按 `date DESC, id DESC`；路径按 `updated DESC, id DESC`。

- [ ] **Step 1: 追加失败测试**

在 `server/test/exams.test.js` 末尾追加：

```js
test('列表按日期倒序，而不是下载量', async () => {
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
      status,visible,file_kind,file_name,file_size,downloads,date)
    VALUES (1,'旧卷','c','高数',1,'王','approved',1,'meta','f',1,999,'2026-10-01'),
           (1,'新卷','c','高数',1,'王','approved',1,'meta','f',1,0,'2026-10-02')`);
  const res = await req.get('/api/exams').set('Cookie', SCHOOL);
  assert.deepEqual(res.body.data.list.map(e => e.title), ['新卷', '旧卷']);
});
```

在 `server/test/site-paths.test.js` 末尾追加：

```js
test('路径按更新时间倒序，而不是浏览量', async () => {
  await query(`INSERT INTO paths (school_id,name,route,category,views,status,updated)
    VALUES (1,'旧路径','x','教务学习',999,'online','2026-09-01'),
           (1,'新路径','x','教务学习',0,'online','2026-10-01')`);
  const res = await req.get('/api/paths');
  assert.deepEqual(res.body.data.list.map(p => p.name), ['新路径', '路径1', '旧路径']);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd server && node --env-file=.env.test --test-concurrency=1 --test test/exams.test.js test/site-paths.test.js`

Expected: 两条排序测试 FAIL（当前按 downloads/views）。

- [ ] **Step 3: 改排序 SQL**

`server/src/dao/exams.js` 的 `listApproved`：

```js
     ORDER BY date DESC, id DESC`,
```

替换原来的 `ORDER BY downloads DESC`。

`server/src/dao/paths.js` 的 `listOnline`：

```js
     ORDER BY updated DESC, id DESC`,
```

替换原来的 `ORDER BY views DESC`。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd server && node --env-file=.env.test --test-concurrency=1 --test test/exams.test.js test/site-paths.test.js`

Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add server/src/dao/exams.js server/src/dao/paths.js server/test/exams.test.js server/test/site-paths.test.js
git commit -m "后端：真题与路径按时间排序，不再依赖假指标"
```

---

### Task 4: 前端会话刷新 + 学校只读徽标 + API 门面

**Files:**
- Modify: `js/api.js:49-100,127-175`
- Modify: `js/auth.js` (replace whole file)
- Modify: `index.html:33-39`
- Modify: `js/app.js:8-15,117-145,231-255`
- Modify: `css/style.css` (append new classes)
- Test: `.workbuddy/smoke-test-dynamic.js` (defaults + guest assertion)

**Interfaces:**
- Consumes: Task 1 的 `GET /api/schools/current`；Task 2 的 `/api/auth/profile`、`/api/exams/mine`、`/api/posts/mine`。
- Produces:
  - `api.schools.current()`
  - `api.auth.profile()` / `api.auth.updateProfile(data)`
  - `api.exams.mine()` / `api.posts.mine()`
  - `Auth.ready()`；`Auth.mountNavbar()` 返回 `me` 的 Promise
  - 页面所有 `[data-school-badge]` 只读学校名；登录导航出现“个人中心”。

- [ ] **Step 1: 更新冒烟测试的默认路由与会话**

在 `.workbuddy/smoke-test-dynamic.js` 的 `makeDom` 中，把 `defaults` 替换为：

```js
  const defaults = [
    { m: 'GET', p: '/api/schools', body: { ok: true, data: [
      { code: 'univ', name: '示范大学' }, { code: 'demo', name: '演示学院' }] } },
    { m: 'GET', p: '/api/schools/current', body: { ok: true,
      data: { code: 'univ', name: '示范大学' } } },
    { m: 'GET', p: '/api/auth/me', body: extra && extra.session
      ? { ok: true, data: extra.session } : { ok: true, data: null } }
  ];
```

把末尾游客断言替换为：

```js
  check('游客导航栏只显示学校，不再有切换器',
    !gd.getElementById('schoolSwitch') && !!gd.querySelector('.school-badge'));
```

- [ ] **Step 2: 运行冒烟测试，确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 游客断言失败（仍有 `#schoolSwitch`），登录用户导航暂无“个人中心”。

- [ ] **Step 3: 在 `js/api.js` 增加门面方法**

`api.schools` 改为：

```js
  api.schools = {
    list: function () { return http('GET', '/schools'); },
    current: function () { return http('GET', '/schools/current'); }
  };
```

`api.auth` 中在 `me` 之后增加：

```js
    profile: function () { return http('GET', '/auth/profile'); },
    updateProfile: function (d) { return http('PUT', '/auth/profile', d); }
```

`api.exams` 中在 `download` 之后增加：

```js
    mine: function () { return http('GET', '/exams/mine'); }
```

`api.posts` 中在 `reply` 之后增加：

```js
    mine: function () { return http('GET', '/posts/mine'); }
```

- [ ] **Step 4: 替换 `js/auth.js`**

```js
/* ============================================================
   校园网 2.0 —— 全站会话助手（学校只读版）
   登录态：服务端 Cookie 会话为事实；localStorage 仅是缓存视图。
   页面加载时 mountNavbar() 会调用 /api/auth/me 刷新缓存。
   ============================================================ */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var schoolPromise = null;

  function setBadges(name) {
    Array.prototype.forEach.call(
      global.document.querySelectorAll('[data-school-badge]'),
      function (el) { el.textContent = '🏫 ' + (name || '校园网'); });
  }

  function fillSchoolBadges(u) {
    if (u && u.school) { setBadges(u.school.name); return; }
    if (!schoolPromise) schoolPromise = global.api.schools.current();
    schoolPromise.then(function (res) {
      setBadges(res && res.ok && res.data ? res.data.name : '');
    });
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

    /* 先渲染缓存视图，再用 /api/auth/me 刷新并重绘；返回 me 的 Promise */
    mountNavbar: function () {
      renderNavbar();
      Auth._ready = global.api.auth.me().then(function (res) {
        renderNavbar();
        return res;
      });
      return Auth._ready;
    },

    ready: function () { return Auth._ready || Promise.resolve(); },

    mountUserCard: function (u) {
      var btn = global.document.querySelector('.user-card a.btn');
      if (!btn) return;
      var card = btn.parentNode;
      var name = global.document.querySelector('.user-card .user-name');
      var sub = global.document.querySelector('.user-card .user-sub');
      var logout = card.querySelector('.user-card-logout');
      if (u) {
        if (name) name.textContent = '你好，' + u.nickname;
        if (sub) sub.textContent = (u.school ? u.school.name + ' · ' : '') +
          '登录后可上传真题、发帖交流';
        btn.textContent = '进入个人中心';
        btn.setAttribute('href', 'profile.html');
        btn.onclick = null;
        if (!logout) {
          logout = global.document.createElement('a');
          logout.className = 'user-card-logout';
          logout.href = '#';
          logout.textContent = '退出登录';
          logout.onclick = function (e) {
            e.preventDefault();
            global.api.auth.logout().then(function () { global.location.reload(); });
          };
          card.appendChild(logout);
        }
      } else {
        btn.textContent = '立即登录';
        btn.setAttribute('href', Auth.loginUrl('index.html'));
        btn.onclick = null;
        if (logout) logout.remove();
      }
    }
  };

  function renderNavbar() {
    var slots = global.document.querySelectorAll('[data-auth-slot]');
    var u = Auth.current();
    Array.prototype.forEach.call(slots, function (slot) {
      if (u) {
        var schoolTag = u.school ? '（' + esc(u.school.name) + '）' : '';
        slot.innerHTML =
          '<span class="auth-hello">你好，' + esc(u.nickname) + schoolTag + '</span>' +
          '<a href="profile.html" class="btn btn-outline">个人中心</a>' +
          '<button type="button" class="btn btn-outline" id="authLogout">退出</button>';
        slot.querySelector('#authLogout').onclick = function () {
          global.api.auth.logout().then(function () { global.location.reload(); });
        };
      } else {
        var hasHeaderBadge = !!global.document.querySelector(
          '.school-select [data-school-badge]');
        slot.innerHTML =
          (hasHeaderBadge ? '' : '<span class="school-badge" data-school-badge>🏫 …</span>') +
          '<a href="' + Auth.loginUrl() + '" class="btn btn-outline">注册 / 登录</a>';
      }
    });
    fillSchoolBadges(u);
    Auth.mountUserCard(u);
  }

  global.Auth = Auth;
})(window);
```

- [ ] **Step 5: `index.html` 删除学校下拉，改只读徽标**

把 `<div class="school-select">…</div>` 整块替换为：

```html
      <div class="school-select">
        <span class="school-badge" data-school-badge>🏫 加载中…</span>
      </div>
```

- [ ] **Step 6: `js/app.js` 移除学校切换，使用动态版块**

顶部 `state` 增加 `boards`：

```js
  var state = {
    keyword: '', board: '全部',
    boards: ['全部', '二手交易', '失物招领', '学习交流'],
    announce: [], quick: [], categories: [],
    paths: [], exams: [], posts: []
  };
```

删除 `var BOARDS = [...]` 这一行。

`renderPosts()` 中改为使用 `state.boards`：

```js
  function renderPosts() {
    document.getElementById('boardTabs').innerHTML = state.boards.map(function (b) {
      return '<button type="button" class="board-tab' + (b === state.board ? ' active' : '') + '">' + b + '</button>';
    }).join('');
```

删除 `SCHOOL_KEY`、整个 `bindSchool()` 函数，以及启动段里的 `bindSchool();`。

在 `api.site.home().then(...)` 中增加：

```js
    state.boards = res.data.boards && res.data.boards.length ? res.data.boards : state.boards;
```

- [ ] **Step 7: CSS 增加徽标与用户卡退出链接**

在 `css/style.css` 末尾追加：

```css
/* 学校只读徽标 */
.school-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--side-bg);
  color: var(--primary-deep);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

/* 首页用户卡的退出链接 */
.user-card-logout {
  display: block;
  margin-top: 10px;
  text-align: center;
  font-size: 12.5px;
  color: var(--text-light);
}
.user-card-logout:hover { color: var(--primary-deep); }
```

- [ ] **Step 8: 运行冒烟测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 全部通过；游客导航只有 `.school-badge`，无 `#schoolSwitch`。

- [ ] **Step 9: 提交**

```bash
git add js/api.js js/auth.js js/app.js index.html css/style.css .workbuddy/smoke-test-dynamic.js
git commit -m "前端：会话刷新 + 学校只读显示 + 个人中心入口"
```

---

### Task 5: 移除假指标 + 下载/meta 状态

**Files:**
- Modify: `js/app.js`（路径/真题渲染）
- Modify: `js/paths.js:34-59`
- Modify: `js/exams.js:76-163,198-229`
- Modify: `js/admin.js:331-382,415-440`
- Modify: `exams.html:77,95`
- Test: `.workbuddy/smoke-test-dynamic.js`（新增无指标断言）

**Interfaces:**
- Consumes: Task 3 的排序；Task 4 的 `Auth.ready()`。
- Produces: 前台不再出现 `🔥/⬇/👍` 指标；meta 下载按钮禁用；上传成功提示带个人中心链接。

- [ ] **Step 1: 冒烟测试新增失败断言**

在 `.workbuddy/smoke-test-dynamic.js` 的真题页渲染后增加：

```js
  check('真题页不再展示下载量/点赞数',
    ed.body.textContent.indexOf('⬇ ') < 0 && ed.body.textContent.indexOf('👍') < 0);
```

在首页渲染后增加：

```js
  check('首页不再展示浏览热度/下载量/点赞数',
    hd.body.textContent.indexOf('🔥') < 0 &&
    hd.body.textContent.indexOf('⬇ ') < 0 &&
    hd.body.textContent.indexOf('👍') < 0);
```

删除旧的「游客导航栏有学校切换器」断言（Task 4 已替换）。

- [ ] **Step 2: 运行冒烟测试确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 新断言失败（页面仍含 `🔥/⬇/👍`）。

- [ ] **Step 3: 修改 `js/app.js` 的路径/真题渲染**

`renderPaths` 替换为：

```js
  function renderPaths() {
    var list = state.paths
      .filter(function (p) { return match(state.keyword, [p.name, p.route]); })
      .slice(0, 5);

    document.getElementById('pathList').innerHTML = list.length
      ? list.map(function (p) {
          return '<li><a class="mini-item" href="paths.html">' +
                 '<span class="mini-main">' +
                   '<span class="mini-title">' + esc(p.name) + '</span>' +
                   '<span class="mini-sub">' + esc(p.route) + '</span>' +
                 '</span>' +
                 '<span class="mini-extra">' + esc(p.category || '') + '</span>' +
                 '</a></li>';
        }).join('')
      : '<li class="mini-empty">暂无匹配的路径</li>';
  }
```

`renderExams` 替换为：

```js
  function renderExams() {
    var list = state.exams
      .filter(function (e) { return match(state.keyword, [e.course, e.title, e.category, e.term]); })
      .slice(0, 5);

    document.getElementById('examList').innerHTML = list.length
      ? list.map(function (e) {
          return '<li><a class="mini-item" href="exams.html">' +
                 '<span class="mini-main">' +
                   '<span class="tag ' + catClass(e.category) + '">' + esc(e.course || e.category) + '</span>' +
                   '<span class="mini-sub">' + esc(e.term) + ' · ' + esc(e.uploader) + '</span>' +
                 '</span>' +
                 '<span class="mini-extra">' + (e.file && e.file.kind === 'image' ? '可下载' : '仅登记') + '</span>' +
                 '</a></li>';
        }).join('')
      : '<li class="mini-empty">暂无匹配的资源</li>';

    document.getElementById('examCats').innerHTML = state.categories.slice(0, 6).map(function (c) {
      return '<a href="exams.html" class="tag ' + catClass(c) + '">' + esc(c) + '</a>';
    }).join('');
  }
```

- [ ] **Step 4: 修改 `js/paths.js` 的 `renderList`**

把 `path-side` 整块替换为：

```js
               '<div class="path-side">' +
                 '<span>更新 ' + esc(p.updated || '') + '</span>' +
               '</div>' +
```

- [ ] **Step 5: 修改 `js/exams.js` 的列表与详情**

`renderGrid` 的 `exam-foot` 替换为：

```js
               '<div class="exam-foot">' +
                 '<span>' + esc(e.uploader) + ' 上传</span>' +
                 '<span>' + (e.file && e.file.kind === 'image' ? '图片可下载' : '仅登记') + '</span>' +
               '</div>' +
```

`openDetail` 中 `examMeta` 替换为：

```js
    document.getElementById('examMeta').innerHTML =
      '<span class="tag ' + catClass(e.category) + '">' + esc(e.category) + '</span>' +
      '<span>' + esc(e.term) + '</span><span>' + esc(e.uploader) + ' 上传</span>' +
      '<span>' + (e.file && e.file.kind === 'image' ? '图片可下载' : '仅登记') + '</span>';
```

在 `openDetail` 末尾（`classList.add('show')` 后）调用：

```js
    syncDownloadButton(e);
```

把原来的下载按钮 `onclick` 整块替换为以下函数与调用：

```js
  function syncDownloadButton(e) {
    var btn = document.getElementById('downloadBtn');
    if (!btn) return;
    if (!e || !e.file || e.file.kind !== 'image') {
      btn.disabled = true;
      btn.className = 'btn btn-outline btn-block';
      btn.textContent = '仅登记 · 暂无可下载文件';
      btn.onclick = null;
      return;
    }
    btn.disabled = false;
    btn.className = 'btn btn-primary btn-block';
    if (!Auth.current()) {
      btn.textContent = '登录后下载';
      btn.onclick = function () { location.href = Auth.loginUrl('exams.html'); };
      return;
    }
    btn.textContent = '下载';
    btn.onclick = doDownload;
  }

  function doDownload() {
    if (!state.current) return;
    var btn = document.getElementById('downloadBtn');
    btn.disabled = true;
    btn.textContent = '获取中…';
    api.exams.download(state.current.id).then(function (res) {
      if (!res.ok) {
        if (res.message === '请先登录') {
          api.cache.clear();
          location.href = Auth.loginUrl('exams.html');
          return;
        }
        showFail('examFail', res.message);
        syncDownloadButton(state.current);
        return;
      }
      var f = res.data.file;
      if (f.kind === 'image' && f.dataUrl) {
        var a = document.createElement('a');
        a.href = f.dataUrl;
        a.download = f.name || (res.data.title + '.png');
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        showFail('examFail', '该资源仅登记了文件信息，暂不提供文件内容');
      }
      syncDownloadButton(state.current);
    });
  }
```

最后把 `js/exams.js` 启动段：

```js
  Auth.mountNavbar();
  fetchList();
```

改为：

```js
  Auth.mountNavbar().then(function () {
    if (state.current) syncDownloadButton(state.current);
  });
  fetchList();
```

- [ ] **Step 6: 修改上传成功提示**

`exams.html` 的上传弹层在 `#uploadFail` 后增加：

```html
          <p class="form-success" id="uploadTip"></p>
```

`exams.html` 的下载按钮初始文案改为：

```html
        <button type="button" class="btn btn-primary btn-block" id="downloadBtn">下载</button>
```

`js/exams.js` 打开上传弹层时清空提示：

```js
  document.getElementById('uploadBtn').onclick = function () {
    if (!Auth.requireLogin()) return;
    document.getElementById('uploadFail').classList.remove('show');
    document.getElementById('uploadTip').classList.remove('show');
    document.getElementById('uploadModal').classList.add('show');
  };
```

上传成功分支替换为：

```js
      if (!res.ok) { showFail('uploadFail', res.message); return; }
      document.getElementById('uploadTip').innerHTML = '✅ ' + esc(res.data.message) +
        '。可在 <a href="profile.html">个人中心 → 我的上传</a> 查看审核进度。';
      document.getElementById('uploadTip').classList.add('show');
      document.getElementById('uploadForm').reset();
      state.pendingFile = null;
      document.getElementById('fileHint').textContent = FILE_HINT_DEFAULT;
      fetchList();
```

- [ ] **Step 7: 修改 `js/admin.js` 去掉假指标**

`viewPaths`：
- 删除 `.sort(function (a, b) { return (b.views || 0) - (a.views || 0); });`
- 删除 `<td>' + esc(p.views) + '</td>' +` 这一行。
- 删除表头 `<th style="width:70px">浏览</th>`。
- `emptyRow(7)` 改为 `emptyRow(6)`。

`pathForm`：
- 删除字段 `{ key: 'views', label: '浏览热度', type: 'number', def: 0 },`。
- 删除 `d.views = Number(d.views) || 0;`。

`viewExams`：
- 删除 `<td class="cell-sub">⬇ ' + esc(e.downloads) + '<br>👍 ' + esc(e.likes) + '</td>' +`。
- 删除表头 `<th style="width:80px">数据</th>`。
- `emptyRow(8)` 改为 `emptyRow(7)`。

- [ ] **Step 8: 运行冒烟测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 全部通过；页面无 `🔥/⬇/👍`。

- [ ] **Step 9: 提交**

```bash
git add js/app.js js/paths.js js/exams.js js/admin.js exams.html .workbuddy/smoke-test-dynamic.js
git commit -m "前台/后台：移除假指标，明确仅登记与下载状态"
```

---

### Task 6: 首页导航页面化 + 公告详情

**Files:**
- Modify: `index.html:21-26,49-77,100-141`
- Modify: `js/app.js:57-71,147-155`
- Modify: `css/style.css`（公告弹层/滚动边距）
- Test: `.workbuddy/smoke-test-dynamic.js`（导航 href、公告点击）

**Interfaces:**
- Consumes: Task 4 的 `state.boards`、Task 5 的公告数据。
- Produces: 顶部导航指向 `paths.html/exams.html/community.html`；公告卡可点开详情；`#sections` 滚动不被吸顶遮挡。

- [ ] **Step 1: 冒烟测试新增失败断言**

在首页渲染检查之后增加：

```js
  check('首页顶部导航指向独立页面',
    !!hd.querySelector('.nav-links a[href="exams.html"]') &&
    !!hd.querySelector('.nav-links a[href="paths.html"]') &&
    !!hd.querySelector('.nav-links a[href="community.html"]'));
  const annCard = hd.querySelector('.ann-card');
  if (annCard) { annCard.click(); await sleep(30); }
  check('公告卡可点击并打开详情',
    !!hd.getElementById('announceModal') &&
    hd.getElementById('announceModal').classList.contains('show') &&
    hd.getElementById('announceModalBody').textContent.indexOf('公告一') > -1);
```

- [ ] **Step 2: 运行冒烟测试确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 导航仍是锚点；公告点击无弹层。

- [ ] **Step 3: 修改 `index.html` 导航与 Banner**

顶部导航替换为：

```html
      <nav class="nav-links">
        <a href="index.html" class="active">首页</a>
        <a href="paths.html">企微路径</a>
        <a href="exams.html">真题资源</a>
        <a href="community.html">校园社区</a>
      </nav>
```

Banner：
- 第 1 张的 `<span class="banner-btn">开始浏览 ↓</span>` 改为 `<a class="banner-btn" href="#sections">开始浏览 ↓</a>`。
- 第 2 张 `href="#panel-exam"` 改为 `href="exams.html"`。
- 第 3 张 `href="#panel-post"` 改为 `href="community.html"`。

给三大板块的 `<section class="section section-main">` 增加 id：

```html
    <section class="section section-main" id="sections">
```

在 `</main>` 前、页面底部增加公告弹层：

```html
  <div class="sheet-modal" id="announceModal">
    <div class="sheet-card">
      <div class="sheet-head">
        <h3 id="announceModalTitle">最新公告</h3>
        <button type="button" class="sheet-close" data-close="announceModal">×</button>
      </div>
      <div id="announceModalBody" class="announce-detail"></div>
    </div>
  </div>
```

- [ ] **Step 4: 修改 `js/app.js` 公告渲染与弹层**

`renderAnnounce` 替换为：

```js
  function openAnnounce(title, html) {
    document.getElementById('announceModalTitle').textContent = title;
    document.getElementById('announceModalBody').innerHTML = html;
    document.getElementById('announceModal').classList.add('show');
  }

  function renderAnnounce() {
    var box = document.getElementById('announceCards');
    if (!box) return;
    if (!state.announce.length) {
      box.innerHTML = '<div class="ann-card"><span class="ann-head"><span>📢 最新公告</span></span><p>暂无公告</p></div>';
      return;
    }
    box.innerHTML = state.announce.slice(0, 3).map(function (t, i) {
      return '<button type="button" class="ann-card" data-ann="' + i + '">' +
               '<span class="ann-head"><span>📢 最新公告</span></span>' +
               '<p>' + esc(t) + '</p>' +
               '<span class="ann-more">查看详情 →</span>' +
               '<span class="ann-num">0' + (i + 1) + '</span>' +
             '</button>';
    }).join('') + (state.announce.length > 3
      ? '<button type="button" class="ann-all" id="announceAll">查看全部公告</button>' : '');

    Array.prototype.forEach.call(box.querySelectorAll('[data-ann]'), function (btn) {
      btn.onclick = function () {
        var i = Number(btn.getAttribute('data-ann'));
        openAnnounce('最新公告', '<p>' + esc(state.announce[i]) + '</p>');
      };
    });
    var all = document.getElementById('announceAll');
    if (all) all.onclick = function () {
      openAnnounce('全部公告', state.announce.map(function (t) {
        return '<p class="ann-detail-item">• ' + esc(t) + '</p>';
      }).join(''));
    };
  }
```

在启动段（`initBanner(); bindSearch();` 附近）增加弹层关闭：

```js
  Array.prototype.forEach.call(document.querySelectorAll('.sheet-close'), function (el) {
    el.onclick = function () {
      document.getElementById(el.getAttribute('data-close')).classList.remove('show');
    };
  });
  Array.prototype.forEach.call(document.querySelectorAll('.sheet-modal'), function (el) {
    el.addEventListener('click', function (ev) {
      if (ev.target === el) el.classList.remove('show');
    });
  });
```

- [ ] **Step 5: CSS 增加公告弹层与滚动边距**

在 `css/style.css` 末尾追加：

```css
/* 首页锚点滚动：避开吸顶导航 */
#sections, .panel { scroll-margin-top: 80px; }

/* 公告卡改为按钮后复位默认样式 */
button.ann-card {
  width: 100%;
  text-align: left;
  font-family: inherit;
  cursor: pointer;
}
.ann-all {
  margin-top: 8px;
  border: 1px dashed var(--primary);
  background: transparent;
  color: var(--primary-deep);
  border-radius: 10px;
  padding: 8px 12px;
  font-size: 13px;
  cursor: pointer;
}
.announce-detail { font-size: 14px; line-height: 1.7; color: var(--text); }
.announce-detail .ann-detail-item { margin: 0 0 8px; }
```

- [ ] **Step 6: 运行冒烟测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 全部通过；公告卡可打开弹层。

- [ ] **Step 7: 提交**

```bash
git add index.html js/app.js css/style.css .workbuddy/smoke-test-dynamic.js
git commit -m "首页：导航页面化 + 公告详情弹层"
```

---

### Task 7: 校园社区顶部版块标签 + 发帖弹窗

**Files:**
- Modify: `community.html:31-76`
- Replace: `js/community.js`
- Modify: `css/style.css`（append）
- Test: `.workbuddy/smoke-test-dynamic.js:251-310`

**Interfaces:**
- Consumes: `GET /api/posts` 返回 `{ list, boards }`；`Auth.mountNavbar()` 返回 Promise；`Auth.requireLogin()`。
- Produces: `#newPostBtn`、`#boardTabs`、`#postModal`；发帖成功后 `#postTip` 含“待管理员审核”和个人中心链接。

- [ ] **Step 1: 冒烟测试增加发帖弹窗与版块断言**

在 T2 的开始检查之后插入：

```js
  check('T2 顶部有发帖按钮与版块标签',
    !!cd.getElementById('newPostBtn') && cd.querySelectorAll('.board-tab').length >= 4);
  cd.getElementById('newPostBtn').click();
  await sleep(20);
  check('T2 发帖按钮打开弹窗',
    cd.getElementById('postModal').classList.contains('show'));
```

在已审列表渲染（`T2 模板渲染出 3 个 article`）之后插入：

```js
  function clickBoard(name) {
    const btn = Array.from(cd2.querySelectorAll('.board-tab'))
      .find(b => b.textContent.indexOf(name) > -1);
    if (btn) btn.click();
  }
  clickBoard('学习交流');
  await sleep(20);
  check('T2 版块切换：学习交流 3 条', cd2.querySelectorAll('.community-post').length === 3);
  clickBoard('二手交易');
  await sleep(20);
  check('T2 版块切换：二手交易 0 条', cd2.querySelectorAll('.community-post').length === 0);
  clickBoard('全部');
  await sleep(20);
```

- [ ] **Step 2: 运行冒烟测试确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 发帖按钮/版块标签断言失败（页面仍是顶部表单 + 下拉筛选）。

- [ ] **Step 3: 替换 `community.html` 的页面主体**

保留 `<header class="navbar">…</header>` 和脚本引用，把 `<div class="page-wrap wide">…</div>` 整块替换为：

```html
  <div class="page-wrap wide">

    <div class="community-head">
      <div>
        <h1 class="page-title">校园社区</h1>
        <p class="page-sub">二手交易 · 失物招领 · 学习交流；发帖需登录，提交后待管理员审核</p>
      </div>
      <button type="button" class="btn btn-primary" id="newPostBtn">＋ 发帖</button>
    </div>

    <div class="community-toolbar">
      <input class="form-input search-input" type="text" id="searchInput" placeholder="搜索标题或正文，输入即过滤…">
      <div class="board-tabs" id="boardTabs"></div>
    </div>

    <div class="community-list" id="postList"></div>

    <div class="sheet-modal" id="postModal">
      <div class="sheet-card">
        <div class="sheet-head">
          <h3>发布帖子</h3>
          <button type="button" class="sheet-close" data-close="postModal">×</button>
        </div>
        <form class="post-form" id="postForm" novalidate>
          <div class="form-grid">
            <div class="form-row">
              <label for="postBoard">版块</label>
              <select class="form-input" id="postBoard"></select>
            </div>
            <div class="form-row span2" id="authorRow"></div>
            <div class="form-row span2">
              <label for="postTitle">标题</label>
              <input class="form-input" type="text" id="postTitle" placeholder="一句话说清主题">
            </div>
            <div class="form-row span2">
              <label for="postContent">正文</label>
              <textarea class="form-input" id="postContent" placeholder="详细说说……"></textarea>
            </div>
          </div>
          <p class="form-success" id="postTip"></p>
          <p class="form-fail" id="postFail"></p>
          <button type="submit" class="btn-submit">发 布</button>
        </form>
      </div>
    </div>

  </div>
```

- [ ] **Step 4: 替换 `js/community.js`**

```js
/* ============================================================
   校园社区列表页：顶部版块标签 + 搜索 + 发帖弹窗
   - 列表只含已发布帖子（/api/posts）
   - 发帖需登录，提交后 pending，可在个人中心查看进度
   ============================================================ */
(function () {
  'use strict';

  var state = {
    posts: [], loaded: false, keyword: '', board: '全部',
    boards: ['全部', '二手交易', '失物招领', '学习交流']
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function timeAgo(ts) {
    var diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    var d = new Date(ts);
    var mm = (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
    var dd = (d.getDate() < 10 ? '0' : '') + d.getDate();
    if (d.getFullYear() === new Date().getFullYear()) return mm + '-' + dd;
    return d.getFullYear() + '-' + mm + '-' + dd;
  }

  function renderAuthorRow() {
    var box = document.getElementById('authorRow');
    if (!box) return;
    var u = Auth.current();
    box.innerHTML = u
      ? '<label>发帖人</label><p class="author-line">👋 你好，<b>' + esc(u.nickname) +
        '</b>（发布后待管理员审核）</p>'
      : '<label>发帖人</label><p class="author-line">⛔ 发帖需先 <a href="' +
        Auth.loginUrl('community.html') + '">登录</a></p>';
  }

  function boardPosts() {
    var kw = state.keyword.trim().toLowerCase();
    return state.posts.filter(function (p) {
      var boardOk = state.board === '全部' || p.board === state.board;
      var kwOk = !kw ||
        p.title.toLowerCase().indexOf(kw) > -1 ||
        p.content.toLowerCase().indexOf(kw) > -1;
      return boardOk && kwOk;
    });
  }

  function renderTabs() {
    var box = document.getElementById('boardTabs');
    if (!box) return;
    box.innerHTML = state.boards.map(function (b) {
      var n = b === '全部' ? state.posts.length :
        state.posts.filter(function (p) { return p.board === b; }).length;
      return '<button type="button" class="board-tab' +
        (b === state.board ? ' active' : '') + '" data-board="' + esc(b) + '">' +
        esc(b) + '<span class="board-count">' + n + '</span></button>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.board-tab'), function (btn) {
      btn.onclick = function () {
        state.board = btn.getAttribute('data-board');
        renderTabs();
        render();
      };
    });
    var sel = document.getElementById('postBoard');
    if (sel) {
      sel.innerHTML = state.boards.filter(function (b) { return b !== '全部'; })
        .map(function (b) {
          return '<option value="' + esc(b) + '">' + esc(b) + '</option>';
        }).join('');
    }
  }

  function render() {
    var box = document.getElementById('postList');
    var list = boardPosts();
    if (!list.length) {
      box.innerHTML = '<div class="list-state">' +
        (state.posts.length ? '这个版块还没有帖子' :
          (state.loaded ? '还没有帖子，来发第一条吧' : '加载中…')) + '</div>';
      return;
    }
    box.innerHTML = list.map(function (p) {
      var meta = p.meta ? esc(p.meta) + ' · ' : '';
      return '<article class="community-post" data-id="' + esc(p.id) + '">' +
               '<div class="post-top">' +
                 '<span class="tag tag-blue">' + esc(p.board) + '</span>' +
                 '<span class="post-author">' + esc(p.author) + '</span>' +
                 '<span class="post-time">' + timeAgo(p.createdAt) + '</span>' +
               '</div>' +
               '<div class="post-title">' + esc(p.title) + '</div>' +
               '<div class="post-content">' + esc(p.content) + '</div>' +
               '<div class="post-foot">' + meta +
                 (p.replies ? p.replies.length : 0) + ' 回帖 · 查看详情 →</div>' +
             '</article>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.community-post'), function (card) {
      card.onclick = function () {
        location.href = 'post.html?id=' + encodeURIComponent(card.getAttribute('data-id'));
      };
    });
  }

  function fetchList() {
    document.getElementById('postList').innerHTML = '<div class="list-state">加载中…</div>';
    api.posts.list({}).then(function (res) {
      if (!res.ok) {
        document.getElementById('postList').innerHTML =
          '<div class="list-state">加载失败，请刷新重试</div>';
        return;
      }
      state.posts = res.data.list;
      if (res.data.boards && res.data.boards.length) state.boards = res.data.boards;
      state.loaded = true;
      renderTabs();
      render();
    });
  }

  function openPostModal() {
    if (!Auth.requireLogin()) return;
    document.getElementById('postTip').classList.remove('show');
    document.getElementById('postFail').classList.remove('show');
    var sel = document.getElementById('postBoard');
    if (sel && state.board !== '全部') sel.value = state.board;
    document.getElementById('postModal').classList.add('show');
  }

  document.getElementById('newPostBtn').onclick = openPostModal;

  document.getElementById('postForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!Auth.requireLogin()) return;

    var board = document.getElementById('postBoard').value;
    var title = document.getElementById('postTitle').value.trim();
    var content = document.getElementById('postContent').value.trim();
    var tip = document.getElementById('postTip');
    var fail = document.getElementById('postFail');
    tip.classList.remove('show');
    fail.classList.remove('show');

    if (!title || !content) {
      fail.textContent = '标题与正文都不能为空';
      fail.classList.add('show');
      return;
    }

    api.posts.create({ board: board, title: title, content: content }).then(function (res) {
      if (res.ok) {
        tip.innerHTML = '✅ ' + esc(res.data.message) +
          '。可在 <a href="profile.html">个人中心 → 我的帖子</a> 查看审核进度。';
        tip.classList.add('show');
        document.getElementById('postTitle').value = '';
        document.getElementById('postContent').value = '';
        fetchList();
      } else {
        fail.textContent = res.message;
        fail.classList.add('show');
      }
    });
  });

  var debounceTimer = null;
  document.getElementById('searchInput').addEventListener('input', function () {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      state.keyword = document.getElementById('searchInput').value;
      render();
    }, 300);
  });

  Array.prototype.forEach.call(document.querySelectorAll('.sheet-close'), function (el) {
    el.onclick = function () {
      document.getElementById(el.getAttribute('data-close')).classList.remove('show');
    };
  });
  Array.prototype.forEach.call(document.querySelectorAll('.sheet-modal'), function (el) {
    el.addEventListener('click', function (ev) {
      if (ev.target === el) el.classList.remove('show');
    });
  });

  Auth.mountNavbar().then(renderAuthorRow);
  renderTabs();
  fetchList();
})();
```

- [ ] **Step 5: CSS 增加社区头部/版块计数**

在 `css/style.css` 末尾追加：

```css
.community-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 18px;
}
.community-head .page-sub { margin-bottom: 0; }
.community-toolbar { align-items: flex-start; }
.community-toolbar .board-tabs { margin-bottom: 0; flex-wrap: wrap; }
.board-count { margin-left: 4px; font-size: 11px; opacity: .7; }
.sheet-card .post-form { margin-bottom: 0; }
```

- [ ] **Step 6: 运行冒烟测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 全部通过；发帖弹窗/版块切换断言通过。

- [ ] **Step 7: 提交**

```bash
git add community.html js/community.js css/style.css .workbuddy/smoke-test-dynamic.js
git commit -m "社区：顶部版块标签 + 发帖弹窗 + 审核进度入口"
```

---

### Task 8: 个人中心页面

**Files:**
- Create: `profile.html`
- Create: `js/profile.js`
- Modify: `css/style.css`（append）
- Test: `.workbuddy/smoke-test-dynamic.js`（新增个人中心用例）

**Interfaces:**
- Consumes: Task 2 的 `/api/auth/profile`、`/api/exams/mine`、`/api/posts/mine`；Task 4 的 `api.*.mine/profile/updateProfile`、`Auth.ready()`。
- Produces: `profile.html` 可展示/保存资料，展示上传与帖子的审核状态。

- [ ] **Step 1: 冒烟测试新增失败用例**

在汇总前插入：

```js
  /* ================= 个人中心 ================= */
  const profileUser = Object.assign({}, WANG, { name: '王五', sid: '2024001',
    college: '计算机学院', degree: '本科', year: '2024' });
  const pr = await makeDom('profile.html', { session: WANG, routes: [
    { m: 'GET', p: '/api/auth/profile', body: { ok: true, data: profileUser } },
    { m: 'GET', p: '/api/exams/mine', body: { ok: true, data: [
      { id: '21', title: '待审卷', course: '高数', term: '2025 秋', date: '2026-10-01',
        status: 'pending', visible: false, file: { kind: 'meta', name: 'f.pdf' } },
      { id: '22', title: '通过卷', course: '高数', term: '2025 秋', date: '2026-10-02',
        status: 'approved', visible: true, file: { kind: 'image', name: 'a.png',
          dataUrl: '/uploads/exams/1/a.png' } }
    ] } },
    { m: 'GET', p: '/api/posts/mine', body: { ok: true, data: [
      { id: '31', board: '学习交流', title: '待审帖', status: 'pending', createdAt: Date.now() }
    ] } }
  ] });
  const pd2 = pr.dom.window.document;
  check('个人中心无脚本错误', pr.errors.length === 0, pr.errors.join(' | '));
  await sleep(200);
  check('个人中心渲染资料与审核状态',
    pd2.getElementById('pfNickname').value === '王同学' &&
    pd2.body.textContent.indexOf('待审核') > -1 &&
    pd2.body.textContent.indexOf('已通过') > -1);
```

- [ ] **Step 2: 运行冒烟测试确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: `profile.html` 不存在，JSDOM 读取失败。

- [ ] **Step 3: 创建 `profile.html`**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="校园网 2.0 —— 个人中心：资料维护、我的上传、我的帖子">
  <title>个人中心 | 校园网 2.0</title>
  <link rel="stylesheet" href="css/style.css">
</head>
<body>

  <header class="navbar">
    <div class="container navbar-inner">
      <a href="index.html" class="logo">
        <span class="logo-icon">🏫</span>
        <span class="logo-text">校园网<em>2.0</em></span>
      </a>
      <nav class="nav-links">
        <a href="index.html">首页</a>
        <a href="paths.html">企微路径</a>
        <a href="exams.html">真题资源</a>
        <a href="community.html">校园社区</a>
      </nav>
      <div class="user-actions"><span data-auth-slot></span></div>
    </div>
  </header>

  <div class="page-wrap wide">

    <div class="profile-head">
      <div class="profile-avatar">🎓</div>
      <div>
        <h1 class="page-title" id="profileName">个人中心</h1>
        <p class="page-sub" id="profileSub">加载中…</p>
      </div>
    </div>

    <div class="auth-tabs profile-tabs">
      <button type="button" class="auth-tab active" data-ptab="info">个人资料</button>
      <button type="button" class="auth-tab" data-ptab="exams">我的上传</button>
      <button type="button" class="auth-tab" data-ptab="posts">我的帖子</button>
    </div>

    <section id="panel-info" class="profile-panel">
      <div class="form-card">
        <form id="profileForm" class="post-form" novalidate>
          <div class="form-grid">
            <div class="form-row">
              <label for="pfNickname">昵称</label>
              <input class="form-input" id="pfNickname" maxlength="16">
            </div>
            <div class="form-row">
              <label for="pfName">姓名</label>
              <input class="form-input" id="pfName" maxlength="50">
            </div>
            <div class="form-row">
              <label for="pfSid">学号</label>
              <input class="form-input" id="pfSid" maxlength="20">
            </div>
            <div class="form-row">
              <label for="pfCollege">学院</label>
              <input class="form-input" id="pfCollege" maxlength="50">
            </div>
            <div class="form-row">
              <label for="pfDegree">学历</label>
              <select class="form-input" id="pfDegree">
                <option value="">未填写</option>
                <option value="本科">本科</option>
                <option value="硕士">硕士</option>
                <option value="博士">博士</option>
              </select>
            </div>
            <div class="form-row">
              <label for="pfYear">入学年份</label>
              <input class="form-input" id="pfYear" maxlength="4" placeholder="如 2024">
            </div>
            <div class="form-row">
              <label for="pfEmail">邮箱（不可改）</label>
              <input class="form-input" id="pfEmail" disabled>
            </div>
            <div class="form-row">
              <label for="pfSchool">学校（不可改）</label>
              <input class="form-input" id="pfSchool" disabled>
            </div>
          </div>
          <p class="form-success" id="pfSuccess"></p>
          <p class="form-fail" id="pfFail"></p>
          <button type="submit" class="btn-submit" id="pfSave">保存资料</button>
        </form>
      </div>
    </section>

    <section id="panel-exams" class="profile-panel auth-hidden">
      <div class="profile-list" id="myExams"></div>
    </section>
    <section id="panel-posts" class="profile-panel auth-hidden">
      <div class="profile-list" id="myPosts"></div>
    </section>

  </div>

  <script src="js/api.js"></script>
  <script src="js/auth.js"></script>
  <script src="js/profile.js"></script>
</body>
</html>
```

- [ ] **Step 4: 创建 `js/profile.js`**

```js
/* ============================================================
   个人中心：资料编辑 + 我的上传 + 我的帖子（审核状态）
   ============================================================ */
(function () {
  'use strict';

  var state = { user: null, exams: [], posts: [] };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderProfile() {
    var u = state.user;
    if (!u) return;
    document.getElementById('profileName').textContent = u.nickname;
    document.getElementById('profileSub').textContent =
      (u.school ? u.school.name + ' · ' : '') +
      (u.role === 'super' ? '平台超管' : u.role === 'admin' ? '管理员' : '学生');
    document.getElementById('pfNickname').value = u.nickname || '';
    document.getElementById('pfName').value = u.name || '';
    document.getElementById('pfSid').value = u.sid || '';
    document.getElementById('pfCollege').value = u.college || '';
    document.getElementById('pfDegree').value = u.degree || '';
    document.getElementById('pfYear').value = u.year || '';
    document.getElementById('pfEmail').value = u.email || '';
    document.getElementById('pfSchool').value = u.school ? u.school.name : '';
  }

  function renderExams() {
    var box = document.getElementById('myExams');
    if (!state.exams.length) {
      box.innerHTML = '<div class="list-state">还没有上传过真题</div>';
      return;
    }
    box.innerHTML = state.exams.map(function (e) {
      var status = e.status === 'pending' ? '待审核' :
        e.status === 'approved' ? '已通过' : '未通过';
      var note = e.status === 'approved' && !e.visible ? ' · 暂未展示' : '';
      var cls = e.status === 'approved' ? 'ok' : e.status === 'pending' ? 'pending' : 'bad';
      var kind = e.file && e.file.kind === 'image' ? '图片可下载' : '仅登记';
      var link = e.status === 'approved' && e.visible
        ? '<a class="profile-link" href="exams.html">去查看</a>' : '';
      return '<article class="profile-item">' +
        '<div class="profile-item-main">' +
          '<div class="profile-item-title">' + esc(e.title) + '</div>' +
          '<div class="profile-item-sub">' + esc(e.course) + ' · ' + esc(e.term) +
            ' · ' + esc(e.date) + '</div>' +
        '</div>' +
        '<div class="profile-item-side">' +
          '<span class="tag">' + esc(kind) + '</span>' +
          '<span class="status-badge ' + cls + '">' + status + note + '</span>' +
          link +
        '</div></article>';
    }).join('');
  }

  function renderPosts() {
    var box = document.getElementById('myPosts');
    if (!state.posts.length) {
      box.innerHTML = '<div class="list-state">还没有发过帖子</div>';
      return;
    }
    box.innerHTML = state.posts.map(function (p) {
      var status = p.status === 'pending' ? '待审核' :
        p.status === 'approved' ? '已发布' : '已下架';
      var cls = p.status === 'approved' ? 'ok' : p.status === 'pending' ? 'pending' : 'bad';
      var link = p.status === 'approved'
        ? '<a class="profile-link" href="post.html?id=' +
          encodeURIComponent(p.id) + '">去查看</a>' : '';
      return '<article class="profile-item">' +
        '<div class="profile-item-main">' +
          '<div class="profile-item-title">' + esc(p.title) + '</div>' +
          '<div class="profile-item-sub">' + esc(p.board) + ' · ' +
            new Date(p.createdAt).toLocaleDateString('zh-CN') + '</div>' +
        '</div>' +
        '<div class="profile-item-side">' +
          '<span class="status-badge ' + cls + '">' + status + '</span>' + link +
        '</div></article>';
    }).join('');
  }

  function render() { renderProfile(); renderExams(); renderPosts(); }

  function load() {
    Promise.all([api.auth.profile(), api.exams.mine(), api.posts.mine()])
      .then(function (rs) {
        if (!rs[0].ok) {
          var fail = document.getElementById('pfFail');
          fail.textContent = rs[0].message;
          fail.classList.add('show');
          return;
        }
        state.user = rs[0].data;
        state.exams = rs[1].ok ? rs[1].data : [];
        state.posts = rs[2].ok ? rs[2].data : [];
        render();
      });
  }

  document.getElementById('profileForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var ok = document.getElementById('pfSuccess');
    var fail = document.getElementById('pfFail');
    ok.classList.remove('show');
    fail.classList.remove('show');
    var d = {
      nickname: document.getElementById('pfNickname').value.trim(),
      name: document.getElementById('pfName').value.trim(),
      sid: document.getElementById('pfSid').value.trim(),
      college: document.getElementById('pfCollege').value.trim(),
      degree: document.getElementById('pfDegree').value,
      year: document.getElementById('pfYear').value.trim()
    };
    if (d.nickname.length < 2 || d.nickname.length > 16) {
      fail.textContent = '昵称需要 2～16 个字符';
      fail.classList.add('show');
      return;
    }
    if (d.year && !/^\d{4}$/.test(d.year)) {
      fail.textContent = '入学年份需为 4 位数字';
      fail.classList.add('show');
      return;
    }
    api.auth.updateProfile(d).then(function (res) {
      if (!res.ok) {
        fail.textContent = res.message;
        fail.classList.add('show');
        return;
      }
      state.user = res.data;
      renderProfile();
      ok.textContent = '✅ 资料已保存';
      ok.classList.add('show');
      api.auth.me().then(function () { Auth.mountNavbar(); });
    });
  });

  Array.prototype.forEach.call(document.querySelectorAll('[data-ptab]'), function (btn) {
    btn.onclick = function () {
      var name = btn.getAttribute('data-ptab');
      Array.prototype.forEach.call(document.querySelectorAll('[data-ptab]'), function (b) {
        b.classList.toggle('active', b === btn);
      });
      ['info', 'exams', 'posts'].forEach(function (k) {
        document.getElementById('panel-' + k).classList.toggle('auth-hidden', k !== name);
      });
    };
  });

  Auth.mountNavbar().then(function () {
    if (!Auth.current()) {
      location.href = Auth.loginUrl('profile.html');
      return;
    }
    load();
  });
})();
```

- [ ] **Step 5: CSS 增加个人中心样式**

在 `css/style.css` 末尾追加：

```css
.profile-head { display: flex; align-items: center; gap: 14px; margin-bottom: 18px; }
.profile-avatar {
  width: 54px; height: 54px; border-radius: 50%;
  background: var(--side-bg);
  display: flex; align-items: center; justify-content: center;
  font-size: 26px;
}
.profile-tabs { margin-bottom: 16px; }
.profile-panel { margin-top: 16px; }
.profile-list { display: flex; flex-direction: column; gap: 12px; }
.profile-item {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  padding: 14px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
}
.profile-item-main { min-width: 0; }
.profile-item-title { font-weight: 600; font-size: 15px; }
.profile-item-sub { font-size: 12.5px; color: var(--text-light); margin-top: 4px; }
.profile-item-side {
  display: flex; align-items: center; gap: 8px;
  flex-wrap: wrap; justify-content: flex-end;
}
.profile-link { font-size: 12.5px; color: var(--primary-deep); font-weight: 600; }
.status-badge { border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 600; }
.status-badge.pending { background: #FBF1E3; color: #9A6B2F; }
.status-badge.ok { background: #E3F0E8; color: #4E7A5A; }
.status-badge.bad { background: #F9EDEA; color: #A84E42; }
```

- [ ] **Step 6: 运行冒烟测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 全部通过；个人中心资料与状态渲染。

- [ ] **Step 7: 提交**

```bash
git add profile.html js/profile.js css/style.css .workbuddy/smoke-test-dynamic.js
git commit -m "新增个人中心：资料维护 + 我的上传/帖子"
```

---

### Task 9: 登录页精简 + 管理员模式

**Files:**
- Modify: `register.html:12-27,31-32`
- Modify: `js/register.js`
- Modify: `js/admin.js:1040-1060`
- Modify: `css/style.css`（append）
- Test: `.workbuddy/smoke-test-dynamic.js`（T1 + 管理员模式用例）

**Interfaces:**
- Consumes: 现有 `api.auth.login/loginMfa`、`showMfaStep`、`redirectTo`。
- Produces: `register.html?admin=1` 管理员模式；登录页无主导航、仅一个返回链接；后台闸门跳该模式。

- [ ] **Step 1: 冒烟测试新增失败断言**

在 T1 开始处（注册页无脚本错误断言之后）插入：

```js
  check('T1 登录页顶部没有主导航', rd.querySelectorAll('.nav-links').length === 0);
  check('T1 只保留一个返回首页链接', rd.querySelectorAll('.auth-top a').length === 1);
```

在汇总前插入：

```js
  /* ================= 管理员登录模式 ================= */
  const ra = await makeDom('register.html?admin=1');
  const rad = ra.dom.window.document;
  check('管理员模式无脚本错误', ra.errors.length === 0, ra.errors.join(' | '));
  check('管理员模式视觉区分',
    rad.body.classList.contains('admin-auth-mode') &&
    rad.getElementById('adminModeBadge').hidden === false &&
    rad.getElementById('pageTitle').textContent === '管理员登录' &&
    rad.getElementById('tabReg').style.display === 'none');

  const rj = await makeDom('register.html?admin=1', { routes: [
    { m: 'POST', p: '/api/auth/login', body: { ok: true, data: {
      id: '5', nickname: '王同学', email: 'wang@demo.edu', role: 'student',
      status: '正常', school: { code: 'demo', name: '演示学院' } } } },
    { m: 'POST', p: '/api/auth/logout', body: { ok: true, data: true } }
  ] });
  const rjd = rj.dom.window.document;
  rjd.getElementById('loginEmail').value = 'wang@demo.edu';
  rjd.getElementById('loginPassword').value = '12345678';
  submit(rj.dom.window, rjd.getElementById('loginForm'));
  await sleep(80);
  check('管理员模式拒绝学生账号',
    rjd.getElementById('failBox').textContent.indexOf('不是管理员') > -1);
```

- [ ] **Step 2: 运行冒烟测试确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 登录页仍有主导航；`?admin=1` 无视觉/行为差异。

- [ ] **Step 3: 替换 `register.html` 头部**

把 `<header class="navbar">…</header>` 整块替换为：

```html
  <header class="auth-top">
    <div class="container auth-top-inner">
      <span class="logo">
        <span class="logo-icon">🏫</span>
        <span class="logo-text">校园网<em>2.0</em></span>
      </span>
      <a href="index.html" class="btn btn-outline">← 返回首页</a>
    </div>
  </header>
```

在 `<div class="page-wrap">` 之后、`<h1 class="page-title">` 之前增加：

```html
    <div class="admin-mode-badge" id="adminModeBadge" hidden>🔐 管理后台 · 仅管理员</div>
```

把副标题替换为（删除演示管理员账号提示）：

```html
    <p class="page-sub" id="pageSub">加入校内网 2.0，找入口 · 找资料 · 找信息 · 登录后可上传真题、发帖交流</p>
```

- [ ] **Step 4: 修改 `js/register.js`**

在 `'use strict';` 之后增加：

```js
  var ADMIN_MODE = /(?:[?&]admin=1)(?:&|$)/.test(location.search);
```

把 `switchTab` 里的标题行改为：

```js
    pageTitle.textContent = isLogin ? (ADMIN_MODE ? '管理员登录' : '欢迎回来') : '注册账号';
```

在选项卡按钮绑定之后增加：

```js
  /* ---------- 管理员模式：仅保留登录表单，视觉区分 ---------- */
  if (ADMIN_MODE) {
    document.title = '管理员登录 | 校园网 2.0';
    document.body.classList.add('admin-auth-mode');
    var adminBadge = document.getElementById('adminModeBadge');
    if (adminBadge) adminBadge.hidden = false;
    var pageSub = document.getElementById('pageSub');
    if (pageSub) pageSub.textContent =
      '仅限管理员账号；账密通过后需输入「腾讯身份验证器」6 位动态口令。';
    var tabReg = document.getElementById('tabReg');
    if (tabReg) tabReg.style.display = 'none';
    var regHint = document.querySelector('#loginForm .switch-hint');
    if (regHint) regHint.style.display = 'none';
    switchTab('login');
  }
```

登录成功分支增加角色校验（在 `mfaRequired` 判断之后）：

```js
        if (res.data && res.data.mfaRequired) { showMfaStep(res.data.ticket); return; }
        if (ADMIN_MODE && res.data.role !== 'admin' && res.data.role !== 'super') {
          api.auth.logout();
          failBox.textContent = '该账号不是管理员，请使用普通登录入口。';
          failBox.classList.add('show');
          return;
        }
```

`redirectTo` 改为：

```js
      location.href = target ? decodeURIComponent(target) :
        (ADMIN_MODE ? 'admin.html' : 'index.html');
```

页面加载的 `api.auth.me()` 回调增加：

```js
      if (ADMIN_MODE && res.data.role !== 'admin' && res.data.role !== 'super') {
        document.getElementById('userBannerText').textContent =
          '当前登录账号不是管理员，请使用普通登录入口。';
      }
```

- [ ] **Step 5: 修改 `js/admin.js` 闸门链接**

把：

```js
          '<a class="btn btn-primary" href="register.html?redirect=admin.html">去登录</a>' +
```

替换为：

```js
          '<a class="btn btn-primary" href="register.html?admin=1&redirect=admin.html">管理员登录</a>' +
```

- [ ] **Step 6: CSS 增加极简头部与管理员模式**

在 `css/style.css` 末尾追加：

```css
.auth-top { background: var(--card); box-shadow: 0 1px 4px rgba(64, 97, 110, .12); }
.auth-top-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 24px;
}
.auth-top .logo { font-size: 20px; font-weight: 700; }
.admin-mode-badge {
  display: inline-block;
  background: #2F4858;
  color: #fff;
  border-radius: 999px;
  padding: 5px 12px;
  font-size: 12.5px;
  margin-bottom: 14px;
}
body.admin-auth-mode { background: #E9EEF2; }
body.admin-auth-mode .auth-top { background: #2F4858; color: #fff; }
body.admin-auth-mode .auth-top .logo-text em { background: #fff; color: #2F4858; }
body.admin-auth-mode .auth-top .btn-outline { border-color: #fff; color: #fff; }
body.admin-auth-mode .form-card { border-top: 4px solid #2F4858; }
body.admin-auth-mode .page-title { color: #2F4858; }
body.admin-auth-mode .auth-tabs { background: #D7E1E8; }
```

- [ ] **Step 7: 运行冒烟测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 全部通过；管理员模式断言通过；T5 管理员登录仍通过。

- [ ] **Step 8: 提交**

```bash
git add register.html js/register.js js/admin.js css/style.css .workbuddy/smoke-test-dynamic.js
git commit -m "登录页精简 + 管理员登录模式"
```

---

### Task 10: 缓存版本、README、全量测试

**Files:**
- Modify: `index.html`, `community.html`, `exams.html`, `paths.html`, `post.html`, `register.html`, `admin.html`, `profile.html`
- Modify: `.workbuddy/smoke-test-dynamic.js`（内联脚本正则）
- Modify: `README.md`
- Test: 全量后端测试 + 冒烟测试

**Interfaces:**
- Consumes: 前面所有任务。
- Produces: 部署后浏览器加载新 CSS/JS；README 与新行为一致；测试全绿。

- [ ] **Step 1: 给所有 CSS/JS 加版本查询串**

在仓库根目录运行：

```bash
for f in index.html community.html exams.html paths.html post.html register.html admin.html profile.html; do
  sed -i -E 's#(href="css/[^"?]+)"#\1?v=20261213"#g; s#(src="js/[^"?]+)"#\1?v=20261213"#g' "$f"
done
grep -RInE 'css/[^"?]+\?v=20261213|js/[^"?]+\?v=20261213' *.html | head -20
```

Expected: 每个 HTML 的 CSS 和 JS 引用都带 `?v=20261213`。

- [ ] **Step 2: 更新冒烟测试的内联脚本正则**

把 `inlineScripts` 中的：

```js
  html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
    '<script>' + fs.readFileSync(path.join(DIR, src), 'utf8') + '</script>');
```

替换为：

```js
  html = html.replace(/<script src="([^"?]+)(?:\?[^"]*)?"><\/script>/g, (m, src) =>
    '<script>' + fs.readFileSync(path.join(DIR, src), 'utf8') + '</script>');
```

- [ ] **Step 3: 更新 README**

把「三大特性」中的：

```markdown
三大特性：**多校数据隔离**（选校 Cookie + dao 层强制 school_id）、**管理员 TOTP 双因素登录**（「腾讯身份验证器」小程序）、**注册审核制**（pending 不能登录，校管通过/驳回）。
```

改为：

```markdown
三大特性：**多校数据隔离**（注册绑校 + dao 层强制 school_id，前台不可切换）、**管理员 TOTP 双因素登录**（「腾讯身份验证器」小程序）、**注册审核制**（pending 不能登录，校管通过/驳回）。
```

把「核心流程」中的：

```markdown
游客开屏默认浏览中山大学（导航栏可切换到华南理工大学）；注册提交 → 校管审批 → 登录；发帖/上传先审后现；回帖即时可见；
```

改为：

```markdown
游客固定浏览默认学校（中山大学），学校不可手动切换；注册时选择学校并绑定账号 → 校管审批 → 登录；发帖/上传先审后现；回帖即时可见；
```

- [ ] **Step 4: 运行全量后端测试**

若 MySQL 测试库未启动，先按 Prerequisites 启动 Docker/MySQL。

Run: `cd server && npm test`

Expected: 全部 PASS（现有 70+ 测试 + 新增 profile/mine/schools/排序测试）。

- [ ] **Step 5: 运行前端冒烟测试**

Run: `node .workbuddy/smoke-test-dynamic.js`

Expected: 全部通过，失败数 0。

- [ ] **Step 6: 提交**

```bash
git add index.html community.html exams.html paths.html post.html register.html admin.html profile.html \
  .workbuddy/smoke-test-dynamic.js README.md
git commit -m "缓存版本、README 与测试更新"
```

---

### Task 11: 部署到生产并逐项验收

**Files:**
- Build artifact: `dist/campus2.0-v1.0.1-aliyun.tar.gz`
- Server: `/srv/lele/releases/v1.0.1-aliyun`、`/srv/lele/current`、`lele-api`

**Interfaces:**
- Consumes: Task 10 全绿；服务器 SSH 凭据；`/srv/lele/.env`。
- Produces: 线上站点 `https://8.148.183.90:8443` 运行新版本。

**前置检查（必须通过才继续）：**

```bash
ssh lele@8.148.183.90 'echo SSH_OK'
```

若认证失败，停止并请用户提供当前密码/密钥。不要反复尝试以免触发封禁。

- [ ] **Step 1: 打发布包**

```bash
bash deploy/scripts/release.sh v1.0.1-aliyun
sha256sum dist/campus2.0-v1.0.1-aliyun.tar.gz
tar -tzf dist/campus2.0-v1.0.1-aliyun.tar.gz | grep -E "profile.html|js/profile.js" 
```

Expected: 包含 `web/profile.html`、`web/js/profile.js`，无 `node_modules/.env`。

- [ ] **Step 2: 备份生产数据库**

```bash
set -a; . /srv/lele/.env; set +a
mysqldump --single-transaction -h127.0.0.1 -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" | \
  gzip > /srv/lele/backups/lele_db-$(date +%F-%H%M).sql.gz
ls -lh /srv/lele/backups/ | tail -3
```

- [ ] **Step 3: 上传、校验、解压、切 current**

```bash
# 本机
ssh lele@8.148.183.90 'mkdir -p /tmp/lele-release'
scp dist/campus2.0-v1.0.1-aliyun.tar.gz* lele@8.148.183.90:/tmp/lele-release/
# 服务器
cd /tmp/lele-release && sha256sum -c campus2.0-v1.0.1-aliyun.tar.gz.sha256
mkdir -p /srv/lele/releases/v1.0.1-aliyun
tar -xzf campus2.0-v1.0.1-aliyun.tar.gz -C /srv/lele/releases/v1.0.1-aliyun
cd /srv/lele/releases/v1.0.1-aliyun/server && npm ci --omit=dev --no-audit --no-fund
ln -sfn /srv/lele/releases/v1.0.1-aliyun /srv/lele/current
readlink -f /srv/lele/current
```

Expected: `current` 指向 `v1.0.1-aliyun`。

- [ ] **Step 4: 重启 lele-api**

首选请老师执行：

```bash
sudo systemctl restart lele-api
sudo systemctl status lele-api --no-pager
```

若无法联系老师，可由 lele 精确杀掉自己的 Node 进程，让 systemd 自动拉起：

```bash
for pid in $(pgrep -f 'node src/server.js'); do
  cwd=$(readlink -f /proc/$pid/cwd 2>/dev/null || true)
  case "$cwd" in /srv/lele/*) echo "kill $pid ($cwd)"; kill "$pid";; esac
done
sleep 2
curl -sk https://127.0.0.1:8443/api/health
```

Expected: `{"ok":true,"data":{"name":"campus-net-api"}}`。

- [ ] **Step 5: 线上逐项验收**

用浏览器/接口检查：

1. **下载**：未登录点图片真题 → “登录后下载”并跳登录；登录后 → 真正下载；meta 条目按钮禁用且显示“仅登记 · 暂无可下载文件”。
2. **社区**：顶部版块标签有计数；切换版块过滤正确；发帖按钮打开弹窗；提交后提示待审核 + 个人中心链接。
3. **个人中心**：导航有入口；资料可保存；我的上传/帖子显示状态。
4. **审核进度**：上传一条 → 个人中心显示待审核；后台通过后刷新显示已通过。
5. **首页导航**：顶部三个栏目进入独立页面；“开始浏览↓”滚动不被导航遮挡。
6. **假数据**：首页/真题页/路径页/后台均无浏览量、下载量、点赞数。
7. **学校**：游客只显示默认学校且无切换控件；登录用户显示注册学校且不可切。
8. **公告**：首页公告卡可点开详情；“全部公告”可用；后台公告增删改正常。
9. **后台登录**：`/register.html?admin=1` 视觉明显不同；学生账号被拒；后台闸门跳该模式。
10. **登录页**：顶部无主导航，仅一个返回首页链接；无演示管理员账号提示。

- [ ] **Step 6: 提交并推送**

```bash
git add -A
git commit -m "上线后 10 项体验修复"
git -c http.curloptResolve=github.com:443:20.205.243.166 push origin main
```

Expected: push 成功；远端 main 包含本计划与实现。

- [ ] **Step 7: 记录部署结果**

在项目记忆 `lele-server-deploy.md` 中更新：当前版本 `v1.0.1-aliyun`、验收结果、是否需要老师重启。

---

