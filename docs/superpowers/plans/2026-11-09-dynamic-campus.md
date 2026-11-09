# 校园网 2.0 三大板块动态化 · 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把企微导航、真题资源库、校园社区从静态预览变成实际可用的功能：全站统一登录、真实功能页、完整的「提交 → 审核 → 可见」闭环，保持纯静态部署。

**Architecture:** 新建统一假后端 `js/api.js`（Promise 接口 + localStorage 模拟数据库与会话），所有页面只调 API 不碰存储；`js/auth.js` 提供全站会话与导航栏登录态；新增 paths/exams/post 三个功能页，升级 community/register/index/admin。换真后端时只改 `api.js` 内部实现。

**Tech Stack:** 原生 ES5 JavaScript（IIFE、无构建工具、无框架）、localStorage、JSDOM 冒烟测试（node v24）。

**Spec:** `docs/superpowers/specs/2026-11-09-dynamic-campus-design.md`（执行前先通读）。

## Global Constraints

- **ES5 only**：`var` / `function` / IIFE，不用箭头函数、`let/const`；模板字符串可以用（现有代码在用）
- **API 契约**：所有异步接口返回 Promise，成功 `{ ok: true, data }`，失败 `{ ok: false, message }`
- **localStorage key**：数据库 `campus_net_2_db_v2`，会话 `campus_net_2_session`，旧 key 不迁移
- **测试提速**：页面脚本加载前设置 `window.__API_DELAY__ = 0` 可去掉模拟延迟（api.js 必须支持）
- **管理员演示账号**：`admin@campus.edu` / `admin12345`（写入种子数据）
- **图片上限**：单张 1048576 字节（1MB）；超限报错「图片过大，请压缩到 1MB 以内后重试」；非图片类型只登记元信息
- **XSS 防护**：任何用户内容拼进 innerHTML 前必须过 `esc()`
- **时间存储**：统一存 `Date.now()` 毫秒数，展示层格式化（刚刚 / x 分钟前 / MM-DD）
- **角色取值**：数据层用 `'admin'` / `'student'`（admin UI 显示时映射为 管理员/学生）
- **测试命令**：仓库根目录 `node .workbuddy/smoke-test-dynamic.js`，退出码 0 = 全过；已有测试是回归测试，任何任务不得让其变红
- **提交纪律**：每个任务结束提交一次，提交信息用任务里给定的文案

---

### Task 1: 冒烟测试基础设施升级

**Files:**
- Modify: `.workbuddy/smoke-test-dynamic.js`

**Interfaces:**
- Consumes: 现有 `makeDom(file, seed)`（seed 形如 `{key, val}`）
- Produces:
  - `makeDom(file, seed)` 新 seed 形如 `{ apiDelay: 0, keys: { 名: 值 } }`（旧 `{key, val}` 仍兼容）
  - `loadScript(files, opts)`：`files` = JS 文件相对路径数组；`opts` = `{ seedScript: '…', html: '<div…></div>' }`（body 里的夹具 HTML）；返回 `{ dom, errors }`，用法同 makeDom 返回值

- [ ] **Step 1: 修改 makeDom 的 seed 注入并新增 loadScript**

把 `makeDom` 函数整体替换为下面两个函数（其余代码不动）：

```js
function seedScriptOf(seed) {
  let s = 'localStorage.clear();';
  if (seed && seed.apiDelay != null) s += 'window.__API_DELAY__=' + Number(seed.apiDelay) + ';';
  const keys = {};
  if (seed && seed.key) keys[seed.key] = seed.val;          /* 旧格式兼容 */
  if (seed && seed.keys) Object.assign(keys, seed.keys);    /* 新格式：多 key */
  Object.keys(keys).forEach((k) => {
    s += 'localStorage.setItem(' + JSON.stringify(k) + ',' + JSON.stringify(keys[k]) + ');';
  });
  if (seed && seed.seedScript) s += seed.seedScript;
  return s;
}

function makeDom(file, seed) {
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', (e) => errors.push(e.message));
  vc.on('error', (m) => errors.push(String(m)));
  let html = fs.readFileSync(path.join(DIR, file), 'utf8');
  html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
    '<script>' + fs.readFileSync(path.join(DIR, src), 'utf8') + '</script>');
  html = html.replace('<head>', '<head><script>' + seedScriptOf(seed) + '</script>');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', url: 'http://localhost/',
    pretendToBeVisual: true, virtualConsole: vc
  });
  return Promise.resolve(dom).then((dom) => new Promise((res) => {
    dom.window.addEventListener('load', () => setTimeout(() => res({ dom, errors }), 100));
  }));
}

/* 只加载若干 JS 文件（不加载页面），body 里可放夹具 HTML —— api.js / auth.js 的单元级测试用 */
function loadScript(files, opts) {
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', (e) => errors.push(e.message));
  vc.on('error', (m) => errors.push(String(m)));
  const seed = (opts && opts.seedScript) ? opts.seedScript : 'localStorage.clear();';
  const fixture = (opts && opts.html) || '';
  const scripts = files.map((f) =>
    '<script>' + fs.readFileSync(path.join(DIR, f), 'utf8') + '</script>').join('');
  const dom = new JSDOM('<head><script>' + seed + '</script></head><body>' + fixture + scripts + '</body>', {
    runScripts: 'dangerously', url: 'http://localhost/',
    pretendToBeVisual: true, virtualConsole: vc
  });
  return Promise.resolve(dom).then((dom) => new Promise((res) => {
    dom.window.addEventListener('load', () => setTimeout(() => res({ dom, errors }), 50));
  }));
}
```

- [ ] **Step 2: 运行既有测试确认全绿**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，所有既有 ✅ 不变（本轮没有页面改动，仅测试基建升级）

- [ ] **Step 3: Commit**

```bash
git add .workbuddy/smoke-test-dynamic.js
git commit -m "测试基建：makeDom 支持多 key 种子与延迟覆盖，新增 loadScript 帮助函数"
```

---

### Task 2: api.js 核心 —— 存储 + 种子数据 + 会话 + auth 接口

**Files:**
- Create: `js/api.js`
- Test: `.workbuddy/smoke-test-dynamic.js`（追加「A0 api 核心」一节）

**Interfaces:**
- Produces（后续所有任务依赖）:
  - `api.db` 同步存储门面（**仅供 admin.js 用**；前台页面一律走异步接口）：`get() / save() / reset() / uid(prefix) / list(name) / add(name, obj) / update(name, id, patch) / remove(name, id) / find(name, id) / today()`，与旧 `window.DB` 完全同名同义
  - `api.auth.register(data)` — data `{nickname, email, password, degree, year}`，成功自动建立会话，返回 `{id, nickname, email}`
  - `api.auth.login({email, password})` — 封禁账号拒绝；成功返回 `{id, nickname, email, role, status}`
  - `api.auth.logout()` / `api.auth.me()`（未登录返回 `ok(null)`）
  - 种子数据里可直接登录的演示账号：`admin@campus.edu/admin12345`（admin）、`wang@demo.edu/12345678`（正常）、`zhao@demo.edu/12345678`（禁言）、`bad@demo.edu/12345678`（封禁）

- [ ] **Step 1: 追加失败测试（文件末尾 `console.log(results.join('\n'))` 之前插入）**

```js
  /* ================= A0 api 核心：存储 + auth ================= */
  const a = await loadScript(['js/api.js'], { seedScript: 'localStorage.clear();window.__API_DELAY__=0;' });
  const aw = a.dom.window, api0 = aw.api;
  check('A0 api.js 加载无错误', a.errors.length === 0 && typeof api0 === 'object');
  check('A0 默认种子已播种', !!api0 && aw.localStorage.getItem('campus_net_2_db_v2') !== null);

  /* 注册：重复邮箱失败（含教学场景 taken@example.com） */
  const reg1 = await api0.auth.register({ nickname: '小郑', email: 'a@b.com', password: 'abc12345', degree: '本科', year: '2026' });
  check('A0 注册成功', reg1.ok === true && reg1.data.nickname === '小郑');
  const reg2 = await api0.auth.register({ nickname: '小郑2', email: 'a@b.com', password: 'abc12345', degree: '本科', year: '2026' });
  check('A0 重复邮箱注册失败', reg2.ok === false && reg2.message.indexOf('已被注册') > -1);
  const reg3 = await api0.auth.register({ nickname: '测', email: 'taken@example.com', password: 'abc12345', degree: '本科', year: '2026' });
  check('A0 教学邮箱 taken@example.com 仍被拦', reg3.ok === false && reg3.message.indexOf('已被注册') > -1);

  /* 注册即登录：me 能拿到当前用户 */
  const me1 = await api0.auth.me();
  check('A0 注册后自动建立会话', me1.ok === true && me1.data && me1.data.nickname === '小郑');

  /* 会话独立于数据库 key（放在 logout 之前查——logout 会删会话 key） */
  check('A0 会话与数据库分 key 存储',
    aw.localStorage.getItem('campus_net_2_db_v2') !== null &&
    aw.localStorage.getItem('campus_net_2_session') !== null);

  /* 登录：账密错误 / 封禁拒绝 / 成功 */
  const lg1 = await api0.auth.login({ email: 'a@b.com', password: 'wrong99999' });
  check('A0 密码错误 → message', lg1.ok === false && lg1.message.indexOf('不正确') > -1);
  const lg2 = await api0.auth.login({ email: 'bad@demo.edu', password: '12345678' });
  check('A0 封禁账号拒绝登录', lg2.ok === false && lg2.message.indexOf('封禁') > -1);
  const lg3 = await api0.auth.login({ email: 'admin@campus.edu', password: 'admin12345' });
  check('A0 管理员演示账号可登录', lg3.ok === true && lg3.data.role === 'admin');

  /* 登出 → me 为 null */
  await api0.auth.logout();
  const me2 = await api0.auth.me();
  check('A0 登出后 me 返回 null', me2.ok === true && me2.data === null);
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: FAIL —— `A0 api.js 加载无错误` 等全部 ❌（js/api.js 不存在，loadScript 读文件抛错；用 try/catch 包一下 loadScript 调用不必，直接让它红）

注意：如果 `loadScript` 因文件不存在抛异常导致整个脚本崩掉，这是预期的失败形态；实现 api.js 后即恢复。

- [ ] **Step 3: 创建 js/api.js（核心部分）**

```js
/* ============================================================
   校园网 2.0 —— 统一假后端（api.js）
   对外全部是异步接口（Promise），成功 { ok: true, data }，失败 { ok: false, message }
   内部用 localStorage 模拟两样东西：
     campus_net_2_db_v2     数据库（路径 / 真题 / 帖子 / 用户 / 公告…）
     campus_net_2_session   会话（模拟 token，{ userId, loginAt }）
   换真后端时：接口签名不变，把内部实现换成 fetch('/api/...') 即可，页面代码零改动。
   测试提速：页面加载前设置 window.__API_DELAY__ = 0 可去掉模拟延迟。
   说明：密码明文存储仅为教学演示！真实项目必须在服务端做哈希，绝不明文保存。
   ============================================================ */
