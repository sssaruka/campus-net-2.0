import { query } from '../db.js';

export async function listEnabled() {
  const [rows] = await query(
    `SELECT code, name FROM schools WHERE status='enabled' ORDER BY id`);
  return rows;
}

export async function findByCode(code) {
  const [rows] = await query(
    `SELECT id, code, name, email_domain, status FROM schools WHERE code=?`, [code]);
  return rows[0] || null;
}

/* 默认学校：无选校 Cookie 的游客回落到首个启用学校（开屏即有内容） */
export async function firstEnabled() {
  const [rows] = await query(
    `SELECT id, code, name FROM schools WHERE status='enabled' ORDER BY id LIMIT 1`);
  return rows[0] || null;
}
