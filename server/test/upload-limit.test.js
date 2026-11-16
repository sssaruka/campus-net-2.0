import test from 'node:test';
import assert from 'node:assert/strict';
import { req, resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';

test.after(teardownPool);

const SID = '9a'.repeat(32);

test.beforeEach(async () => {
  await resetDb();
  await query(`INSERT INTO schools (code,name) VALUES ('a','甲校')`);
  await query(`INSERT INTO users (school_id,nickname,email,password_hash,status)
    VALUES (1,'王','w@a.c',?,'normal')`, [await bcrypt.hash('x', 4)]);
  await query(`INSERT INTO sessions (sid,user_id,expires_at)
    VALUES (?,1,NOW()+INTERVAL 1 DAY)`, [SID]);
});

test('超 1MB 图片 → 400 友好文案（而非 500）', async () => {
  const big = Buffer.alloc(1024 * 1024 + 100);    /* 1MB + 100B */
  const res = await req.post('/api/exams')
    .set('Cookie', `campus_net_sid=${SID}; campus_net_school=a`)
    .field('title', 't').field('course', 'c')
    .attach('file', big, { filename: 'big.png', contentType: 'image/png' });
  assert.equal(res.status, 400);
  assert.equal(res.body.message, '图片过大，请压缩到 1MB 以内后重试');
  const [rows] = await query(`SELECT COUNT(*) n FROM exams`);
  assert.equal(rows[0].n, 0);                      /* 不入库 */
});