(function (global) {
  'use strict';

  var DB_KEY = 'campus_net_2_db_v2';
  var SESSION_KEY = 'campus_net_2_session';
  var IMG_MAX_BYTES = 1048576;                    /* 图片实存上限 1MB */
  var DELAY_OVERRIDE = global.__API_DELAY__ != null ? global.__API_DELAY__ : null;

  function delay() {
    var ms = DELAY_OVERRIDE != null ? DELAY_OVERRIDE : Math.round(300 + Math.random() * 300);
    return new Promise(function (r) { setTimeout(r, ms); });
  }
  function ok(data) { return { ok: true, data: data }; }
  function fail(message) { return { ok: false, message: message }; }

  /* ---------- 种子数据（首次打开播种；与旧 data.js 同源，结构升级到 v2） ---------- */
  var HOUR = 3600 * 1000;
  var TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  function defaultDB() {
    var now = Date.now();
    return {
      version: 2,

      announce: [
        '新学期真题已上线，欢迎下载',
        '「场馆预约」路径已变更，点击查看新路径',
        '社区新增「失物招领」板块，捡到东西发这里'
      ],

      quick: [
        { id: 'q1', icon: '📝', name: '请假申请', route: '企业微信 → 学生事务服务 → 请假申请', order: 1, enabled: true },
        { id: 'q2', icon: '🔧', name: '宿舍报修', route: '企业微信 → 后勤服务 → 我要报修', order: 2, enabled: true },
        { id: 'q3', icon: '💳', name: '在线缴费', route: '企业微信 → 财务缴费 → 学费缴纳', order: 3, enabled: true },
        { id: 'q4', icon: '🏀', name: '场馆预约', route: '企业微信 → 场馆预约 → 羽毛球 / 篮球', order: 4, enabled: true },
        { id: 'q5', icon: '📜', name: '证明开具', route: '企业微信 → 证明服务 → 在校证明', order: 5, enabled: true },
        { id: 'q6', icon: '🪪', name: '校园卡挂失', route: '企业微信 → 校园卡 → 挂失', order: 6, enabled: true },
        { id: 'q7', icon: '📚', name: '图书续借', route: '企业微信 → 图书馆 → 借阅管理', order: 7, enabled: true },
        { id: 'q8', icon: '📊', name: '成绩查询', route: '企业微信 → 教务服务 → 我的成绩', order: 8, enabled: true }
      ],

      /* ② 企微路径导航（新增 category 分类字段） */
      paths: [
        { id: 'p1', name: '学生请假申请',      route: '企业微信 → 工作台 → 学生事务服务 → 请假申请', url: '', category: '教务学习', views: 2300, status: 'online',  updated: '2026-10-12' },
        { id: 'p2', name: '宿舍设施报修',      route: '企业微信 → 工作台 → 后勤服务 → 我要报修',     url: '', category: '生活服务', views: 1800, status: 'online',  updated: '2026-10-09' },
        { id: 'p3', name: '学费 / 住宿费缴纳', route: '企业微信 → 工作台 → 财务缴费 → 学费缴纳',      url: '', category: '缴费报销', views: 1500, status: 'online',  updated: '2026-10-05' },
        { id: 'p4', name: '体育馆场地预约',    route: '企业微信 → 工作台 → 场馆预约 → 羽毛球 / 篮球', url: '', category: '场馆预约', views: 1200, status: 'online',  updated: '2026-10-15' },
        { id: 'p5', name: '在校证明开具',      route: '企业微信 → 工作台 → 证明服务 → 在校证明',       url: '', category: '证明服务', views: 986,  status: 'online',  updated: '2026-09-28' },
        { id: 'p6', name: '一卡通充值',        route: '企业微信 → 工作台 → 校园卡 → 卡片充值',         url: '', category: '生活服务', views: 640,  status: 'offline', updated: '2026-09-20' }
      ],

      /* ③ 真题资源：file.kind = image（实存可下载）/ meta（仅登记） */
      exams: [
        { id: 'e1', title: '2025-2026 学年第一学期期末试卷', course: '高等数学 A（一）', category: '高等数学', term: '2025-2026 第一学期', uploaderId: 'u2', uploader: '王同学', downloads: 356, likes: 128, status: 'approved', visible: true, date: '2026-10-14', file: { kind: 'image', name: '高数期末卷.png', size: 1024, dataUrl: TINY_PNG } },
        { id: 'e2', title: '2024-2025 学年第二学期期末试卷', course: '数据结构', category: '数据结构', term: '2024-2025 第二学期', uploaderId: 'u3', uploader: '陈同学', downloads: 298, likes: 102, status: 'approved', visible: true, date: '2026-10-11', file: { kind: 'meta', name: '数据结构期末卷.pdf', size: 2048000 } },
        { id: 'e3', title: '2024-2025 学年第一学期期末试卷', course: '大学英语（四）', category: '大学英语', term: '2024-2025 第一学期', uploaderId: 'u6', uploader: '张同学', downloads: 271, likes: 95, status: 'approved', visible: true, date: '2026-10-08', file: { kind: 'meta', name: '大学英语四.pdf', size: 1536000 } },
        { id: 'e4', title: '2024-2025 学年第一学期期末试卷', course: '线性代数', category: '线性代数', term: '2024-2025 第一学期', uploaderId: 'u2', uploader: '王同学', downloads: 233, likes: 88, status: 'approved', visible: true, date: '2026-10-02', file: { kind: 'meta', name: '线代期末卷.pdf', size: 1800000 } },
        { id: 'e5', title: '2023-2024 学年期末回忆版（含答案）', course: '大学物理（二）', category: '大学物理', term: '2023-2024 第二学期', uploaderId: 'u6', uploader: '孙同学', downloads: 0, likes: 0, status: 'pending', visible: false, date: '2026-10-17', file: { kind: 'meta', name: '大物回忆版.pdf', size: 2500000 } },
        { id: 'e6', title: '计算机网络期中测验扫描件', course: '计算机网络', category: '计算机网络', term: '2025-2026 第一学期', uploaderId: 'u3', uploader: '周同学', downloads: 0, likes: 0, status: 'pending', visible: false, date: '2026-10-18', file: { kind: 'image', name: '计网期中.jpg', size: 2048, dataUrl: TINY_PNG } },
        { id: 'e7', title: '概率论历年卷（清晰扫描）', course: '概率论与数理统计', category: '概率论与数理统计', term: '2024-2025 第二学期', uploaderId: 'u4', uploader: '吴同学', downloads: 156, likes: 61, status: 'approved', visible: false, date: '2026-09-26', file: { kind: 'meta', name: '概率论历年卷.pdf', size: 2200000 } }
      ],

      /* ④ 校园社区帖子：replies 为回帖数组（数量由 length 派生），createdAt 存毫秒 */
      posts: [
        { id: 't1', board: '二手交易', title: '九成新自行车（毕业甩卖）', content: '女生山地车，骑行不到一年，刹车灵敏，送车锁。自提在南苑宿舍。', authorId: 'u3', author: '陈同学', meta: '¥120', status: 'approved', createdAt: now - 10 * 60 * 1000, replies: [
          { id: 'r1', authorId: 'u6', author: '张同学', content: '能刀 100 吗？', createdAt: now - 8 * 60 * 1000 },
          { id: 'r2', authorId: 'u3', author: '陈同学', content: '110 交个朋友，明天就可以看车。', createdAt: now - 5 * 60 * 1000 }
        ] },
        { id: 't2', board: '二手交易', title: 'Kindle Paperwhite 4', content: '95 新，无划痕，带原装保护套和充电线，350 出。', authorId: 'u2', author: '刘同学', meta: '¥350', status: 'approved', createdAt: now - HOUR, replies: [] },
        { id: 't3', board: '二手交易', title: '高数课本 + 习题册全套', content: '同济版高数上下册 + 习题全解，有少量笔记，15 元打包。', authorId: 'u2', author: '王同学', meta: '¥15', status: 'approved', createdAt: now - 3 * HOUR, replies: [] },
        { id: 't4', board: '失物招领', title: '【拾物】南苑食堂捡到校园卡一张', content: '中午在南苑食堂二楼捡到一张校园卡，已交给食堂阿姨，失主可以去认领。', authorId: 'u3', author: '匿名', meta: '待认领', status: 'approved', createdAt: now - 30 * 60 * 1000, replies: [] },
        { id: 't5', board: '失物招领', title: '【寻物】蓝色保温杯，落在一教', content: '昨晚在一教 305 上完自习，落了一个蓝色保温杯，有捡到的同学万分感谢！', authorId: 'u6', author: '张同学', meta: '寻找中', status: 'approved', createdAt: now - 2 * HOUR, replies: [] },
        { id: 't6', board: '失物招领', title: '【拾物】图书馆四楼捡到 AirPods', content: '图书馆四楼靠窗座位捡到一只 AirPods（右耳），描述特征私聊。', authorId: 'u3', author: '匿名', meta: '待认领', status: 'approved', createdAt: now - 26 * HOUR, replies: [] },
        { id: 't7', board: '学习交流', title: '数据结构期末复习经验分享', content: '把历年卷刷了两遍，重点在树和图的手写算法题，附复习提纲，需要的留言。', authorId: 'u2', author: '李同学', meta: '经验分享', status: 'approved', createdAt: now - 27 * HOUR, replies: [
          { id: 'r3', authorId: 'u6', author: '张同学', content: '求提纲！', createdAt: now - 20 * HOUR },
          { id: 'r4', authorId: 'u3', author: '陈同学', content: '感谢分享，已收藏。', createdAt: now - 18 * HOUR },
          { id: 'r5', authorId: 'u2', author: '林同学', content: '链表反转考了手写代码。', createdAt: now - 15 * HOUR }
        ] },
        { id: 't8', board: '学习交流', title: '挑战杯组队，求小程序方向队友', content: '已有两人（产品 + 后端），缺前端和设计，选题方向小程序，有兴趣联系。', authorId: 'u6', author: '黄同学', meta: '组队互助', status: 'approved', createdAt: now - 50 * HOUR, replies: [] },
        { id: 't9', board: '学习交流', title: '代考、包过，加微信详聊', content: '违规广告帖。', authorId: 'u5', author: '可疑账号', meta: '违规内容', status: 'banned', createdAt: now - 3 * HOUR, replies: [] },
        { id: 't10', board: '二手交易', title: '转让电动车（八成新）', content: '续航 40km，带发票，毕业低价转。', authorId: 'u6', author: '杨同学', meta: '¥800', status: 'pending', createdAt: now - 20 * 60 * 1000, replies: [] },
        { id: 't11', board: '学习交流', title: '大二选课建议求教（附培养方案）', content: '想走后端方向，选分布式数据库还是编译原理？', authorId: 'u2', author: '林同学', meta: '课程问答', status: 'pending', createdAt: now - HOUR, replies: [] }
      ],

      /* ⑤ 用户：v2 增加 email / password（演示明文）；role 用 admin/student */
      users: [
        { id: 'u1', name: '郑同学', nickname: '郑同学', email: 'admin@campus.edu', password: 'admin12345', sid: '2024010101', college: '计算机学院',   degree: '本科', year: '2024', role: 'admin',   status: '正常', uploads: 3, posts: 12, join: '2026-03-01' },
        { id: 'u2', name: '王同学', nickname: '王同学', email: 'wang@demo.edu',    password: '12345678',   sid: '2024010235', college: '软件学院',     degree: '本科', year: '2024', role: 'student', status: '正常', uploads: 2, posts: 8,  join: '2026-03-12' },
        { id: 'u3', name: '陈同学', nickname: '陈同学', email: 'chen@demo.edu',    password: '12345678',   sid: '2024020788', college: '电子信息学院', degree: '本科', year: '2024', role: 'student', status: '正常', uploads: 1, posts: 21, join: '2026-04-02' },
        { id: 'u4', name: '赵同学', nickname: '赵同学', email: 'zhao@demo.edu',    password: '12345678',   sid: '2024031120', college: '数学学院',     degree: '本科', year: '2024', role: 'student', status: '禁言', uploads: 1, posts: 3,  join: '2026-04-19' },
        { id: 'u5', name: '可疑账号', nickname: '可疑账号', email: 'bad@demo.edu', password: '12345678',   sid: '2024999001', college: '—',          degree: '本科', year: '2024', role: 'student', status: '封禁', uploads: 0, posts: 1,  join: '2026-10-18' },
        { id: 'u6', name: '张同学', nickname: '张同学', email: 'zhang@demo.edu',   password: '12345678',   sid: '2024050342', college: '机械学院',     degree: '本科', year: '2025', role: 'student', status: '正常', uploads: 0, posts: 5,  join: '2026-09-06' }
      ],

      categories: ['高等数学', '数据结构', '大学英语', '线性代数', '概率论与数理统计', '大学物理', 'C 语言程序设计', '计算机网络']
    };
  }

  /* ---------- 同步存储门面（供 admin.js 复用；前台页面请走异步接口） ---------- */
  var cache = null;

  function readDB() {
    if (cache) return cache;
    var raw = null;
    try { raw = global.localStorage.getItem(DB_KEY); } catch (e) { raw = null; }
    if (raw) {
      try { cache = JSON.parse(raw); } catch (e) { cache = null; }
      if (cache && cache.version !== 2) cache = null;      /* 旧版本数据直接重播 */
    }
    if (!cache) { cache = defaultDB(); writeDB(); }
    return cache;
  }

  function writeDB() {
    try {
      global.localStorage.setItem(DB_KEY, JSON.stringify(cache));
      return true;
    } catch (e) {
      console.warn('本地存储写入失败（可能已满）', e);
      return false;
    }
  }

  var db = {
    get: function () { return readDB(); },
    save: function () { writeDB(); },
    reset: function () { cache = defaultDB(); writeDB(); return cache; },
    uid: function (prefix) {
      return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    },
    list: function (name) { var d = readDB(); if (!d[name]) d[name] = []; return d[name]; },
    add: function (name, obj) {
      var arr = db.list(name);
      obj.id = obj.id || db.uid(name.slice(0, 1));
      arr.push(obj); writeDB(); return obj;
    },
    update: function (name, id, patch) {
      var arr = db.list(name);
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].id === id) {
          for (var k in patch) { if (Object.prototype.hasOwnProperty.call(patch, k)) arr[i][k] = patch[k]; }
          writeDB(); return arr[i];
        }
      }
      return null;
    },
    remove: function (name, id) {
      var arr = db.list(name);
      for (var i = 0; i < arr.length; i++) { if (arr[i].id === id) { arr.splice(i, 1); writeDB(); return true; } }
      return false;
    },
    find: function (name, id) {
      var arr = db.list(name);
      for (var i = 0; i < arr.length; i++) { if (arr[i].id === id) return arr[i]; }
      return null;
    },
    today: function () {
      var d = new Date(), m = d.getMonth() + 1, day = d.getDate();
      return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
    }
  };

  /* ---------- 会话（模拟 token） ---------- */
  function readSession() {
    try { return JSON.parse(global.localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; }
  }
  function writeSession(userId) {
    try { global.localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: userId, loginAt: Date.now() })); } catch (e) {}
  }
  function clearSession() {
    try { global.localStorage.removeItem(SESSION_KEY); } catch (e) {}
  }
  function currentUser() {
    var s = readSession();
    if (!s || !s.userId) return null;
    return db.find('users', s.userId) || null;
  }
  function pubUser(u) {
    return { id: u.id, nickname: u.nickname, email: u.email, role: u.role, status: u.status };
  }

  /* 写操作统一闸门：未登录 / 封禁 */
  function gateWrite() {
    var u = currentUser();
    if (!u) return { msg: '请先登录后再操作' };
    if (u.status === '封禁') return { msg: '账号已被封禁，无法操作' };
    return { user: u };
  }
  /* 发帖 / 回帖额外闸门：禁言 */
  function gateSpeak() {
    var g = gateWrite();
    if (g.msg) return g;
    if (g.user.status === '禁言') return { msg: '账号已被禁言，暂时无法发帖 / 回帖' };
    return g;
  }

  var api = { db: db, IMG_MAX_BYTES: IMG_MAX_BYTES };

  /* ================= auth ================= */
  api.auth = {

    register: function (data) {
      return delay().then(function () {
        if (!data || !data.nickname || !data.email || !data.password) return fail('注册信息不完整');
        var taken = data.email === 'taken@example.com' ||
          db.list('users').some(function (u) { return u.email === data.email; });
        if (taken) return fail('该邮箱已被注册');
        var u = db.add('users', {
          name: data.nickname, nickname: data.nickname,
          email: data.email, password: data.password,
          degree: data.degree || '本科', year: data.year || '2026',
          role: 'student', status: '正常',
          uploads: 0, posts: 0, join: db.today()
        });
        writeSession(u.id);
        return ok({ id: u.id, nickname: u.nickname, email: u.email });
      });
    },

    login: function (data) {
      return delay().then(function () {
        var user = null;
        db.list('users').some(function (u) { if (u.email === data.email) { user = u; return true; } return false; });
        if (!user) return fail('该邮箱尚未注册，请先注册账号');
        if (user.password !== data.password) return fail('邮箱或密码不正确');
        if (user.status === '封禁') return fail('账号已被封禁，无法登录');
        writeSession(user.id);
        return ok(pubUser(user));
      });
    },

    logout: function () {
      return delay().then(function () { clearSession(); return ok(true); });
    },

    me: function () {
      return delay().then(function () {
        var u = currentUser();
        return ok(u ? pubUser(u) : null);
      });
    }
  };

  global.api = api;
})(window);
```

- [ ] **Step 4: 运行测试确认新增用例全绿**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，A0 节全部 ✅，既有 T1–T4 仍全绿（页面还没改）

- [ ] **Step 5: Commit**

```bash
git add js/api.js .workbuddy/smoke-test-dynamic.js
git commit -m "api.js 核心：v2 存储 + 种子数据 + 会话 + auth 异步接口"
```

---

### Task 3: api.js 公开内容接口 —— paths / exams / posts / site

**Files:**
- Modify: `js/api.js`（在 `global.api = api;` 之前插入本任务的接口定义）
- Test: `.workbuddy/smoke-test-dynamic.js`（追加「A1 内容接口」一节）

**Interfaces:**
- Consumes: Task 2 的 `db / delay / ok / fail / gateWrite / gateSpeak / currentUser`
- Produces:
  - `api.paths.list({keyword, category})` → `{ list, categories }`（只含 online，按 views 降序）
  - `api.exams.list({keyword, category})` → `{ list, categories }`（只含 approved 且 visible）
  - `api.exams.upload({title, course, term, category, file})` — file `{kind:'image'|'meta', name, size, dataUrl?}`；需登录；一律 pending；返回 `{id}`
  - `api.exams.download(id)` — 需登录；下载量 +1；返回 `{id, title, course, file}`
  - `api.posts.list({keyword, board})` → `{ list, boards }`（只含 approved，createdAt 降序）
  - `api.posts.get(id)` → `{ post }`（非 approved 返回失败「帖子不存在或已被删除」）
  - `api.posts.create({board, title, content})` — 需登录非禁言 → pending，返回 `{id, message}`
  - `api.posts.reply(id, {content})` — 需登录非禁言 → 立即追加，返回 `{post}`
  - `api.site.home()` → `{ announce, quick, categories, paths, exams, posts }`（首页一次拿全）

- [ ] **Step 1: 追加失败测试（A0 节之后插入）**

```js
  /* ================= A1 内容接口：paths / exams / posts / site ================= */
  const b = await loadScript(['js/api.js'], { seedScript: 'localStorage.clear();window.__API_DELAY__=0;' });
  const bw = b.dom.window, apiA = bw.api;

  /* paths.list */
  const pl = await apiA.paths.list({});
  check('A1 paths.list 只含上架路径', pl.ok && pl.data.list.length === 5);
  check('A1 paths.list 返回分类列表', pl.data.categories.indexOf('教务学习') > -1);
  const pl2 = await apiA.paths.list({ category: '教务学习' });
  check('A1 paths 分类过滤', pl2.data.list.length === 1 && pl2.data.list[0].name === '学生请假申请');
  const pl3 = await apiA.paths.list({ keyword: '报修' });
  check('A1 paths 关键词搜索', pl3.data.list.length === 1 && pl3.data.list[0].id === 'p2');

  /* exams.list：approved + visible = e1..e4 */
  const el = await apiA.exams.list({});
  check('A1 exams.list 只含已通过且展示', el.ok && el.data.list.length === 4);
  const el2 = await apiA.exams.list({ category: '高等数学' });
  check('A1 exams 分类过滤', el2.data.list.length === 1 && el2.data.list[0].id === 'e1');

  /* exams.upload：未登录拦截；图片实存进 pending；超 1MB 拒绝；非图片登记元信息 */
  const up0 = await apiA.exams.upload({ title: 't', course: 'c', term: 'x', file: { kind: 'meta', name: 'a.pdf', size: 1 } });
  check('A1 未登录上传被拦', up0.ok === false && up0.message.indexOf('请先登录') > -1);
  await apiA.auth.login({ email: 'wang@demo.edu', password: '12345678' });
  const up1 = await apiA.exams.upload({ title: '操作系统期末卷', course: '操作系统', term: '2024-2025 第一学期', category: '数据结构', file: { kind: 'image', name: 'os.png', size: 900, dataUrl: 'data:image/png;base64,xxx' } });
  check('A1 图片上传成功 → pending', up1.ok && up1.data.id);
  const up2 = await apiA.exams.upload({ title: 't', course: 'c', file: { kind: 'image', name: 'big.png', size: 2 * 1048576, dataUrl: 'data:image/png;base64,xxx' } });
  check('A1 超 1MB 图片被拒', up2.ok === false && up2.message.indexOf('1MB') > -1);
  const up3 = await apiA.exams.upload({ title: 't', course: 'c', file: { kind: 'meta', name: 'a.pdf', size: 3000000 } });
  check('A1 非图片仅登记元信息', up3.ok === true);
  const up4 = await apiA.exams.upload({ title: 't', course: 'c', file: null });
  check('A1 未选文件被拦', up4.ok === false && up4.message.indexOf('请先选择文件') > -1);
  const el3 = await apiA.exams.list({});
  check('A1 待审核资源不出现在列表', el3.data.list.length === 4);

  /* exams.download：计数 + 未登录拦截 */
  const dl0 = await apiA.exams.download('e1');
  check('A1 登录后可下载图片真题', dl0.ok && dl0.data.file.kind === 'image' && dl0.data.file.dataUrl);
  check('A1 下载后计数 +1', bw.api.db.find('exams', 'e1').downloads === 357);
  await apiA.auth.logout();
  const dl1 = await apiA.exams.download('e1');
  check('A1 未登录下载被拦', dl1.ok === false && dl1.message.indexOf('请先登录') > -1);

  /* posts：列表 / 发帖审核闸门 / 回帖 */
  const ps = await apiA.posts.list({});
  check('A1 posts.list 只含已发布', ps.ok && ps.data.list.length === 8);
  check('A1 posts.list 最新在上（倒序）', ps.data.list[0].id === 't1');
  const ps2 = await apiA.posts.list({ board: '二手交易' });
  check('A1 posts 版块过滤', ps2.data.list.length === 3);
  const ps3 = await apiA.posts.list({ keyword: '自行车' });
  check('A1 posts 关键词搜索命中标题/正文', ps3.data.list.length === 1 && ps3.data.list[0].id === 't1');
  const pg = await apiA.posts.get('t1');
  check('A1 posts.get 返回帖子与回帖', pg.ok && pg.data.post.replies.length === 2);
  const pgBad = await apiA.posts.get('t9');
  check('A1 被封禁帖子 404', pgBad.ok === false && pgBad.message.indexOf('不存在') > -1);
  const pg404 = await apiA.posts.get('nope');
  check('A1 不存在的帖子 404', pg404.ok === false);

  await apiA.auth.login({ email: 'zhao@demo.edu', password: '12345678' });   /* 赵同学：禁言 */
  const pc0 = await apiA.posts.create({ board: '学习交流', title: '禁言测试', content: 'x' });
  check('A1 禁言用户不能发帖', pc0.ok === false && pc0.message.indexOf('禁言') > -1);
  const pr0 = await apiA.posts.reply('t1', { content: '禁言测试' });
  check('A1 禁言用户不能回帖', pr0.ok === false && pr0.message.indexOf('禁言') > -1);

  await apiA.auth.login({ email: 'chen@demo.edu', password: '12345678' });
  const pc1 = await apiA.posts.create({ board: '二手交易', title: '测试出书', content: '数据结构教材 10 元' });
  check('A1 发帖成功进待审核', pc1.ok === true && pc1.data.message.indexOf('待') > -1);
  const ps4 = await apiA.posts.list({});
  check('A1 待审核帖子前台不可见', ps4.data.list.length === 8);
  const pr1 = await apiA.posts.reply('t1', { content: '我想要！' });
  check('A1 回帖立即可见', pr1.ok === true && pr1.data.post.replies.length === 3);

  /* site.home：首页聚合 */
  const home = await apiA.site.home();
  check('A1 site.home 聚合首页数据', home.ok && home.data.paths.length === 5 &&
    home.data.exams.length === 4 && home.data.posts.length === 8 &&
    home.data.quick.length === 8 && home.data.announce.length === 3);
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: FAIL —— A1 节 ❌（`apiA.paths` 等为 undefined）

