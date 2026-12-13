import { Router } from 'express';
import { listEnabled } from '../dao/schools.js';

export const schoolsRouter = Router();

schoolsRouter.get('/', async (req, res, next) => {
  try { res.json({ ok: true, data: await listEnabled() }); }
  catch (e) { next(e); }
});

/* 当前学校：登录用户为注册学校；游客为默认启用学校。只读。 */
schoolsRouter.get('/current', (req, res) => {
  res.json({ ok: true, data: req.school
    ? { code: req.school.code, name: req.school.name } : null });
});

/* 兼容旧客户端：学校由注册信息决定，不允许手动切换 */
schoolsRouter.post('/select', (req, res) => {
  res.status(403).json({ ok: false, code: 'SCHOOL_FIXED',
    message: '学校由注册信息决定，不能切换' });
});
