import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';

test.after(teardownPool);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name,email_domain) VALUES
    ('univ','示范大学','campus.edu'), ('demo','演示学院','demo.edu'),
    ('off','停用学校',NULL)`);
  await query(`UPDATE schools SET status='disabled' WHERE code='off'`);
});

test('学校列表只含启用的', async () => {
  const res = await req.get('/api/schools');
  assert.equal(res.body.ok, true);
  assert.deepEqual(res.body.data.map(s => s.code), ['univ', 'demo']);
});

test('选校：有效 code 设 Cookie；无效/停用 code 报错', async () => {
  const ok = await req.post('/api/schools/select').send({ code: 'demo' });
  assert.equal(ok.body.ok, true);
  assert.match(ok.headers['set-cookie'][0], /campus_net_school=demo/);
  const bad = await req.post('/api/schools/select').send({ code: 'nope' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.ok, false);
  const off = await req.post('/api/schools/select').send({ code: 'off' });
  assert.equal(off.status, 400);
});
