import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { pubUser, findUserWithContext } from '../dao/users.js';
import { createUser, emailExists } from '../dao/users.js';
import { findByCode } from '../dao/schools.js';

export const authRouter = Router();

authRouter.get('/me', (req, res) =>
  res.json({ ok: true, data: req.user ? pubUser(req.user) : null }));

/* 注册：选校 + 后缀校验 + pending，不建会话 */
authRouter.post('/register', async (req, res, next) => {
  try {
    const { schoolCode, nickname, email, password } = req.body || {};
    if (!nickname || !email || !password)
      return res.status(400).json({ ok: false, message: '注册信息不完整' });
    const school = await findByCode(String(schoolCode || ''));
    if (!school || school.status !== 'enabled')
      return res.status(400).json({ ok: false, message: '学校不存在或已停用' });
    const emailStr = String(email).toLowerCase();
    if (school.email_domain && !emailStr.endsWith('@' + school.email_domain))
      return res.status(400).json({ ok: false, message: '邮箱后缀与所选学校不符' });
    if (await emailExists(emailStr))
      return res.status(400).json({ ok: false, message: '该邮箱已被注册' });
    const id = await createUser({
      school_id: school.id, nickname, email: emailStr,
      password_hash: await bcrypt.hash(password, 10),
      degree: req.body.degree || '本科', year: req.body.year || '2026'
    });
    res.status(201).json({ ok: true,
      data: { id: String(id), nickname, email: emailStr, message: '已提交，等待管理员审核' } });
  } catch (e) { next(e); }
});
