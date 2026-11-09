/* 动态页冒烟测试：按任务书验收标准逐条检查 register.html / community.html */
const path = require('path');
const fs = require('fs');
const { JSDOM, VirtualConsole } = require(
  path.join('C:/Users/29478/.workbuddy/binaries/node/workspace/node_modules/jsdom')
);

const DIR = 'C:/Users/29478/campus-net-2.0';

function inlineScripts(file, seed) {
  let html = fs.readFileSync(path.join(DIR, file), 'utf8');
  html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
    '<script>' + fs.readFileSync(path.join(DIR, src), 'utf8') + '</script>');
  if (seed) {
    html = html.replace('<head>', '<head><script>localStorage.clear();' +
      (seed.key ? 'localStorage.setItem(' + JSON.stringify(seed.key) + ', ' + JSON.stringify(seed.val) + ');' : '') +
      '</script>');
  }
  return html;
}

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

function makeDom(fileWithSearch, seed) {
  /* 支持 'post.html?id=t1' 形式：拆出查询串拼进 JSDOM 的 url，location.search 才有值 */
  const parts = fileWithSearch.split('?');
  const file = parts[0];
  const search = parts[1] ? '?' + parts[1] : '';
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', (e) => errors.push(e.message));
  vc.on('error', (m) => errors.push(String(m)));
  let html = inlineScripts(file);
  html = html.replace('<head>', '<head><script>' + seedScriptOf(seed) + '</script>');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'http://localhost/' + file + search,
    pretendToBeVisual: true,
    virtualConsole: vc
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, cond, extra) {
  results.push((cond ? '✅ ' : '❌ ') + name + (extra ? ' → ' + extra : ''));
  if (!cond) process.exitCode = 1;
}

