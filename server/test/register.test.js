import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';

test.after(teardownPool);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name,email_domain) VALUES
    ('univ','示范大学','campus.edu'), ('demo','演示学院',NULL)`);
});

test('注册成功：pending 入库、不建会话、返回待审文案', async () => {
  const res = await req.post('/api/auth/register').send({
    schoolCode: 'univ', nickname: '新同学', email: 'x@campus.edu',
    password: 'abcd1234', degree: '本科', year: '2026' });
  assert.equal(res.status, 201);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.message, '已提交，等待管理员审核');
  assert.equal(res.headers['set-cookie'], undefined);
  const [u] = await query(`SELECT role,status FROM users WHERE email='x@campus.edu'`);
  assert.equal(u[0].status, 'pending');
  assert.equal(u[0].role, 'student');
});

test('注册失败：邮箱占用 / 后缀不符 / 学校无效 / 信息不全', async () => {
  await req.post('/api/auth/register').send(
    { schoolCode: 'univ', nickname: '新同学', email: 'x@campus.edu', password: 'abcd1234' });
  const dup = await req.post('/api/auth/register').send(
    { schoolCode: 'univ', nickname: '新同学', email: 'x@campus.edu', password: 'abcd1234' });
  assert.equal(dup.status, 400);
  assert.equal(dup.body.message, '该邮箱已被注册');
  const suffix = await req.post('/api/auth/register').send(
    { schoolCode: 'univ', nickname: '新同学', email: 'x@demo.edu', password: 'abcd1234' });
  assert.equal(suffix.body.message, '邮箱后缀与所选学校不符');
  const noschool = await req.post('/api/auth/register').send(
    { schoolCode: 'zzz', nickname: '新同学', email: 'x@a.com', password: 'abcd1234' });
  assert.equal(noschool.status, 400);
  const partial = await req.post('/api/auth/register').send({ nickname: 'x' });
  assert.equal(partial.body.message, '注册信息不完整');
});

test('注册：未配置域名的学校不校验后缀', async () => {
  const res = await req.post('/api/auth/register').send(
    { schoolCode: 'demo', nickname: '新同学', email: 'any@anywhere.com', password: 'abcd1234' });
  assert.equal(res.body.ok, true);
});
