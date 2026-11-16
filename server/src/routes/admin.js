import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { query } from '../db.js';
import { requireAdmin, requireSuper } from '../middleware/auth.js';
import { generateTotpSecret, encryptSecret, otpauthUrl } from '../totp.js';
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

/* guard：校管与超管都能过（后台入口闸门） */
adminRouter.get('/guard', (req, res, next) => {
  if (!req.user) return res.status(401).json({ ok: false, message: '请先登录' });
  if (req.user.role !== 'admin' && req.user.role !== 'super')
    return res.status(403).json({ ok: false, message: '需要管理员权限' });
  res.json({ ok: true, data: pubUser(req.user) });
});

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
      posts: (await postsDao.listAllWithReplies(sid)).map(p => postRow(p, p.replies)),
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
    if (req.body.password)                          /* 选填：重置密码 */
      await query(`UPDATE users SET password_hash=? WHERE id=?`,
        [await bcrypt.hash(String(req.body.password), 10), target.id]);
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

/* 校管直建学生号（免注册审核，status normal） */
adminRouter.post('/users', requireAdmin, async (req, res, next) => {
  try {
    const { nickname, email, password } = req.body || {};
    if (!nickname || !email || !password)
      return res.status(400).json({ ok: false, message: '参数不完整' });
    const emailStr = String(email).toLowerCase();
    if (await usersDao.emailExists(emailStr))
      return res.status(400).json({ ok: false, message: '该邮箱已被注册' });
    const id = await usersDao.createUser({
      school_id: req.user.school_id, nickname, email: emailStr,
      password_hash: await bcrypt.hash(password, 10),
      degree: req.body.degree || '本科', year: req.body.year || '2026' });
    await usersDao.setStatus(id, 'normal');
    res.status(201).json({ ok: true, data: { id: String(id) } });
  } catch (e) { next(e); }
});

/* 角色调整（仅超管；管理员任命走 /schools/:id/admins，此处只做 student↔admin 切换） */
adminRouter.put('/users/:id/role', requireSuper, async (req, res, next) => {
  try {
    const role = req.body.role === 'admin' ? 'admin' : 'student';
    const t = await usersDao.findById(Number(req.params.id));
    if (!t || t.school_id == null)
      return res.status(404).json({ ok: false, message: '用户不存在' });
    /* 未绑 TOTP 也能提角色；该账号登录时会被「尚未绑定动态口令」拦住 */
    await usersDao.setRole(t.id, role);
    if (role === 'student') await removeSessionsByUser(t.id);
    res.json({ ok: true, data: { id: String(t.id), role } });
  } catch (e) { next(e); }
});

/* 删除真题：连带删磁盘文件 */
adminRouter.delete('/exams/:id', requireAdmin, async (req, res, next) => {
  try {
    const e = await examsDao.findExamOwned(req.user.school_id, Number(req.params.id));
    if (!e) return res.status(404).json({ ok: false, message: '资源不存在' });
    if (e.file_path)
      await fs.unlink(path.join(config.uploadsDir, 'exams', e.file_path)).catch(() => {});
    await query(`DELETE FROM exams WHERE id=?`, [e.id]);
    res.json({ ok: true, data: { id: String(e.id) } });
  } catch (err) { next(err); }
});

/* 恢复默认数据：本校内容重播（不动用户） */
adminRouter.post('/reset', requireAdmin, async (req, res, next) => {
  try {
    const { reseedSchoolContent } = await import('../../scripts/seed-lib.js');
    await reseedSchoolContent(req.user.school_id);
    res.json({ ok: true, data: true });
  } catch (e) { next(e); }
});

/* 后台直录真题（无文件本体，meta 登记；可指定状态） */
adminRouter.post('/exams', requireAdmin, async (req, res, next) => {
  try {
    const d = req.body || {};
    if (!d.course || !d.title)
      return res.status(400).json({ ok: false, message: '请填写资源标题与课程名称' });
    const status = ['pending', 'approved', 'rejected'].includes(d.status) ? d.status : 'pending';
    const [r] = await query(
      `INSERT INTO exams (school_id,title,course,category,term,uploader_id,uploader,
         downloads,likes,status,visible,file_kind,file_name,file_size,date)
       VALUES (?,?,?,?,?,?,?,0,0,?,?,'meta',?,0,CURRENT_DATE)`,
      [req.user.school_id, d.title, d.course, d.category || '未分类', d.term || '',
       req.user.id, req.user.nickname, status, d.visible ? 1 : 0,
       (d.title) + '.pdf']);
    res.status(201).json({ ok: true, data: { id: String(r.insertId) } });
  } catch (e) { next(e); }
});

/* 真题重新送审（已审 → pending 回队列） */
adminRouter.post('/exams/:id/recheck', requireAdmin, async (req, res, next) => {
  try {
    const e = await examsDao.findExamOwned(req.user.school_id, Number(req.params.id));
    if (!e) return res.status(404).json({ ok: false, message: '资源不存在' });
    await examsDao.updateStatus(e.id, 'pending', 0);
    res.json({ ok: true, data: { id: String(e.id) } });
  } catch (err) { next(err); }
});

