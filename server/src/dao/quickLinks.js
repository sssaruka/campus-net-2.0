import { query } from '../db.js';

export const listQuick = async sid =>
  (await query(
    `SELECT * FROM quick_links WHERE school_id=? AND enabled=1 ORDER BY order_num, id`,
    [sid]))[0];

export const listAll = async sid =>
  (await query(`SELECT * FROM quick_links WHERE school_id=? ORDER BY order_num, id`,
    [sid]))[0];

export async function insert(schoolId, d) {
  const [r] = await query(
    `INSERT INTO quick_links (school_id,icon,name,route,order_num,enabled)
     VALUES (?,?,?,?,?,?)`,
    [schoolId, d.icon || '', d.name, d.route, d.order || 99, d.enabled === false ? 0 : 1]);
  return r.insertId;
}

export async function update(schoolId, id, d) {
  await query(
    `UPDATE quick_links SET icon=?, name=?, route=?, order_num=?, enabled=?
     WHERE school_id=? AND id=?`,
    [d.icon || '', d.name, d.route, d.order || 99, d.enabled === false ? 0 : 1, schoolId, id]);
}

export const remove = (schoolId, id) =>
  query(`DELETE FROM quick_links WHERE school_id=? AND id=?`, [schoolId, id]);
