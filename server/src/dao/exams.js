import { query } from '../db.js';

export async function listApproved(schoolId, { keyword = '', category = '' } = {}) {
  const kw = keyword.trim().toLowerCase();
  const [rows] = await query(
    `SELECT * FROM exams WHERE school_id=? AND status='approved' AND visible=1
       AND (?='' OR category=?) AND (?='' OR LOWER(CONCAT(title,' ',course,' ',category,' ',term)) LIKE ?)
     ORDER BY date DESC, id DESC`, [schoolId, category, category, kw, `%${kw}%`]);
  return rows;
}

export async function insertExam(e) {
  const [r] = await query(
    `INSERT INTO exams (school_id,title,course,category,term,uploader_id,uploader,
       status,visible,file_kind,file_name,file_size,file_path,date)
     VALUES (?,?,?,?,?,?,?,'pending',0,?,?,?,?,CURRENT_DATE)`,
    [e.school_id, e.title, e.course, e.category, e.term, e.uploader_id, e.uploader,
     e.kind, e.name, e.size, e.storedPath]);
  return r.insertId;
}

export async function findApprovedVisible(schoolId, id) {
  const [rows] = await query(
    `SELECT * FROM exams WHERE school_id=? AND id=? AND status='approved' AND visible=1`,
    [schoolId, id]);
  return rows[0] || null;
}

export async function findExamOwned(schoolId, id) {
  const [rows] = await query(
    `SELECT * FROM exams WHERE school_id=? AND id=?`, [schoolId, id]);
  return rows[0] || null;
}

export const bumpDownloads = async id =>
  query(`UPDATE exams SET downloads=downloads+1 WHERE id=?`, [id]);

export const updateStatus = (id, status, visible) =>
  query(`UPDATE exams SET status=?, visible=? WHERE id=?`, [status, visible, id]);

export async function listAll(schoolId) {
  const [rows] = await query(
    `SELECT * FROM exams WHERE school_id=? ORDER BY date DESC, id DESC`, [schoolId]);
  return rows;
}

export const updateMeta = (id, title, course, term, category) =>
  query(`UPDATE exams SET title=?, course=?, term=?, category=? WHERE id=?`,
    [title, course, term, category, id]);

export async function listMine(schoolId, uploaderId) {
  if (!schoolId) return [];
  const [rows] = await query(
    `SELECT * FROM exams WHERE school_id=? AND uploader_id=?
     ORDER BY date DESC, id DESC`, [schoolId, uploaderId]);
  return rows;
}
