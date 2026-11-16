import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const SID = 'c'.repeat(64);
const LOGIN = 'campus_net_sid=' + SID;
const SCHOOL = 'campus_net_school=a';

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (1,'王','w@a.c',?,'normal')`, [await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES (?,1,NOW()+INTERVAL 1 DAY)`, [SID]);
  await query(`INSERT INTO posts (school_id,board,title,content,meta,author_id,author,status,created_at)
    VALUES (1,'学习交流','已审帖','正文','经验分享',1,'王','approved',NOW()),
           (1,'二手交易','待审帖','正文','',1,'王','pending',NOW()),
           (1,'二手交易','封禁帖','正文','',1,'王','banned',NOW())`);
});

test('列表只含已审 + boards 顺序 + 关键词过滤', async () => {
  const all = await req.get('/api/posts').set('Cookie', SCHOOL);
  assert.equal(all.body.data.list.length, 1);
  assert.equal(all.body.data.list[0].title, '已审帖');
  assert.deepEqual(all.body.data.boards, ['全部', '二手交易', '失物招领', '学习交流']);
  const kw = await req.get('/api/posts?keyword=不存在的内容').set('Cookie', SCHOOL);
  assert.equal(kw.body.data.list.length, 0);
});

test('详情带 replies 与 meta 字段', async () => {
  await query(`INSERT INTO replies (post_id,author_id,author,content)
    VALUES (1,1,'王','沙发')`);
  const detail = await req.get('/api/posts/1').set('Cookie', SCHOOL);
  assert.equal(detail.body.data.post.title, '已审帖');
  assert.equal(detail.body.data.post.meta, '经验分享');
  assert.equal(detail.body.data.post.replies.length, 1);
  assert.equal(typeof detail.body.data.post.replies[0].createdAt, 'number');
});

test('发帖进 pending；禁言被拒；回帖即时可见', async () => {
  const create = await req.post('/api/posts').set('Cookie', `${LOGIN}; ${SCHOOL}`)
    .send({ board: '学习交流', title: '新帖', content: '内', meta: '' });
  assert.equal(create.status, 201);
  assert.equal(create.body.data.message, '已提交，待管理员审核');
  const [p] = await query(`SELECT status FROM posts WHERE title='新帖'`);
  assert.equal(p[0].status, 'pending');

  await query(`UPDATE users SET status='muted' WHERE id=1`);
  const speak = await req.post('/api/posts/1/replies').set('Cookie', `${LOGIN}; ${SCHOOL}`)
    .send({ content: 'hi' });
  assert.equal(speak.status, 403);
  assert.equal(speak.body.message, '账号已被禁言');
  await query(`UPDATE users SET status='normal' WHERE id=1`);

  const reply = await req.post('/api/posts/1/replies').set('Cookie', `${LOGIN}; ${SCHOOL}`)
    .send({ content: 'hi' });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.data.post.replies.length, 1);
  const empty = await req.post('/api/posts/1/replies').set('Cookie', `${LOGIN}; ${SCHOOL}`)
    .send({ content: '   ' });
  assert.equal(empty.body.message, '回帖内容不能为空');
});

test('游客发帖 401；不存在/待审帖子 404', async () => {
  const g = await req.post('/api/posts').set('Cookie', SCHOOL)
    .send({ board: '学习交流', title: 't', content: 'c' });
  assert.equal(g.status, 401);
  const nf = await req.get('/api/posts/999').set('Cookie', SCHOOL);
  assert.equal(nf.status, 404);
  assert.equal(nf.body.message, '帖子不存在或已被删除');
  const pending = await req.get('/api/posts/2').set('Cookie', SCHOOL);
  assert.equal(pending.status, 404);
});

test('真题下载：登录计数+1 返回 URL；游客 401；未审 404', async () => {
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
      status,visible,file_kind,file_name,file_size,file_path,date)
    VALUES (1,'卷','课','cat',1,'王','approved',1,'image','a.png',10,'1/uuid.png','2026-10-01')`);
  const guest = await req.post('/api/exams/1/download').set('Cookie', SCHOOL);
  assert.equal(guest.status, 401);
  const okRes = await req.post('/api/exams/1/download').set('Cookie', `${LOGIN}; ${SCHOOL}`);
  assert.equal(okRes.body.ok, true);
  assert.equal(okRes.body.data.file.dataUrl, '/uploads/exams/1/uuid.png');
  assert.equal(okRes.body.data.file.name, 'a.png');
  const [e] = await query(`SELECT downloads FROM exams WHERE id=1`);
  assert.equal(e[0].downloads, 1);
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
      status,visible,file_kind,file_name,file_size,date)
    VALUES (1,'卷2','课','cat',1,'王','pending',0,'meta','b.pdf',1,'2026-10-01')`);
  const nf = await req.post('/api/exams/2/download').set('Cookie', `${LOGIN}; ${SCHOOL}`);
  assert.equal(nf.status, 404);
});
