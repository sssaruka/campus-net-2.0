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
