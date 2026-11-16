import { randomBytes } from 'node:crypto';
import { query } from '../db.js';

export async function createSession(userId, ttlDays) {
  const sid = randomBytes(32).toString('hex');
  await query(`INSERT INTO sessions (sid, user_id, expires_at)
    VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))`, [sid, userId, ttlDays]);
  return sid;
}

export async function findValidSession(sid) {
  const [rows] = await query(
    `SELECT * FROM sessions WHERE sid = ? AND expires_at > NOW()`, [sid]);
  return rows[0] || null;
}

export const removeSession = async sid =>
  query(`DELETE FROM sessions WHERE sid=?`, [sid]);

export const removeSessionsByUser = async uid =>
  query(`DELETE FROM sessions WHERE user_id=?`, [uid]);

export const purgeExpired = async () =>
  query(`DELETE FROM sessions WHERE expires_at < NOW()`);
