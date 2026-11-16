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
