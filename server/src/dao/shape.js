/* DB 行 ↔ 旧假后端 API 形状 的统一映射（前端零改动的关键） */

/* 'YYYY-MM-DD HH:MM:SS'（UTC，dateStrings）→ 毫秒时间戳 */
export const toMs = s => new Date(s.replace(' ', 'T') + 'Z').getTime();

export const pathRow = p => ({ id: String(p.id), name: p.name, route: p.route,
  url: p.url || '', category: p.category, views: p.views, status: p.status,
  updated: p.updated });

export const examRow = e => ({ id: String(e.id), title: e.title, course: e.course,
  category: e.category, term: e.term, uploaderId: String(e.uploader_id),
  uploader: e.uploader, downloads: e.downloads, likes: e.likes, status: e.status,
  visible: !!e.visible, date: e.date,
  file: { kind: e.file_kind, name: e.file_name, size: e.file_size,
          dataUrl: e.file_path ? '/uploads/exams/' + e.file_path : undefined } });

export const replyRow = r => ({ id: String(r.id), authorId: String(r.author_id),
  author: r.author, content: r.content, createdAt: toMs(r.created_at) });

export const postRow = (p, replies = []) => ({ id: String(p.id), board: p.board,
  title: p.title, content: p.content, meta: p.meta || '', authorId: String(p.author_id),
  author: p.author, status: p.status, createdAt: toMs(p.created_at),
  replies: replies.map(replyRow) });
