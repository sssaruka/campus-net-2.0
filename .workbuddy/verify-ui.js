/* 真实浏览器端到端：同源登录 + 三板块数据渲染 + 社区页 */
const { chromium } = require('./driver/node_modules/playwright-core');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  /* 1. 首页：选校后三板块有数据 */
  await page.goto('http://127.0.0.1:3000/index.html');
  await page.waitForTimeout(1200);
  const gate = await page.$('#schoolGateList [data-code="univ"]');
  if (gate) { await gate.click(); await page.waitForTimeout(1200); }
  const home = await page.evaluate(() => ({
    公告: document.getElementById('announceCards').textContent.includes('公告'),
    路径: document.getElementById('pathList').textContent.includes('请假'),
    真题: document.getElementById('examList').textContent.includes('高'),
    帖子: document.getElementById('postList').textContent.includes('同学'),
    导航: document.querySelector('[data-auth-slot]').textContent.trim().slice(0, 20)
  }));
  console.log('首页板块:', JSON.stringify(home));

  /* 2. 登录页：学生登录成功 */
  await page.goto('http://127.0.0.1:3000/register.html');
  await page.waitForTimeout(800);
  await page.fill('#loginEmail', 'wang@demo.edu');
  await page.fill('#loginPassword', '12345678');
  await page.click('#loginSubmitBtn');
  await page.waitForTimeout(800);
  const login = await page.evaluate(() => ({
    成功提示: document.getElementById('successBox').classList.contains('show'),
    文案: document.getElementById('successBox').textContent.slice(0, 30)
  }));
  console.log('登录:', JSON.stringify(login));

  /* 3. 社区页（登录态 + univ cookie）：帖子列表渲染 */
  await page.goto('http://127.0.0.1:3000/community.html');
  await page.waitForTimeout(1200);
  const comm = await page.evaluate(() => ({
    帖子数: document.querySelectorAll('.community-post').length,
    首帖: (document.querySelector('.post-title') || {}).textContent || '无',
    发帖人: document.getElementById('authorRow') ? document.getElementById('authorRow').textContent.trim().slice(0, 20) : '无'
  }));
  console.log('社区:', JSON.stringify(comm));

  /* 4. 企微路径页 */
  await page.goto('http://127.0.0.1:3000/paths.html');
  await page.waitForTimeout(1000);
  const paths = await page.evaluate(() => ({
    行数: document.querySelectorAll('.path-row, tbody tr, .path-item').length,
    文本: document.body.textContent.includes('学生请假申请')
  }));
  console.log('企微路径:', JSON.stringify(paths));

  /* 5. 真题页 */
  await page.goto('http://127.0.0.1:3000/exams.html');
  await page.waitForTimeout(1000);
  const exams = await page.evaluate(() => ({
    卡片: document.querySelectorAll('.exam-card, .exam-item').length,
    文本: document.body.textContent.slice(0, 0) || document.body.textContent.includes('期末试卷')
  }));
  console.log('真题:', JSON.stringify(exams));

  console.log('页面JS错误:', errors.length ? errors : '无');
  await browser.close();
})().catch((e) => { console.error('失败:', e); process.exit(1); });
