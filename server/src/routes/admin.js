import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { config } from '../config.js';
import { requireAdmin, requireSuper } from '../middleware/auth.js';
import { pubUser, stats } from '../dao/users.js';
import { removeSessionsByUser } from '../dao/sessions.js';
import * as examsDao from '../dao/exams.js';
import * as postsDao from '../dao/posts.js';
import { postRow } from '../dao/shape.js';

export const adminRouter = Router();

adminRouter.get('/guard', requireAdmin, (req, res) =>
  res.json({ ok: true, data: pubUser(req.user) }));

adminRouter.post('/exams/:id/review', requireAdmin, async (req, res, next) => {
  try {
    const e = await examsDao.findExamOwned(req.user.school_id, Number(req.params.id));
    if (!e) return res.status(404).json({ ok: false, message: '资源不存在' });
    if (req.body.pass) {
      await examsDao.updateStatus(e.id, 'approved', 1);
    } else {
      await examsDao.updateStatus(e.id, 'rejected', 0);
      if (e.file_path)                        /* 驳回删磁盘文件，防孤儿占盘 */
        await fs.unlink(path.join(config.uploadsDir, 'exams', e.file_path)).catch(() => {});
    }
    res.json({ ok: true, data: { id: String(e.id) } });
  } catch (err) { next(err); }
});

adminRouter.post('/posts/:id/review', requireAdmin, async (req, res, next) => {
  try {
    const p = await postsDao.findPostOwned(req.user.school_id, Number(req.params.id));
    if (!p) return res.status(404).json({ ok: false, message: '帖子不存在' });
    await postsDao.updateStatus(p.id, req.body.pass ? 'approved' : 'banned');
    res.json({ ok: true, data: { id: String(p.id) } });
  } catch (err) { next(err); }
});

adminRouter.post('/posts/:id/moderate', requireAdmin, async (req, res, next) => {
  try {
    const p = await postsDao.findPostOwned(req.user.school_id, Number(req.params.id));
    if (!p) return res.status(404).json({ ok: false, message: '帖子不存在' });
    const action = req.body.action;
    if (action === 'delete') await postsDao.deletePost(p.id);
    else if (action === 'ban') await postsDao.updateStatus(p.id, 'banned');
    else if (action === 'restore') await postsDao.updateStatus(p.id, 'approved');
    else return res.status(400).json({ ok: false, message: '未知操作' });
    res.json({ ok: true, data: { id: String(p.id), action } });
  } catch (err) { next(err); }
});

adminRouter.delete('/replies/:id', requireAdmin, async (req, res, next) => {
  try {
    const r = await postsDao.findReplyOwned(req.user.school_id, Number(req.params.id));
    if (!r) return res.status(404).json({ ok: false, message: '回帖不存在' });
    await postsDao.deleteReply(r.id);
    const p = await postsDao.findById(req.user.school_id, r.post_id);
    res.json({ ok: true, data: { post: postRow(p, await postsDao.repliesOf(p.id)) } });
  } catch (err) { next(err); }
});

adminRouter.put('/exams/:id/visibility', requireAdmin, async (req, res, next) => {
  try {
    const e = await examsDao.findExamOwned(req.user.school_id, Number(req.params.id));
    if (!e) return res.status(404).json({ ok: false, message: '资源不存在' });
    await examsDao.updateStatus(e.id, e.status, req.body.visible ? 1 : 0);
    res.json({ ok: true, data: { id: String(e.id), visible: !!req.body.visible } });
  } catch (err) { next(err); }
});

adminRouter.get('/stats', requireAdmin, async (req, res, next) => {
  try { res.json({ ok: true, data: await stats(req.user.school_id) }); }
  catch (err) { next(err); }
});
