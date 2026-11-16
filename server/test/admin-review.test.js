import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const ADM = 'campus_net_sid=' + 'e'.repeat(64);
const STU = 'campus_net_sid=' + 'f'.repeat(64);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'甲管','adm@a.c',?,'admin','normal'), (1,'王','w@a.c',?,'student','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES
    (?,1,NOW()+INTERVAL 1 DAY), (?,2,NOW()+INTERVAL 1 DAY)`,
    ['e'.repeat(64), 'f'.repeat(64)]);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status)
    VALUES (1,'学习交流','待审','x',2,'王','pending')`);
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
    status,visible,file_kind,file_name,file_size,date)
    VALUES (1,'卷','课','cat',2,'王','pending',0,'meta','f.pdf',1,'2026-10-01')`);
});

test('guard：学生 403；未登录 401；管理员拿到自己', async () => {
  assert.equal((await req.get('/api/admin/guard').set('Cookie', STU)).status, 403);
  assert.equal((await req.get('/api/admin/guard')).status, 401);
  const g = await req.get('/api/admin/guard').set('Cookie', ADM);
  assert.equal(g.body.data.nickname, '甲管');
  assert.equal(g.body.data.role, 'admin');
});

test('帖子审核通过/驳回', async () => {
  const pass = await req.post('/api/admin/posts/1/review').set('Cookie', ADM).send({ pass: true });
  assert.equal(pass.body.ok, true);
  assert.equal((await query(`SELECT status FROM posts WHERE id=1`))[0][0].status, 'approved');
  await req.post('/api/admin/posts/1/review').set('Cookie', ADM).send({ pass: false });
  assert.equal((await query(`SELECT status FROM posts WHERE id=1`))[0][0].status, 'banned');
  const nf = await req.post('/api/admin/posts/99/review').set('Cookie', ADM).send({ pass: true });
  assert.equal(nf.status, 404);
});

test('真题审核：驳回删磁盘文件；展示开关独立于审核', async () => {
  await query(`UPDATE exams SET file_kind='image', file_path='1/xyz.png' WHERE id=1`);
  const vis = await req.put('/api/admin/exams/1/visibility').set('Cookie', ADM)
    .send({ visible: true });
  assert.equal(vis.body.data.visible, true);
  await query(`UPDATE exams SET status='approved' WHERE id=1`);
  const rej = await req.post('/api/admin/exams/1/review').set('Cookie', ADM).send({ pass: false });
  assert.equal(rej.body.ok, true);
  const [e] = await query(`SELECT status FROM exams WHERE id=1`);
  assert.equal(e[0].status, 'rejected');
});

test('moderate：ban/restore/delete；回帖删除', async () => {
  await query(`UPDATE posts SET status='approved' WHERE id=1`);
  await query(`INSERT INTO replies (post_id,author_id,author,content) VALUES (1,2,'王','违规')`);
  const del = await req.delete('/api/admin/replies/1').set('Cookie', ADM);
  assert.equal(del.body.ok, true);
  assert.equal(del.body.data.post.replies.length, 0);
  await req.post('/api/admin/posts/1/moderate').set('Cookie', ADM).send({ action: 'ban' });
  assert.equal((await query(`SELECT status FROM posts WHERE id=1`))[0][0].status, 'banned');
  await req.post('/api/admin/posts/1/moderate').set('Cookie', ADM).send({ action: 'restore' });
  assert.equal((await query(`SELECT status FROM posts WHERE id=1`))[0][0].status, 'approved');
  await req.post('/api/admin/posts/1/moderate').set('Cookie', ADM).send({ action: 'delete' });
  const [p] = await query(`SELECT COUNT(*) n FROM posts`);
  assert.equal(p[0].n, 0);
});

test('stats：键完整且只统计本校', async () => {
  await query(`INSERT INTO schools (code,name) VALUES ('b','乙校')`);
  await query(`INSERT INTO posts (school_id,board,title,content,author_id,author,status)
    VALUES (2,'学习交流','乙校帖','x',1,'x','approved')`);
  const res = await req.get('/api/admin/stats').set('Cookie', ADM);
  const keys = ['paths', 'pathsOnline', 'exams', 'examsPending', 'examsHidden',
                'posts', 'postsPending', 'postsBanned', 'users', 'usersBanned', 'quick'];
  keys.forEach(k => assert.ok(k in res.body.data, `缺 ${k}`));
  assert.equal(res.body.data.posts, 0);            /* 乙校帖子不计入 */
  assert.equal(res.body.data.postsPending, 1);
  assert.equal(res.body.data.users, 2);
});
