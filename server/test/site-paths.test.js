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

test('路径按更新时间倒序，而不是浏览量', async () => {
  await query(`INSERT INTO paths (school_id,name,route,category,views,status,updated)
    VALUES (1,'旧路径','x','教务学习',999,'online','2026-09-01'),
           (1,'新路径','x','教务学习',0,'online','2026-10-01')`);
  const res = await req.get('/api/paths');
  assert.deepEqual(res.body.data.list.map(p => p.name), ['新路径', '路径1', '旧路径']);
});
