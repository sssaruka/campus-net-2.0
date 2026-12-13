import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const SID = 's'.repeat(64);
const LOGIN = 'campus_net_sid=' + SID;

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name,email_domain) VALUES
    ('univ','示范大学','campus.edu'), ('demo','演示学院','demo.edu'),
    ('off','停用学校',NULL)`);
  await query(`UPDATE schools SET status='disabled' WHERE code='off'`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (2,'演示生','d@demo.edu',?,'normal')`, [await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,1,NOW() + INTERVAL 1 DAY)`, [SID]);
});

test('学校列表只含启用的', async () => {
  const res = await req.get('/api/schools');
  assert.equal(res.body.ok, true);
  assert.deepEqual(res.body.data.map(s => s.code), ['univ', 'demo']);
});

test('选校接口固定：403 且不写 Cookie', async () => {
  const res = await req.post('/api/schools/select').send({ code: 'demo' });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'SCHOOL_FIXED');
  assert.equal(res.headers['set-cookie'], undefined);
});

test('current：游客返回默认首个启用学校', async () => {
  const res = await req.get('/api/schools/current');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, { code: 'univ', name: '示范大学' });
});

test('current：登录用户返回注册学校', async () => {
  const res = await req.get('/api/schools/current').set('Cookie', LOGIN);
  assert.deepEqual(res.body.data, { code: 'demo', name: '演示学院' });
});

test('游客带选校 Cookie 仍返回默认学校', async () => {
  const res = await req.get('/api/schools/current')
    .set('Cookie', 'campus_net_school=demo');
  assert.equal(res.body.data.code, 'univ');
});
