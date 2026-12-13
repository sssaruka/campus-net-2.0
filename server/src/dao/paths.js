import { query } from '../db.js';

export async function listOnline(schoolId, { keyword = '', category = '' } = {}) {
  const kw = keyword.trim().toLowerCase();
  const [rows] = await query(
    `SELECT * FROM paths WHERE school_id=? AND status='online'
       AND (?='' OR category=?) AND (?='' OR LOWER(CONCAT(name,' ',route)) LIKE ?)
     ORDER BY updated DESC, id DESC`, [schoolId, category, category, kw, `%${kw}%`]);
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

export async function insert(schoolId, d) {
  const [r] = await query(
    `INSERT INTO paths (school_id,name,route,url,category,views,status,updated)
     VALUES (?,?,?,?,?,0,?,CURRENT_DATE)`,
    [schoolId, d.name, d.route, d.url || '', d.category || '未分类',
     d.status === 'offline' ? 'offline' : 'online']);
  return r.insertId;
}

export async function update(schoolId, id, d) {
  await query(
    `UPDATE paths SET name=?, route=?, url=?, category=?, status=?, updated=CURRENT_DATE
     WHERE school_id=? AND id=?`,
    [d.name, d.route, d.url || '', d.category || '未分类',
     d.status === 'offline' ? 'offline' : 'online', schoolId, id]);
}

export const remove = (schoolId, id) =>
  query(`DELETE FROM paths WHERE school_id=? AND id=?`, [schoolId, id]);
