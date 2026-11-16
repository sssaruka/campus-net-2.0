import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('univ','示范大学')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'郑同学','admin@campus.edu',?,'admin','normal')`,
    [await bcrypt.hash('admin12345', 4)]);
});

async function loginCookie(email) {
  const [rows] = await query(`SELECT id FROM users WHERE email=?`, [email]);
  const sid = 'a'.repeat(64);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?, ?, NOW() + INTERVAL 7 DAY)`, [sid, rows[0].id]);
  return `campus_net_sid=${sid}`;
}

test('me：无 Cookie → null；有会话 → 用户（中文状态 + 学校）', async () => {
  assert.equal((await req.get('/api/auth/me')).body.data, null);
  const res = await req.get('/api/auth/me').set('Cookie', await loginCookie('admin@campus.edu'));
  assert.equal(res.body.data.nickname, '郑同学');
  assert.equal(res.body.data.status, '正常');
  assert.equal(res.body.data.school.code, 'univ');
});

test('me：封禁用户会话即时失效', async () => {
  const cookie = await loginCookie('admin@campus.edu');
  await query(`UPDATE users SET status='banned' WHERE email='admin@campus.edu'`);
  const res = await req.get('/api/auth/me').set('Cookie', cookie);
  assert.equal(res.body.data, null);
});

test('me：过期会话视为未登录', async () => {
  const cookie = await loginCookie('admin@campus.edu');
  await query(`UPDATE sessions SET expires_at = NOW() - INTERVAL 1 DAY`);
  const res = await req.get('/api/auth/me').set('Cookie', cookie);
  assert.equal(res.body.data, null);
});
