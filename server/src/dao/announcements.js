import { query } from '../db.js';

export const listAnnouncements = async sid =>
  (await query(`SELECT content FROM announcements WHERE school_id=? ORDER BY order_num, id`,
    [sid]))[0];

export const listAll = async sid =>
  (await query(`SELECT * FROM announcements WHERE school_id=? ORDER BY order_num, id`,
    [sid]))[0];

export async function replace(schoolId, contents) {
  await query(`DELETE FROM announcements WHERE school_id=?`, [schoolId]);
  for (let i = 0; i < contents.length; i++)
    await query(`INSERT INTO announcements (school_id, content, order_num) VALUES (?,?,?)`,
      [schoolId, String(contents[i]).slice(0, 200), i + 1]);
}