- [ ] **Step 3: 在 api.js 的 `global.api = api;` 之前插入实现**

```js
  /* ================= paths（公开，只读） ================= */
  api.paths = {
    list: function (q) {
      return delay().then(function () {
        q = q || {};
        var kw = (q.keyword || '').trim().toLowerCase();
        var list = db.list('paths')
          .filter(function (p) { return p.status === 'online'; })
          .filter(function (p) { return !q.category || q.category === '全部' || p.category === q.category; })
          .filter(function (p) { return !kw || (p.name + ' ' + p.route).toLowerCase().indexOf(kw) > -1; })
          .sort(function (a, b) { return (b.views || 0) - (a.views || 0); });
        var cats = [];
        db.list('paths').forEach(function (p) {
          if (p.status === 'online' && p.category && cats.indexOf(p.category) < 0) cats.push(p.category);
        });
        return ok({ list: list, categories: cats });
      });
    }
  };

  /* ================= exams（浏览公开，上传/下载需登录） ================= */
  api.exams = {
    list: function (q) {
      return delay().then(function () {
        q = q || {};
        var kw = (q.keyword || '').trim().toLowerCase();
        var list = db.list('exams')
          .filter(function (e) { return e.status === 'approved' && e.visible; })
          .filter(function (e) { return !q.category || q.category === '全部' || e.category === q.category; })
          .filter(function (e) { return !kw || (e.course + ' ' + e.title + ' ' + e.category + ' ' + e.term).toLowerCase().indexOf(kw) > -1; })
          .sort(function (a, b) { return (b.downloads || 0) - (a.downloads || 0); });
        return ok({ list: list, categories: db.list('categories').slice() });
      });
    },

    upload: function (data) {
      return delay().then(function () {
        var g = gateWrite();
        if (g.msg) return fail(g.msg);
        data = data || {};
        if (!data.file || !data.file.name) return fail('请先选择文件');
        if (!data.title || !data.course) return fail('请填写资源标题与课程名称');
        if (data.file.kind === 'image') {
          if (!data.file.dataUrl) return fail('图片读取失败，请重新选择');
          if ((data.file.size || 0) > IMG_MAX_BYTES) return fail('图片过大，请压缩到 1MB 以内后重试');
        }
        var cats = db.list('categories');
        var e = db.add('exams', {
          title: data.title, course: data.course,
          term: data.term || '', category: data.category || cats[0] || '未分类',
          uploaderId: g.user.id, uploader: g.user.nickname,
          downloads: 0, likes: 0, status: 'pending', visible: false,
          date: db.today(),
          file: {
            kind: data.file.kind === 'image' ? 'image' : 'meta',
            name: data.file.name, size: data.file.size || 0,
            dataUrl: data.file.kind === 'image' ? data.file.dataUrl : undefined
          }
        });
        return ok({ id: e.id, message: '已提交，待管理员审核' });
      });
    },

    download: function (id) {
      return delay().then(function () {
        var g = gateWrite();
        if (g.msg) return fail(g.msg);
        var e = db.find('exams', id);
        if (!e || e.status !== 'approved' || !e.visible) return fail('资源不存在或未公开展示');
        db.update('exams', id, { downloads: (e.downloads || 0) + 1 });
        return ok({ id: e.id, title: e.title, course: e.course, file: e.file });
      });
    }
  };

  /* ================= posts（浏览公开，发帖/回帖需登录） ================= */
  var BOARDS = ['二手交易', '失物招领', '学习交流'];

  api.posts = {
    list: function (q) {
      return delay().then(function () {
        q = q || {};
        var kw = (q.keyword || '').trim().toLowerCase();
        var list = db.list('posts')
          .filter(function (p) { return p.status === 'approved'; })
          .filter(function (p) { return !q.board || q.board === '全部' || p.board === q.board; })
          .filter(function (p) { return !kw || (p.title + ' ' + p.content + ' ' + p.author).toLowerCase().indexOf(kw) > -1; })
          .sort(function (a, b) { return b.createdAt - a.createdAt; });
        return ok({ list: list, boards: ['全部'].concat(BOARDS) });
      });
    },

    get: function (id) {
      return delay().then(function () {
        var p = db.find('posts', id);
        if (!p || p.status !== 'approved') return fail('帖子不存在或已被删除');
        return ok({ post: p });
      });
    },

    create: function (data) {
      return delay().then(function () {
        var g = gateSpeak();
        if (g.msg) return fail(g.msg);
        data = data || {};
        if (!data.title || !data.content) return fail('标题与正文都不能为空');
        if (BOARDS.indexOf(data.board) < 0) return fail('请选择版块');
        var p = db.add('posts', {
          board: data.board, title: data.title, content: data.content,
          meta: data.meta || '', authorId: g.user.id, author: g.user.nickname,
          status: 'pending', createdAt: Date.now(), replies: []
        });
        return ok({ id: p.id, message: '已提交，待管理员审核' });
      });
    },

    reply: function (id, data) {
      return delay().then(function () {
        var g = gateSpeak();
        if (g.msg) return fail(g.msg);
        var p = db.find('posts', id);
        if (!p || p.status !== 'approved') return fail('帖子不存在或已被删除');
        if (!data || !data.content || !data.content.trim()) return fail('回帖内容不能为空');
        p.replies.push({
          id: db.uid('r'), authorId: g.user.id, author: g.user.nickname,
          content: data.content.trim(), createdAt: Date.now()
        });
        db.save();
        return ok({ post: p });
      });
    }
  };

  /* ================= site：首页聚合（公开） ================= */
  api.site = {
    home: function () {
      return delay().then(function () {
        var d = readDB();
        return ok({
          announce: d.announce.slice(),
          quick: d.quick.filter(function (q) { return q.enabled !== false; })
                        .sort(function (a, b) { return (a.order || 0) - (b.order || 0); }),
          categories: d.categories.slice(),
          paths: d.paths.filter(function (p) { return p.status === 'online'; }),
          exams: d.exams.filter(function (e) { return e.status === 'approved' && e.visible; }),
          posts: d.posts.filter(function (p) { return p.status === 'approved'; })
        });
      });
    }
  };
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，A1 节全部 ✅

- [ ] **Step 5: Commit**

```bash
git add js/api.js .workbuddy/smoke-test-dynamic.js
git commit -m "api.js 公开内容接口：paths/exams/posts/site"
```

---

### Task 4: api.js 管理接口

**Files:**
- Modify: `js/api.js`（`api.site` 定义之后、`global.api = api;` 之前插入）
- Test: `.workbuddy/smoke-test-dynamic.js`（追加「A2 管理接口」一节）

**Interfaces:**
- Consumes: Task 2/3 的工具函数
- Produces（全部需 admin 会话，否则 `fail('需要管理员权限，请用管理员账号登录')`）:
  - `api.admin.guard()` → `{user}`（admin.html 启动时用）
  - `api.admin.reviewExam(id, pass)` / `api.admin.reviewPost(id, pass)`
  - `api.admin.moderatePost(id, action)` — action `'ban' | 'restore' | 'delete'`
  - `api.admin.deleteReply(postId, replyId)`
  - `api.admin.toggleExamVisible(id, visible)`
  - `api.admin.setUserStatus(id, status)` — `'正常' | '禁言' | '封禁'`
  - `api.admin.setUserRole(id, role)` — `'admin' | 'student'`
  - `api.admin.stats()` → 概览统计对象
  - `api.admin.storageUsage()` → `{ used, total, percent }`（字节，按 UTF-16 每字符 2 字节估算）
  - `api.admin.reset()` → 重播种子

- [ ] **Step 1: 追加失败测试（A1 节之后插入）**

```js
  /* ================= A2 管理接口 ================= */
  const c = await loadScript(['js/api.js'], { seedScript: 'localStorage.clear();window.__API_DELAY__=0;' });
  const cw = c.dom.window, apiB = cw.api;

  /* 非管理员全部被拦 */
  const g0 = await apiB.admin.guard();
  check('A2 未登录 guard 被拦', g0.ok === false && g0.message.indexOf('管理员') > -1);
  await apiB.auth.login({ email: 'wang@demo.edu', password: '12345678' });
  const g1 = await apiB.admin.guard();
  check('A2 普通学生 guard 被拦', g1.ok === false);

  /* 完整审核闭环：学生发帖 → 管理员通过 → 前台可见 */
  const np = await apiB.posts.create({ board: '学习交流', title: '闭环测试帖', content: '内容' });
  await apiB.auth.logout();
  await apiB.auth.login({ email: 'admin@campus.edu', password: 'admin12345' });
  const g2 = await apiB.admin.guard();
  check('A2 管理员 guard 通过', g2.ok === true && g2.data.role === 'admin');
  const rp = await apiB.admin.reviewPost(np.data.id, true);
  check('A2 审核帖子通过', rp.ok === true);
  const psA = await apiB.posts.list({});
  check('A2 通过后前台可见', psA.data.list.some(function (p) { return p.id === np.data.id; }));

  /* 驳回 / 封禁 / 恢复 / 删除 */
  const np2 = await apiB.posts.create({ board: '学习交流', title: '将被驳回', content: 'x' });
  await apiB.admin.reviewPost(np2.data.id, false);
  const psB = await apiB.posts.list({});
  check('A2 驳回后前台不可见', !psB.data.list.some(function (p) { return p.id === np2.data.id; }));
  await apiB.admin.moderatePost(np.data.id, 'ban');
  check('A2 封禁帖子', apiB.db.find('posts', np.data.id).status === 'banned');
  await apiB.admin.moderatePost(np.data.id, 'restore');
  check('A2 恢复帖子', apiB.db.find('posts', np.data.id).status === 'approved');
  await apiB.admin.moderatePost(np.data.id, 'delete');
  check('A2 删除帖子', apiB.db.find('posts', np.data.id) === null);

  /* 删回帖 */
  await apiB.admin.deleteReply('t1', 'r1');
  check('A2 删除回帖', apiB.db.find('posts', 't1').replies.length === 1);

  /* 真题审核与展示开关 */
  await apiB.admin.reviewExam('e5', true);
  check('A2 真题通过后可见', (await apiB.exams.list({})).data.list.length === 5);
  await apiB.admin.toggleExamVisible('e5', false);
  check('A2 展示开关下架', (await apiB.exams.list({})).data.list.length === 4);
  await apiB.admin.toggleExamVisible('e5', true);
  await apiB.admin.reviewExam('e5', false);
  check('A2 驳回真题不可见', (await apiB.exams.list({})).data.list.length === 4);

  /* 用户管理：禁言 / 封禁 / 恢复 / 角色 */
  await apiB.admin.setUserStatus('u2', '禁言');
  check('A2 设置禁言', apiB.db.find('users', 'u2').status === '禁言');
  await apiB.admin.setUserStatus('u2', '正常');
  await apiB.admin.setUserRole('u6', 'admin');
  check('A2 设置角色', apiB.db.find('users', 'u6').role === 'admin');
  await apiB.admin.setUserRole('u6', 'student');

  /* 统计与存储用量 */
  const st = await apiB.admin.stats();
  check('A2 stats 返回概览统计', st.ok && typeof st.data.examsPending === 'number' && typeof st.data.users === 'number');
  const su = await apiB.admin.storageUsage();
  check('A2 storageUsage 返回用量', su.ok && su.data.total === 5242880 && su.data.percent >= 0);
  const rs = await apiB.admin.reset();
  check('A2 reset 恢复种子', rs.ok && apiB.db.get().posts.length === 11);
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: FAIL —— A2 节 ❌（`apiB.admin` 为 undefined）

- [ ] **Step 3: 在 api.js 的 `global.api = api;` 之前插入实现**

```js
  /* ================= admin（全部需要管理员会话） ================= */
  function adminGate() {
    var u = currentUser();
    if (!u) return { msg: '需要管理员权限，请用管理员账号登录' };
    if (u.role !== 'admin') return { msg: '需要管理员权限，请用管理员账号登录' };
    return { user: u };
  }
  function adminFn(fn) {
    return delay().then(function () {
      var g = adminGate();
      if (g.msg) return fail(g.msg);
      return ok(fn(g.user));
    });
  }

  api.admin = {
    guard: function () { return adminFn(function (u) { return pubUser(u); }); },

    reviewExam: function (id, pass) {
      return adminFn(function () {
        var e = db.find('exams', id);
        if (!e) return { error: '资源不存在' };
        db.update('exams', id, pass ? { status: 'approved', visible: true } : { status: 'rejected', visible: false });
        return { id: id };
      });
    },

    reviewPost: function (id, pass) {
      return adminFn(function () {
        var p = db.find('posts', id);
        if (!p) return { error: '帖子不存在' };
        db.update('posts', id, { status: pass ? 'approved' : 'banned' });
        return { id: id };
      });
    },

    moderatePost: function (id, action) {
      return adminFn(function () {
        var p = db.find('posts', id);
        if (!p) return { error: '帖子不存在' };
        if (action === 'ban') db.update('posts', id, { status: 'banned' });
        else if (action === 'restore') db.update('posts', id, { status: 'approved' });
        else if (action === 'delete') db.remove('posts', id);
        else return { error: '未知操作' };
        return { id: id, action: action };
      });
    },

    deleteReply: function (postId, replyId) {
      return adminFn(function () {
        var p = db.find('posts', postId);
        if (!p) return { error: '帖子不存在' };
        p.replies = p.replies.filter(function (r) { return r.id !== replyId; });
        db.save();
        return { post: p };
      });
    },

    toggleExamVisible: function (id, visible) {
      return adminFn(function () {
        db.update('exams', id, { visible: !!visible });
        return { id: id, visible: !!visible };
      });
    },

    setUserStatus: function (id, status) {
      return adminFn(function () {
        if (['正常', '禁言', '封禁'].indexOf(status) < 0) return { error: '非法状态' };
        db.update('users', id, { status: status });
        return { id: id, status: status };
      });
    },

    setUserRole: function (id, role) {
      return adminFn(function () {
        if (['admin', 'student'].indexOf(role) < 0) return { error: '非法角色' };
        db.update('users', id, { role: role });
        return { id: id, role: role };
      });
    },

    stats: function () {
      return adminFn(function () {
        var d = readDB();
        var count = function (arr, fn) { return arr.filter(fn).length; };
        return {
          paths: d.paths.length,
          pathsOnline: count(d.paths, function (p) { return p.status === 'online'; }),
          exams: count(d.exams, function (e) { return e.status === 'approved'; }),
          examsPending: count(d.exams, function (e) { return e.status === 'pending'; }),
          examsHidden: count(d.exams, function (e) { return e.status === 'approved' && !e.visible; }),
          posts: count(d.posts, function (p) { return p.status === 'approved'; }),
          postsPending: count(d.posts, function (p) { return p.status === 'pending'; }),
          postsBanned: count(d.posts, function (p) { return p.status === 'banned'; }),
          users: d.users.length,
          usersBanned: count(d.users, function (u) { return u.status !== '正常'; }),
          quick: count(d.quick, function (q) { return q.enabled !== false; })
        };
      });
    },

    storageUsage: function () {
      return adminFn(function () {
        var bytes = 0;
        try { bytes = (global.localStorage.getItem(DB_KEY) || '').length * 2; } catch (e) { bytes = 0; }
        var total = 5 * 1024 * 1024;
        return { used: bytes, total: total, percent: Math.min(100, Math.round(bytes / total * 100)) };
      });
    },

    reset: function () { return adminFn(function () { db.reset(); return true; }); }
  };
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，A2 节全部 ✅

- [ ] **Step 5: Commit**

```bash
git add js/api.js .workbuddy/smoke-test-dynamic.js
git commit -m "api.js 管理接口：审核/封禁/回帖删除/展示开关/用户管理/统计/用量"
```

---

### Task 5: js/auth.js —— 全站会话助手与导航栏登录态

**Files:**
- Create: `js/auth.js`
- Test: `.workbuddy/smoke-test-dynamic.js`（追加「A3 auth」一节）

**Interfaces:**
- Consumes: `api.db`、`api.auth.logout()`（Task 2）
- Produces（每个页面在 `api.js` 之后引入 `auth.js`，并在加载后调用 `Auth.mountNavbar()`）:
  - `Auth.current()` — 同步返回当前用户对象（含 nickname/role/status）或 null
  - `Auth.loginUrl(redirect?)` — 返回 `'register.html?redirect=' + encodeURIComponent(目标)`；不传参数自动取当前页面文件名+查询串
  - `Auth.requireLogin()` — 已登录返回 true；未登录跳登录页并返回 false
  - `Auth.mountNavbar()` — 填充页面上所有 `<span data-auth-slot></span>`：未登录渲染「注册 / 登录」链接；已登录渲染「你好，昵称 + 退出」按钮（退出调 `api.auth.logout()` 后 reload）
  - 新 CSS 类 `.auth-hello`（本任务加进 style.css）

- [ ] **Step 1: 追加失败测试（A2 节之后插入）**

```js
  /* ================= A3 auth.js：会话助手 + 导航栏 ================= */
  const au = await loadScript(['js/api.js', 'js/auth.js'], {
    seedScript: 'localStorage.clear();window.__API_DELAY__=0;',
    html: '<div class="user-actions"><span data-auth-slot></span><a href="admin.html" class="btn btn-primary">后台管理</a></div>'
  });
  const auw = au.dom.window, Auth0 = auw.Auth;
  Auth0.mountNavbar();   /* auth.js 不会自动挂载，测试/页面需显式调用 */
  check('A3 未登录 → 渲染登录链接',
    Auth0 && au.dom.window.document.querySelector('[data-auth-slot]').innerHTML.indexOf('注册 / 登录') > -1);
  check('A3 未登录 current 为 null', Auth0.current() === null);
  check('A3 loginUrl 带当前页回跳参数', Auth0.loginUrl('community.html') === 'register.html?redirect=community.html');

  await auw.api.auth.login({ email: 'wang@demo.edu', password: '12345678' });
  Auth0.mountNavbar();
  const slot = au.dom.window.document.querySelector('[data-auth-slot]');
  check('A3 登录后 → 你好昵称 + 退出按钮',
    slot.textContent.indexOf('你好，王同学') > -1 && !!slot.querySelector('#authLogout'));
  check('A3 保留同容器内其他按钮', !!au.dom.window.document.querySelector('.user-actions .btn-primary'));
  check('A3 登录后 current 拿到用户', Auth0.current() && Auth0.current().nickname === '王同学');

  /* 点退出 → 回到登录链接 */
  slot.querySelector('#authLogout').click();
  await sleep(50);
  Auth0.mountNavbar();
  check('A3 退出后回到登录链接',
    au.dom.window.document.querySelector('[data-auth-slot]').innerHTML.indexOf('注册 / 登录') > -1);
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: FAIL —— A3 节 ❌（Auth 不存在）

