import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { config } from '../config.js';
import { requireAdmin, requireSuper } from '../middleware/auth.js';
import { pubUser, stats } from '../dao/users.js';
import * as usersDao from '../dao/users.js';
import { removeSessionsByUser } from '../dao/sessions.js';
import * as examsDao from '../dao/exams.js';
import * as postsDao from '../dao/posts.js';
import * as pathsDao from '../dao/paths.js';
import * as quickDao from '../dao/quickLinks.js';
import * as annDao from '../dao/announcements.js';
import * as catDao from '../dao/categories.js';
import { postRow, pathRow, examRow } from '../dao/shape.js';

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

/* ================= 内容 CRUD（本校作用域） ================= */

adminRouter.get('/content', requireAdmin, async (req, res, next) => {
  try {
    const sid = req.user.school_id;
    res.json({ ok: true, data: {
      paths: (await pathsDao.listAll(sid)).map(pathRow),
      quick: (await quickDao.listAll(sid)).map(q => ({ id: String(q.id), icon: q.icon,
        name: q.name, route: q.route, order: q.order_num, enabled: !!q.enabled })),
      exams: (await examsDao.listAll(sid)).map(examRow),
      users: await usersDao.listSchoolUsers(sid),
      announce: (await annDao.listAll(sid)).map(a => a.content),
      categories: (await catDao.listAll(sid)).map(c => c.name)
    } });
  } catch (e) { next(e); }
});

adminRouter.post('/paths', requireAdmin, async (req, res, next) => {
  try {
    const d = req.body || {};
    if (!d.name || !d.route)
      return res.status(400).json({ ok: false, message: '名称与路径不能为空' });
    const id = await pathsDao.insert(req.user.school_id, d);
    res.status(201).json({ ok: true, data: { id: String(id) } });
  } catch (e) { next(e); }
});

adminRouter.put('/paths/:id', requireAdmin, async (req, res, next) => {
  try {
    const old = (await pathsDao.listAll(req.user.school_id))
      .find(p => p.id === Number(req.params.id));
    if (!old) return res.status(404).json({ ok: false, message: '路径不存在' });
    const d = { name: old.name, route: old.route, url: old.url,
      category: old.category, status: old.status, ...req.body };
    if (!d.name || !d.route)
      return res.status(400).json({ ok: false, message: '名称与路径不能为空' });
    await pathsDao.update(req.user.school_id, old.id, d);
    res.json({ ok: true, data: { id: String(old.id) } });
  } catch (e) { next(e); }
});

adminRouter.delete('/paths/:id', requireAdmin, async (req, res, next) => {
  try {
    await pathsDao.remove(req.user.school_id, Number(req.params.id));
    res.json({ ok: true, data: { id: req.params.id } });
  } catch (e) { next(e); }
});

adminRouter.post('/quick', requireAdmin, async (req, res, next) => {
  try {
    const d = req.body || {};
    if (!d.name || !d.route)
      return res.status(400).json({ ok: false, message: '名称与路径不能为空' });
    const id = await quickDao.insert(req.user.school_id, d);
    res.status(201).json({ ok: true, data: { id: String(id) } });
  } catch (e) { next(e); }
});

adminRouter.put('/quick/:id', requireAdmin, async (req, res, next) => {
  try {
    const old = (await quickDao.listAll(req.user.school_id))
      .find(q => q.id === Number(req.params.id));
    if (!old) return res.status(404).json({ ok: false, message: '入口不存在' });
    const d = { icon: old.icon, name: old.name, route: old.route,
      order: old.order_num, enabled: !!old.enabled, ...req.body };
    if (!d.name || !d.route)
      return res.status(400).json({ ok: false, message: '名称与路径不能为空' });
    await quickDao.update(req.user.school_id, old.id, d);
    res.json({ ok: true, data: { id: String(old.id) } });
  } catch (e) { next(e); }
});

