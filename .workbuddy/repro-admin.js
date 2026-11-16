/* 管理后台逐模块体检：完整 MFA 登录 → 依次点每个导航 → 收集报错与渲染结果 */
const { chromium } = require('./driver/node_modules/playwright-core');
const SECRET = 'DQQB6IQYI5YQK2LLCELFYNSWCN6EM3Y5';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('页面异常: ' + String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  /* 1. 登录（两段式） */
  await page.goto('http://127.0.0.1:3000/register.html');
  await page.waitForTimeout(600);
  await page.fill('#loginEmail', 'admin@campus.edu');
  await page.fill('#loginPassword', 'admin12345');
  await page.click('#loginSubmitBtn');
  await page.waitForTimeout(600);
  const code = await page.evaluate(() => 0);   // 占位
  const { execSync } = require('child_process');
  const otp = execSync(
    `node -e "import('otplib').then(m=>console.log(m.authenticator.generate('${SECRET}')))"`,
    { cwd: __dirname + '/../server', encoding: 'utf8' }).trim();
  await page.fill('#mfaCode', otp);
  await page.click('#mfaBtn');
  await page.waitForTimeout(800);
  console.log('登录态:', (await page.evaluate(() =>
    localStorage.getItem('campus_net_2_session'))) ? '已建立' : '失败');

  /* 2. 进后台 */
  await page.goto('http://127.0.0.1:3000/admin.html');
  await page.waitForTimeout(1500);
  const boot = await page.evaluate(() => ({
    view: (location.hash || 'home'),
    sideNav可见: getComputedStyle(document.getElementById('sideNav')).display !== 'none',
    顶部账号: (document.getElementById('topUser') || {}).textContent || '无',
    视图长度: document.getElementById('view').textContent.length
  }));
  console.log('后台启动:', JSON.stringify(boot));
  await page.screenshot({ path: '.workbuddy/admin-home.png' });

  /* 3. 逐个导航点击 */
  const navs = await page.$$eval('#sideNav a', (as) => as.map((a) => ({
    view: a.getAttribute('data-view'), text: a.textContent.trim().slice(0, 10) })));
  console.log('导航项:', JSON.stringify(navs));
  for (const n of navs) {
    const errsBefore = errors.length;
    await page.click(`#sideNav a[data-view="${n.view}"]`);
    await page.waitForTimeout(600);
    const r = await page.evaluate(() => ({
      len: document.getElementById('view').textContent.length,
      head: document.getElementById('view').textContent.replace(/\s+/g, ' ').slice(0, 40)
    }));
    const newErr = errors.slice(errsBefore);
    console.log(`【${n.view}】len=${r.len} head="${r.head}" ${newErr.length ? '报错:' + newErr.join(' | ') : ''}`);
  }
  await page.screenshot({ path: '.workbuddy/admin-posts.png' });
  console.log('全部报错:', errors.length ? errors : '无');
  await browser.close();
})().catch((e) => { console.error('失败:', e); process.exit(1); });
