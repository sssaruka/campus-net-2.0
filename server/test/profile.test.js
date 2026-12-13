import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { authLimiter } from '../src/routes/auth.js';

test.after(teardownPool);

const SID = 'p'.repeat(64);
const LOGIN = 'campus_net_sid=' + SID;

test.beforeEach(async () => {
  authLimiter.reset();
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users
    (school_id,nickname,email,password_hash,name,sid,college,degree,year,status)
    VALUES (1,'小王','w@a.c',?,'王五','2024001','计算机学院','本科','2024','normal')`,
    [await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,1,NOW() + INTERVAL 1 DAY)`, [SID]);
});

test('profile 需要登录', async () => {
  assert.equal((await req.get('/api/auth/profile')).status, 401);
});

test('profile 返回资料与学校', async () => {
  const res = await req.get('/api/auth/profile').set('Cookie', LOGIN);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.name, '王五');
  assert.equal(res.body.data.sid, '2024001');
  assert.equal(res.body.data.school.name, '甲校');
  assert.equal(res.body.data.email, 'w@a.c');
});

test('profile 可更新白名单字段，邮箱/学校不可改', async () => {
  const res = await req.put('/api/auth/profile').set('Cookie', LOGIN)
    .send({ nickname: '新昵称', name: '王六', sid: '2024002', college: '软件学院',
      degree: '硕士', year: '2023', email: 'hack@x.c', school_id: 999 });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.nickname, '新昵称');
  const [u] = await query(
    `SELECT nickname,name,sid,college,degree,year,email,school_id FROM users WHERE id=1`);
  assert.equal(u[0].name, '王六');
  assert.equal(u[0].email, 'w@a.c');
  assert.equal(u[0].school_id, 1);
});

test('profile 校验昵称、年份和空更新', async () => {
  const bad = await req.put('/api/auth/profile').set('Cookie', LOGIN).send({ nickname: 'x' });
  assert.equal(bad.status, 400);
  const badYear = await req.put('/api/auth/profile').set('Cookie', LOGIN).send({ year: '24' });
  assert.equal(badYear.status, 400);
  const empty = await req.put('/api/auth/profile').set('Cookie', LOGIN).send({});
  assert.equal(empty.status, 400);
});
