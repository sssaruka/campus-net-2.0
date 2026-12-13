/* 动态页冒烟测试（真后端门面版）：
   在 JSDOM 里 stub window.fetch（路由表 + 调用日志），按验收标准检查
   register / community / post / exams / index 在新 api.js 门面下的行为。
   原有 T1–T4 验收点保留，断言目标改为「门面返回值 + fetch 调用参数」。
   用法：node .workbuddy/smoke-test-dynamic.js */
const path = require('path');
const fs = require('fs');
const { JSDOM, VirtualConsole } = require(
  path.join('C:/Users/29478/.workbuddy/binaries/node/workspace/node_modules/jsdom')
);

const DIR = 'C:/Users/29478/campus-net-2.0';

/* fetch stub：__fetchRoutes 按序首匹配 {m,p,body}；__fetchLog 记录调用 */
const STUB = `
localStorage.clear();
window.__fetchRoutes = [];
window.__fetchLog = [];
window.fetch = function (url, opts) {
  var m = (opts && opts.method) || 'GET';
  window.__fetchLog.push({ url: String(url), method: m, body: opts && opts.body });
  var pathOnly = String(url).split('?')[0];
  var hit = null;
  for (var i = 0; i < window.__fetchRoutes.length; i++) {
    var r = window.__fetchRoutes[i];
    if ((!r.m || r.m === m) && pathOnly === r.p) { hit = r; break; }
  }
  var body = hit ? hit.body : { ok: false, message: 'SMOKE未stub: ' + m + ' ' + url };
  return Promise.resolve({ json: function () {
    return Promise.resolve(typeof body === 'function' ? body(String(url), opts) : body);
  } });
};`;

function inlineScripts(file) {
  let html = fs.readFileSync(path.join(DIR, file), 'utf8');
  html = html.replace(/<script src="([^"?]+)(?:\?[^"]*)?"><\/script>/g, (m, src) =>
    '<script>' + fs.readFileSync(path.join(DIR, src), 'utf8') + '</script>');
  return html;
}