adminRouter.delete('/quick/:id', requireAdmin, async (req, res, next) => {
  try {
    await quickDao.remove(req.user.school_id, Number(req.params.id));
    res.json({ ok: true, data: { id: req.params.id } });
  } catch (e) { next(e); }
});

adminRouter.put('/exams/:id', requireAdmin, async (req, res, next) => {
  try {
    const e = await examsDao.findExamOwned(req.user.school_id, Number(req.params.id));
    if (!e) return res.status(404).json({ ok: false, message: '资源不存在' });
    const { title, course, term, category } = req.body || {};
    await examsDao.updateMeta(e.id, title || e.title, course || e.course,
      term ?? e.term, category || e.category);
    res.json({ ok: true, data: { id: String(e.id) } });
  } catch (err) { next(err); }
});

adminRouter.put('/announcements', requireAdmin, async (req, res, next) => {
  try {
    await annDao.replace(req.user.school_id, Array.isArray(req.body.list) ? req.body.list : []);
    res.json({ ok: true, data: true });
  } catch (e) { next(e); }
});

adminRouter.put('/users/:id', requireAdmin, async (req, res, next) => {
  try {
    if (Number(req.params.id) === req.user.id)
      return res.status(403).json({ ok: false, message: '不能修改自己的账号' });
    const target = await usersDao.findByIdForSchool(req.user.school_id, Number(req.params.id));
    if (!target) return res.status(404).json({ ok: false, message: '用户不存在' });
    if (req.body.role && req.body.role !== 'student')
      return res.status(403).json({ ok: false, message: '只有平台超管能任命管理员' });
    await usersDao.adminUpdate(target.id, req.body);
    res.json({ ok: true, data: { id: String(target.id) } });
  } catch (e) { next(e); }
});

/* ================= 用户状态与注册审批 ================= */

const CN2DB = { '待审核': 'pending', '正常': 'normal', '禁言': 'muted', '封禁': 'banned' };

adminRouter.put('/users/:id/status', requireAdmin, async (req, res, next) => {
  try {
    if (Number(req.params.id) === req.user.id)
      return res.status(403).json({ ok: false, message: '不能修改自己的状态' });
    const db = CN2DB[req.body.status];
    if (!db) return res.status(400).json({ ok: false, message: '非法状态' });
    const target = await usersDao.findByIdForSchool(req.user.school_id, Number(req.params.id));
    if (!target) return res.status(404).json({ ok: false, message: '用户不存在' });
    await usersDao.setStatus(target.id, db);
    if (db === 'banned') await removeSessionsByUser(target.id);   /* 即时踢线 */
    res.json({ ok: true, data: { id: String(target.id), status: req.body.status } });
  } catch (e) { next(e); }
});

adminRouter.get('/users', requireAdmin, async (req, res, next) => {
  try {
    const dbStatus = CN2DB[req.query.status] || null;
    res.json({ ok: true,
      data: await usersDao.listSchoolUsers(req.user.school_id, dbStatus) });
  } catch (e) { next(e); }
});

adminRouter.post('/users/:id/approve', requireAdmin, async (req, res, next) => {
  try {
    const t = await usersDao.findByIdForSchool(req.user.school_id, Number(req.params.id));
    if (!t || t.status !== 'pending')
      return res.status(404).json({ ok: false, message: '待审核用户不存在' });
    await usersDao.setStatus(t.id, 'normal');
    res.json({ ok: true, data: { id: String(t.id) } });
  } catch (e) { next(e); }
});

/* 驳回 = 物理删除 pending 记录（同邮箱可重注） */
adminRouter.delete('/users/:id', requireAdmin, async (req, res, next) => {
  try {
    const t = await usersDao.findByIdForSchool(req.user.school_id, Number(req.params.id));
    if (!t || t.status !== 'pending')
      return res.status(403).json({ ok: false, message: '只能驳回待审核的注册' });
    await usersDao.deleteById(t.id);
    res.json({ ok: true, data: { id: String(t.id) } });
  } catch (e) { next(e); }
});