/* 分类字典整表替换；被删分类下的真题归为「未分类」 */
adminRouter.put('/categories', requireAdmin, async (req, res, next) => {
  try {
    const sid = req.user.school_id;
    const list = (Array.isArray(req.body.list) ? req.body.list : [])
      .map(x => String(x).trim().slice(0, 50)).filter(Boolean);
    await query(`DELETE FROM categories WHERE school_id=?`, [sid]);
    for (const name of list)
      await query(`INSERT INTO categories (school_id,name) VALUES (?,?)`, [sid, name]);
    if (list.length)
      await query(
        `UPDATE exams SET category='未分类' WHERE school_id=? AND category NOT IN (?)`,
        [sid, list]);
    else
      await query(`UPDATE exams SET category='未分类' WHERE school_id=?`, [sid]);
    res.json({ ok: true, data: { list } });
  } catch (e) { next(e); }
});

/* 超管：全部学校列表（含停用）+ 各校管理员名单 */
adminRouter.get('/schools', requireSuper, async (req, res, next) => {
  try {
    const [rows] = await query(
      `SELECT id, code, name, email_domain, status FROM schools ORDER BY id`);
    const [admins] = await query(
      `SELECT id, school_id, nickname, email FROM users WHERE role='admin' ORDER BY id`);
    res.json({ ok: true,
      data: rows.map(s => ({ ...s, id: String(s.id), email_domain: s.email_domain || '',
        admins: admins.filter(a => a.school_id === s.id).map(a => ({
          id: String(a.id), nickname: a.nickname, email: a.email })) })) });
  } catch (e) { next(e); }
});

/* ================= 超管：学校管理（跨校但只管学校与校管账号） ================= */

adminRouter.post('/schools', requireSuper, async (req, res, next) => {
  try {
    const { code, name, email_domain } = req.body || {};
    if (!code || !name)
      return res.status(400).json({ ok: false, message: '参数不完整' });
    const [r] = await query(
      `INSERT INTO schools (code,name,email_domain) VALUES (?,?,?)`,
      [code, name, email_domain || null]);
    res.status(201).json({ ok: true, data: { id: String(r.insertId), code, name } });
  } catch (e) { next(e); }
});

adminRouter.put('/schools/:id/status', requireSuper, async (req, res, next) => {
  try {
    const st = req.body.status === 'disabled' ? 'disabled' : 'enabled';
    await query(`UPDATE schools SET status=? WHERE id=?`, [st, Number(req.params.id)]);
    if (st === 'disabled')                    /* 停用即全校踢线 */
      await query(`DELETE FROM sessions WHERE user_id IN
        (SELECT id FROM (SELECT id FROM users WHERE school_id=?) t)`,
        [Number(req.params.id)]);
    res.json({ ok: true, data: { id: req.params.id, status: st } });
  } catch (e) { next(e); }
});

/* 任命校管：初始密码 + 一次性 TOTP 绑定码 */
adminRouter.post('/schools/:id/admins', requireSuper, async (req, res, next) => {
  try {
    const { email, nickname, password } = req.body || {};
    if (!email || !nickname || !password)
      return res.status(400).json({ ok: false, message: '参数不完整' });
    if (await usersDao.emailExists(email))
      return res.status(400).json({ ok: false, message: '该邮箱已被注册' });
    const secret = generateTotpSecret();
    const id = await usersDao.createUser({
      school_id: Number(req.params.id), nickname, email: String(email).toLowerCase(),
      password_hash: await bcrypt.hash(password, 10), degree: '', year: '' });
    await usersDao.setRole(id, 'admin');
    await usersDao.setStatus(id, 'normal');   /* 超管任命的校管免注册审核 */
    await usersDao.setTotpSecret(id, encryptSecret(secret));
    res.status(201).json({ ok: true, data: { user: { id: String(id), nickname, email },
      totpSecret: secret, otpauthUrl: otpauthUrl(email, secret) } });
  } catch (e) { next(e); }
});

/* 重置管理员令牌：旧码失效、在线会话踢线、返回新绑定码（一次性展示） */
adminRouter.post('/users/:id/reset-totp', requireSuper, async (req, res, next) => {
  try {
    const t = await usersDao.findById(Number(req.params.id));
    if (!t || t.role !== 'admin')
      return res.status(404).json({ ok: false, message: '管理员不存在' });
    const secret = generateTotpSecret();
    await usersDao.setTotpSecret(t.id, encryptSecret(secret));
    await removeSessionsByUser(t.id);
    res.json({ ok: true, data: { id: String(t.id), totpSecret: secret,
      otpauthUrl: otpauthUrl(t.email, secret) } });
  } catch (e) { next(e); }
});

/* ================= 存储用量（本校 uploads 子目录 du） ================= */

adminRouter.get('/storage', requireAdmin, async (req, res, next) => {
  try {
    let used = 0;
    const walk = async d => {
      for (const ent of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) {
        if (ent.isFile()) used += (await fs.stat(path.join(d, ent.name))).size;
        else await walk(path.join(d, ent.name));
      }
    };
    await walk(path.join(config.uploadsDir, 'exams', String(req.user.school_id)));
    res.json({ ok: true, data: { used, total: config.uploadQuota,
      percent: Math.min(100, Math.round(used / config.uploadQuota * 100)) } });
  } catch (e) { next(e); }
});
