import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDb, teardownPool } from './helpers.js';
import { query } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { seedAll, reseedSchoolContent } from '../scripts/seed-lib.js';

test.after(teardownPool);

const deps = {
  hash: p => bcrypt.hash(p, 4),
  newTotp: () => ({ secret: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', cipher: 'x:y:z' })
};

test('seedAll 后两校数据与账号齐全', async () => {
  await resetDb();
  const printed = await seedAll(deps);
  const [schools] = await query(`SELECT code FROM schools ORDER BY id`);
  assert.deepEqual(schools.map(s => s.code), ['sysu', 'scut']);
  const [adm] = await query(
    `SELECT role,status,totp_secret FROM users WHERE email='admin@campus.edu'`);
  assert.equal(adm[0].role, 'admin');
  assert.equal(adm[0].status, 'normal');
  assert.notEqual(adm[0].totp_secret, null);
  const [superU] = await query(
    `SELECT role,school_id FROM users WHERE email='super@platform.edu.cn'`);
  assert.equal(superU[0].role, 'super');
  assert.equal(superU[0].school_id, null);
  const [posts] = await query(
    `SELECT COUNT(*) n FROM posts WHERE school_id=(SELECT id FROM schools WHERE code='sysu')`);
  assert.ok(posts[0].n > 0);
  const [replies] = await query(`SELECT COUNT(*) n FROM replies`);
  assert.ok(replies[0].n > 0);
  assert.ok(printed.admins.length >= 3);      /* 超管 + 两校管 */
});

test('reseedSchoolContent 重播内容且不删用户', async () => {
  await reseedSchoolContent(1);
  const [p] = await query(`SELECT COUNT(*) n FROM posts WHERE school_id=1`);
  assert.ok(p[0].n > 0);
  const [u] = await query(`SELECT COUNT(*) n FROM users WHERE school_id=1`);
  assert.ok(u[0].n >= 2);
});

test('演示账号密码可登录语义（哈希可校验）', async () => {
  await resetDb();
  await seedAll(deps);
  const [wang] = await query(`SELECT password_hash FROM users WHERE email='wang@demo.edu'`);
  assert.equal(await bcrypt.compare('12345678', wang[0].password_hash), true);
  const [zhao] = await query(`SELECT status FROM users WHERE email='zhao@demo.edu'`);
  assert.equal(zhao[0].status, 'muted');
  const [pending] = await query(`SELECT status FROM users WHERE email='pending@demo.edu'`);
  assert.equal(pending[0].status, 'pending');
});
