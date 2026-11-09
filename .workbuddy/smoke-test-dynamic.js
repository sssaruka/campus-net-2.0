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

function makeDom(file, seed) {
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', (e) => errors.push(e.message));
  vc.on('error', (m) => errors.push(String(m)));
  let html = inlineScripts(file);
  html = html.replace('<head>', '<head><script>' + seedScriptOf(seed) + '</script>');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'http://localhost/',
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
  const r = await makeDom('register.html');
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
  await sleep(20);
  check('T1 校验全过 → 进入提交中状态', shown() === 0 &&
    rd.getElementById('submitBtn').disabled === true &&
    rd.getElementById('submitBtn').textContent.indexOf('提交中') > -1);

  /* 防连点：提交过程中再次 submit 无效 */
  rd.getElementById('regForm').dispatchEvent(new r.dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(800);   /* 等假后台 600ms 返回 */
  check('T1 注册成功 → 绿色提示 + localStorage 存储',
    rd.getElementById('successBox').classList.contains('show') &&
    r.dom.window.localStorage.getItem('campus_net_2_reg_user') !== null);
  check('T1 提交结束 → 按钮恢复可用', rd.getElementById('submitBtn').disabled === false);

  /* 刷新（新 DOM 实例 + 同一 storage）：昵称恢复显示 */
  const dumped = r.dom.window.localStorage.getItem('campus_net_2_reg_user');
  const r2 = await makeDom('register.html', { key: 'campus_net_2_reg_user', val: dumped });
  const rd2 = r2.dom.window.document;
  await sleep(50);
  check('T1 刷新后昵称从 localStorage 恢复',
    rd2.getElementById('userBanner').classList.contains('show') &&
    rd2.getElementById('nickname').value === '小郑');

  /* 失败场景：taken@example.com → 显示假后台 message */
  const r3 = await makeDom('register.html');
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
  const r4 = await makeDom('register.html');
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

  /* ================= T2/T3 社区页 ================= */
  const c = await makeDom('community.html');
  const cd = c.dom.window.document;
  check('T2 社区页无脚本错误', c.errors.length === 0, c.errors.join(' | '));

  await sleep(400);   /* 等 300ms 模拟加载 */
  check('T2 首次进入（无数据）显示空状态',
    cd.getElementById('postList').textContent.indexOf('还没有帖子') > -1);

  /* 连发 3 条，最新在上（倒序） */
  const titles = ['第一条帖子', '第二条帖子', '第三条帖子'];
  for (const t of titles) {
    cd.getElementById('postAuthor').value = '小郑';
    cd.getElementById('postTitle').value = t;
    cd.getElementById('postContent').value = '内容：' + t + '，包含 keyword123';
    cd.getElementById('postForm').dispatchEvent(new c.dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await sleep(30);
  }
  const order = Array.from(cd.querySelectorAll('.post-title')).map((el) => el.textContent);
  check('T2 连发 3 条 → 倒序（最新在上）',
    order[0] === '第三条帖子' && order[2] === '第一条帖子', order.join(' / '));
  check('T2 用模板渲染出 3 个 article', cd.querySelectorAll('.community-post').length === 3);

  /* 刷新后仍在 */
  const dumpedPosts = c.dom.window.localStorage.getItem('campus_net_2_community_v1');
  const c2 = await makeDom('community.html', { key: 'campus_net_2_community_v1', val: dumpedPosts });
  const cd2 = c2.dom.window.document;
  await sleep(400);
  check('T2 刷新后 3 条帖子仍在', cd2.querySelectorAll('.community-post').length === 3);

  /* T3 实时搜索（input 事件 + 防抖 300ms） */
  const search = cd2.getElementById('searchInput');
  search.value = 'keyword123';
  search.dispatchEvent(new c2.dom.window.Event('input', { bubbles: true }));
  await sleep(50);
  check('T3 防抖期间未过滤（还在等 300ms）', cd2.querySelectorAll('.community-post').length === 3);
  await sleep(350);
  check('T3 关键词命中正文 → 3 条都显示', cd2.querySelectorAll('.community-post').length === 3);

  search.value = '第二条';
  search.dispatchEvent(new c2.dom.window.Event('input', { bubbles: true }));
  await sleep(400);
  const filtered = Array.from(cd2.querySelectorAll('.post-title')).map((el) => el.textContent);
  check('T3 关键词过滤只剩 1 条', filtered.length === 1 && filtered[0] === '第二条帖子');

  search.value = '   ';   /* 只有空格 → trim 后等于没搜 */
  search.dispatchEvent(new c2.dom.window.Event('input', { bubbles: true }));
  await sleep(400);
  check('T3 纯空格关键词 trim 后恢复全部', cd2.querySelectorAll('.community-post').length === 3);

  /* 版块筛选：发帖表单默认版块是「二手交易」，筛「失物招领」应为 0 条 */
  const bf = cd2.getElementById('boardFilter');
  bf.value = '失物招领';
  bf.dispatchEvent(new c2.dom.window.Event('change', { bubbles: true }));
  await sleep(50);
  check('T3 版块筛选无匹配 → 显示「没找到相关内容」',
    cd2.querySelectorAll('.community-post').length === 0 &&
    cd2.getElementById('postList').textContent.indexOf('没找到相关内容') > -1);

  /* 清空 localStorage → 空状态不报错 */
  const c3 = await makeDom('community.html');
  const cd3 = c3.dom.window.document;
  await sleep(400);
  check('T2 清空 localStorage → 空状态而非报错',
    c3.errors.length === 0 && cd3.getElementById('postList').textContent.indexOf('还没有帖子') > -1);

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

  console.log(results.join('\n'));
  process.exit(process.exitCode || 0);
})();
