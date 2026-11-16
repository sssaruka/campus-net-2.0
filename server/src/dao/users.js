import { query } from '../db.js';

/* DB 英文枚举 ↔ API 中文状态（前端零改动的关键映射） */
const STATUS_CN = { pending: '待审核', normal: '正常', muted: '禁言', banned: '封禁' };

export function pubUser(u) {
  return { id: u.id, nickname: u.nickname, email: u.email, role: u.role,
    status: STATUS_CN[u.status_db],
    school: u.school_code ? { code: u.school_code, name: u.school_name } : null };
}

/* 查用户并带上学校上下文；status_db 保留英文枚举给闸门用 */
export async function findUserWithContext(id) {
  const [rows] = await query(
    `SELECT u.*, s.code AS school_code, s.name AS school_name, s.status AS school_status
     FROM users u LEFT JOIN schools s ON s.id = u.school_id WHERE u.id = ?`, [id]);
  const u = rows[0];
  if (!u) return null;
  u.status_db = u.status;
  return u;
}
