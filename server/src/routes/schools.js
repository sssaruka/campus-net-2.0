import { Router } from 'express';
import { listEnabled, findByCode } from '../dao/schools.js';

export const schoolsRouter = Router();

schoolsRouter.get('/', async (req, res, next) => {
  try {
    res.json({ ok: true, data: await listEnabled() });
  } catch (e) { next(e); }
});

schoolsRouter.post('/select', async (req, res, next) => {
  try {
    const school = await findByCode(String((req.body || {}).code || ''));
    if (!school || school.status !== 'enabled')
      return res.status(400).json({ ok: false, message: '学校不存在或已停用' });
    /* 主 Cookie 为 HttpOnly；另发一份可读的学校名给前端展示当前选择 */
    res.setHeader('Set-Cookie', [
      `campus_net_school=${school.code}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`,
      `campus_net_school_name=${encodeURIComponent(school.name)}; SameSite=Lax; Path=/; Max-Age=31536000`
    ]);
    res.json({ ok: true, data: { code: school.code, name: school.name } });
  } catch (e) { next(e); }
});
