import { query } from '../db.js';

export async function listOnline(schoolId, { keyword = '', category = '' } = {}) {
  const kw = keyword.trim().toLowerCase();
  const [rows] = await query(
    `SELECT * FROM paths WHERE school_id=? AND status='online'
       AND (?='' OR category=?) AND (?='' OR LOWER(CONCAT(name,' ',route)) LIKE ?)
     ORDER BY views DESC`, [schoolId, category, category, kw, `%${kw}%`]);
  return rows;
}

export async function categoriesOf(schoolId) {
  const [rows] = await query(
    `SELECT DISTINCT category FROM paths WHERE school_id=? AND status='online'`, [schoolId]);
  return rows.map(r => r.category);
}

export async function listAll(schoolId) {
  const [rows] = await query(
    `SELECT * FROM paths WHERE school_id=? ORDER BY id`, [schoolId]);
  return rows;
}
