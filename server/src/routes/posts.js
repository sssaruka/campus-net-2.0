import { Router } from 'express';
import { requireSchool, requireLogin, requireNotMuted } from '../middleware/auth.js';
import * as dao from '../dao/posts.js';
import { postRow } from '../dao/shape.js';

export const postsRouter = Router();

postsRouter.get('/', requireSchool, async (req, res, next) => {
  try {
    const rows = await dao.listApproved(req.school.id, {
      keyword: String(req.query.keyword || ''),
      board: String(req.query.board || '') });
    res.json({ ok: true, data: { list: rows.map(p => postRow(p, p.replies)),
      boards: ['全部'].concat(dao.BOARDS) } });
  } catch (e) { next(e); }
});

postsRouter.get('/mine', requireLogin, async (req, res, next) => {
  try {
    const rows = req.school ? await dao.listMine(req.school.id, req.user.id) : [];
    res.json({ ok: true, data: rows.map(p => postRow(p, [])) });
  } catch (e) { next(e); }
});

postsRouter.get('/:id', requireSchool, async (req, res, next) => {
  try {
    const p = await dao.findById(req.school.id, Number(req.params.id));
    if (!p || p.status !== 'approved')
      return res.status(404).json({ ok: false, message: '帖子不存在或已被删除' });
    res.json({ ok: true, data: { post: postRow(p, await dao.repliesOf(p.id)) } });
  } catch (e) { next(e); }
});

postsRouter.post('/', requireSchool, requireLogin, requireNotMuted, async (req, res, next) => {
  try {
    const { board, title, content } = req.body || {};
    if (!title || !content)
      return res.status(400).json({ ok: false, message: '标题与正文都不能为空' });
    if (dao.BOARDS.indexOf(board) < 0)
      return res.status(400).json({ ok: false, message: '请选择版块' });
    const id = await dao.insertPost({ school_id: req.school.id, board, title, content,
      meta: req.body.meta, author_id: req.user.id, author: req.user.nickname });
    res.status(201).json({ ok: true, data: { id: String(id), message: '已提交，待管理员审核' } });
  } catch (e) { next(e); }
});

postsRouter.post('/:id/replies', requireSchool, requireLogin, requireNotMuted, async (req, res, next) => {
  try {
    const p = await dao.findById(req.school.id, Number(req.params.id));
    if (!p || p.status !== 'approved')
      return res.status(404).json({ ok: false, message: '帖子不存在或已被删除' });
    const content = String((req.body || {}).content || '').trim();
    if (!content) return res.status(400).json({ ok: false, message: '回帖内容不能为空' });
    await dao.insertReply(p.id, req.user, content);
    res.status(201).json({ ok: true, data: { post: postRow(p, await dao.repliesOf(p.id)) } });
  } catch (e) { next(e); }
});
