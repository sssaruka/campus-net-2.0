import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const A = 'campus_net_school=a';
const B = 'campus_net_school=b';
const ADMIN_A = 'campus_net_sid=' + 'd'.repeat(64);
const STU_A = 'campus_net_sid=' + 'e'.repeat(64);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校'), ('b','乙校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'甲管','adm@a.c',?,'admin','normal'), (1,'甲生','stu@a.c',?,'student','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES
    (?,1,NOW()+INTERVAL 1 DAY), (?,2,NOW()+INTERVAL 1 DAY)`,
    ['d'.repeat(64), 'e'.repeat(64)]);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status)
    VALUES (1,'学习交流','甲校帖','x',2,'甲生','approved')`);
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,date)
    VALUES (1,'甲校真题','c','cat',2,'甲生','approved',1,'meta','f',1,'2026-10-01')`);
});

test('B 校游客看不见 A 校帖子与真题（列表/详情/首页聚合）', async () => {
  const posts = await req.get('/api/posts').set('Cookie', B);
  assert.equal(posts.body.data.list.length, 0);
  const post404 = await req.get('/api/posts/1').set('Cookie', B);
  assert.equal(post404.status, 404);
  const exams = await req.get('/api/exams').set('Cookie', B);
  assert.equal(exams.body.data.list.length, 0);
  const home = await req.get('/api/site/home').set('Cookie', B);
  assert.equal(home.body.data.posts.length, 0);
  assert.equal(home.body.data.exams.length, 0);
});

test('B 校学生下载不到 A 校真题资源（404）', async () => {
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (2,'乙生','stu@b.c','x','normal')`);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,3,NOW()+INTERVAL 1 DAY)`, ['f'.repeat(64)]);
  const res = await req.post('/api/exams/1/download')
    .set('Cookie', 'campus_net_school=b; campus_net_sid=' + 'f'.repeat(64));
  assert.equal(res.status, 404);
});

test('登录用户学校上下文锁定本校（忽略选校 Cookie）', async () => {
  const res = await req.get('/api/site/home').set('Cookie', `campus_net_school=b; ${STU_A}`);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.posts.length, 1);      /* 甲生带 B Cookie 仍看甲校 */
  assert.equal(res.body.data.posts[0].title, '甲校帖');
});

test('A 校管的后台统计只统计 A 校（stats 端点就绪后启用）', { skip: 'Task 12 恢复' }, async () => {
  const stats = await req.get('/api/admin/stats').set('Cookie', ADMIN_A);
  assert.equal(stats.body.data.posts, 1);
});
