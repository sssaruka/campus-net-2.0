import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const ADM = 'campus_net_sid=' + 'a1'.repeat(32);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校'), ('b','乙校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'甲管','adm@a.c',?,'admin','normal'), (1,'王','w@a.c',?,'student','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,1,NOW()+INTERVAL 1 DAY)`, ['a1'.repeat(32)]);
  await query(`INSERT INTO categories (school_id,name) VALUES (1,'高等数学')`);
});

test('content 返回本校全量（含 posts），users 带派生计数与中文状态', async () => {
  await query(`INSERT INTO quick_links (school_id,icon,name,route,order_num,enabled)
    VALUES (1,'📝','入口','企微 → x',1,1)`);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status)
    VALUES (1,'学习交流','帖','x',2,'王','approved')`);
  await query(`INSERT INTO replies (post_id,author_id,author,content)
    VALUES (1,2,'王','回帖一条')`);
  const res = await req.get('/api/admin/content').set('Cookie', ADM);
  assert.equal(res.body.ok, true);
  assert.ok(Array.isArray(res.body.data.posts), 'content 必须含 posts（概览/社区视图依赖）');
  assert.equal(res.body.data.posts.length, 1);
  assert.equal(res.body.data.posts[0].replies.length, 1);
  assert.equal(res.body.data.users.length, 2);
  assert.equal(res.body.data.users[0].status, '正常');
  assert.equal(typeof res.body.data.users[0].join, 'string');
  const wang = res.body.data.users.find(u => u.email === 'w@a.c');
  assert.equal(wang.posts, 1);                          /* COUNT 派生 */
  assert.equal(res.body.data.quick.length, 1);
  assert.deepEqual(res.body.data.categories, ['高等数学']);
});

test('路径增改删 + 上下架', async () => {
  const c = await req.post('/api/admin/paths').set('Cookie', ADM)
    .send({ name: '新路径', route: '企业微信 → x', category: '教务学习', url: '' });
  assert.equal(c.status, 201);
  const id = c.body.data.id;
  const u = await req.put(`/api/admin/paths/${id}`).set('Cookie', ADM)
    .send({ name: '改名', status: 'offline' });
  assert.equal(u.body.ok, true);
  const [row] = await query(`SELECT name,status,updated FROM paths WHERE id=?`, [id]);
  assert.equal(row[0].name, '改名');
  assert.equal(row[0].status, 'offline');
  await req.delete(`/api/admin/paths/${id}`).set('Cookie', ADM);
  const [after] = await query(`SELECT COUNT(*) n FROM paths WHERE id=?`, [id]);
  assert.equal(after[0].n, 0);
});

test('快捷入口增改删', async () => {
  const c = await req.post('/api/admin/quick').set('Cookie', ADM)
    .send({ icon: '🔧', name: '报修', route: '企微 → 报修', order: 2, enabled: true });
  const id = c.body.data.id;
  await req.put(`/api/admin/quick/${id}`).set('Cookie', ADM)
    .send({ icon: '🔧', name: '报修2', route: '企微 → 报修', order: 2, enabled: false });
  const [row] = await query(`SELECT name,enabled FROM quick_links WHERE id=?`, [id]);
  assert.equal(row[0].name, '报修2');
  assert.equal(row[0].enabled, 0);
  await req.delete(`/api/admin/quick/${id}`).set('Cookie', ADM);
  const [after] = await query(`SELECT COUNT(*) n FROM quick_links WHERE id=?`, [id]);
  assert.equal(after[0].n, 0);
});

test('真题元信息编辑（不动 status/visible）', async () => {
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,date)
    VALUES (1,'旧题','旧课','cat',2,'王','pending',0,'meta','f',1,'2026-10-01')`);
  const res = await req.put('/api/admin/exams/1').set('Cookie', ADM)
    .send({ title: '新题', course: '新课', term: '2026 春', category: '新类' });
  assert.equal(res.body.ok, true);
  const [e] = await query(`SELECT title,status,visible FROM exams WHERE id=1`);
  assert.equal(e[0].title, '新题');
  assert.equal(e[0].status, 'pending');
  assert.equal(e[0].visible, 0);
});

test('公告整表替换', async () => {
  await query(`INSERT INTO announcements (school_id,content,order_num) VALUES (1,'旧的',1)`);
  const res = await req.put('/api/admin/announcements').set('Cookie', ADM)
    .send({ list: ['新公告1', '新公告2'] });
  assert.equal(res.body.ok, true);
  const [a] = await query(`SELECT content FROM announcements WHERE school_id=1 ORDER BY order_num`);
  assert.equal(a.length, 2);
  assert.equal(a[0].content, '新公告1');
});

test('校管编辑用户白名单字段；不可提权；不可改自己；不可跨校', async () => {
  const res = await req.put('/api/admin/users/2').set('Cookie', ADM)
    .send({ nickname: '王改名', sid: '2024010235', college: '软件学院' });
  assert.equal(res.body.ok, true);
  const [u] = await query(`SELECT nickname,sid,college FROM users WHERE id=2`);
  assert.equal(u[0].nickname, '王改名');
  const promote = await req.put('/api/admin/users/2').set('Cookie', ADM)
    .send({ role: 'admin' });
  assert.equal(promote.status, 403);
  const self = await req.put('/api/admin/users/1').set('Cookie', ADM)
    .send({ nickname: '自改' });
  assert.equal(self.status, 403);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (2,'乙人','b@b.c','x','normal')`);
  const cross = await req.put('/api/admin/users/3').set('Cookie', ADM)
    .send({ nickname: '跨校' });
  assert.equal(cross.status, 404);
});
