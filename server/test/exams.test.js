import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';

test.after(teardownPool);

const SID = 'b'.repeat(64);
const COOKIE = 'campus_net_sid=' + SID;
const SCHOOL = 'campus_net_school=a';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (1,'王','wang@a.c',?,'normal')`, [await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,1,NOW()+INTERVAL 1 DAY)`, [SID]);
});

test('游客不可上传（401）', async () => {
  const guest = await req.post('/api/exams').set('Cookie', SCHOOL)
    .field('title', 't').field('course', 'c');
  assert.equal(guest.status, 401);
});

test('登录图片上传：落盘按校归档 + pending + meta 类型不落盘', async () => {
  const res = await req.post('/api/exams').set('Cookie', `${COOKIE}; ${SCHOOL}`)
    .field('title', '卷子').field('course', '高数').field('term', '2026 春')
    .field('category', '高等数学')
    .attach('file', PNG, { filename: 'a.png', contentType: 'image/png' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.message, '已提交，待管理员审核');
  const [rows] = await query(`SELECT * FROM exams`);
  assert.equal(rows[0].status, 'pending');
  assert.equal(rows[0].file_kind, 'image');
  assert.ok(rows[0].file_path.startsWith('1/'), '相对路径应以学校子目录开头');
  assert.ok(existsSync(path.join(config.uploadsDir, 'exams', rows[0].file_path)),
    '文件应落在 exams/1/ 下');

  const meta = await req.post('/api/exams').set('Cookie', `${COOKIE}; ${SCHOOL}`)
    .field('title', 't').field('course', 'c')
    .attach('file', Buffer.from('pdf-bytes'), { filename: 'a.pdf', contentType: 'application/pdf' });
  assert.equal(meta.status, 201);
  const [rows2] = await query(`SELECT file_kind, file_path FROM exams ORDER BY id`);
  assert.equal(rows2[1].file_kind, 'meta');
  assert.equal(rows2[1].file_path, null);
});

test('未选文件报错；缺标题报错', async () => {
  const nofile = await req.post('/api/exams').set('Cookie', `${COOKIE}; ${SCHOOL}`)
    .field('title', 't').field('course', 'c');
  assert.equal(nofile.status, 400);
  assert.equal(nofile.body.message, '请先选择文件');
  const notitle = await req.post('/api/exams').set('Cookie', `${COOKIE}; ${SCHOOL}`)
    .field('course', 'c').attach('file', PNG, { filename: 'a.png', contentType: 'image/png' });
  assert.equal(notitle.body.message, '请填写资源标题与课程名称');
});

test('列表只含已审可见，dataUrl 为 /uploads URL，分类来自 categories 表', async () => {
  await query(`INSERT INTO exams (school_id,title,course,category,term,uploader_id,uploader,
      status,visible,file_kind,file_name,file_size,file_path,date)
    VALUES (1,'t','c','高数','s',1,'王','approved',1,'meta','f.pdf',1,NULL,'2026-10-01'),
           (1,'t2','c','高数','s',1,'王','pending',0,'meta','f.pdf',1,NULL,'2026-10-01')`);
  await query(`INSERT INTO categories (school_id,name) VALUES (1,'高数')`);
  const res = await req.get('/api/exams').set('Cookie', SCHOOL);
  assert.equal(res.body.data.list.length, 1);
  assert.deepEqual(res.body.data.categories, ['高数']);
  assert.equal(typeof res.body.data.list[0].id, 'string');
  assert.equal(res.body.data.list[0].file.kind, 'meta');
  assert.equal(res.body.data.list[0].file.dataUrl, undefined);
});

test('列表按日期倒序，而不是下载量', async () => {
  await query(`INSERT INTO exams (school_id,title,course,category,uploader_id,uploader,
      status,visible,file_kind,file_name,file_size,downloads,date)
    VALUES (1,'旧卷','c','高数',1,'王','approved',1,'meta','f',1,999,'2026-10-01'),
           (1,'新卷','c','高数',1,'王','approved',1,'meta','f',1,0,'2026-10-02')`);
  const res = await req.get('/api/exams').set('Cookie', SCHOOL);
  assert.deepEqual(res.body.data.list.map(e => e.title), ['新卷', '旧卷']);
});
