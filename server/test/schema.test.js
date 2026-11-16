import test from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../src/db.js';
import { resetDb, teardownPool } from './helpers.js';

test.after(teardownPool);

test.before(resetDb);

test('十张核心表存在', async () => {
  const [rows] = await query(
    `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()`);
  const names = rows.map(r => r.t);
  for (const t of ['schools', 'users', 'sessions', 'paths', 'exams', 'posts', 'replies',
                   'announcements', 'quick_links', 'categories'])
    assert.ok(names.includes(t), `缺表 ${t}`);
});

test('resetDb 可重复执行（幂等重建）', async () => {
  await resetDb();
  const [rows] = await query(
    `SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE()`);
  assert.equal(rows[0].n, 10);
});
