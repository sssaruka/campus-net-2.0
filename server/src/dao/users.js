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

export async function findByEmail(email) {
  const [rows] = await query(
    `SELECT u.*, s.code AS school_code, s.name AS school_name, s.status AS school_status
     FROM users u LEFT JOIN schools s ON s.id = u.school_id WHERE u.email = ?`,
    [String(email).toLowerCase()]);
  const u = rows[0];
  if (!u) return null;
  u.status_db = u.status;
  return u;
}

export async function emailExists(email) {
  const [rows] = await query(`SELECT id FROM users WHERE email=?`, [email]);
  return rows.length > 0;
}

export async function createUser(u) {
  const [r] = await query(
    `INSERT INTO users (school_id,nickname,email,password_hash,degree,year,role,status)
     VALUES (?,?,?,?,?,?,'student','pending')`,
    [u.school_id, u.nickname, u.email, u.password_hash, u.degree, u.year]);
  return r.insertId;
}

export const updateTotpStep = (id, marker) =>
  query(`UPDATE users SET totp_last_step=? WHERE id=?`, [marker, id]);

export const setTotpSecret = (id, cipher) =>
  query(`UPDATE users SET totp_secret=?, totp_last_step=NULL WHERE id=?`, [cipher, id]);

export const setRole = (id, role) =>
  query(`UPDATE users SET role=? WHERE id=?`, [role, id]);

/* 后台概览统计（键与旧假后端完全一致；全本校） */
export async function stats(sid) {
  const one = async (sql) => (await query(sql, [sid]))[0][0].n;
  return {
    paths: await one(`SELECT COUNT(*) n FROM paths WHERE school_id=?`),
    pathsOnline: await one(`SELECT COUNT(*) n FROM paths WHERE school_id=? AND status='online'`),
    exams: await one(`SELECT COUNT(*) n FROM exams WHERE school_id=? AND status='approved'`),
    examsPending: await one(`SELECT COUNT(*) n FROM exams WHERE school_id=? AND status='pending'`),
    examsHidden: await one(
      `SELECT COUNT(*) n FROM exams WHERE school_id=? AND status='approved' AND visible=0`),
    posts: await one(`SELECT COUNT(*) n FROM posts WHERE school_id=? AND status='approved'`),
    postsPending: await one(`SELECT COUNT(*) n FROM posts WHERE school_id=? AND status='pending'`),
    postsBanned: await one(`SELECT COUNT(*) n FROM posts WHERE school_id=? AND status='banned'`),
    users: await one(`SELECT COUNT(*) n FROM users WHERE school_id=?`),
    usersBanned: await one(
      `SELECT COUNT(*) n FROM users WHERE school_id=? AND status!='normal'`),
    quick: await one(`SELECT COUNT(*) n FROM quick_links WHERE school_id=? AND enabled=1`)
  };
}

export async function findById(id) {
  const [rows] = await query(`SELECT * FROM users WHERE id=?`, [id]);
  return rows[0] || null;
}
