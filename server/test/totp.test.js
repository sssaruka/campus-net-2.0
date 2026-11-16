import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticator } from 'otplib';
import { generateTotpSecret, encryptSecret, decryptSecret,
         verifyTotp, encodeTotpMarker, isReplay,
         issueMfaTicket, consumeMfaTicket } from '../src/totp.js';

test('密钥加解密往返', () => {
  const s = generateTotpSecret();
  const cipher = encryptSecret(s);
  assert.notEqual(cipher, s);
  assert.equal(decryptSecret(cipher), s);
});

test('TOTP 正确码通过并返回当前窗；错码拒绝', () => {
  const s = generateTotpSecret();
  const r = verifyTotp(s, authenticator.generate(s));
  assert.equal(r.ok, true);
  assert.equal(typeof r.cur, 'number');
  assert.equal(verifyTotp(s, '000000').ok, false);
});

test('防重放：同码同窗判重放，异码不误伤', () => {
  const s = generateTotpSecret();
  const code = authenticator.generate(s);
  const { cur } = verifyTotp(s, code);
  const marker = encodeTotpMarker(cur, code);
  assert.equal(isReplay(marker, code, cur), true);          /* 原地重放 */
  assert.equal(isReplay(marker, '999999', cur), false);     /* 别的码不误伤 */
  assert.equal(isReplay(marker, code, cur + 5), false);     /* 隔了几个窗不算 */
});

test('ticket 一次性 + 过期失效', async () => {
  const t = issueMfaTicket(42);
  assert.equal(consumeMfaTicket(t), 42);
  assert.equal(consumeMfaTicket(t), null);
  const t2 = issueMfaTicket(1, 0);          /* 0ms 立即过期 */
  await new Promise(r => setTimeout(r, 5));
  assert.equal(consumeMfaTicket(t2), null);
});
