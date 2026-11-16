import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { authenticator } from 'otplib';
import { config } from './config.js';

authenticator.options = { window: 1 };

export const generateTotpSecret = () => authenticator.generateSecret(20);

export const otpauthUrl = (email, secret) =>
  authenticator.keyuri(email, 'campus-net-2.0', secret);

/* ---------- AES-256-GCM 加解密（存 iv:tag:cipher，均 base64） ---------- */
const b64 = buf => Buffer.from(buf).toString('base64');

export function encryptSecret(plain) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', Buffer.from(config.totpEncKey, 'hex'), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [b64(iv), b64(c.getAuthTag()), b64(enc)].join(':');
}

export function decryptSecret(stored) {
  const [iv, tag, enc] = stored.split(':').map(x => Buffer.from(x, 'base64'));
  const d = createDecipheriv('aes-256-gcm', Buffer.from(config.totpEncKey, 'hex'), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

/* otplib v12 的 verify 只返回布尔；时间步独立计算，防重放靠「码+窗」标记 */
const STEP_SEC = 30;

export function verifyTotp(secret, code) {
  const ok = authenticator.verify({ token: String(code), secret });
  const cur = Math.floor(Date.now() / 1000 / STEP_SEC);
  return { ok, cur };
}

/* 把「当前窗 + 6 位码」打包成一个 BIGINT 存 totp_last_step */
export function encodeTotpMarker(step, token) {
  return step * 1000000 + Number(token);
}

/* 重放判定：同一码在其有效跨度（±1 窗）内再次出现 */
export function isReplay(marker, token, cur) {
  if (marker == null || marker <= 0) return false;
  const step = Math.floor(marker / 1000000);
  const lastToken = String(marker % 1000000).padStart(6, '0');
  return lastToken === String(token) && Math.abs(cur - step) <= 1;
}

/* ---------- 两段式登录票据（内存 Map；pm2 单实例约束） ---------- */
const tickets = new Map();

export function issueMfaTicket(userId, ttlMs = 5 * 60 * 1000) {
  const t = randomBytes(24).toString('hex');
  tickets.set(t, { userId, expires: Date.now() + ttlMs });
  return t;
}

export function peekMfaTicket(t) {
  const item = tickets.get(t);
  if (!item || Date.now() > item.expires) return null;
  return item.userId;
}

/* 仅在验证成功后调用：一次性消费（错码不销毁，仍受登录限流保护） */
export function consumeMfaTicket(t) {
  const item = tickets.get(t);
  if (!item) return null;
  tickets.delete(t);
  return Date.now() <= item.expires ? item.userId : null;
}
