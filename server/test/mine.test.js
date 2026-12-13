import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const U1 = 'campus_net_sid=' + '1'.repeat(64);
const U2 = 'campus_net_sid=' + '2'.repeat(64);
const SU = 'campus_net_sid=' + '3'.repeat(64);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status) VALUES
    (1,'甲一','u1@a.c',?,'student','normal'),
    (1,'甲二','u2@a.c',?,'student','normal'),
    (NULL,'超管','su@x.c',?,'super','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES
    (?,1,NOW()+INTERVAL 1 DAY), (?,2,NOW()+INTERVAL 1 DAY), (?,3,NOW()+INTERVAL 1 DAY)`,
    ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64)]);
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,date) VALUES
    (1,'一待审','c','cat',1,'甲一','pending',0,'meta','f',1,'2026-10-01'),
    (1,'一通过','c','cat',1,'甲一','approved',1,'meta','f',1,'2026-10-02'),
    (1,'一驳回','c','cat',1,'甲一','rejected',0,'meta','f',1,'2026-10-03'),
    (1,'二通过','c','cat',2,'甲二','approved',1,'meta','f',1,'2026-10-04')`);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status,created_at) VALUES
    (1,'学习交流','一待审帖','x',1,'甲一','pending','2026-10-01 10:00:00'),
    (1,'学习交流','一发布帖','x',1,'甲一','approved','2026-10-02 10:00:00'),
    (1,'学习交流','一下架帖','x',1,'甲一','banned','2026-10-03 10:00:00'),
    (1,'学习交流','二发布帖','x',2,'甲二','approved','2026-10-04 10:00:00')`);
});

test('exams/mine 只返回本人全部状态，按日期倒序', async () => {
  const res = await req.get('/api/exams/mine').set('Cookie', U1);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(e => e.title), ['一驳回', '一通过', '一待审']);
  assert.deepEqual(res.body.data.map(e => e.status), ['rejected', 'approved', 'pending']);
  const other = await req.get('/api/exams/mine').set('Cookie', U2);
  assert.deepEqual(other.body.data.map(e => e.title), ['二通过']);
});

test('exams/mine 未登录 401；超管无学校返回空数组', async () => {
  assert.equal((await req.get('/api/exams/mine')).status, 401);
  const su = await req.get('/api/exams/mine').set('Cookie', SU);
  assert.equal(su.status, 200);
  assert.deepEqual(su.body.data, []);
});

test('posts/mine 只返回本人全部状态，按时间倒序', async () => {
  const res = await req.get('/api/posts/mine').set('Cookie', U1);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.map(p => p.title), ['一下架帖', '一发布帖', '一待审帖']);
  assert.deepEqual(res.body.data.map(p => p.status), ['banned', 'approved', 'pending']);
  const other = await req.get('/api/posts/mine').set('Cookie', U2);
  assert.deepEqual(other.body.data.map(p => p.title), ['二发布帖']);
});

test('posts/mine 未登录 401；超管无学校返回空数组', async () => {
  assert.equal((await req.get('/api/posts/mine')).status, 401);
  const su = await req.get('/api/posts/mine').set('Cookie', SU);
  assert.equal(su.status, 200);
  assert.deepEqual(su.body.data, []);
});