(async () => {
  /* ================= T1 注册页 ================= */
  const r = await makeDom('register.html', { apiDelay: 0 });
  const rd = r.dom.window.document;
  check('T1 注册页无脚本错误', r.errors.length === 0, r.errors.join(' | '));

  const shown = () => rd.querySelectorAll('.form-error.show').length;

  /* 什么都不填直接提交 → 5 条错误同时显示 */
  rd.getElementById('regForm').dispatchEvent(new r.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(20);
  check('T1 空表单提交 → 5 条错误同时显示', shown() === 5, shown() + ' 条');

  /* 改一个字段，错误实时消失（input 事件） */
  const nick = rd.getElementById('nickname');
  nick.value = '小郑';
  nick.dispatchEvent(new r.dom.window.Event('input', { bubbles: true }));
  await sleep(20);
  check('T1 修改昵称后其错误实时消失', shown() === 4, shown() + ' 条');

  /* 邮箱边界：abc@ 拦截，a@b.com 通过 */
  nick.value = '小郑'; nick.dispatchEvent(new r.dom.window.Event('input', { bubbles: true }));
  const email = rd.getElementById('email');
  const pwd = rd.getElementById('password');
  const pwd2 = rd.getElementById('password2');
  email.value = 'abc@'; email.dispatchEvent(new r.dom.window.Event('input', { bubbles: true }));
  pwd.value = 'abc12345'; pwd.dispatchEvent(new r.dom.window.Event('input', { bubbles: true }));
  pwd2.value = 'abc12345'; pwd2.dispatchEvent(new r.dom.window.Event('input', { bubbles: true }));
  rd.getElementById('agree').checked = true;
  rd.getElementById('agree').dispatchEvent(new r.dom.window.Event('change', { bubbles: true }));
  rd.getElementById('regForm').dispatchEvent(new r.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(20);
  check('T1 邮箱 abc@ 被拦截', shown() === 1 && rd.getElementById('err-email').classList.contains('show'));

  email.value = 'a@b.com'; email.dispatchEvent(new r.dom.window.Event('input', { bubbles: true }));
  rd.getElementById('regForm').dispatchEvent(new r.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  /* 同步断言（不 sleep）：延迟为 0 时 Promise 很快完成，「提交中」必须当场看 */
  check('T1 校验全过 → 进入提交中状态', shown() === 0 &&
    rd.getElementById('submitBtn').disabled === true &&
    rd.getElementById('submitBtn').textContent.indexOf('提交中') > -1);

  /* 防连点：提交过程中再次 submit 无效 */
  rd.getElementById('regForm').dispatchEvent(new r.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(800);   /* 等假后台 600ms 返回 */
  check('T1 注册成功 → 绿色提示 + 会话建立',
    rd.getElementById('successBox').classList.contains('show') &&
    r.dom.window.localStorage.getItem('campus_net_2_session') !== null);
  check('T1 提交结束 → 按钮恢复可用', rd.getElementById('submitBtn').disabled === false);

  /* 刷新（新 DOM 实例 + 同一 storage）：昵称恢复显示（会话 + 数据库都要带过去） */
  const dumped = r.dom.window.localStorage.getItem('campus_net_2_session');
  const dumpedDb = r.dom.window.localStorage.getItem('campus_net_2_db_v2');
  const r2 = await makeDom('register.html', { apiDelay: 0, keys: { campus_net_2_session: dumped, campus_net_2_db_v2: dumpedDb } });
  const rd2 = r2.dom.window.document;
  await sleep(50);
  check('T1 刷新后昵称从 localStorage 恢复',
    rd2.getElementById('userBanner').classList.contains('show') &&
    rd2.getElementById('nickname').value === '小郑');

  /* 失败场景：taken@example.com → 显示假后台 message */
  const r3 = await makeDom('register.html', { apiDelay: 0 });
  const rd3 = r3.dom.window.document;
  rd3.getElementById('nickname').value = '测试用户';
  rd3.getElementById('email').value = 'taken@example.com';
  rd3.getElementById('password').value = 'abc12345';
  rd3.getElementById('password2').value = 'abc12345';
  rd3.getElementById('agree').checked = true;
  rd3.getElementById('regForm').dispatchEvent(new r3.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(800);
  check('T1 失败时显示假后台 message',
    rd3.getElementById('failBox').classList.contains('show') &&
    rd3.getElementById('failBox').textContent.indexOf('已被注册') > -1);

  /* ================= T4 登录 / 选项卡 / 密码 👁 切换 ================= */
  const r4 = await makeDom('register.html', { apiDelay: 0 });
  const rd4 = r4.dom.window.document;
  check('T4 页面无脚本错误', r4.errors.length === 0, r4.errors.join(' | '));
  check('T4 默认显示登录表单（注册表单隐藏）',
    !rd4.getElementById('loginForm').classList.contains('auth-hidden') &&
    rd4.getElementById('regForm').classList.contains('auth-hidden') &&
    rd4.getElementById('tabLogin').classList.contains('active'));

  /* 密码 👁 切换：不依赖焦点，点一下变明文，再点变回密文 */
  const tog = rd4.querySelector('.pwd-toggle[data-target="loginPassword"]');
  tog.click();
  check('T4 点 👁 → 密码变明文 + 图标换 🙈',
    rd4.getElementById('loginPassword').type === 'text' && tog.textContent === '🙈');
  tog.click();
  check('T4 再点 👁 → 变回密文',
    rd4.getElementById('loginPassword').type === 'password');

  /* 注册框的 👁 同样能切（即使该框从没被聚焦过 —— 修复点） */
  const tog2 = rd4.querySelector('.pwd-toggle[data-target="password"]');
  tog2.click();
  check('T4 注册密码框 👁 也可切换',
    rd4.getElementById('password').type === 'text');
  tog2.click();

  /* 选项卡切换 */
  rd4.getElementById('tabReg').click();
  check('T4 点「注册」选项卡 → 注册表单显示',
    !rd4.getElementById('regForm').classList.contains('auth-hidden') &&
    rd4.getElementById('tabReg').classList.contains('active') &&
    !rd4.getElementById('tabLogin').classList.contains('active'));
  rd4.getElementById('tabLogin').click();

  /* 空登录提交 → 2 条错误 */
  rd4.getElementById('loginForm').dispatchEvent(new r4.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(20);
  check('T4 空登录提交 → 2 条错误同时显示',
    rd4.querySelectorAll('.form-error.show').length === 2 &&
    rd4.getElementById('err-loginEmail').classList.contains('show'));

  /* 先注册一个账号（写进假后台用户表），再走登录路径 */
  rd4.getElementById('nickname').value = '小郑';
  rd4.getElementById('email').value = 'login-test@example.com';
  rd4.getElementById('password').value = 'abc12345';
  rd4.getElementById('password2').value = 'abc12345';
  rd4.getElementById('agree').checked = true;
  rd4.getElementById('regForm').dispatchEvent(new r4.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(800);
  check('T4 注册成功（为登录测试准备账号）',
    rd4.getElementById('successBox').classList.contains('show'));

  /* 密码错误 */
  rd4.getElementById('loginEmail').value = 'login-test@example.com';
  rd4.getElementById('loginPassword').value = 'wrong99999';
  rd4.getElementById('loginForm').dispatchEvent(new r4.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(800);
  check('T4 密码错误 → 显示后台 message',
    rd4.getElementById('failBox').classList.contains('show') &&
    rd4.getElementById('failBox').textContent.indexOf('不正确') > -1);

  /* 账密正确 → 登录成功 */
  rd4.getElementById('loginPassword').value = 'abc12345';
  rd4.getElementById('loginPassword').dispatchEvent(new r4.dom.window.Event('input', { bubbles: true }));
  rd4.getElementById('loginForm').dispatchEvent(new r4.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(800);
  check('T4 正确账密 → 登录成功 + 用户条显示',
    rd4.getElementById('successBox').textContent.indexOf('登录成功') > -1 &&
    rd4.getElementById('userBanner').textContent.indexOf('已登录用户') > -1);

  /* 未注册邮箱 */
  rd4.getElementById('loginEmail').value = 'nobody@example.com';
  rd4.getElementById('loginEmail').dispatchEvent(new r4.dom.window.Event('input', { bubbles: true }));
  rd4.getElementById('loginForm').dispatchEvent(new r4.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(800);
  check('T4 未注册邮箱 → 提示先注册',
    rd4.getElementById('failBox').textContent.indexOf('尚未注册') > -1);

  /* ================= T2/T3 社区页（v2：发帖需登录 + 先审后现 + 详情回帖） ================= */
  /* 准备：默认种子、清空 posts，用王同学会话登录 */
  const seedBase = await loadScript(['js/api.js'], { seedScript: 'localStorage.clear();window.__API_DELAY__=0;' });
  const emptyPosts = JSON.stringify(Object.assign({}, seedBase.dom.window.api.db.get(), { posts: [] }));
  const wangSession2 = JSON.stringify({ userId: 'u2', loginAt: Date.now() });

  const c = await makeDom('community.html', { apiDelay: 0, keys: { campus_net_2_db_v2: emptyPosts, campus_net_2_session: wangSession2 } });
  const cd = c.dom.window.document, w1 = c.dom.window;
  check('T2 社区页无脚本错误', c.errors.length === 0, c.errors.join(' | '));
  await sleep(150);
  check('T2 登录用户显示发帖人昵称', cd.getElementById('authorRow').textContent.indexOf('王同学') > -1);
  check('T2 无帖子显示空状态', cd.getElementById('postList').textContent.indexOf('还没有帖子') > -1);

  /* 连发 3 条 → 全部待审核：列表不变 + 提示条 */
  const titles = ['第一条帖子', '第二条帖子', '第三条帖子'];
  for (const t of titles) {
    cd.getElementById('postTitle').value = t;
    cd.getElementById('postContent').value = '内容：' + t + '，包含 keyword123';
    cd.getElementById('postForm').dispatchEvent(new w1.Event('submit', { bubbles: true, cancelable: true }));
    await sleep(30);
  }
  check('T2 连发 3 条 → 提示待审核', cd.getElementById('postTip').textContent.indexOf('待管理员审核') > -1);
  check('T2 待审核帖子前台不可见', cd.querySelectorAll('.community-post').length === 0);

  /* 管理员在另一「会话」通过（模拟后台审核；管理权限路径由 A2 覆盖）。
     注意：必须直接改 api 的内存缓存再 save()——先改 localStorage 再 save 会被旧缓存覆盖 */
  w1.api.db.get().posts.forEach(function (p) { p.status = 'approved'; });
  w1.api.db.save();

  /* 刷新（新 DOM + 同一 db）→ 3 条倒序 + 持久化 */
  const c2 = await makeDom('community.html', { apiDelay: 0, keys: { campus_net_2_db_v2: w1.localStorage.getItem('campus_net_2_db_v2') } });
  const cd2 = c2.dom.window.document, w2 = c2.dom.window;
  await sleep(150);
  const order = Array.from(cd2.querySelectorAll('.post-title')).map((el) => el.textContent);
  check('T2 审核通过后刷新 → 3 条倒序（最新在上）',
    order.length === 3 && order[0] === '第三条帖子' && order[2] === '第一条帖子', order.join(' / '));
  check('T2 模板渲染出 3 个 article', cd2.querySelectorAll('.community-post').length === 3);

  /* T3 实时搜索（input + 300ms 防抖 + trim） */
  const search = cd2.getElementById('searchInput');
  search.value = 'keyword123';
  search.dispatchEvent(new w2.Event('input', { bubbles: true }));
  await sleep(50);
  check('T3 防抖期间未过滤', cd2.querySelectorAll('.community-post').length === 3);
  await sleep(350);
  check('T3 关键词命中正文 → 3 条都显示', cd2.querySelectorAll('.community-post').length === 3);
  search.value = '第二条';
  search.dispatchEvent(new w2.Event('input', { bubbles: true }));
  await sleep(400);
  const filtered = Array.from(cd2.querySelectorAll('.post-title')).map((el) => el.textContent);
  check('T3 关键词过滤只剩 1 条', filtered.length === 1 && filtered[0] === '第二条帖子');
  search.value = '   ';
  search.dispatchEvent(new w2.Event('input', { bubbles: true }));
  await sleep(400);
  check('T3 纯空格 trim 后恢复全部', cd2.querySelectorAll('.community-post').length === 3);

  /* 版块筛选 */
  const bf = cd2.getElementById('boardFilter');
  bf.value = '失物招领';
  bf.dispatchEvent(new w2.Event('change', { bubbles: true }));
  await sleep(50);
  check('T3 版块筛选无匹配 → 没找到相关内容',
    cd2.querySelectorAll('.community-post').length === 0 &&
    cd2.getElementById('postList').textContent.indexOf('没找到相关内容') > -1);
  bf.value = '全部';
  bf.dispatchEvent(new w2.Event('change', { bubbles: true }));

  /* 清空 db → 空状态不报错 */
  const c3 = await makeDom('community.html', {
    apiDelay: 0,
    keys: { campus_net_2_db_v2: JSON.stringify(Object.assign({}, JSON.parse(w1.localStorage.getItem('campus_net_2_db_v2')), { posts: [] })) }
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
  check('A1 下载后计数 +1', apiA.db.find('exams', 'e1').downloads === 357);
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

  /* ================= A2 管理接口 ================= */
  const ca = await loadScript(['js/api.js'], { seedScript: 'localStorage.clear();window.__API_DELAY__=0;' });
  const cw = ca.dom.window, apiB = cw.api;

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

  /* 已登录（种子会话 wang）→ 上传弹层 → 未选文件被拦 → API 上传 → 待审核 → 管理员通过 → 可见 */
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

  /* ================= M1/M2 管理后台 ================= */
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
  mw2.location.hash = '#/posts';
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
  mw2.location.hash = '#/users';
  await sleep(100);
  const roleSel = md2.querySelector('[data-change="user-role"]');
  check('M2 角色下拉数据值为 admin/student',
    roleSel && (roleSel.querySelector('option[value="admin"]') || roleSel.querySelector('option[value="student"]')));

  console.log(results.join('\n'));
  process.exit(process.exitCode || 0);
})();
