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

export async function findByIdForSchool(schoolId, id) {
  const [rows] = await query(
    `SELECT * FROM users WHERE school_id=? AND id=?`, [schoolId, id]);
  return rows[0] || null;
}

export const setStatus = (id, dbStatus) =>
  query(`UPDATE users SET status=? WHERE id=?`, [dbStatus, id]);

export const deleteById = async id => query(`DELETE FROM users WHERE id=?`, [id]);

/* 后台用户列表：uploads/posts 计数与 join 日期由 SQL 派生 */
export async function listSchoolUsers(schoolId, dbStatus = null) {
  const [rows] = await query(
    `SELECT u.*,
       (SELECT COUNT(*) FROM exams e WHERE e.uploader_id=u.id AND e.status='approved') AS uploads,
       (SELECT COUNT(*) FROM posts p WHERE p.author_id=u.id) AS posts,
       DATE_FORMAT(u.created_at, '%Y-%m-%d') AS join_date
     FROM users u WHERE u.school_id=? AND (? IS NULL OR u.status=?)
     ORDER BY u.id`, [schoolId, dbStatus, dbStatus]);
  return rows.map(userRow);
}

export function userRow(u) {
  return { id: String(u.id), name: u.name || u.nickname, nickname: u.nickname,
    email: u.email, sid: u.sid || '', college: u.college || '',
    degree: u.degree || '', year: u.year || '', role: u.role,
    status: STATUS_CN[u.status], uploads: u.uploads || 0, posts: u.posts || 0,
    join: u.join_date || (u.created_at || '').slice(0, 10) };
}

/* 校管改用户：白名单字段；password 明文入参在此哈希 */
export async function adminUpdate(id, d) {
  const fields = [], vals = [];
  if (d.nickname != null) { fields.push('nickname=?'); vals.push(d.nickname); }
  if (d.name != null) { fields.push('name=?'); vals.push(d.name); }
  if (d.email != null) { fields.push('email=?'); vals.push(String(d.email).toLowerCase()); }
  if (d.sid != null) { fields.push('sid=?'); vals.push(d.sid); }
  if (d.college != null) { fields.push('college=?'); vals.push(d.college); }
  if (d.degree != null) { fields.push('degree=?'); vals.push(d.degree); }
  if (d.year != null) { fields.push('year=?'); vals.push(d.year); }
  if (!fields.length) return;
  vals.push(id);
  await query(`UPDATE users SET ${fields.join(', ')} WHERE id=?`, vals);
}

/* 个人中心：可编辑字段与只读上下文的合并视图 */
export function profileUser(u) {
  return { id: u.id, nickname: u.nickname, email: u.email, name: u.name || '',
    sid: u.sid || '', college: u.college || '', degree: u.degree || '',
    year: u.year || '', role: u.role,
    status: STATUS_CN[u.status_db] || STATUS_CN[u.status],
    school: u.school_code ? { code: u.school_code, name: u.school_name } : null };
}

/* 自改资料：只允许 nickname/name/sid/college/degree/year */
export async function updateProfile(id, d) {
  const fields = [], vals = [];
  for (const k of ['nickname', 'name', 'sid', 'college', 'degree', 'year']) {
    if (d[k] !== undefined) { fields.push(`${k}=?`); vals.push(d[k]); }
  }
  if (!fields.length) return;
  vals.push(id);
  await query(`UPDATE users SET ${fields.join(', ')} WHERE id=?`, vals);
}
