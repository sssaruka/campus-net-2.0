import { query } from '../db.js';

export const BOARDS = ['二手交易', '失物招领', '学习交流'];

export async function listApproved(schoolId, { keyword = '', board = '' } = {}) {
  const kw = keyword.trim().toLowerCase();
  const [rows] = await query(
    `SELECT p.* FROM posts p WHERE p.school_id=? AND p.status='approved'
       AND (?='' OR p.board=?) AND (?='' OR LOWER(CONCAT(p.title,' ',p.content,' ',p.author)) LIKE ?)
     ORDER BY p.created_at DESC, p.id DESC`, [schoolId, board, board, kw, `%${kw}%`]);
  return attachReplies(rows);
}

export async function attachReplies(rows) {
  if (!rows.length) return rows.map(p => ({ ...p, replies: [] }));
  const ids = rows.map(r => r.id);
  const [replies] = await query(
    `SELECT * FROM replies WHERE post_id IN (?) ORDER BY created_at, id`, [ids]);
  return rows.map(p => ({ ...p, replies: replies.filter(r => r.post_id === p.id) }));
}

/* 后台内容快照：全量帖子（含各状态）+ 回帖聚合 */
export async function listAllWithReplies(schoolId) {
  const [rows] = await query(
    `SELECT p.* FROM posts p WHERE p.school_id=? ORDER BY p.created_at DESC, p.id DESC`,
    [schoolId]);
  return attachReplies(rows);
}

export async function findById(schoolId, id) {
  const [rows] = await query(
    `SELECT * FROM posts WHERE school_id=? AND id=?`, [schoolId, id]);
  return rows[0] || null;
}

export async function repliesOf(postId) {
  const [rows] = await query(
    `SELECT * FROM replies WHERE post_id=? ORDER BY created_at, id`, [postId]);
  return rows;
}

export async function insertPost(p) {
  const [r] = await query(
    `INSERT INTO posts (school_id,board,title,content,meta,author_id,author,status)
     VALUES (?,?,?,?,?,?,?,'pending')`,
    [p.school_id, p.board, p.title, p.content, p.meta || '', p.author_id, p.author]);
  return r.insertId;
}

export async function insertReply(postId, u, content) {
  const [r] = await query(
    `INSERT INTO replies (post_id,author_id,author,content) VALUES (?,?,?,?)`,
    [postId, u.id, u.nickname, content]);
  return r.insertId;
}

export async function findPostOwned(schoolId, id) {
  const [rows] = await query(
    `SELECT * FROM posts WHERE school_id=? AND id=?`, [schoolId, id]);
  return rows[0] || null;
}

export async function findReplyOwned(schoolId, replyId) {
  const [rows] = await query(
    `SELECT r.* FROM replies r JOIN posts p ON p.id=r.post_id
     WHERE p.school_id=? AND r.id=?`, [schoolId, replyId]);
  return rows[0] || null;
}

export const updateStatus = (id, status) =>
  query(`UPDATE posts SET status=? WHERE id=?`, [status, id]);

export const deletePost = async id => query(`DELETE FROM posts WHERE id=?`, [id]);

export const deleteReply = async id => query(`DELETE FROM replies WHERE id=?`, [id]);

export async function listMine(schoolId, authorId) {
  if (!schoolId) return [];
  const [rows] = await query(
    `SELECT * FROM posts WHERE school_id=? AND author_id=?
     ORDER BY created_at DESC, id DESC`, [schoolId, authorId]);
  return rows;
}
