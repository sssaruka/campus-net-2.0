import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import { authLimiter } from '../src/routes/auth.js';
import { encryptSecret, decryptSecret, generateTotpSecret } from '../src/totp.js';

test.after(teardownPool);

async function seedUser(email, role, status, totp = false) {
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status,totp_secret)
    VALUES (1,?,?,?,'${role}','${status}',?)`,
    [email.split('@')[0], email, await bcrypt.hash('pass1234', 4),
     totp ? encryptSecret(generateTotpSecret()) : null]);
  if (totp) {
    const [u] = await query(`SELECT totp_secret FROM users WHERE email=?`, [email]);
    return decryptForTest(u[0].totp_secret);
  }
  return null;
}
const decryptForTest = decryptSecret;

test.beforeEach(async () => {
  authLimiter.reset();                     /* 限流器是内存态，测试间必须清零 */
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('univ','示范大学')`);
  await seedUser('stu@campus.edu', 'student', 'normal');
  await seedUser('pen@campus.edu', 'student', 'pending');
  await seedUser('ban@campus.edu', 'student', 'banned');
  global.__admSecret = await seedUser('adm@campus.edu', 'admin', 'normal', true);
});

test('学生登录直接建会话', async () => {
  const res = await req.post('/api/auth/login')
    .send({ email: 'stu@campus.edu', password: 'pass1234' });
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.nickname != null, true);
  assert.equal(res.body.data.mfaRequired, undefined);
  assert.match(res.headers['set-cookie'][0], /campus_net_sid=/);
});

test('管理员登录返回 mfaRequired 且不建会话', async () => {
  const res = await req.post('/api/auth/login')
    .send({ email: 'adm@campus.edu', password: 'pass1234' });
  assert.equal(res.body.data.mfaRequired, true);
  assert.equal(typeof res.body.data.ticket, 'string');
  assert.equal(res.headers['set-cookie'], undefined);
});

test('pending/封禁/密码错/未注册 分别被拦截', async () => {
  const p = await req.post('/api/auth/login').send({ email: 'pen@campus.edu', password: 'pass1234' });
  assert.equal(p.status, 403);
  assert.equal(p.body.message, '账号审核中，请等待管理员通过');
  const b = await req.post('/api/auth/login').send({ email: 'ban@campus.edu', password: 'pass1234' });
  assert.equal(b.body.message, '账号已被封禁，无法登录');
  const w = await req.post('/api/auth/login').send({ email: 'stu@campus.edu', password: 'wrong111' });
  assert.equal(w.status, 401);
  assert.equal(w.body.message, '邮箱或密码不正确');
  const n = await req.post('/api/auth/login').send({ email: 'ghost@campus.edu', password: 'x' });
  assert.equal(n.body.message, '邮箱或密码不正确');
});

test('学校停用后登录被拒', async () => {
  await query(`UPDATE schools SET status='disabled'`);
  const res = await req.post('/api/auth/login')
    .send({ email: 'stu@campus.edu', password: 'pass1234' });
  assert.equal(res.body.message, '学校服务已停用');
});

test('MFA：正确码登录成功；错码 401；ticket 复用失效；同码重放被拒', async () => {
  const l1 = await req.post('/api/auth/login')
    .send({ email: 'adm@campus.edu', password: 'pass1234' });
  const { ticket } = l1.body.data;
  const bad = await req.post('/api/auth/login/mfa').send({ ticket, code: '000000' });
  assert.equal(bad.status, 401);
  const code = authenticator.generate(global.__admSecret);
  const good = await req.post('/api/auth/login/mfa').send({ ticket, code });
  assert.equal(good.body.ok, true);
  assert.equal(good.body.data.role, 'admin');
  assert.match(good.headers['set-cookie'][0], /campus_net_sid=/);
  const again = await req.post('/api/auth/login/mfa')
    .send({ ticket, code: authenticator.generate(global.__admSecret) });
  assert.equal(again.status, 401);              /* ticket 已消费 */
});

test('logout 清除会话', async () => {
  const login = await req.post('/api/auth/login')
    .send({ email: 'stu@campus.edu', password: 'pass1234' });
  const sid = login.headers['set-cookie'][0].split(';')[0];
  const out = await req.post('/api/auth/logout').set('Cookie', sid);
  assert.equal(out.body.ok, true);
  assert.match(out.headers['set-cookie'][0], /Max-Age=0/);
  const me = await req.get('/api/auth/me').set('Cookie', sid);
  assert.equal(me.body.data, null);
});

test('登录接口限流：超 10 次/分钟返回 429', async () => {
  let last = null;
  for (let i = 0; i < 12; i++) {
    last = await req.post('/api/auth/login').send({ email: 'x@x.x', password: 'x' });
  }
  assert.equal(last.status, 429);
});

test('me 读取不占用登录限流：连续 12 次不 429', async () => {
  authLimiter.reset();
  const results = [];
  for (let i = 0; i < 12; i++) results.push(await req.get('/api/auth/me'));
  assert.ok(results.every(r => r.status !== 429),
    results.map(r => r.status).join(','));
  assert.equal(results[0].body.data, null);
});

test('登录 POST 仍受 10 次/分钟限流', async () => {
  authLimiter.reset();
  for (let i = 0; i < 10; i++)
    await req.post('/api/auth/login').send({ email: 'nobody@x.c', password: 'bad' });
  const blocked = await req.post('/api/auth/login')
    .send({ email: 'nobody@x.c', password: 'bad' });
  assert.equal(blocked.status, 429);
});
