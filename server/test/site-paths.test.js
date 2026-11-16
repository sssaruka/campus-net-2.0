import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';

test.after(teardownPool);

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
}

test.beforeEach(async () => {
  await resetDb();
  await seedTwoSchools();
});

test('未选校 → 回落默认学校（首个启用，开屏即有内容）', async () => {
  const res = await req.get('/api/site/home');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.paths[0].name, '路径1');   /* 甲校(id=1)为默认 */
});

test('选甲校只看到甲校内容，id 均为字符串', async () => {
  const res = await req.get('/api/site/home').set('Cookie', 'campus_net_school=a');
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.paths.length, 1);
  assert.equal(res.body.data.paths[0].name, '路径1');
  assert.equal(typeof res.body.data.paths[0].id, 'string');
  assert.deepEqual(res.body.data.announce, ['公告1']);
  assert.equal(res.body.data.quick[0].name, '入口1');
  assert.equal(res.body.data.quick[0].order, 1);
  assert.equal(res.body.data.posts[0] instanceof Object, true);
  assert.equal(typeof res.body.data.posts[0].createdAt, 'number');
  assert.equal(res.body.data.posts[0].replies instanceof Array, true);
  assert.equal(res.body.data.categories.length, 1);
  assert.equal(res.body.data.categories[0], '分类1');
});

test('paths 搜索与分类过滤、离线不显示', async () => {
  const res = await req.get('/api/paths?keyword=路径2').set('Cookie', 'campus_net_school=b');
  assert.equal(res.body.data.list.length, 1);
  assert.equal(res.body.data.list[0].name, '路径2');
  const cat = await req.get('/api/paths?category=教务学习').set('Cookie', 'campus_net_school=a');
  assert.equal(cat.body.data.list.length, 1);
  assert.ok(cat.body.data.categories.includes('教务学习'));
  await query(`UPDATE paths SET status='offline' WHERE school_id=1`);
  const off = await req.get('/api/paths').set('Cookie', 'campus_net_school=a');
  assert.equal(off.body.data.list.length, 0);
});

test('停用学校的 Cookie → 也回落默认学校', async () => {
  await query(`UPDATE schools SET status='disabled' WHERE code='a'`);
  const res = await req.get('/api/site/home').set('Cookie', 'campus_net_school=a');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.paths.length, 1);          /* 乙校内容（甲校已停用） */
});
