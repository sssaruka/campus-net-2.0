import test from 'node:test';
import assert from 'node:assert/strict';
import { req } from './helpers.js';

test('GET /api/health 返回 ok', async () => {
  const res = await req.get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
});