- [ ] **Step 3: 创建 js/auth.js**

```js
/* ============================================================
   校园网 2.0 —— 全站会话助手
   依赖：先引入 js/api.js
   用法：页面加载后调用 Auth.mountNavbar()；
        写操作前用 Auth.requireLogin() 拦截未登录用户。
   ============================================================ */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var Auth = {

    /* 当前登录用户（同步读会话），未登录返回 null */
    current: function () {
      try {
        var s = JSON.parse(global.localStorage.getItem('campus_net_2_session') || 'null');
        if (!s || !s.userId) return null;
        return global.api.db.find('users', s.userId) || null;
      } catch (e) { return null; }
    },

    /* 登录页地址（带回跳参数，登录成功后跳回来） */
    loginUrl: function (redirect) {
      var target = redirect || (global.location.pathname.split('/').pop() + global.location.search);
      return 'register.html?redirect=' + encodeURIComponent(target);
    },

    /* 写操作前的登录闸门：未登录 → 跳登录页，返回 false */
    requireLogin: function () {
      if (Auth.current()) return true;
      global.location.href = Auth.loginUrl();
      return false;
    },

    /* 渲染导航栏登录态：填充页面上所有 [data-auth-slot] */
    mountNavbar: function () {
      var slots = global.document.querySelectorAll('[data-auth-slot]');
      if (!slots.length) return;
      var u = Auth.current();
      Array.prototype.forEach.call(slots, function (slot) {
        if (u) {
          slot.innerHTML =
            '<span class="auth-hello">你好，' + esc(u.nickname) + '</span>' +
            '<button type="button" class="btn btn-outline" id="authLogout">退出</button>';
          slot.querySelector('#authLogout').onclick = function () {
            global.api.auth.logout().then(function () { global.location.reload(); });
          };
        } else {
          slot.innerHTML = '<a href="' + Auth.loginUrl() + '" class="btn btn-outline">注册 / 登录</a>';
        }
      });
    }
  };

  global.Auth = Auth;
})(window);
```

- [ ] **Step 4: style.css 追加登录态样式（文件末尾）**

```css
/* ===== 全站导航栏登录态（auth.js 渲染） ===== */
.auth-hello {
  display: inline-flex;
  align-items: center;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-main, #2F4858);
  margin-right: 10px;
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，A3 节全部 ✅

- [ ] **Step 6: Commit**

```bash
git add js/auth.js css/style.css .workbuddy/smoke-test-dynamic.js
git commit -m "auth.js：全站会话助手 + 导航栏登录态渲染"
```

---

### Task 6: register.html/js 升级为全站账号页

**Files:**
- Modify: `register.html`、`js/register.js`、`.workbuddy/smoke-test-dynamic.js`（更新 T1/T4 断言）

**Interfaces:**
- Consumes: `api.auth.register/login/me`（Task 2）、会话 key `campus_net_2_session`
- Produces: 登录/注册成功后 1.2s 跳转 `?redirect=` 目标或 `index.html`；页面加载时用会话恢复已登录横幅

**注意（有意的行为变更，spec §2/§6.4 已确认）**：登录态从 `campus_net_2_reg_user` 改为 `campus_net_2_session`；T1/T4 测试只改存储 key 断言，行为断言全部保留。

- [ ] **Step 1: 更新 T1/T4 测试断言**

`.workbuddy/smoke-test-dynamic.js` 中做三处精确修改：

(a) T1 注册成功断言（原第 89–91 行附近）：

```js
  check('T1 注册成功 → 绿色提示 + 会话建立',
    rd.getElementById('successBox').classList.contains('show') &&
    r.dom.window.localStorage.getItem('campus_net_2_session') !== null);
```

(b) T1 刷新恢复段（原第 94–101 行附近）—— 种子换成会话 key：

```js
  /* 刷新（新 DOM 实例 + 同一 storage）：昵称恢复显示 */
  const dumped = r.dom.window.localStorage.getItem('campus_net_2_session');
  const r2 = await makeDom('register.html', { apiDelay: 0, keys: { campus_net_2_session: dumped } });
```

(c) 其余 `makeDom('register.html'…)` / `makeDom('community.html'…)` 调用统一加 `apiDelay: 0`（r、r3、r4、c、c3 五处；c2 见 Task 9）。加法示例：

```js
  const r = await makeDom('register.html', { apiDelay: 0 });
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 仍全绿（本步只是测试基建适配；register 页面还没改，T1 会话断言此刻应仍是红的——若 T1「会话建立」红，即为预期失败态，继续 Step 3）

- [ ] **Step 3: 修改 register.html**

(a) 导航链接改为全站导航：

```html
      <nav class="nav-links">
        <a href="index.html">首页</a>
        <a href="community.html">校园社区</a>
      </nav>
```

(b) 页面副标题（`page-sub`）替换为：

```html
    <p class="page-sub">加入校内网 2.0，找入口 · 找资料 · 找信息 · 登录后可上传真题、发帖交流（演示管理员：admin@campus.edu / admin12345）</p>
```

(c) 底部脚本替换：

```html
  <script src="js/api.js"></script>
  <script src="js/auth.js"></script>
  <script src="js/register.js"></script>
```

(d) `</form>` 之后、`</div>`（form-card 结束）之前不动；页面末尾 `page-wrap` 内加空占位（无需）。

- [ ] **Step 4: 修改 js/register.js**

(a) 第 17 行 `var USER_KEY = 'campus_net_2_reg_user';` 删除。

(b) 注册提交成功分支（原 156–164 行）替换为：

```js
      if (res.ok) {
        /* 成功：api 已建立会话（campus_net_2_session），显示绿色提示后跳转 */
        successBox.textContent = '🎉 注册成功！欢迎你，' + res.data.nickname +
                                 '。正在进入网站…';
        successBox.classList.add('show');
        showBanner(res.data.nickname);
        document.getElementById('loginEmail').value = res.data.email;
        redirectTo();
      } else {
```

(c) 登录提交成功分支（原 206–210 行）替换为：

```js
      if (res.ok) {
        successBox.textContent = '🎉 登录成功！欢迎回来，' + res.data.nickname + '。正在跳转…';
        successBox.classList.add('show');
        showBanner(res.data.nickname);
        redirectTo();
      } else {
```

(d) `api.register(data)` 改为 `api.auth.register(data)`；`api.login({...})` 改为 `api.auth.login({...})`（各一处）。

(e) 文件末尾「页面加载恢复」段（原 225–232 行）替换为：

```js
  /* ---------- 登录成功 / 注册成功后：跳回来源页（?redirect=）或首页 ---------- */
  function qs(key) {
    var m = new RegExp('[?&]' + key + '=([^&]*)').exec(location.search);
    return m ? m[1] : null;
  }

  function redirectTo() {
    var target = qs('redirect');
    setTimeout(function () {
      location.href = target ? decodeURIComponent(target) : 'index.html';
    }, 1200);
  }

  /* ---------- 页面加载：从会话恢复已登录用户 ---------- */
  api.auth.me().then(function (res) {
    if (res.ok && res.data) {
      showBanner(res.data.nickname);
      document.getElementById('nickname').value = res.data.nickname;
      document.getElementById('loginEmail').value = res.data.email || '';
    }
  });
```

注意：redirectTo 的 1200ms 跳转在 JSDOM 里会触发一次「Not implemented: navigation」jsdomError，属预期噪音——T1/T4 的 errors 断言都发生在提交之前，不受影响。若测试因此变红，把 errors 断言移到提交动作之前执行（仅调整断言时序，不删断言）。

- [ ] **Step 5: 运行测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0；T1/T4 与 A0–A3 全绿（T1「刷新恢复」现在走会话）

- [ ] **Step 6: Commit**

```bash
git add register.html js/register.js .workbuddy/smoke-test-dynamic.js
git commit -m "注册/登录页升级为全站账号页：走 api.auth、会话恢复、登录后回跳"
```

---

### Task 7: 企微导航列表页 paths.html

**Files:**
- Create: `paths.html`、`js/paths.js`
- Modify: `css/style.css`（末尾追加分类条样式）、`.workbuddy/smoke-test-dynamic.js`（追加「P1 导航页」一节）

**Interfaces:**
- Consumes: `api.paths.list({keyword, category})`（Task 3）、`Auth.mountNavbar()`（Task 5）
- Produces: 公开页面；分类标签按钮带 `data-cat` 属性；列表行 `class="path-item"`

- [ ] **Step 1: 追加失败测试（A3 节之后插入）**

```js
  /* ================= P1 企微导航列表页 ================= */
  const p1 = await makeDom('paths.html', { apiDelay: 0 });
  const pd1 = p1.dom.window.document;
  check('P1 页面无脚本错误', p1.errors.length === 0, p1.errors.join(' | '));
  await sleep(150);
  const items1 = () => Array.from(pd1.querySelectorAll('.path-item'));
  check('P1 默认渲染 5 条上架路径', items1().length === 5);
  check('P1 路径行展示完整路径文本', pd1.body.textContent.indexOf('工作台') > -1);

  /* 分类过滤 */
  pd1.querySelector('[data-cat="教务学习"]').click();
  await sleep(50);
  check('P1 分类过滤只剩教务学习', items1().length === 1 && items1()[0].textContent.indexOf('学生请假申请') > -1);
  pd1.querySelector('[data-cat="全部"]').click();
  await sleep(50);
  check('P1 点全部恢复', items1().length === 5);

  /* 搜索：防抖 300ms + 空结果文案 */
  const ps1 = pd1.getElementById('searchInput');
  ps1.value = '报修';
  ps1.dispatchEvent(new p1.dom.window.Event('input', { bubbles: true }));
  await sleep(50);
  check('P1 防抖期间未过滤', items1().length === 5);
  await sleep(350);
  check('P1 关键词过滤命中', items1().length === 1 && items1()[0].textContent.indexOf('宿舍设施报修') > -1);
  ps1.value = '根本不存在的关键词xyz';
  ps1.dispatchEvent(new p1.dom.window.Event('input', { bubbles: true }));
  await sleep(400);
  check('P1 无结果显示提示', items1().length === 0 && pd1.getElementById('pathList').textContent.indexOf('没找到相关路径') > -1);
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: FAIL —— makeDom 读 `paths.html` 抛 ENOENT，脚本崩溃（预期失败形态）

- [ ] **Step 3: 创建 paths.html**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="校内网 2.0 —— 企微路径导航：分类浏览与关键词搜索">
  <title>企微路径导航 | 校园网 2.0</title>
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
        <a href="paths.html" class="active">企微路径</a>
        <a href="exams.html">真题资源</a>
        <a href="community.html">校园社区</a>
      </nav>
      <div class="user-actions">
        <span data-auth-slot></span>
      </div>
    </div>
  </header>

  <div class="page-wrap wide">

    <h1 class="page-title">企微路径导航</h1>
    <p class="page-sub">学校企业微信里的小程序与办事入口，这里一站查到完整路径</p>

    <div class="community-toolbar">
      <input class="form-input search-input" type="text" id="searchInput" placeholder="搜索功能名称或路径，如：请假 / 报修…">
    </div>
    <div class="cat-bar" id="catBar"></div>

    <ul class="path-list" id="pathList"></ul>

  </div>

  <script src="js/api.js"></script>
  <script src="js/auth.js"></script>
  <script src="js/paths.js"></script>
</body>
</html>
```

- [ ] **Step 4: 创建 js/paths.js**

```js
/* ============================================================
   企微路径导航列表页：分类浏览 + 关键词搜索（300ms 防抖）
   数据来自 api.paths.list（只返回已上架路径）
   ============================================================ */
(function () {
  'use strict';

  var state = { keyword: '', category: '全部' };
  var CAT_CLASS = ['tag-blue', 'tag-green', 'tag-purple', 'tag-orange'];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function catClass(name, i) {
    return name === '全部' ? 'tag-blue' : CAT_CLASS[(i || name.length) % CAT_CLASS.length];
  }

  function renderCats(cats) {
    var all = ['全部'].concat(cats);
    document.getElementById('catBar').innerHTML = all.map(function (c, i) {
      return '<button type="button" class="cat-tag' + (c === state.category ? ' active' : '') +
             '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('.cat-tag'), function (btn) {
      btn.onclick = function () { state.category = btn.getAttribute('data-cat'); fetchList(); };
    });
  }

  function renderList(list) {
    var box = document.getElementById('pathList');
    if (!list.length) {
      box.innerHTML = '<li class="list-state">没找到相关路径</li>';
      return;
    }
    box.innerHTML = list.map(function (p) {
      var link = p.url
        ? '<a class="path-direct" href="' + esc(p.url) + '" target="_blank" rel="noopener">直达链接 ↗</a>'
        : '';
      return '<li class="path-item">' +
               '<div class="path-main">' +
                 '<div class="path-head">' +
                   '<span class="tag tag-blue">' + esc(p.category || '其他') + '</span>' +
                   '<span class="path-name">' + esc(p.name) + '</span>' +
                   link +
                 '</div>' +
                 '<div class="path-route">' + esc(p.route) + '</div>' +
               '</div>' +
               '<div class="path-side">' +
                 '<span>🔥 ' + esc(p.views || 0) + ' 次浏览</span>' +
                 '<span>更新 ' + esc(p.updated || '') + '</span>' +
               '</div>' +
             '</li>';
    }).join('');
  }

  function fetchList() {
    document.getElementById('pathList').innerHTML = '<li class="list-state">加载中…</li>';
    api.paths.list({ keyword: state.keyword, category: state.category }).then(function (res) {
      if (!res.ok) {
        document.getElementById('pathList').innerHTML = '<li class="list-state">加载失败，请刷新重试</li>';
        return;
      }
      renderCats(res.data.categories);
      renderList(res.data.list);
    });
  }

  var timer = null;
  document.getElementById('searchInput').addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      state.keyword = document.getElementById('searchInput').value.trim();
      fetchList();
    }, 300);
  });

  Auth.mountNavbar();
  fetchList();
})();
```

- [ ] **Step 5: style.css 末尾追加**

