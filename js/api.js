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

      /* ① 常用快捷入口（一行展示） */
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

      /* 真题分类字典 */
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

  readDB();   /* 模块加载即播种：打开页面就有数据库，无需等第一次接口调用 */

  global.api = api;
})(window);