function makeDom(fileWithSearch, extra) {
  const parts = fileWithSearch.split('?');
  const file = parts[0];
  const search = parts[1] ? '?' + parts[1] : '';
  const vc = new VirtualConsole();
  const errors = [];
  vc.on('jsdomError', (e) => errors.push(e.message));
  vc.on('error', (m) => errors.push(String(m)));
  /* 默认路由 + 会话必须在 head 里注入：页面脚本在 JSDOM 构造期就会发请求 */
  const defaults = [
    { m: 'GET', p: '/api/schools', body: { ok: true, data: [
      { code: 'univ', name: '示范大学' }, { code: 'demo', name: '演示学院' }] } },
    { m: 'GET', p: '/api/schools/current', body: { ok: true,
      data: { code: 'univ', name: '示范大学' } } },
    { m: 'GET', p: '/api/auth/me', body: extra && extra.me !== undefined ? extra.me
      : (extra && extra.session ? { ok: true, data: extra.session }
        : { ok: true, data: null }) }
  ];
  const routes = defaults.concat((extra && extra.routes) || []);
  const plainRoutes = JSON.parse(JSON.stringify(routes));  /* 函数体路由构造后再补 */
  let seed = STUB + 'window.__fetchRoutes=' + JSON.stringify(plainRoutes) + ';';
  if (extra && extra.session) {
    seed += 'localStorage.setItem("campus_net_2_session",' +
      JSON.stringify(JSON.stringify({ userId: extra.session.id,
        loginAt: Date.now(), user: extra.session })) + ');';
  }
  const html = inlineScripts(file).replace('<head>', '<head><script>' + seed + '</script>');
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'http://localhost/' + file + search,
    pretendToBeVisual: true,
    virtualConsole: vc
  });
  dom.window.__fetchRoutes = routes;               /* 带函数体的完整路由表 */
  return new Promise((res) => {
    dom.window.addEventListener('load', () => setTimeout(() => res({ dom, errors }), 100));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, cond, extra) {
  results.push((cond ? '✅ ' : '❌ ') + name + (extra ? ' → ' + extra : ''));
  if (!cond) process.exitCode = 1;
}
function submit(win, formId) {
  formId.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
}
const WANG = { id: '5', nickname: '王同学', email: 'wang@demo.edu', role: 'student',
  status: '正常', school: { code: 'demo', name: '演示学院' } };

(async () => {
  /* ================= T1 注册页 ================= */
  const r = await makeDom('register.html');
  const rd = r.dom.window.document, w1 = r.dom.window;
  check('T1 注册页无脚本错误', r.errors.length === 0, r.errors.join(' | '));
  check('T1 登录页顶部没有主导航', rd.querySelectorAll('.nav-links').length === 0);
  check('T1 只保留一个返回首页链接', rd.querySelectorAll('.auth-top a').length === 1);
  await sleep(50);
  check('T1 学校下拉已注入并有选项', rd.getElementById('schoolCode') &&
    rd.getElementById('schoolCode').options.length === 3);

  const shown = () => rd.querySelectorAll('.form-error.show').length;
  submit(w1, rd.getElementById('regForm'));
  await sleep(20);
  check('T1 空表单提交 → 6 条错误同时显示（学校 + 5 项）', shown() === 6, shown() + ' 条');

  const nick = rd.getElementById('nickname');
  nick.value = '小郑';
  nick.dispatchEvent(new w1.Event('input', { bubbles: true }));
  await sleep(20);
  check('T1 修改昵称后其错误实时消失', shown() === 5, shown() + ' 条');

  rd.getElementById('schoolCode').value = 'demo';
  rd.getElementById('schoolCode').dispatchEvent(new w1.Event('change', { bubbles: true }));
  const email = rd.getElementById('email');
  const pwd = rd.getElementById('password');
  const pwd2 = rd.getElementById('password2');
  email.value = 'abc@'; email.dispatchEvent(new w1.Event('input', { bubbles: true }));
  pwd.value = 'abc12345'; pwd.dispatchEvent(new w1.Event('input', { bubbles: true }));
  pwd2.value = 'abc12345'; pwd2.dispatchEvent(new w1.Event('input', { bubbles: true }));
  rd.getElementById('agree').checked = true;
  rd.getElementById('agree').dispatchEvent(new w1.Event('change', { bubbles: true }));
  submit(w1, rd.getElementById('regForm'));
  await sleep(20);
  check('T1 邮箱 abc@ 被拦截', shown() === 1 && rd.getElementById('err-email').classList.contains('show'));

  w1.__fetchRoutes.push({ m: 'POST', p: '/api/auth/register',
    body: { ok: true, data: { id: '9', nickname: '小郑', email: 'a@b.com',
      message: '已提交，等待管理员审核' } } });
  email.value = 'a@b.com'; email.dispatchEvent(new w1.Event('input', { bubbles: true }));
  submit(w1, rd.getElementById('regForm'));
  check('T1 校验全过 → 进入提交中状态', shown() === 0 &&
    rd.getElementById('submitBtn').disabled === true &&
    rd.getElementById('submitBtn').textContent.indexOf('提交中') > -1);
  submit(w1, rd.getElementById('regForm'));        /* 防连点 */
  await sleep(60);
  check('T1 注册成功 → 显示待审核提示 + 不建会话',
    rd.getElementById('successBox').classList.contains('show') &&
    rd.getElementById('successBox').textContent.indexOf('待') > -1 &&
    rd.getElementById('successBox').textContent.indexOf('审核') > -1 &&
    w1.localStorage.getItem('campus_net_2_session') === null);
  check('T1 提交结束 → 按钮恢复可用', rd.getElementById('submitBtn').disabled === false);
  const regCall = w1.__fetchLog.filter((c) => c.url.indexOf('/api/auth/register') > -1);
  check('T1 注册请求带学校参数', regCall.length >= 1 &&
    regCall[0].body.indexOf('"schoolCode":"demo"') > -1,
    regCall[0] && regCall[0].body + '（dispatchEvent 绕过 disabled，允许重复计数）');

  /* 失败场景：后端 message 上屏 */
  const r3 = await makeDom('register.html', { routes: [
    { m: 'POST', p: '/api/auth/register', body: { ok: false, message: '该邮箱已被注册' } }
  ] });
  const rd3 = r3.dom.window.document, w3 = r3.dom.window;
  rd3.getElementById('schoolCode').value = 'demo';
  rd3.getElementById('schoolCode').dispatchEvent(new r3.dom.window.Event('change', { bubbles: true }));
  rd3.getElementById('nickname').value = '测试用户';
  rd3.getElementById('email').value = 'taken@example.com';
  rd3.getElementById('password').value = 'abc12345';
  rd3.getElementById('password2').value = 'abc12345';
  rd3.getElementById('agree').checked = true;
  submit(w3, rd3.getElementById('regForm'));
  await sleep(60);
  check('T1 失败时显示后端 message',
    rd3.getElementById('failBox').classList.contains('show') &&
    rd3.getElementById('failBox').textContent.indexOf('已被注册') > -1);

  /* ================= T4 登录 / 选项卡 / 密码 👁 / 管理员 MFA ================= */
  const r4 = await makeDom('register.html');
  const rd4 = r4.dom.window.document, w4 = r4.dom.window;
  check('T4 页面无脚本错误', r4.errors.length === 0, r4.errors.join(' | '));
  check('T4 默认显示登录表单（注册表单隐藏）',
    !rd4.getElementById('loginForm').classList.contains('auth-hidden') &&
    rd4.getElementById('regForm').classList.contains('auth-hidden') &&
    rd4.getElementById('tabLogin').classList.contains('active'));

  const tog = rd4.querySelector('.pwd-toggle[data-target="loginPassword"]');
  tog.click();
  check('T4 点 👁 → 密码变明文 + 图标换 🙈',
    rd4.getElementById('loginPassword').type === 'text' && tog.textContent === '🙈');
  tog.click();
  check('T4 再点 👁 → 变回密文', rd4.getElementById('loginPassword').type === 'password');
  const tog2 = rd4.querySelector('.pwd-toggle[data-target="password"]');
  tog2.click();
  check('T4 注册密码框 👁 也可切换', rd4.getElementById('password').type === 'text');
  tog2.click();

  rd4.getElementById('tabReg').click();
  check('T4 点「注册」选项卡 → 注册表单显示',
    !rd4.getElementById('regForm').classList.contains('auth-hidden') &&
    rd4.getElementById('tabReg').classList.contains('active'));
  rd4.getElementById('tabLogin').click();

  submit(w4, rd4.getElementById('loginForm'));
  await sleep(20);
  check('T4 空登录提交 → 2 条错误同时显示',
    rd4.querySelectorAll('.form-error.show').length === 2 &&
    rd4.getElementById('err-loginEmail').classList.contains('show'));

  /* 密码错误 → 后端 message */
  w4.__fetchRoutes.push({ m: 'POST', p: '/api/auth/login',
    body: { ok: false, message: '邮箱或密码不正确' } });
  rd4.getElementById('loginEmail').value = 'wang@demo.edu';
  rd4.getElementById('loginPassword').value = 'wrong99999';
  submit(w4, rd4.getElementById('loginForm'));
  await sleep(60);
  check('T4 密码错误 → 显示后端 message',
    rd4.getElementById('failBox').classList.contains('show') &&
    rd4.getElementById('failBox').textContent.indexOf('不正确') > -1);

  /* 账密正确 → 登录成功 + 会话缓存写入 */
  w4.__fetchRoutes.unshift({ m: 'POST', p: '/api/auth/login',
    body: { ok: true, data: WANG } });
  rd4.getElementById('loginPassword').value = 'abc12345';
  rd4.getElementById('loginPassword').dispatchEvent(new w4.Event('input', { bubbles: true }));
  submit(w4, rd4.getElementById('loginForm'));
  await sleep(60);
  check('T4 正确账密 → 登录成功 + 用户条显示 + 会话缓存写入',
    rd4.getElementById('successBox').textContent.indexOf('登录成功') > -1 &&
    rd4.getElementById('userBanner').textContent.indexOf('已登录用户') > -1 &&
    w4.localStorage.getItem('campus_net_2_session') !== null &&
    JSON.parse(w4.localStorage.getItem('campus_net_2_session')).user.nickname === '王同学',
    'success=' + rd4.getElementById('successBox').textContent.slice(0, 30) +
    ' | fail=' + rd4.getElementById('failBox').textContent.slice(0, 30) +
    ' | session=' + w4.localStorage.getItem('campus_net_2_session'));

  /* 管理员两段式：mfaRequired → 注入动态口令第二步 */
  const r5 = await makeDom('register.html', { routes: [
    { m: 'POST', p: '/api/auth/login', body: { ok: true,
      data: { mfaRequired: true, ticket: 'TICKET123' } } },
    { m: 'POST', p: '/api/auth/login/mfa', body: (url, opts) => {
      const b = JSON.parse(opts.body);
      return b.code === '123456'
        ? { ok: true, data: { id: '1', nickname: '郑同学', email: 'admin@campus.edu',
            role: 'admin', status: '正常', school: { code: 'univ', name: '示范大学' } } }
        : { ok: false, message: '动态口令不正确' };
    } }
  ] });
  const rd5 = r5.dom.window.document, w5 = r5.dom.window;
  rd5.getElementById('loginEmail').value = 'admin@campus.edu';
  rd5.getElementById('loginPassword').value = 'admin12345';
  submit(w5, rd5.getElementById('loginForm'));
  await sleep(60);
  check('T4 管理员账密通过 → 注入动态口令第二步',
    rd5.getElementById('mfaBox') !== null &&
    rd5.getElementById('successBox').classList.contains('show') === false);
  rd5.getElementById('mfaCode').value = '000000';
  rd5.getElementById('mfaBtn').click();
  await sleep(40);
  check('T4 动态口令错误 → 显示 message',
    rd5.getElementById('failBox').textContent.indexOf('动态口令不正确') > -1);
  rd5.getElementById('mfaCode').value = '123456';
  rd5.getElementById('mfaBtn').click();
  await sleep(40);
  check('T4 动态口令正确 → 登录成功',
    rd5.getElementById('successBox').textContent.indexOf('登录成功') > -1 &&
    JSON.parse(w5.localStorage.getItem('campus_net_2_session')).user.role === 'admin');

  /* ================= T2/T3 社区页（登录发帖 + 先审后现 + 搜索） ================= */
  const emptyList = { ok: true, data: { list: [], boards: ['全部', '二手交易', '失物招领', '学习交流'] } };
  const c = await makeDom('community.html', { session: WANG, routes: [
    { m: 'GET', p: '/api/posts', body: emptyList },
    { m: 'POST', p: '/api/posts', body: { ok: true,
      data: { id: '31', message: '已提交，待管理员审核' } } }
  ] });
  const cd = c.dom.window.document, cw = c.dom.window;
  check('T2 社区页无脚本错误', c.errors.length === 0, c.errors.join(' | '));
  await sleep(150);
  check('T2 登录用户显示发帖人昵称', cd.getElementById('authorRow').textContent.indexOf('王同学') > -1);
  check('T2 无帖子显示空状态', cd.getElementById('postList').textContent.indexOf('还没有帖子') > -1);
  check('T2 顶部有发帖按钮与版块标签',
    !!cd.getElementById('newPostBtn') && cd.querySelectorAll('.board-tab').length >= 4);
  cd.getElementById('newPostBtn').click();
  await sleep(20);
  check('T2 发帖按钮打开弹窗',
    cd.getElementById('postModal').classList.contains('show'));

  const titles = ['第一条帖子', '第二条帖子', '第三条帖子'];
  for (const t of titles) {
    cd.getElementById('newPostBtn').click();
    await sleep(10);
    cd.getElementById('postTitle').value = t;
    cd.getElementById('postContent').value = '内容：' + t + '，包含 keyword123';
    submit(cw, cd.getElementById('postForm'));
    await sleep(30);
  }
  check('T2 连发 3 条 → 页面提示待审核',
    cd.getElementById('communityTip').textContent.indexOf('待管理员审核') > -1);
  check('T2 提交成功后弹窗关闭',
    !cd.getElementById('postModal').classList.contains('show'));
  check('T2 待审核帖子前台不可见', cd.querySelectorAll('.community-post').length === 0);
  const postCalls = cw.__fetchLog.filter((x) => x.method === 'POST' && x.url.indexOf('/api/posts') > -1);
  check('T2 发帖走 POST /api/posts（3 次，带标题与正文）',
    postCalls.length === 3 && postCalls[0].body.indexOf('第一条帖子') > -1);

  /* 「管理员通过」= 换一份已审列表的 stub，新 DOM 刷新 */
  const mkPost = (id, title, mins) => ({ id, board: '学习交流', title,
    content: '内容：' + title + '，包含 keyword123', meta: '', authorId: '5',
    author: '王同学', status: 'approved', createdAt: Date.now() - mins * 60000, replies: [] });
  const approved = { ok: true, data: { list: [
    mkPost('33', '第三条帖子', 1), mkPost('32', '第二条帖子', 2), mkPost('31', '第一条帖子', 3)
  ], boards: ['全部', '二手交易', '失物招领', '学习交流'] } };
  const c2 = await makeDom('community.html', { session: WANG, routes: [
    { m: 'GET', p: '/api/posts', body: approved } ] });
  const cd2 = c2.dom.window.document, w2 = c2.dom.window;
  await sleep(150);
  const order = Array.from(cd2.querySelectorAll('.post-title')).map((el) => el.textContent);
  check('T2 审核通过后刷新 → 3 条倒序（最新在上）',
    order.length === 3 && order[0] === '第三条帖子' && order[2] === '第一条帖子', order.join(' / '));
  check('T2 模板渲染出 3 个 article', cd2.querySelectorAll('.community-post').length === 3);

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

  /* T3 实时搜索（input + 300ms 防抖 + trim）—— 前端本地过滤 */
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

  /* ================= 帖子详情 + 回帖 ================= */
  const detail = { ok: true, data: { post: mkPost('33', '第三条帖子', 5) } };
  detail.data.post.replies = [
    { id: 'r1', authorId: '6', author: '张同学', content: '沙发', createdAt: Date.now() - 60000 }
  ];
  const p1 = await makeDom('post.html?id=33', { session: WANG, routes: [
    { m: 'GET', p: '/api/posts/33', body: detail },
    { m: 'POST', p: '/api/posts/33/replies', body: { ok: true,
      data: { post: Object.assign({}, detail.data.post, { replies: [
        detail.data.post.replies[0],
        { id: 'r2', authorId: '5', author: '王同学', content: '板凳', createdAt: Date.now() }
      ] }) } } }
  ] });
  const pd = p1.dom.window.document, pw = p1.dom.window;
  check('详情页无脚本错误', p1.errors.length === 0, p1.errors.join(' | '));
  await sleep(150);
  check('详情页渲染帖子标题与回帖', pd.body.textContent.indexOf('第三条帖子') > -1 &&
    pd.body.textContent.indexOf('沙发') > -1);
  pd.getElementById('replyContent').value = '板凳';
  submit(pw, pd.getElementById('replyForm'));
  await sleep(60);
  check('回帖提交后立即上墙（返回的新 post 渲染）',
    pd.body.textContent.indexOf('板凳') > -1);

  const p2 = await makeDom('post.html?id=33', { me: { ok: true, data: WANG }, routes: [
    { m: 'GET', p: '/api/posts/33', body: detail } ] });
  const p2d = p2.dom.window.document;
  await sleep(150);
  check('Cookie 会话语义：缓存为空时回帖表单仍可见',
    !p2d.getElementById('replyForm').classList.contains('reply-hidden'));

  /* ================= 真题资源库 ================= */
  const examList = { ok: true, data: { list: [
    { id: '11', title: '高数期末卷', course: '高等数学 A（一）', category: '高等数学',
      term: '2025-2026 第一学期', uploaderId: '5', uploader: '王同学', downloads: 10,
      likes: 3, status: 'approved', visible: true, date: '2026-10-14',
      file: { kind: 'image', name: 'a.png', size: 1024, dataUrl: '/uploads/exams/1/uuid.png' } },
    { id: '12', title: '数据结构期末卷', course: '数据结构', category: '数据结构',
      term: '2024-2025 第二学期', uploaderId: '5', uploader: '王同学', downloads: 5,
      likes: 1, status: 'approved', visible: true, date: '2026-10-11',
      file: { kind: 'meta', name: 'b.pdf', size: 2048000 } }
  ], categories: ['高等数学', '数据结构'] } };
  const e1 = await makeDom('exams.html', { session: WANG, routes: [
    { m: 'GET', p: '/api/exams', body: examList },
    { m: 'POST', p: '/api/exams/11/download', body: { ok: true, data: { id: '11',
      title: '高数期末卷', course: '高等数学 A（一）',
      file: { kind: 'image', name: 'a.png', size: 1024, dataUrl: '/uploads/exams/1/uuid.png' } } } },
    { m: 'POST', p: '/api/exams', body: { ok: true,
      data: { id: '13', message: '已提交，待管理员审核' } } }
  ] });
  const ed = e1.dom.window.document, ew = e1.dom.window;
  check('真题页无脚本错误', e1.errors.length === 0, e1.errors.join(' | '));
  await sleep(150);
  check('真题卡片渲染 2 条 + meta 类型标注「仅登记」',
    ed.querySelectorAll('.exam-card').length >= 2 &&
    ed.body.textContent.indexOf('仅登记') > -1);
  check('真题页不再展示下载量/点赞数',
    ed.body.textContent.indexOf('⬇ ') < 0 && ed.body.textContent.indexOf('👍') < 0);

  /* 详情弹层：图片预览用 URL（dataUrl 字段装 URL） */
  const card = Array.from(ed.querySelectorAll('.exam-card'))[0] ||
    ed.querySelector('[data-exam]') || ed.querySelector('.exam-item');
  if (card) { card.click(); await sleep(50); }
  const previewImg = ed.querySelector('#examPreview img, .exam-preview img, #preview img');
  check('详情弹层图片预览走 /uploads URL',
    !!previewImg && previewImg.getAttribute('src').indexOf('/uploads/exams/') === 0,
    previewImg && previewImg.getAttribute('src'));

  /* 下载：走鉴权接口计数 */
  const dlBtn = ed.getElementById('downloadBtn');
  if (dlBtn) { dlBtn.click(); await sleep(50); }
  const dlCalls = ew.__fetchLog.filter((x) => x.url.indexOf('/api/exams/11/download') > -1);
  check('下载触发 POST /api/exams/11/download（登录计数）', dlCalls.length >= 1);

  const e2 = await makeDom('exams.html?upload=1', { me: { ok: true, data: WANG }, routes: [
    { m: 'GET', p: '/api/exams', body: examList } ] });
  const e2d = e2.dom.window.document;
  await sleep(200);
  check('Cookie 会话语义：?upload=1 在缓存为空时仍打开上传弹层',
    e2d.getElementById('uploadModal').classList.contains('show'));

  /* ================= 首页聚合 ================= */
  const homeData = { ok: true, data: {
    announce: ['公告一', '公告二'],
    quick: [{ id: 'q1', icon: '📝', name: '请假申请', route: '企微 → 请假', order: 1, enabled: true }],
    categories: ['高等数学'],
    paths: [{ id: 'p1', name: '学生请假申请', route: '企业微信 → …', url: '', category: '教务学习',
      views: 100, status: 'online', updated: '2026-10-12' }],
    exams: [examList.data.list[0]],
    posts: [mkPost('31', '第一条帖子', 10)]
  } };

  /* ================= 会话过期（/me 返回 null）→ 用户卡回退游客文案 ================= */
  const x1 = await makeDom('index.html', { session: WANG, me: { ok: true, data: null },
    routes: [{ m: 'GET', p: '/api/site/home', body: homeData }] });
  await sleep(200);
  const xd = x1.dom.window.document;
  check('会话过期后用户卡回退游客文案',
    xd.querySelector('.user-card .user-name').textContent === '你好，同学' &&
    xd.querySelector('.user-card .user-sub').textContent === '登录后可上传真题、发帖交流' &&
    xd.querySelector('.user-card a.btn').textContent === '立即登录',
    xd.querySelector('.user-card .user-name').textContent + ' / ' +
    xd.querySelector('.user-card .user-sub').textContent + ' / ' +
    xd.querySelector('.user-card a.btn').textContent);
  check('会话过期后导航与用户卡清除登录痕迹',
    !xd.querySelector('.auth-hello') && !xd.querySelector('.user-card-logout') &&
    !xd.getElementById('schoolSwitch'));

  const h1 = await makeDom('index.html', { routes: [
    { m: 'GET', p: '/api/site/home', body: homeData } ] });
  const hd = h1.dom.window.document;
  check('首页无脚本错误', h1.errors.length === 0, h1.errors.join(' | '));
  await sleep(300);
  const bt = hd.body.textContent;
  check('首页渲染公告 / 快捷入口 / 三板块',
    bt.indexOf('公告一') > -1 && bt.indexOf('请假申请') > -1 &&
    bt.indexOf('第一条帖子') > -1 && bt.indexOf('高等数学') > -1,
    '公告' + (bt.indexOf('公告一') > -1) + '入口' + (bt.indexOf('请假申请') > -1) +
    '帖子' + (bt.indexOf('第一条帖子') > -1) + '真题' + (bt.indexOf('高等数学') > -1));
  check('首页不再展示浏览热度/下载量/点赞数',
    hd.body.textContent.indexOf('🔥') < 0 &&
    hd.body.textContent.indexOf('⬇ ') < 0 &&
    hd.body.textContent.indexOf('👍') < 0);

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

  /* ================= 游客默认学校（无选校弹层） ================= */
  const g1 = await makeDom('index.html', { routes: [
    { m: 'GET', p: '/api/site/home', body: homeData } ] });
  await sleep(200);
  const gd = g1.dom.window.document;
  check('无选校 Cookie → 不弹选校层，直接渲染内容',
    !gd.getElementById('schoolGateList') &&
    gd.body.textContent.indexOf('公告一') > -1);
  const cardBtn = gd.querySelector('.user-card a.btn');
  check('首页右侧「立即登录」已接活（指向登录页）',
    !!cardBtn && /register\.html\?redirect=/.test(cardBtn.getAttribute('href') || ''),
    cardBtn && cardBtn.getAttribute('href'));
  check('游客导航栏只显示学校，不再有切换器',
    !gd.getElementById('schoolSwitch') && !!gd.querySelector('.school-badge'));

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

  /* ================= 汇总 ================= */
  console.log('\n===== 冒烟测试结果 =====');
  results.forEach((l) => console.log(l));
  const fail = results.filter((l) => l.indexOf('❌') === 0).length;
  console.log(`共 ${results.length} 项，通过 ${results.length - fail}，失败 ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('冒烟测试崩溃:', e); process.exit(1); });