```css
/* ===== 企微导航列表页 ===== */
.cat-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 14px 0 18px;
}
.cat-tag {
  border: 1.5px solid var(--border, #D7E1E8);
  background: #fff;
  color: var(--text-sub, #5B7286);
  border-radius: 999px;
  padding: 5px 14px;
  font-size: 13px;
  cursor: pointer;
  transition: all .15s;
}
.cat-tag:hover { border-color: var(--primary, #4A90D9); color: var(--primary, #4A90D9); }
.cat-tag.active {
  background: var(--primary, #4A90D9);
  border-color: var(--primary, #4A90D9);
  color: #fff;
}
.path-list { list-style: none; padding: 0; margin: 0; }
.path-item {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  background: #fff;
  border: 1.5px solid var(--border, #D7E1E8);
  border-radius: 12px;
  padding: 14px 18px;
  margin-bottom: 12px;
}
.path-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.path-name { font-size: 15px; font-weight: 700; color: var(--text-main, #2F4858); }
.path-direct { font-size: 13px; color: var(--primary, #4A90D9); }
.path-route {
  margin-top: 6px;
  font-size: 13px;
  color: var(--text-sub, #5B7286);
  white-space: pre-line;
}
.path-side {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-sub, #5B7286);
  white-space: nowrap;
  text-align: right;
}
```

- [ ] **Step 6: 运行测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，P1 节全部 ✅

- [ ] **Step 7: Commit**

```bash
git add paths.html js/paths.js css/style.css .workbuddy/smoke-test-dynamic.js
git commit -m "企微导航列表页：分类浏览 + 关键词搜索"
```

---

### Task 8: 真题资源库 exams.html

**Files:**
- Create: `exams.html`、`js/exams.js`
- Modify: `css/style.css`（末尾追加）、`.workbuddy/smoke-test-dynamic.js`（追加「E1 真题库」一节）

**Interfaces:**
- Consumes: `api.exams.list/upload/download`（Task 3）、`Auth.mountNavbar()/requireLogin()/loginUrl()`（Task 5）
- Produces: 卡片 `class="exam-card"` 带 `data-id`；仅登记徽标 `class="exam-badge"`；上传弹层 `#uploadModal`（`.show` 显示）；详情弹层 `#examModal`；文件提示 `#fileHint`；上传错误 `#uploadFail`

- [ ] **Step 1: 追加失败测试（P1 节之后插入）**

```js
  /* ================= E1 真题资源库 ================= */
  const e1dom = await makeDom('exams.html', { apiDelay: 0 });
  const ed1 = e1dom.dom.window.document;
  check('E1 页面无脚本错误', e1dom.errors.length === 0, e1dom.errors.join(' | '));
  await sleep(150);
  const cards1 = () => Array.from(ed1.querySelectorAll('.exam-card'));
  check('E1 默认渲染 4 份已展示真题', cards1().length === 4);
  check('E1 仅登记文件有徽标', ed1.querySelectorAll('.exam-badge').length === 3);

  /* 分类过滤 */
  ed1.querySelector('[data-cat="高等数学"]').click();
  await sleep(50);
  check('E1 分类过滤', cards1().length === 1 && cards1()[0].textContent.indexOf('高等数学') > -1);
  ed1.querySelector('[data-cat="全部"]').click();
  await sleep(50);

  /* 详情弹层：图片真题显示预览 */
  cards1()[0].click();
  await sleep(50);
  check('E1 详情弹层打开并预览图片',
    ed1.getElementById('examModal').classList.contains('show') &&
    !!ed1.querySelector('#examModal img'));

  /* 已登录（种子会话 wang）→ 上传弹层 → 未选文件被拦 → API 上传 → 待审核提示 */
  const wangSession = JSON.stringify({ userId: 'u2', loginAt: Date.now() });
  const e2dom = await makeDom('exams.html', { apiDelay: 0, keys: { campus_net_2_session: wangSession } });
  const ed2 = e2dom.dom.window.document, ew2 = e2dom.dom.window;
  await sleep(150);
  check('E1 登录态导航显示昵称', ed2.body.textContent.indexOf('你好，王同学') > -1);
  ed2.getElementById('uploadBtn').click();
  await sleep(50);
  check('E1 登录后打开上传弹层', ed2.getElementById('uploadModal').classList.contains('show'));
  ed2.getElementById('uploadTitle').value = '操作系统期末卷';
  ed2.getElementById('uploadCourse').value = '操作系统';
  ed2.getElementById('uploadForm').dispatchEvent(new ew2.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(50);
  check('E1 未选文件被拦', ed2.getElementById('uploadFail').textContent.indexOf('请先选择文件') > -1);

  /* 直接调 API 补 UI 无法模拟的 FileReader 分支：图片实存 → 待审核 → 管理员通过 → 可见 */
  const upA = await ew2.api.exams.upload({ title: '操作系统期末卷', course: '操作系统', term: '2024-2025 第一学期', category: '数据结构', file: { kind: 'image', name: 'os.png', size: 900, dataUrl: 'data:image/png;base64,xxx' } });
  check('E1 API 上传成功', upA.ok === true);
  await ew2.api.auth.logout();
  await ew2.api.auth.login({ email: 'admin@campus.edu', password: 'admin12345' });
  await ew2.api.admin.reviewExam(upA.data.id, true);
  await ew2.api.auth.logout();
  const cnt = await ew2.api.exams.list({});
  check('E1 审核通过后前台 +1', cnt.data.list.length === 5);
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: FAIL —— exams.html 不存在（ENOENT 崩溃，预期）

- [ ] **Step 3: 创建 exams.html**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="校内网 2.0 —— 真题资源库：按科目浏览、搜索、上传与下载往年真题">
  <title>真题资源库 | 校园网 2.0</title>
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
        <a href="exams.html" class="active">真题资源</a>
        <a href="community.html">校园社区</a>
      </nav>
      <div class="user-actions">
        <span data-auth-slot></span>
      </div>
    </div>
  </header>

  <div class="page-wrap wide">

    <h1 class="page-title">真题资源库</h1>
    <p class="page-sub">一届帮一届 · 登录后可上传与下载（图片真题可预览下载，PDF 等大文件仅登记信息）</p>

    <div class="community-toolbar">
      <input class="form-input search-input" type="text" id="searchInput" placeholder="搜索课程 / 标题 / 学期…">
      <button type="button" class="btn btn-primary" id="uploadBtn">＋ 上传真题</button>
    </div>
    <div class="cat-bar" id="catBar"></div>

    <div class="exam-grid" id="examGrid"></div>

    <!-- 上传弹层 -->
    <div class="sheet-modal" id="uploadModal">
      <div class="sheet-card">
        <div class="sheet-head">
          <h3>上传真题</h3>
          <button type="button" class="sheet-close" data-close="uploadModal">×</button>
        </div>
        <form id="uploadForm" novalidate>
          <div class="form-row">
            <label for="uploadTitle">资源标题<span class="req">*</span></label>
            <input class="form-input" type="text" id="uploadTitle" placeholder="如：2025-2026 学年第一学期期末试卷">
          </div>
          <div class="form-grid">
            <div class="form-row">
              <label for="uploadCourse">课程名称<span class="req">*</span></label>
              <input class="form-input" type="text" id="uploadCourse" placeholder="如：高等数学 A（一）">
            </div>
            <div class="form-row">
              <label for="uploadTerm">学年学期</label>
              <select class="form-input" id="uploadTerm">
                <option>2025-2026 第一学期</option>
                <option>2024-2025 第二学期</option>
                <option>2024-2025 第一学期</option>
                <option>2023-2024 第二学期</option>
              </select>
            </div>
          </div>
          <div class="form-row">
            <label for="uploadCategory">科目分类</label>
            <select class="form-input" id="uploadCategory"></select>
          </div>
          <div class="form-row">
            <label for="uploadFile">文件<span class="req">*</span></label>
            <input class="form-input" type="file" id="uploadFile" accept="image/*,.pdf,.zip,.doc,.docx">
            <p class="hint" id="fileHint">图片（jpg/png/webp，≤1MB）将实际存储可下载；PDF 等大文件仅登记文件信息</p>
          </div>
          <p class="form-fail" id="uploadFail"></p>
          <button type="submit" class="btn-submit" id="uploadSubmit">提 交</button>
        </form>
      </div>
    </div>

    <!-- 详情弹层 -->
    <div class="sheet-modal" id="examModal">
      <div class="sheet-card">
        <div class="sheet-head">
          <h3 id="examTitle"></h3>
          <button type="button" class="sheet-close" data-close="examModal">×</button>
        </div>
        <div id="examMeta" class="exam-meta"></div>
        <div id="examPreview" class="exam-preview"></div>
        <p class="form-fail" id="examFail"></p>
        <button type="button" class="btn btn-primary btn-block" id="downloadBtn">⬇ 下载（需登录）</button>
      </div>
    </div>

  </div>

  <script src="js/api.js"></script>
  <script src="js/auth.js"></script>
  <script src="js/exams.js"></script>
</body>
</html>
```

- [ ] **Step 4: 创建 js/exams.js**

```js
/* ============================================================
   真题资源库：分类筛选 + 搜索 + 上传（图片实存/大文件登记）
              + 详情弹层（图片预览）+ 下载（需登录，计数 +1）
   ============================================================ */
(function () {
  'use strict';

  var state = { keyword: '', category: '全部', list: [], categories: [], current: null, pendingFile: null };
  var CAT_CLASS = ['tag-blue', 'tag-green', 'tag-purple', 'tag-orange'];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function catClass(name) {
    var i = state.categories.indexOf(name);
    if (i < 0) i = (name || '').length;
    return CAT_CLASS[i % CAT_CLASS.length];
  }
  function fmtSize(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }
  function qs(key) {
    var m = new RegExp('[?&]' + key + '=([^&]*)').exec(location.search);
    return m ? m[1] : null;
  }

  /* ---------- 列表 ---------- */
  function renderCats() {
    var all = ['全部'].concat(state.categories);
    document.getElementById('catBar').innerHTML = all.map(function (c) {
      return '<button type="button" class="cat-tag' + (c === state.category ? ' active' : '') +
             '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
  }

  function visible() {
    var kw = state.keyword.trim().toLowerCase();
    return state.list.filter(function (e) {
      var catOk = state.category === '全部' || e.category === state.category;
      var kwOk = !kw || (e.course + ' ' + e.title + ' ' + e.term).toLowerCase().indexOf(kw) > -1;
      return catOk && kwOk;
    });
  }

  function renderGrid() {
    var box = document.getElementById('examGrid');
    var list = visible();
    if (!list.length) {
      box.innerHTML = '<div class="list-state">' +
        (state.list.length ? '没找到相关真题' : '还没有真题，点右上角「上传真题」传第一份吧') + '</div>';
      return;
    }
    box.innerHTML = list.map(function (e) {
      var badge = e.file && e.file.kind === 'meta' ? '<span class="exam-badge">仅登记</span>' : '';
      return '<div class="exam-card" data-id="' + esc(e.id) + '">' +
               '<div class="exam-card-top">' +
                 '<span class="tag ' + catClass(e.category) + '">' + esc(e.category) + '</span>' + badge +
               '</div>' +
               '<div class="exam-title">' + esc(e.title) + '</div>' +
               '<div class="exam-sub">' + esc(e.course) + ' · ' + esc(e.term) + '</div>' +
               '<div class="exam-foot">' +
                 '<span>' + esc(e.uploader) + ' 上传</span>' +
                 '<span>⬇ ' + esc(e.downloads || 0) + ' · 👍 ' + esc(e.likes || 0) + '</span>' +
               '</div>' +
             '</div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.exam-card'), function (card) {
      card.onclick = function () { openDetail(card.getAttribute('data-id')); };
    });
  }

  function fetchList() {
    document.getElementById('examGrid').innerHTML = '<div class="list-state">加载中…</div>';
    api.exams.list({}).then(function (res) {
      if (!res.ok) {
        document.getElementById('examGrid').innerHTML = '<div class="list-state">加载失败，请刷新重试</div>';
        return;
      }
      state.list = res.data.list;
      state.categories = res.data.categories;
      renderCats();
      bindCats();
      renderGrid();
    });
  }

  function bindCats() {
    Array.prototype.forEach.call(document.querySelectorAll('.cat-tag'), function (btn) {
      btn.onclick = function () {
        state.category = btn.getAttribute('data-cat');
        renderCats();
        bindCats();
        renderGrid();
      };
    });
  }

  /* ---------- 详情弹层 ---------- */
  function openDetail(id) {
    var e = null;
    state.list.some(function (x) { if (x.id === id) { e = x; return true; } return false; });
    if (!e) return;
    state.current = e;
    document.getElementById('examTitle').textContent = e.course + ' · ' + e.title;
    document.getElementById('examMeta').innerHTML =
      '<span class="tag ' + catClass(e.category) + '">' + esc(e.category) + '</span>' +
      '<span>' + esc(e.term) + '</span><span>' + esc(e.uploader) + ' 上传</span>' +
      '<span>⬇ ' + esc(e.downloads || 0) + '</span>';
    var preview = document.getElementById('examPreview');
    if (e.file && e.file.kind === 'image' && e.file.dataUrl) {
      preview.innerHTML = '<img src="' + esc(e.file.dataUrl) + '" alt="真题预览">';
    } else {
      preview.innerHTML = '<p class="list-state">演示环境不存储大文件：' + esc(e.file ? e.file.name : '') +
        (e.file && e.file.size ? '（' + fmtSize(e.file.size) + '）' : '') + '</p>';
    }
    document.getElementById('examFail').classList.remove('show');
    document.getElementById('examModal').classList.add('show');
  }

  document.getElementById('downloadBtn').onclick = function () {
    if (!Auth.requireLogin()) return;
    var btn = this;
    btn.disabled = true;
    btn.textContent = '获取中…';
    api.exams.download(state.current.id).then(function (res) {
      btn.disabled = false;
      btn.textContent = '⬇ 下载（需登录）';
      if (!res.ok) { showFail('examFail', res.message); return; }
      var f = res.data.file;
      if (f.kind === 'image' && f.dataUrl) {
        var a = document.createElement('a');
        a.href = f.dataUrl;
        a.download = f.name || (res.data.title + '.png');
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        showFail('examFail', '演示环境仅登记了文件信息（' + f.name + '），未存储文件内容');
      }
      fetchList();
      openDetail(state.current.id);
    });
  };

  function showFail(id, msg) {
    var el = document.getElementById(id);
    el.textContent = msg;
    el.classList.add('show');
  }

  /* ---------- 上传弹层 ---------- */
  document.getElementById('uploadBtn').onclick = function () {
    if (!Auth.requireLogin()) return;
    document.getElementById('uploadFail').classList.remove('show');
    document.getElementById('uploadModal').classList.add('show');
  };

  document.getElementById('uploadFile').addEventListener('change', function () {
    var input = this;
    var hint = document.getElementById('fileHint');
    state.pendingFile = null;
    if (!input.files || !input.files.length) { hint.textContent = '请选择文件'; return; }
    var f = input.files[0];
    var isImage = /^image\/(png|jpe?g|webp)$/.test(f.type);

    if (isImage && f.size > api.IMG_MAX_BYTES) {
      hint.textContent = '⚠ ' + f.name + '（' + fmtSize(f.size) + '）超过 1MB，请压缩后重试';
      return;
    }
    if (isImage) {
      var reader = new FileReader();
      reader.onload = function () {
        state.pendingFile = { kind: 'image', name: f.name, size: f.size, dataUrl: reader.result };
        hint.textContent = '✓ ' + f.name + '（' + fmtSize(f.size) + '）· 将实际存储，可预览可下载';
      };
      reader.onerror = function () { hint.textContent = '⚠ 文件读取失败，请重试'; };
      reader.readAsDataURL(f);
    } else {
      state.pendingFile = { kind: 'meta', name: f.name, size: f.size };
      hint.textContent = '✓ ' + f.name + '（' + fmtSize(f.size) + '）· 演示环境仅登记文件信息';
    }
  });

  document.getElementById('uploadForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var failEl = document.getElementById('uploadFail');
    failEl.classList.remove('show');

    var title = document.getElementById('uploadTitle').value.trim();
    var course = document.getElementById('uploadCourse').value.trim();
    if (!title || !course) { showFail('uploadFail', '请填写资源标题与课程名称'); return; }
    if (!state.pendingFile) { showFail('uploadFail', '请先选择文件'); return; }

    var btn = document.getElementById('uploadSubmit');
    btn.disabled = true;
    btn.textContent = '上传中…';

    api.exams.upload({
      title: title,
      course: course,
      term: document.getElementById('uploadTerm').value,
      category: document.getElementById('uploadCategory').value,
      file: state.pendingFile
    }).then(function (res) {
      btn.disabled = false;
      btn.textContent = '提 交';
      if (!res.ok) { showFail('uploadFail', res.message); return; }
      document.getElementById('uploadModal').classList.remove('show');
      document.getElementById('uploadForm').reset();
      state.pendingFile = null;
      document.getElementById('fileHint').textContent =
        '图片（jpg/png/webp，≤1MB）将实际存储可下载；PDF 等大文件仅登记文件信息';
      alert(res.data.message + '（管理员审核通过后，所有人可见）');
      fetchList();
    });
  });

  /* 分类下拉选项填充 */
  function fillCategorySelect() {
    api.exams.list({}).then(function () {});   /* 分类随 fetchList 一起到，这里只占位 */
  }
  var origFetchList = fetchList;
  fetchList = function () {
    origFetchList();
  };
  /* 上传分类下拉在列表数据到达后填充 */
  var fillCats = function () {
    var sel = document.getElementById('uploadCategory');
    if (!sel || !state.categories.length) return;
    sel.innerHTML = state.categories.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
    }).join('');
  };
  var origRenderCats = renderCats;
  renderCats = function () { origRenderCats(); fillCats(); };

  /* ---------- 弹层关闭 / 搜索 / 启动 ---------- */
  Array.prototype.forEach.call(document.querySelectorAll('.sheet-close, .sheet-modal'), function (el) {
    if (el.classList.contains('sheet-close')) {
      el.onclick = function () { document.getElementById(el.getAttribute('data-close')).classList.remove('show'); };
    } else {
      el.addEventListener('click', function (ev) {
        if (ev.target === el) el.classList.remove('show');
      });
    }
  });

  var timer = null;
  document.getElementById('searchInput').addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      state.keyword = document.getElementById('searchInput').value.trim();
      renderGrid();
    }, 300);
  });

  Auth.mountNavbar();
  fetchList();
  fillCategorySelect();

  /* 首页带 ?upload=1 进来时自动打开上传弹层 */
  if (qs('upload') === '1') {
    if (Auth.current()) document.getElementById('uploadModal').classList.add('show');
    else location.href = Auth.loginUrl('exams.html?upload=1');
  }
})();
```

