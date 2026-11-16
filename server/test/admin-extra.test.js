import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const ADM = 'campus_net_sid=' + 'f6'.repeat(32);
const SUPER = 'campus_net_sid=' + 'a7'.repeat(32);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'甲管','adm@a.c',?,'admin','normal'), (NULL,'超','s@p.c',?,'super','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES
    (?,1,NOW()+INTERVAL 1 DAY), (?,2,NOW()+INTERVAL 1 DAY)`,
    ['f6'.repeat(32), 'a7'.repeat(32)]);
});

test('校管建学生号（status normal，免注册审核）', async () => {
  const res = await req.post('/api/admin/users').set('Cookie', ADM)
    .send({ nickname: '直建', email: 'direct@a.c', password: 'pass1234',
      degree: '本科', year: '2025' });
  assert.equal(res.status, 201);
  const [u] = await query(`SELECT role,status FROM users WHERE email='direct@a.c'`);
  assert.equal(u[0].role, 'student');
  assert.equal(u[0].status, 'normal');
  const dup = await req.post('/api/admin/users').set('Cookie', ADM)
    .send({ nickname: 'x', email: 'direct@a.c', password: 'pass1234' });
  assert.equal(dup.status, 400);
});

test('角色调整：超管可调整，校管不可', async () => {
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (1,'王','w@a.c','x','normal')`);
  const byAdm = await req.put('/api/admin/users/3/role').set('Cookie', ADM)
    .send({ role: 'admin' });
  assert.equal(byAdm.status, 403);
  const bySuper = await req.put('/api/admin/users/3/role').set('Cookie', SUPER)
    .send({ role: 'admin' });
  assert.equal(bySuper.body.ok, true);
  assert.equal((await query(`SELECT role FROM users WHERE id=3`))[0][0].role, 'admin');
});

test('删除真题：连带删磁盘文件记录', async () => {
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,file_path,date)
    VALUES (1,'t','c','cat',1,'甲管','rejected',0,'image','a.png',10,'1/zzz.png','2026-10-01')`);
  const res = await req.delete('/api/admin/exams/1').set('Cookie', ADM);
  assert.equal(res.body.ok, true);
  const [e] = await query(`SELECT COUNT(*) n FROM exams WHERE id=1`);
  assert.equal(e[0].n, 0);
});

test('恢复默认数据：本校内容重播、用户保留', async () => {
  await query(`INSERT INTO paths (school_id,name,route,category,updated)
    VALUES (1,'手加','x','y',CURRENT_DATE)`);
  const res = await req.post('/api/admin/reset').set('Cookie', ADM);
  assert.equal(res.body.ok, true);
  const [u] = await query(`SELECT COUNT(*) n FROM users WHERE school_id=1`);
  assert.ok(u[0].n >= 1);
  const [p] = await query(`SELECT COUNT(*) n FROM paths WHERE name='手加'`);
  assert.equal(p[0].n, 0);                       /* 内容回到种子态 */
});

test('超管学校全列表（含停用）；校管不可见', async () => {
  await query(`INSERT INTO schools (code,name) VALUES ('b','乙校')`);
  await query(`UPDATE schools SET status='disabled' WHERE code='b'`);
  const byAdm = await req.get('/api/admin/schools').set('Cookie', ADM);
  assert.equal(byAdm.status, 403);
  const res = await req.get('/api/admin/schools').set('Cookie', SUPER);
  assert.equal(res.body.data.length, 2);
  const off = res.body.data.find(s => s.code === 'b');
  assert.equal(off.status, 'disabled');
});

test('真题重新送审（recheck → pending）', async () => {
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,date)
    VALUES (1,'t','c','cat',1,'甲管','approved',1,'meta','f',1,'2026-10-01')`);
  const res = await req.post('/api/admin/exams/1/recheck').set('Cookie', ADM);
  assert.equal(res.body.ok, true);
  const [e] = await query(`SELECT status,visible FROM exams WHERE id=1`);
  assert.equal(e[0].status, 'pending');
  assert.equal(e[0].visible, 0);
});

test('分类字典整表替换：被删分类的真题归为未分类', async () => {
  await query(`INSERT INTO categories (school_id,name) VALUES (1,'高数'),(1,'大物')`);
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,date)
    VALUES (1,'t','c','高数',1,'甲管','approved',1,'meta','f',1,'2026-10-01')`);
  const res = await req.put('/api/admin/categories').set('Cookie', ADM)
    .send({ list: ['高数', '新类'] });
  assert.equal(res.body.ok, true);
  const [c] = await query(`SELECT name FROM categories WHERE school_id=1 ORDER BY id`);
  assert.deepEqual(c.map(x => x.name), ['高数', '新类']);
  const [e] = await query(`SELECT category FROM exams WHERE id=1`);
  assert.equal(e[0].category, '高数');           /* 保留的分类不受影响 */
  await req.put('/api/admin/categories').set('Cookie', ADM).send({ list: ['新类'] });
  const [e2] = await query(`SELECT category FROM exams WHERE id=1`);
  assert.equal(e2[0].category, '未分类');        /* 被删分类 → 未分类 */
});

test('后台直录真题（可指定状态，file_kind=meta）', async () => {
  const res = await req.post('/api/admin/exams').set('Cookie', ADM)
    .send({ title: '录入卷', course: '高数', term: '2026 春', category: '高数',
      status: 'approved', visible: true });
  assert.equal(res.status, 201);
  const [e] = await query(`SELECT status,visible,file_kind,uploader FROM exams WHERE id=1`);
  assert.equal(e[0].status, 'approved');
  assert.equal(e[0].visible, 1);
  assert.equal(e[0].file_kind, 'meta');
  assert.equal(e[0].uploader, '甲管');
});

test('编辑用户可重置密码（重新哈希）', async () => {
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (1,'王','w@a.c','x','normal')`);
  const res = await req.put('/api/admin/users/3').set('Cookie', ADM)
    .send({ password: 'newpass123' });
  assert.equal(res.body.ok, true);
  const [h] = await query(`SELECT password_hash FROM users WHERE id=3`);
  assert.equal(await bcrypt.compare('newpass123', h[0].password_hash), true);
});
