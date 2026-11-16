import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const ADM = 'campus_net_sid=' + 'b2'.repeat(32);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,role,status)
    VALUES (1,'甲管','adm@a.c',?,'admin','normal'), (1,'王','w@a.c',?,'student','normal')`,
    [await bcrypt.hash('x', 4), await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,1,NOW()+INTERVAL 1 DAY)`, ['b2'.repeat(32)]);
});

test('封禁即时踢线：旧会话立即失效', async () => {
  const stuSid = 'c3'.repeat(32);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,2,NOW()+INTERVAL 1 DAY)`, [stuSid]);
  const res = await req.put('/api/admin/users/2/status').set('Cookie', ADM)
    .send({ status: '封禁' });
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.status, '封禁');
  const me = await req.get('/api/auth/me').set('Cookie', 'campus_net_sid=' + stuSid);
  assert.equal(me.body.data, null);
});

test('禁言/恢复正常流转；不能改自己', async () => {
  await req.put('/api/admin/users/2/status').set('Cookie', ADM).send({ status: '禁言' });
  assert.equal((await query(`SELECT status FROM users WHERE id=2`))[0][0].status, 'muted');
  await req.put('/api/admin/users/2/status').set('Cookie', ADM).send({ status: '正常' });
  assert.equal((await query(`SELECT status FROM users WHERE id=2`))[0][0].status, 'normal');
  const self = await req.put('/api/admin/users/1/status').set('Cookie', ADM)
    .send({ status: '封禁' });
  assert.equal(self.status, 403);
  const bad = await req.put('/api/admin/users/2/status').set('Cookie', ADM)
    .send({ status: '任意' });
  assert.equal(bad.status, 400);
});

test('审批：pending 名单 → 通过可登录 → 驳回删除可重注', async () => {
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (1,'新','new@a.c',?,'pending')`, [await bcrypt.hash('x', 4)]);
  const list = await req.get('/api/admin/users?status=待审核').set('Cookie', ADM);
  assert.equal(list.body.ok, true);
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.data[0].nickname, '新');

  const login1 = await req.post('/api/auth/login').send({ email: 'new@a.c', password: 'x' });
  assert.equal(login1.body.message, '账号审核中，请等待管理员通过');

  await req.post('/api/admin/users/3/approve').set('Cookie', ADM);
  const login2 = await req.post('/api/auth/login').send({ email: 'new@a.c', password: 'x' });
  assert.equal(login2.body.ok, true);

  await query(`UPDATE users SET status='pending' WHERE id=3`);
  await req.delete('/api/admin/users/3').set('Cookie', ADM);
  const [after] = await query(`SELECT COUNT(*) n FROM users WHERE id=3`);
  assert.equal(after[0].n, 0);
  const reReg = await req.post('/api/auth/register').send(
    { schoolCode: 'a', nickname: '又新', email: 'new@a.c', password: 'abcd1234' });
  assert.equal(reReg.body.ok, true);
});

test('非 pending 用户不可直接删除', async () => {
  const res = await req.delete('/api/admin/users/2').set('Cookie', ADM);
  assert.equal(res.status, 403);
});
