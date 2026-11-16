import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';

test.after(teardownPool);

const SUPER = 'campus_net_sid=' + 'd4'.repeat(32);
const ADM = 'campus_net_sid=' + 'e5'.repeat(32);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (NULL,'超管','super@p.c',?,'super','normal'), (1,'甲管','adm@a.c',?,'admin','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at) VALUES
    (?,1,NOW()+INTERVAL 1 DAY), (?,2,NOW()+INTERVAL 1 DAY)`,
    ['d4'.repeat(32), 'e5'.repeat(32)]);
});

test('任命校管返回一次性 TOTP 绑定码，且能完成两段式登录', async () => {
  const res = await req.post('/api/admin/schools/1/admins').set('Cookie', SUPER)
    .send({ email: 'newadm@a.c', nickname: '新管', password: 'pass1234' });
  assert.equal(res.status, 201);
  const { totpSecret, otpauthUrl } = res.body.data;
  assert.match(otpauthUrl, /^otpauth:\/\/totp\//);
  assert.equal(res.body.data.user.nickname, '新管');

  const l1 = await req.post('/api/auth/login')
    .send({ email: 'newadm@a.c', password: 'pass1234' });
  assert.equal(l1.body.data.mfaRequired, true);
  const l2 = await req.post('/api/auth/login/mfa')
    .send({ ticket: l1.body.data.ticket, code: authenticator.generate(totpSecret) });
  assert.equal(l2.body.ok, true);
  assert.equal(l2.body.data.role, 'admin');
});

test('校管访问超管接口 403；超管建校；停用学校即踢线', async () => {
  assert.equal((await req.post('/api/admin/schools').set('Cookie', ADM)
    .send({ code: 'x', name: 'x' })).status, 403);
  const create = await req.post('/api/admin/schools').set('Cookie', SUPER)
    .send({ code: 'b', name: '乙校', email_domain: 'b.edu' });
  assert.equal(create.status, 201);
  const [s] = await query(`SELECT name FROM schools WHERE code='b'`);
  assert.equal(s[0].name, '乙校');

  await req.put('/api/admin/schools/1/status').set('Cookie', SUPER)
    .send({ status: 'disabled' });
  const me = await req.get('/api/auth/me').set('Cookie', ADM);
  assert.equal(me.body.data, null);
  await req.put('/api/admin/schools/1/status').set('Cookie', SUPER)
    .send({ status: 'enabled' });
});

test('重置校管 TOTP：返回新码且旧码失效（在线会话被踢）', async () => {
  const appoint = await req.post('/api/admin/schools/1/admins').set('Cookie', SUPER)
    .send({ email: 'n2@a.c', nickname: 'n2', password: 'pass1234' });
  const oldSecret = appoint.body.data.totpSecret;
  const reset = await req.post('/api/admin/users/3/reset-totp').set('Cookie', SUPER);
  assert.equal(reset.body.ok, true);
  assert.notEqual(reset.body.data.totpSecret, oldSecret);
  const l1 = await req.post('/api/auth/login')
    .send({ email: 'n2@a.c', password: 'pass1234' });
  const oldCode = authenticator.generate(oldSecret);
  const l2 = await req.post('/api/auth/login/mfa')
    .send({ ticket: l1.body.data.ticket, code: oldCode });
  assert.equal(l2.body.ok, false);            /* 旧密钥失效 */
});

test('storage 返回 {used,total,percent}（本校目录统计）', async () => {
  const res = await req.get('/api/admin/storage').set('Cookie', ADM);
  assert.equal(res.body.ok, true);
  assert.equal(typeof res.body.data.used, 'number');
  assert.equal(res.body.data.total, 2147483648);
  assert.equal(typeof res.body.data.percent, 'number');
});