**实现提示（执行者注意）**：上面 `fillCategorySelect / origFetchList / origRenderCats` 的包裹写法是为了不改函数主体；实现时可以更直接——在 `fetchList` 的 `renderCats()` 调用后顺手填充 `#uploadCategory`，删除包裹代码，行为不变即可。`alert()` 用于上传成功提示，与项目现有做法一致（练习页风格）；若想避免 alert，可换成页内 toast，但测试断言不依赖它。

- [ ] **Step 5: style.css 末尾追加**

```css
/* ===== 真题资源库 ===== */
.exam-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 14px;
}
.exam-card {
  background: #fff;
  border: 1.5px solid var(--border, #D7E1E8);
  border-radius: 12px;
  padding: 14px 16px;
  cursor: pointer;
  transition: all .15s;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.exam-card:hover { border-color: var(--primary, #4A90D9); box-shadow: 0 4px 14px rgba(74, 144, 217, .12); }
.exam-card-top { display: flex; align-items: center; gap: 8px; }
.exam-badge {
  font-size: 11px;
  color: #A87C2A;
  background: #FBF3E0;
  border-radius: 6px;
  padding: 2px 8px;
}
.exam-title { font-size: 14px; font-weight: 700; color: var(--text-main, #2F4858); line-height: 1.5; }
.exam-sub { font-size: 12px; color: var(--text-sub, #5B7286); }
.exam-foot {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-sub, #5B7286);
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px dashed var(--border, #D7E1E8);
}

/* ===== 弹层（上传 / 详情共用） ===== */
.sheet-modal {
  display: none;
  position: fixed;
  inset: 0;
  background: rgba(31, 47, 61, .45);
  z-index: 999;
  overflow-y: auto;
}
.sheet-modal.show { display: block; }
.sheet-card {
  background: #fff;
  max-width: 560px;
  margin: 60px auto;
  border-radius: 14px;
  padding: 22px 26px 26px;
}
.sheet-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
.sheet-head h3 { margin: 0; font-size: 17px; color: var(--text-main, #2F4858); }
.sheet-close {
  border: none;
  background: none;
  font-size: 22px;
  color: var(--text-sub, #5B7286);
  cursor: pointer;
  line-height: 1;
}
.exam-meta { display: flex; flex-wrap: wrap; gap: 10px; font-size: 13px; color: var(--text-sub, #5B7286); margin-bottom: 12px; }
.exam-preview img { max-width: 100%; border-radius: 8px; border: 1px solid var(--border, #D7E1E8); margin-bottom: 12px; }
.exam-preview .list-state { margin: 10px 0 14px; }
```

- [ ] **Step 6: 运行测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，E1 节全部 ✅

- [ ] **Step 7: Commit**

```bash
git add exams.html js/exams.js css/style.css .workbuddy/smoke-test-dynamic.js
git commit -m "真题资源库：分类搜索 + 图片实存上传 + 详情预览 + 登录下载"
```

---

### Task 9: 社区升级 + 帖子详情页 post.html

**Files:**
- Modify: `community.html`、`js/community.js`、`css/style.css`、`.workbuddy/smoke-test-dynamic.js`（重写 T2/T3 节）
- Create: `post.html`、`js/post.js`

**Interfaces:**
- Consumes: `api.posts.list/get/create/reply`（Task 3）、`Auth`（Task 5）
- Produces: 社区卡片 `class="community-post"` 带 `data-id`，点击跳 `post.html?id=xxx`；发帖人行 `#authorRow`；提示条 `#postTip`（成功）/`#postFail`（失败）；详情页容器 `#postDetail` / `#replyList` / 回帖表单 `#replyForm`

**有意的行为变更（spec §2/§6.3 已确认，取代教学任务书 T2 的「发帖立即可见」）**：发帖进待审核，列表不立即变化；T2/T3 测试相应重写为「发帖 → 待审核提示 → 管理员通过 → 刷新可见且倒序」。搜索/筛选/防抖/空状态等教学验收点全部保留。

- [ ] **Step 1: 重写 T2/T3 测试段（原「T2/T3 社区页」整段替换）**

```js
  /* ================= T2/T3 社区页（v2：发帖需登录 + 先审后现 + 详情回帖） ================= */
  /* 准备：默认种子、清空 posts，用王同学会话登录 */
  const seedBase = await loadScript(['js/api.js'], { seedScript: 'localStorage.clear();window.__API_DELAY__=0;' });
  const emptyPosts = JSON.stringify(Object.assign({}, seedBase.dom.window.api.db.get(), { posts: [] }));
  const wangSession2 = JSON.stringify({ userId: 'u2', loginAt: Date.now() });

  const c = await makeDom('community.html', { apiDelay: 0, keys: { campus_net_2_db_v2: emptyPosts, campus_net_2_session: wangSession2 } });
  const cd = c.dom.window.document, cw = c.dom.window;
  check('T2 社区页无脚本错误', c.errors.length === 0, c.errors.join(' | '));
  await sleep(150);
  check('T2 登录用户显示发帖人昵称', cd.getElementById('authorRow').textContent.indexOf('王同学') > -1);
  check('T2 无帖子显示空状态', cd.getElementById('postList').textContent.indexOf('还没有帖子') > -1);

  /* 连发 3 条 → 全部待审核：列表不变 + 提示条 */
  const titles = ['第一条帖子', '第二条帖子', '第三条帖子'];
  for (const t of titles) {
    cd.getElementById('postTitle').value = t;
    cd.getElementById('postContent').value = '内容：' + t + '，包含 keyword123';
    cd.getElementById('postForm').dispatchEvent(new cw.Event('submit', { bubbles: true, cancelable: true }));
    await sleep(30);
  }
  check('T2 连发 3 条 → 提示待审核', cd.getElementById('postTip').textContent.indexOf('待审核') > -1);
  check('T2 待审核帖子前台不可见', cd.querySelectorAll('.community-post').length === 0);

  /* 管理员在另一「会话」通过（模拟后台审核；管理权限路径由 A2 覆盖）。
     注意：必须直接改 api 的内存缓存再 save()——先改 localStorage 再 save 会被旧缓存覆盖 */
  cw.api.db.get().posts.forEach(function (p) { p.status = 'approved'; });
  cw.api.db.save();

  /* 刷新（新 DOM + 同一 db）→ 3 条倒序 + 持久化 */
  const c2 = await makeDom('community.html', { apiDelay: 0, keys: { campus_net_2_db_v2: cw.localStorage.getItem('campus_net_2_db_v2') } });
  const cd2 = c2.dom.window.document, cw2 = c2.dom.window;
  await sleep(150);
  const order = Array.from(cd2.querySelectorAll('.post-title')).map((el) => el.textContent);
  check('T2 审核通过后刷新 → 3 条倒序（最新在上）',
    order.length === 3 && order[0] === '第三条帖子' && order[2] === '第一条帖子', order.join(' / '));
  check('T2 模板渲染出 3 个 article', cd2.querySelectorAll('.community-post').length === 3);

  /* T3 实时搜索（input + 300ms 防抖 + trim） */
  const search = cd2.getElementById('searchInput');
  search.value = 'keyword123';
  search.dispatchEvent(new cw2.Event('input', { bubbles: true }));
  await sleep(50);
  check('T3 防抖期间未过滤', cd2.querySelectorAll('.community-post').length === 3);
  await sleep(350);
  check('T3 关键词命中正文 → 3 条都显示', cd2.querySelectorAll('.community-post').length === 3);
  search.value = '第二条';
  search.dispatchEvent(new cw2.Event('input', { bubbles: true }));
  await sleep(400);
  const filtered = Array.from(cd2.querySelectorAll('.post-title')).map((el) => el.textContent);
  check('T3 关键词过滤只剩 1 条', filtered.length === 1 && filtered[0] === '第二条帖子');
  search.value = '   ';
  search.dispatchEvent(new cw2.Event('input', { bubbles: true }));
  await sleep(400);
  check('T3 纯空格 trim 后恢复全部', cd2.querySelectorAll('.community-post').length === 3);

  /* 版块筛选 */
  const bf = cd2.getElementById('boardFilter');
  bf.value = '失物招领';
  bf.dispatchEvent(new cw2.Event('change', { bubbles: true }));
  await sleep(50);
  check('T3 版块筛选无匹配 → 没找到相关内容',
    cd2.querySelectorAll('.community-post').length === 0 &&
    cd2.getElementById('postList').textContent.indexOf('没找到相关内容') > -1);
  bf.value = '全部';
  bf.dispatchEvent(new cw2.Event('change', { bubbles: true }));

  /* 清空 db → 空状态不报错 */
  const c3 = await makeDom('community.html', {
    apiDelay: 0,
    keys: { campus_net_2_db_v2: JSON.stringify(Object.assign({}, JSON.parse(cw.localStorage.getItem('campus_net_2_db_v2')), { posts: [] })) }
  });
  const cd3 = c3.dom.window.document;
  await sleep(150);
  check('T2 清空数据 → 空状态而非报错',
    c3.errors.length === 0 && cd3.getElementById('postList').textContent.indexOf('还没有帖子') > -1);

  /* ================= T5 帖子详情页 post.html ================= */
  /* 用种子数据的 t1（已发布、2 条回帖） */
  const defaultDbJson = JSON.stringify(seedBase.dom.window.api.db.get());
  const p2 = await makeDom('post.html?id=t1', { apiDelay: 0, keys: { campus_net_2_db_v2: defaultDbJson } });
  const pd2 = p2.dom.window.document;
  await sleep(150);
  check('T5 详情页渲染帖子', p2.errors.length === 0 &&
    pd2.getElementById('postDetail').textContent.indexOf('九成新自行车') > -1);
  check('T5 渲染 2 条既有回帖', pd2.querySelectorAll('.reply-item').length === 2);
  check('T5 未登录显示去登录提示', pd2.body.textContent.indexOf('登录') > -1 && pd2.getElementById('replyForm').classList.contains('reply-hidden'));

  /* 登录后回帖 → 立即上墙 */
  const p3 = await makeDom('post.html?id=t1', {
    apiDelay: 0,
    keys: { campus_net_2_db_v2: defaultDbJson, campus_net_2_session: wangSession2 }
  });
  const pd3 = p3.dom.window.document, pw3 = p3.dom.window;
  await sleep(150);
  check('T5 登录后显示回帖框', !pd3.getElementById('replyForm').classList.contains('reply-hidden'));
  pd3.getElementById('replyContent').value = '我想要这台车！';
  pd3.getElementById('replyForm').dispatchEvent(new pw3.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(150);
  check('T5 回帖立即上墙', pd3.querySelectorAll('.reply-item').length === 3 &&
    pd3.getElementById('replyList').textContent.indexOf('我想要这台车') > -1);

  /* 帖子不存在 */
  const p4 = await makeDom('post.html?id=nope', { apiDelay: 0, keys: { campus_net_2_db_v2: defaultDbJson } });
  await sleep(150);
  check('T5 帖子不存在提示', p4.dom.window.document.getElementById('postDetail').textContent.indexOf('不存在') > -1);
```

**注意**：`makeDom('post.html?id=t1', …)` 的 file 参数含查询串——`path.join(DIR, 'post.html?id=t1')` 读不到文件。执行时给 `makeDom` 加一行支持：`file = file.split('?')[0];` 放在函数体第一行，并同步在函数内记录 `const search = 原样查询串` 拼进 JSDOM 的 `url: 'http://localhost/' + 原file`（这样 `location.search` 才有值）。具体改法：

```js
function makeDom(fileWithSearch, seed) {
  const parts = fileWithSearch.split('?');
  const file = parts[0];
  const search = parts[1] ? '?' + parts[1] : '';
  /* …原有逻辑不变，只把 url: 'http://localhost/' 改成 url: 'http://localhost/' + file + search … */
}
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: FAIL —— community.html 尚未升级（无 #authorRow/#postTip）、post.html 不存在

- [ ] **Step 3: 修改 community.html**

(a) 导航改为全站导航（与 paths.html 相同的四项，校园社区加 `class="active"`），`user-actions` 改为：

```html
      <div class="user-actions">
        <span data-auth-slot></span>
      </div>
```

(b) 副标题改为：`<p class="page-sub">发帖需登录 · 提交后待管理员审核 · 支持实时搜索和版块筛选</p>`

(c) 发帖表单里「昵称」一整块 `form-row` 替换为：

```html
        <div class="form-row span2" id="authorRow"></div>
```

并在 `<button type="submit">` 之前加两行提示（成功/失败，默认隐藏）：

```html
        <p class="form-success" id="postTip"></p>
        <p class="form-fail" id="postFail"></p>
```

(d) 版块下拉保留；底部脚本替换：

```html
  <script src="js/api.js"></script>
  <script src="js/auth.js"></script>
  <script src="js/community.js"></script>
```

- [ ] **Step 4: 重写 js/community.js**

```js
/* ============================================================
   校园社区列表页（v2 全站版）
   - 数据来自 api.posts.list（只含已发布）
   - 发帖需登录（Auth），提交后进入待审核，提示「待审核」
   - 搜索（300ms 防抖）+ 版块筛选在本地对已取回列表过滤
   - 帖子卡片点击进入 post.html?id=xxx
   ============================================================ */
(function () {
  'use strict';

  var state = { posts: [], loaded: false, keyword: '', board: '全部' };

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
    var u = Auth.current();
    box.innerHTML = u
      ? '<label>发帖人</label><p class="author-line">👋 你好，<b>' + esc(u.nickname) + '</b>（发布后待管理员审核）</p>'
      : '<label>发帖人</label><p class="author-line">⛔ 发帖需先 <a href="' + Auth.loginUrl('community.html') + '">登录</a></p>';
  }

  function visiblePosts() {
    var kw = state.keyword.trim().toLowerCase();
    return state.posts.filter(function (p) {
      var boardOk = state.board === '全部' || p.board === state.board;
      var kwOk = !kw ||
        p.title.toLowerCase().indexOf(kw) > -1 ||
        p.content.toLowerCase().indexOf(kw) > -1;
      return boardOk && kwOk;
    });
  }

  function render() {
    var box = document.getElementById('postList');
    var list = visiblePosts();
    if (!list.length) {
      box.innerHTML = '<div class="list-state">' +
        (state.posts.length ? '没找到相关内容' : (state.loaded ? '还没有帖子，来发第一条吧' : '加载中…')) +
        '</div>';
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
               '<div class="post-foot">' + meta + (p.replies ? p.replies.length : 0) + ' 回帖 · 查看详情 →</div>' +
             '</article>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('.community-post'), function (card) {
      card.onclick = function () { location.href = 'post.html?id=' + encodeURIComponent(card.getAttribute('data-id')); };
    });
  }

  function fetchList() {
    document.getElementById('postList').innerHTML = '<div class="list-state">加载中…</div>';
    api.posts.list({}).then(function (res) {
      if (res.ok) { state.posts = res.data.list; state.loaded = true; render(); }
      else document.getElementById('postList').innerHTML = '<div class="list-state">加载失败，请刷新重试</div>';
    });
  }

  /* ---------- 发帖：需登录 → 提交 → 待审核提示 ---------- */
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
        tip.textContent = '📤 ' + res.data.message + '，通过后对所有人可见';
        tip.classList.add('show');
        document.getElementById('postTitle').value = '';
        document.getElementById('postContent').value = '';
      } else {
        fail.textContent = res.message;   /* 未登录 / 禁言 等 */
        fail.classList.add('show');
      }
    });
  });

  /* ---------- 实时搜索（input + 300ms 防抖） ---------- */
  var debounceTimer = null;
  document.getElementById('searchInput').addEventListener('input', function () {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      state.keyword = document.getElementById('searchInput').value;
      render();
    }, 300);
  });

  document.getElementById('boardFilter').addEventListener('change', function () {
    state.board = this.value;
    render();
  });

  Auth.mountNavbar();
  renderAuthorRow();
  fetchList();
})();
```

- [ ] **Step 5: 创建 post.html**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="校内网 2.0 —— 帖子详情与回帖">
  <title>帖子详情 | 校园网 2.0</title>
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
        <a href="community.html" class="active">校园社区</a>
      </nav>
      <div class="user-actions">
        <span data-auth-slot></span>
      </div>
    </div>
  </header>

  <div class="page-wrap">

    <p class="page-sub"><a href="community.html">← 返回社区列表</a></p>
    <div id="postDetail"></div>

    <div class="reply-box">
      <div class="card-title">💬 回帖</div>
      <div id="replyList"></div>
      <form id="replyForm" class="reply-form" novalidate>
        <p class="reply-login-hint" id="replyLoginHint"></p>
        <textarea class="form-input" id="replyContent" placeholder="友善回帖，说点有用的…"></textarea>
        <p class="form-fail" id="replyFail"></p>
        <button type="submit" class="btn-submit" id="replySubmit">回 帖</button>
      </form>
    </div>

  </div>

  <script src="js/api.js"></script>
  <script src="js/auth.js"></script>
  <script src="js/post.js"></script>
</body>
</html>
```

