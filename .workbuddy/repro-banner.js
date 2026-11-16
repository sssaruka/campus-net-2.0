/* 复现首页 banner 轮播「滚动后文字消失」：截图对比 + 计算样式检查 */
const { chromium } = require('./driver/node_modules/playwright-core');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('http://127.0.0.1:3000/index.html');
  await page.waitForTimeout(1500);

  /* 选校（游客首次会弹选校层） */
  const gateBtn = await page.$('#schoolGateList [data-code="univ"]');
  if (gateBtn) { await gateBtn.click(); await page.waitForTimeout(1500); }

  const shot = (n) => page.screenshot({ path: `.workbuddy/banner-${n}.png`, fullPage: false });

  await shot('1-first');
  const info = async (label) => {
    const r = await page.evaluate(() => {
      const t = document.getElementById('bannerTrack');
      const b = document.getElementById('banner');
      const st = getComputedStyle(t);
      const bs = getComputedStyle(b);
      const kids = Array.from(t.children).map((c) => ({
        cls: c.className, w: c.getBoundingClientRect().width,
        h: Math.round(c.getBoundingClientRect().height),
        text: (c.textContent || '').trim().slice(0, 12)
      }));
      return { transform: st.transform, transition: st.transition,
        trackW: Math.round(t.getBoundingClientRect().width),
        trackH: Math.round(t.getBoundingClientRect().height),
        bannerH: Math.round(b.getBoundingClientRect().height),
        kids };
    });
    console.log(`--- ${label} ---`);
    console.log(JSON.stringify(r, null, 1).slice(0, 1200));
  };

  await info('初始(第1张)');

  /* 连点下一张：3 张真实 + 克隆，第 4 次进入头部克隆并触发瞬跳 */
  for (let i = 2; i <= 5; i++) {
    await page.click('#bannerNext');
    await page.waitForTimeout(700);
    await shot(`slide-${i}`);
    if (i === 4) await info('翻到第4次(克隆张,瞬跳后)');
  }
  await page.waitForTimeout(1000);
  await shot('6-after');
  await info('结束后');

  console.log('console errors:', errors.length ? errors : '无');
  await browser.close();
})().catch((e) => { console.error('驱动失败:', e); process.exit(1); });