- [ ] **Step 6: 创建 js/post.js**

```js
/* ============================================================
   帖子详情页：正文 + 回帖列表 + 回帖表单（需登录）
   帖子 id 从 location.search 的 ?id= 读取
   ============================================================ */
(function () {
  'use strict';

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
  function qs(key) {
    var m = new RegExp('[?&]' + key + '=([^&]*)').exec(location.search);
    return m ? m[1] : null;
  }

  var postId = qs('id');
  var post = null;

  function renderDetail() {
    var box = document.getElementById('postDetail');
    if (!post) {
      box.innerHTML = '<div class="list-state">帖子不存在或已被删除</div>';
      return;
    }
    box.innerHTML =
      '<article class="post-detail">' +
        '<div class="post-top">' +
          '<span class="tag tag-blue">' + esc(post.board) + '</span>' +
          '<span class="post-author">' + esc(post.author) + '</span>' +
          '<span class="post-time">' + timeAgo(post.createdAt) + '</span>' +
        '</div>' +
        '<h1 class="post-detail-title">' + esc(post.title) + '</h1>' +
        '<div class="post-detail-content">' + esc(post.content) + '</div>' +
      '</article>';
  }

  function renderReplies() {
    var box = document.getElementById('replyList');
    var list = post ? post.replies : [];
    if (!list.length) {
      box.innerHTML = '<div class="list-state">还没有回帖，来抢沙发</div>';
      return;
    }
    box.innerHTML = list.map(function (r) {
      return '<div class="reply-item">' +
               '<div class="reply-head">' +
                 '<span class="post-avatar">' + esc(String(r.author || '匿').slice(0, 1)) + '</span>' +
                 '<span class="post-author">' + esc(r.author) + '</span>' +
                 '<span class="post-time">' + timeAgo(r.createdAt) + '</span>' +
               '</div>' +
               '<div class="reply-content">' + esc(r.content) + '</div>' +
             '</div>';
    }).join('');
  }

  function renderReplyForm() {
    var form = document.getElementById('replyForm');
    var hint = document.getElementById('replyLoginHint');
    var u = Auth.current();
    if (!u) {
      form.classList.add('reply-hidden');
      hint.innerHTML = '⛔ 回帖需先 <a href="' + Auth.loginUrl(location.pathname.split('/').pop() + location.search) + '">登录</a>';
      hint.classList.add('show');
    } else {
      form.classList.remove('reply-hidden');
      hint.classList.remove('show');
    }
  }

  document.getElementById('replyForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!post) return;
    var content = document.getElementById('replyContent').value.trim();
    var fail = document.getElementById('replyFail');
    fail.classList.remove('show');
    if (!content) {
      fail.textContent = '回帖内容不能为空';
      fail.classList.add('show');
      return;
    }
    var btn = document.getElementById('replySubmit');
    btn.disabled = true;
    api.posts.reply(post.id, { content: content }).then(function (res) {
      btn.disabled = false;
      if (!res.ok) {
        fail.textContent = res.message;   /* 未登录 / 禁言 / 帖子被删 */
        fail.classList.add('show');
        return;
      }
      post = res.data.post;
      document.getElementById('replyContent').value = '';
      renderReplies();
    });
  });

  Auth.mountNavbar();

  if (!postId) {
    post = null;
    renderDetail();
  } else {
    document.getElementById('postDetail').innerHTML = '<div class="list-state">加载中…</div>';
    api.posts.get(decodeURIComponent(postId)).then(function (res) {
      post = res.ok ? res.data.post : null;
      renderDetail();
      renderReplies();
      renderReplyForm();
    });
  }
})();
```

- [ ] **Step 7: style.css 末尾追加**

```css
/* ===== 社区 v2 + 帖子详情 ===== */
.author-line { margin: 8px 0 0; font-size: 14px; color: var(--text-sub, #5B7286); }
.author-line b { color: var(--text-main, #2F4858); }
.community-post { cursor: pointer; transition: border-color .15s; }
.community-post:hover { border-color: var(--primary, #4A90D9); }
.post-foot { margin-top: 8px; font-size: 12px; color: var(--text-sub, #5B7286); }
.post-detail {
  background: #fff;
  border: 1.5px solid var(--border, #D7E1E8);
  border-radius: 14px;
  padding: 20px 24px;
}
.post-detail-title { font-size: 20px; margin: 12px 0; color: var(--text-main, #2F4858); }
.post-detail-content {
  font-size: 14px;
  line-height: 1.8;
  color: var(--text-main, #2F4858);
  white-space: pre-line;
}
.reply-box { margin-top: 20px; }
.reply-item {
  background: #fff;
  border: 1.5px solid var(--border, #D7E1E8);
  border-radius: 10px;
  padding: 12px 16px;
  margin-bottom: 10px;
}
.reply-head { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.reply-content { margin-top: 6px; font-size: 14px; white-space: pre-line; color: var(--text-main, #2F4858); }
.reply-form { margin-top: 14px; }
.reply-form.reply-hidden { display: none; }
.reply-login-hint { font-size: 14px; color: var(--text-sub, #5B7286); margin: 0 0 10px; }
.card-title { font-size: 16px; font-weight: 700; color: var(--text-main, #2F4858); margin-bottom: 12px; }
```

- [ ] **Step 8: 运行测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，T2/T3/T5 节全部 ✅，其余节不受影响

- [ ] **Step 9: Commit**

```bash
git add community.html js/community.js post.html js/post.js css/style.css .workbuddy/smoke-test-dynamic.js
git commit -m "社区升级：登录发帖+先审后现+详情页回帖；保留搜索筛选防抖"
```

---

### Task 10: 首页 index.html 改走 API 并接通入口

**Files:**
- Modify: `index.html`、`js/app.js`、`.workbuddy/smoke-test-dynamic.js`（追加「H1 首页」一节）

**Interfaces:**
- Consumes: `api.site.home()`（Task 3）、`Auth`（Task 5）
- Produces: 首页三栏数据来自 API；「全部 →」→ `paths.html`、「进入 →」→ `exams.html`、社区「进入 →」→ `community.html`、「＋ 上传真题」→ `exams.html?upload=1`

- [ ] **Step 1: 追加失败测试（T5 节之后插入）**

```js
  /* ================= H1 首页走 API ================= */
  const h1 = await makeDom('index.html', { apiDelay: 0 });
  const hd = h1.dom.window.document;
  check('H1 首页无脚本错误', h1.errors.length === 0, h1.errors.join(' | '));
  await sleep(200);
  check('H1 企微路径栏渲染 5 条', hd.querySelectorAll('#pathList li').length === 5);
  check('H1 真题栏渲染 4 条（种子只有 4 份已通过且展示）', hd.querySelectorAll('#examList li').length === 4);
  check('H1 社区栏渲染帖子', hd.querySelectorAll('#postList li').length > 0);
  check('H1 三栏入口接通', hd.querySelector('#panel-path .more-link').getAttribute('href') === 'paths.html' &&
    hd.querySelector('#panel-exam .more-link').getAttribute('href') === 'exams.html' &&
    hd.querySelector('#panel-post .more-link').getAttribute('href') === 'community.html');
  check('H1 上传按钮带回跳', hd.querySelector('.upload-btn').getAttribute('href') === 'exams.html?upload=1');
  check('H1 未登录导航渲染登录链接', hd.querySelector('[data-auth-slot]').innerHTML.indexOf('注册 / 登录') > -1);
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: FAIL —— H1 节 ❌（首页还是旧 DB 渲染、链接是 `#`）

- [ ] **Step 3: 修改 index.html**

(a) `.user-actions` 改为：

```html
      <div class="user-actions">
        <span data-auth-slot></span>
        <a href="admin.html" class="btn btn-primary">后台管理</a>
      </div>
```

(b) 三栏入口与上传按钮的 href：

```html
<a href="paths.html" class="more-link">全部 →</a>
...
<a href="exams.html" class="more-link">进入 →</a>
...
<a href="exams.html?upload=1" class="upload-btn">＋ 上传真题</a>
...
<a href="community.html" class="more-link">进入 →</a>
```

(c) 底部脚本替换：

```html
  <script src="js/api.js"></script>
  <script src="js/auth.js"></script>
  <script src="js/app.js"></script>
```

- [ ] **Step 4: 修改 js/app.js**

整体替换文件头注释与数据来源部分；渲染函数保持原结构，改动点如下（执行者按此改，等价重写亦可）：

```js
/* ============================================================
   校园网 2.0 首页脚本（v2：数据来自 api.site.home）
   ============================================================ */
(function () {
  'use strict';

  var state = {
    keyword: '', board: '全部',
    announce: [], quick: [], categories: [],
    paths: [], exams: [], posts: []
  };

  var CAT_CLASS = ['tag-blue', 'tag-green', 'tag-purple', 'tag-orange'];
  var BOARDS = ['全部', '二手交易', '失物招领', '学习交流'];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function match(keyword, fields) {
    if (!keyword) return true;
    var k = keyword.toLowerCase();
    return fields.join(' ').toLowerCase().indexOf(k) > -1;
  }
  function catClass(name) {
    var i = state.categories.indexOf(name);
    if (i < 0) i = (name || '').length;
    return CAT_CLASS[i % CAT_CLASS.length];
  }
  function timeAgo(ts) {
    var diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    var d = new Date(ts);
    var mm = (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
    var dd = (d.getDate() < 10 ? '0' : '') + d.getDate();
    return d.getFullYear() === new Date().getFullYear() ? mm + '-' + dd : d.getFullYear() + '-' + mm + '-' + dd;
  }
  var repliesOf = function (t) { return t.replies ? t.replies.length : 0; };

  /* ① 快捷入口（侧栏宫格） */
  function renderQuick() {
    var box = document.getElementById('quickItems');
    if (!state.quick.length) {
      box.innerHTML = '<span class="mini-extra">后台未配置快捷入口</span>';
      return;
    }
    box.innerHTML = state.quick.map(function (q) {
      return '<a class="quick-item" href="paths.html" title="' + esc(q.route || q.name) + '">' +
             '<span class="qi-icon">' + esc(q.icon || '🔗') + '</span>' +
             '<span>' + esc(q.name) + '</span></a>';
    }).join('');
  }

  /* ② 公告大卡 */
  function renderAnnounce() {
    var box = document.getElementById('announceCards');
    if (!box) return;
    box.innerHTML = state.announce.length
      ? state.announce.slice(0, 3).map(function (t, i) {
          return '<a class="ann-card" href="#">' +
                   '<span class="ann-head"><span>📢 最新公告</span></span>' +
                   '<p>' + esc(t) + '</p>' +
                   '<span class="ann-more">查看详情 →</span>' +
                   '<span class="ann-num">0' + (i + 1) + '</span>' +
                 '</a>';
        }).join('')
      : '<a class="ann-card" href="#"><span class="ann-head"><span>📢 最新公告</span></span><p>暂无公告</p></a>';
  }

  /* ③ 企微路径 */
  function renderPaths() {
    var list = state.paths
      .filter(function (p) { return match(state.keyword, [p.name, p.route]); })
      .sort(function (a, b) { return (b.views || 0) - (a.views || 0); })
      .slice(0, 5);
    document.getElementById('pathList').innerHTML = list.length
      ? list.map(function (p) {
          return '<li><a class="mini-item" href="paths.html">' +
                 '<span class="mini-main">' +
                   '<span class="mini-title">' + esc(p.name) + '</span>' +
                   '<span class="mini-sub">' + esc(p.route) + '</span>' +
                 '</span>' +
                 '<span class="mini-extra">🔥 ' + esc(p.views) + '</span>' +
                 '</a></li>';
        }).join('')
      : '<li class="mini-empty">暂无匹配的路径</li>';
  }

  /* ④ 真题资源 */
  function renderExams() {
    var list = state.exams
      .filter(function (e) { return match(state.keyword, [e.course, e.title, e.category, e.term]); })
      .sort(function (a, b) { return (b.downloads || 0) - (a.downloads || 0); })
      .slice(0, 5);
    document.getElementById('examList').innerHTML = list.length
      ? list.map(function (e) {
          return '<li><a class="mini-item" href="exams.html">' +
                 '<span class="mini-main">' +
                   '<span class="tag ' + catClass(e.category) + '">' + esc(e.course || e.category) + '</span>' +
                   '<span class="mini-sub">' + esc(e.term) + ' · ' + esc(e.uploader) + '</span>' +
                 '</span>' +
                 '<span class="mini-extra">⬇ ' + esc(e.downloads) + ' · 👍 ' + esc(e.likes) + '</span>' +
                 '</a></li>';
        }).join('')
      : '<li class="mini-empty">暂无匹配的资源</li>';
    document.getElementById('examCats').innerHTML = state.categories.slice(0, 6).map(function (c) {
      return '<a href="exams.html" class="tag ' + catClass(c) + '">' + esc(c) + '</a>';
    }).join('');
  }

  /* ⑤ 校园社区 */
  function renderPosts() {
    document.getElementById('boardTabs').innerHTML = BOARDS.map(function (b) {
      return '<button type="button" class="board-tab' + (b === state.board ? ' active' : '') + '">' + b + '</button>';
    }).join('');
    var list = state.posts
      .filter(function (t) { return state.board === '全部' || t.board === state.board; })
      .filter(function (t) { return match(state.keyword, [t.title, t.author, t.board, t.meta]); })
      .slice(0, 4);
    document.getElementById('postList').innerHTML = list.length
      ? list.map(function (t) {
          return '<li><a class="post-card" href="post.html?id=' + encodeURIComponent(t.id) + '">' +
                   '<div class="post-top">' +
                     '<span class="post-avatar">' + esc(String(t.author || '匿').slice(0, 1)) + '</span>' +
                     '<span class="post-author">' + esc(t.author) + ' · ' + esc(t.board) + '</span>' +
                     '<span class="post-time">' + timeAgo(t.createdAt) + '</span>' +
                   '</div>' +
                   '<div class="post-title">' + esc(t.title) + '</div>' +
                   '<div class="post-meta">' + (t.meta ? esc(t.meta) + ' · ' : '') + repliesOf(t) + ' 回帖</div>' +
                 '</a></li>';
        }).join('')
      : '<li class="mini-empty">暂无匹配的帖子</li>';
    Array.prototype.forEach.call(document.querySelectorAll('.board-tab'), function (btn) {
      btn.onclick = function () { state.board = btn.textContent; renderPosts(); };
    });
  }

  /* ⑥ Banner 轮播 —— 原样保留 initBanner 函数（不改一行） */

  /* ⑦ 搜索 */
  function bindSearch() {
    var input = document.getElementById('searchInput');
    function doSearch() {
      state.keyword = input.value.trim();
      renderPaths(); renderExams(); renderPosts();
    }
    document.getElementById('searchBtn').onclick = doSearch;
    input.onkeydown = function (e) { if (e.key === 'Enter') doSearch(); };
  }

  /* ⑧ 学校选择 —— 原样保留 bindSchool 函数（不改一行） */

  function renderAll() {
    renderQuick(); renderPaths(); renderExams(); renderPosts();
  }

  /* ---------- 启动：一次 API 拿全首页数据 ---------- */
  renderAll();
  renderAnnounce();
  initBanner();
  bindSearch();
  bindSchool();
  Auth.mountNavbar();

  api.site.home().then(function (res) {
    if (!res.ok) return;                     /* 失败时保持「暂无」占位 */
    state.announce = res.data.announce;
    state.quick = res.data.quick;
    state.categories = res.data.categories;
    state.paths = res.data.paths;
    state.exams = res.data.exams;
    state.posts = res.data.posts;
    renderAll();
    renderAnnounce();
  });
})();
```

（`initBanner` 与 `bindSchool` 两个函数从旧 app.js 原样复制保留，其余按上面内容替换。）

- [ ] **Step 5: 运行测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，H1 节全部 ✅

- [ ] **Step 6: Commit**

```bash
git add index.html js/app.js .workbuddy/smoke-test-dynamic.js
git commit -m "首页改走 api.site.home，三大板块入口接通"
```

---

### Task 11: admin 后台对接统一数据层

**Files:**
- Modify: `admin.html`、`js/admin.js`、`css/admin.css`、`.workbuddy/smoke-test-dynamic.js`（追加「M1 后台」一节）

**Interfaces:**
- Consumes: `api.db`（同步门面，与旧 `window.DB` 同名同义——admin.js 只需换引用）、`api.auth.me()`（启动闸门）
- Produces: 非管理员进入 admin.html 显示全页拦截（`#adminGate`）；概览页含存储用量条 `#storageBar`；社区视图回帖数可点开回帖管理弹层（`data-act="post-replies"` / `data-act="reply-del"`）

**设计说明（与 spec §5 的关系）**：admin.js 的增删改查继续用同步门面 `api.db`（启动时已通过 `api.auth.me()` 管理员闸门），异步 `api.admin.*` 接口供前台/测试与闸门使用——这是「同一会话下的管理端直连」，与 spec 的前台页面约束不冲突。

- [ ] **Step 1: 追加失败测试（H1 节之后插入）**

```js
  /* ================= M1 管理后台 ================= */
  /* 未登录 → 拦截 */
  const m0 = await makeDom('admin.html', { apiDelay: 0 });
  await sleep(150);
  check('M1 未登录进后台被拦截',
    m0.dom.window.document.getElementById('view').textContent.indexOf('管理员账号登录') > -1);

  /* 普通学生 → 拦截 */
  const m1 = await makeDom('admin.html', {
    apiDelay: 0, keys: { campus_net_2_session: JSON.stringify({ userId: 'u2', loginAt: Date.now() }) }
  });
  await sleep(150);
  check('M1 学生账号进后台被拦截',
    m1.dom.window.document.getElementById('view').textContent.indexOf('管理员账号登录') > -1);

  /* 管理员 → 正常渲染 + 存储用量条 */
  const m2 = await makeDom('admin.html', {
    apiDelay: 0, keys: { campus_net_2_session: JSON.stringify({ userId: 'u1', loginAt: Date.now() }) }
  });
  const md2 = m2.dom.window.document, mw2 = m2.dom.window;
  await sleep(150);
  check('M2 管理员正常进入后台', md2.getElementById('view').textContent.indexOf('后台概览') > -1);
  check('M2 概览显示存储用量条', !!md2.getElementById('storageBar'));

  /* 社区视图：回帖管理弹层 */
  md2.defaultView.location.hash = '#/posts';
  await sleep(100);
  const repliesBtn = md2.querySelector('[data-act="post-replies"]');
  check('M2 社区视图有回帖入口', !!repliesBtn);
  repliesBtn.click();
  await sleep(50);
  check('M2 回帖弹层列出回帖', md2.querySelectorAll('#modalRoot .reply-item').length > 0);
  const delBtn = md2.querySelector('#modalRoot [data-act="reply-del"]');
  const before = md2.querySelectorAll('#modalRoot .reply-item').length;
  delBtn.click();
  await sleep(50);
  check('M2 删除回帖生效', md2.querySelectorAll('#modalRoot .reply-item').length === before - 1);

  /* 角色下拉用 admin/student 值 */
  md2.defaultView.location.hash = '#/users';
  await sleep(100);
  const roleSel = md2.querySelector('[data-change="user-role"]');
  check('M2 角色下拉数据值为 admin/student',
    roleSel && (roleSel.querySelector('option[value="admin"]') || roleSel.querySelector('option[value="student"]')));
```

- [ ] **Step 2: 运行确认失败**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: FAIL —— M1 节 ❌（admin 还在用 data.js，无拦截）

- [ ] **Step 3: 修改 admin.html**

(a) 顶部 `top-user` 改为动态：`<span class="top-user" id="topUser">👤 加载中…</span>`

(b) 底部脚本替换：

```html
  <script src="js/api.js"></script>
  <script src="js/admin.js"></script>
```

- [ ] **Step 4: 修改 js/admin.js**

(a) 第 9 行 `var DB = window.DB;` 改为 `var DB = api.db;`

(b) 文件末尾「启动」段 `render();` 替换为管理员闸门：

```js
  /* ================= 启动：管理员闸门 ================= */
  api.auth.me().then(function (res) {
    var u = res.ok ? res.data : null;
    if (u && u.role === 'admin') {
      var top = document.getElementById('topUser');
      if (top) top.textContent = '👤 管理员 · ' + u.nickname;
      render();
      return;
    }
    /* 非管理员：全页拦截 */
    document.getElementById('view').innerHTML =
      '<div class="admin-gate" id="adminGate">' +
        '<div class="admin-gate-card">' +
          '<h2>🔒 需要管理员权限</h2>' +
          '<p>请用管理员账号登录后再进入后台（演示账号：admin@campus.edu / admin12345）</p>' +
          '<a class="btn btn-primary" href="register.html?redirect=admin.html">去登录</a>' +
          '<a class="btn btn-ghost" href="index.html" style="margin-left:8px">返回前台</a>' +
        '</div>' +
      '</div>';
    sideNav.style.display = 'none';
  });
```

(c) `viewHome()` 里的 `statHTML` 之后、`todoHTML` 拼接处，加入存储用量卡片。在 `return … statHTML + todoHTML + …` 改为：

```js
    /* 存储用量（localStorage 按 UTF-16 估算，约 5MB 上限） */
    var bytes = 0;
    try { bytes = (localStorage.getItem('campus_net_2_db_v2') || '').length * 2; } catch (e) { bytes = 0; }
    var pct = Math.min(100, Math.round(bytes / (5 * 1024 * 1024) * 100));
    var storageHTML =
      '<div class="card"><div class="card-title">🗄️ 存储用量' +
        '<span class="count">' + (bytes / 1048576).toFixed(2) + ' MB / 5 MB</span></div>' +
        '<div class="storage-bar" id="storageBar"><i style="width:' + pct + '%' + (pct > 80 ? '" class="warn"' : '"') + '></i></div>' +
        '<p class="hint" style="margin-top:8px">演示环境数据存于浏览器 localStorage（约 5MB）。' +
        (pct > 80 ? '⚠️ 用量已超过 80%，建议删除旧真题图片。' : '空间充足。') + '</p></div>';

    return '<div class="page-head"><div><h1>后台概览</h1><p>站点数据总览，点击功能卡片进入对应管理页</p></div></div>' +
      statHTML + todoHTML + storageHTML +
      '<div class="card"><div class="card-title">🧩 功能模块</div>' + funcHTML + '</div>';
```

(d) `viewPosts()` 里回帖数单元格替换：

```js
        '<td><button class="btn btn-sm btn-ghost" data-act="post-replies" data-id="' + p.id + '">' +
          (p.replies ? p.replies.length : 0) + ' 回帖</button></td>' +
```

(e) `viewPosts()` 里时间单元格 `esc(p.time)` 改为：

```js
        '<td class="cell-sub">' + esc(p.meta || '') + '</td>' +
```

（列头同步把「时间」改成「备注」，回帖表头保持；具体：`<th style="width:90px">时间</th>` → `<th style="width:110px">备注</th>`）

(f) 事件表 A 对象里追加两个操作（放在 `'post-del'` 之后）：

```js
      'post-replies': function () {
        var p = DB.find('posts', id);
        if (!p) return;
        var items = (p.replies || []).map(function (r) {
          return '<div class="reply-item">' +
            '<div class="reply-head"><b>' + esc(r.author) + '</b> <span class="cell-sub">' +
            new Date(r.createdAt).toLocaleString() + '</span></div>' +
            '<div class="reply-content">' + esc(r.content) + '</div>' +
            '<button class="btn btn-sm btn-danger-ghost" style="margin-top:6px" data-act="reply-del" data-id="' + p.id + '" data-rid="' + r.id + '">删除</button>' +
          '</div>';
        }).join('');
        showModal(
          '<div class="modal" style="width:480px">' +
            '<div class="modal-head">回帖管理 · ' + esc(p.title) + '</div>' +
            '<div class="modal-body">' + (items || '<p class="empty-row">暂无回帖</p>') + '</div>' +
            '<div class="modal-foot"><button class="btn btn-ghost" data-act="close-modal">关闭</button></div>' +
          '</div>'
        );
      },
      'reply-del': function () {
        var p = DB.find('posts', id);
        var rid = el.getAttribute('data-rid');
        if (!p || !rid) return;
        p.replies = (p.replies || []).filter(function (r) { return r.id !== rid; });
        DB.save();
        toast('已删除回帖', 'ok');
        A['post-replies']();   /* 刷新弹层列表 */
      },
```

注意：`A` 对象内引用自身需要先命名——把 `var A = {` 前移为 `var A = {};` 再逐属性赋值也可；最简单做法：`'reply-del'` 里改为直接重写弹层内容（把 post-replies 的渲染逻辑抽成局部函数 `openReplies(postId)`，两个 act 都调它）。执行时按抽函数方式实现，避免对象内自引用问题。

(g) 角色值映射：`viewUsers()` 里角色下拉 options 改为：

```js
          [['student', '学生'], ['admin', '管理员']].map(function (o) {
```

`userForm()` 的 role 字段改为：

```js
        { key: 'role', label: '角色', type: 'select', options: [['student', '学生'], ['admin', '管理员']], def: 'student' },
```

并给 `userForm` 增加两个可选字段（放在 college 之后）：

```js
        { key: 'email', label: '邮箱（选填，可登录）', placeholder: '如：new@demo.edu' },
        { key: 'password', label: '密码（选填）', placeholder: '至少 8 位' },
```

`userForm` onSubmit 里新增用户时补默认值：

```js
        else {
          d.uploads = 0; d.posts = 0; d.join = DB.today();
          d.nickname = d.name; d.status = d.status || '正常'; d.role = d.role || 'student';
          DB.add('users', d); toast('已新增用户', 'ok');
        }
```

(h) `stats()` 函数保持不变（字段兼容 v2 数据）。

- [ ] **Step 5: admin.css 末尾追加**

```css
/* ===== 管理员闸门与存储用量 ===== */
.admin-gate {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 60vh;
}
.admin-gate-card {
  background: #fff;
  border-radius: 14px;
  padding: 36px 44px;
  text-align: center;
  box-shadow: 0 8px 28px rgba(31, 47, 61, .08);
}
.admin-gate-card h2 { margin: 0 0 10px; }
.admin-gate-card p { color: #5B7286; margin: 0 0 18px; }
.storage-bar {
  height: 10px;
  background: #E8EFF4;
  border-radius: 999px;
  overflow: hidden;
}
.storage-bar i {
  display: block;
  height: 100%;
  background: #4A90D9;
  border-radius: 999px;
  transition: width .3s;
}
.storage-bar i.warn { background: #D9822B; }

/* ===== 回帖管理弹层（admin.html 不加载 style.css，单独补样式） ===== */
.reply-item {
  border: 1px solid #E3EBF1;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 10px;
}
.reply-head { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.reply-head b { color: #2F4858; }
.reply-content {
  margin: 6px 0 0;
  font-size: 14px;
  color: #2F4858;
  white-space: pre-line;
}
```

- [ ] **Step 6: 运行测试确认通过**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，M1/M2 节全部 ✅

- [ ] **Step 7: Commit**

```bash
git add admin.html js/admin.js css/admin.css .workbuddy/smoke-test-dynamic.js
git commit -m "后台对接统一数据层：管理员闸门 + 回帖管理 + 存储用量"
```

---

### Task 12: 清理旧文件、更新 README、手动验收

**Files:**
- Delete: `js/data.js`、`js/mock-api.js`
- Modify: `README.md`
- Test: 全量 `node .workbuddy/smoke-test-dynamic.js`

**Interfaces:**
- Consumes: 前面所有任务
- Produces: 仓库无旧数据层残留；README 描述新架构与演示账号

- [ ] **Step 1: 确认无残留引用**

Run: `grep -rn "data\.js\|mock-api" --include="*.html" .` 和 `grep -rn "window\.DB\|campus_net_2_db_v1\|campus_net_2_reg_user\|campus_net_2_community_v1\|campus_net_2_users" js/ *.html`
Expected: 两个命令均无输出（.workbuddy 测试文件里出现旧 key 名仅限注释/无，若有也一并清理）

- [ ] **Step 2: 删除旧文件**

```bash
git rm js/data.js js/mock-api.js
```

- [ ] **Step 3: 重写 README.md**

```markdown
# campus-net-2.0

校内网 2.0 · 网页版（纯静态部署 + 统一假后端，无需服务器）

## 架构

所有页面通过 `js/api.js`（假后端）读写数据：接口全部返回 Promise，内部用 localStorage
模拟数据库（`campus_net_2_db_v2`）与会话（`campus_net_2_session`）。日后接真后端时，
只需把 `api.js` 内部实现换成 `fetch('/api/...')`，页面代码零改动。

| 文件 | 作用 |
| --- | --- |
| `index.html` + `js/app.js` | 首页：公告 / 快捷入口 / 三大板块预览（一次 `api.site.home()` 拿全） |
| `paths.html` + `js/paths.js` | 企微导航列表页：分类浏览 + 关键词搜索 |
| `exams.html` + `js/exams.js` | 真题资源库：分类搜索 + 上传（图片实存 ≤1MB / 大文件仅登记）+ 登录下载 |
| `community.html` + `js/community.js` | 社区列表：登录发帖（先审后现）+ 实时搜索 + 版块筛选 |
| `post.html` + `js/post.js` | 帖子详情 + 回帖（即时可见） |
| `register.html` + `js/register.js` | 全站登录 / 注册（登录后回跳来源页） |
| `admin.html` + `js/admin.js` | 管理后台：审核队列 / 内容与用户管理 / 存储用量（需管理员） |
| `js/api.js` | ★ 统一假后端：数据 + 会话 + 全部异步接口 |
| `js/auth.js` | 全站会话助手：登录态导航栏 / 登录跳转 |

## 演示账号

| 角色 | 邮箱 | 密码 | 说明 |
| --- | --- | --- | --- |
| 管理员 | admin@campus.edu | admin12345 | 进后台审核内容 |
| 学生 | wang@demo.edu | 12345678 | 正常账号 |
| 学生（禁言） | zhao@demo.edu | 12345678 | 不能发帖/回帖 |
| 学生（封禁） | bad@demo.edu | 12345678 | 无法登录 |

## 核心流程

游客可浏览全部内容；登录后可上传真题、下载、发帖、回帖。
发帖与上传进入「待审核」，管理员在后台通过后前台可见；回帖即时可见。

## 本地运行

双击 `index.html` 直接打开，或运行 `启动服务器.bat`。
数据存于浏览器 localStorage（约 5MB 上限），清缓存后恢复演示种子数据。

## 测试

node .workbuddy/smoke-test-dynamic.js
```

- [ ] **Step 4: 全量测试**

Run: `node .workbuddy/smoke-test-dynamic.js`
Expected: 退出码 0，全部 ✅

- [ ] **Step 5: 手动验收（人工在浏览器走查，逐项确认）**

1. 双击 `index.html`：三栏有数据，「全部→/进入→/上传真题」跳转正确
2. 注册新账号 → 自动登录 → 导航栏显示昵称 → 退出 → 重新登录
3. 未登录点「上传真题」→ 跳登录页 → 登录后回到上传弹层
4. 上传一张 >1MB 图片 → 报错；一张小图 → 提示待审核；选 PDF → 提示仅登记
5. 登录 admin@campus.edu 进后台 → 概览看到待审数量与存储条 → 通过刚才的真题 → 前台可见 → 下载图片成功、计数 +1
6. 社区发帖 → 提示待审核、列表不变 → 后台通过 → 刷新可见 → 点进详情回帖 → 立即上墙
7. 用 zhao@demo.edu 登录 → 发帖被提示禁言
8. 未登录直接开 admin.html → 被拦截
9. 清空 localStorage（DevTools → Application → Clear）→ 刷新 → 恢复种子数据

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "清理旧数据层，README 更新为新架构说明"
```

---

## Self-Review 记录

- **Spec 覆盖**：spec §3 文件布局 → Task 5–11；§4 数据模型 → Task 2 种子；§5 API 表 → Task 2/3/4（含 deleteReply/moderatePost/toggleExamVisible/角色调整）；§6 页面交互 → Task 6–11；§7 错误与容量 → Task 2（quota try/catch）、Task 8（1MB 校验/提交禁用/loading 态）、Task 11（用量条）；§8 测试 → 各任务内嵌 + Task 12 手动清单；§10 迁移路径 → api.js 头注释 + README。无遗漏。
- **占位符扫描**：无 TBD/TODO；Task 8 的实现提示给出了可执行的两条路径，非占位。
- **类型一致性**：`api.db.*` 与旧 `DB.*` 同名（Task 11 一行切换）；`Auth.loginUrl/requireLogin/mountNavbar/current` 在 Task 5/6/8/9/10/11 中引用一致；种子 id（t1/r1/e1/p1/u1/u2）在测试与种子代码中逐一核对过；`campus_net_2_db_v2`/`campus_net_2_session` key 全文一致。
- **自审修正**：修正了 5 处测试代码错误——A0 会话断言移到 logout 之前；A3 首查前补 `mountNavbar()` 调用；T2 管理员模拟改为「改内存缓存再 save」（原写法会被旧缓存覆盖）；H1 真题栏断言 5→4（种子只有 4 份可见）；admin.css 补回帖弹层样式（admin.html 不加载 style.css）。



