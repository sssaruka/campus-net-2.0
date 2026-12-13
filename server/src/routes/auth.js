import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { requireLogin } from '../middleware/auth.js';
import { pubUser, findUserWithContext, findByEmail, createUser, emailExists,
         updateTotpStep, profileUser, updateProfile } from '../dao/users.js';
import { findByCode } from '../dao/schools.js';
import { createSession, removeSession } from '../dao/sessions.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { issueMfaTicket, peekMfaTicket, consumeMfaTicket,
         decryptSecret, verifyTotp, encodeTotpMarker, isReplay } from '../totp.js';

export const authRouter = Router();

export const authLimiter = rateLimit();

function setSidCookie(res, sid) {
  res.setHeader('Set-Cookie',
    `campus_net_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${config.sessionTtlDays * 86400}`);
}

authRouter.get('/me', (req, res) =>
  res.json({ ok: true, data: req.user ? pubUser(req.user) : null }));

authRouter.get('/profile', requireLogin, (req, res) => {
  res.json({ ok: true, data: profileUser(req.user) });
});

authRouter.put('/profile', requireLogin, async (req, res, next) => {
  try {
    const src = req.body || {};
    const d = {};
    if (src.nickname !== undefined) {
      const v = String(src.nickname).trim();
      if (v.length < 2 || v.length > 16)
        return res.status(400).json({ ok: false, message: '昵称需要 2～16 个字符' });
      d.nickname = v;
    }
    for (const [key, max] of [['name', 50], ['sid', 20], ['college', 50]]) {
      if (src[key] !== undefined) {
        const v = String(src[key]).trim();
        if (v.length > max)
          return res.status(400).json({ ok: false, message: `${key} 过长` });
        d[key] = v;
      }
    }
    if (src.degree !== undefined) {
      const v = String(src.degree).trim();
      if (v && ['本科', '硕士', '博士'].indexOf(v) < 0)
        return res.status(400).json({ ok: false, message: '学历不合法' });
      d.degree = v;
    }
    if (src.year !== undefined) {
      const v = String(src.year).trim();
      if (v && !/^\d{4}$/.test(v))
        return res.status(400).json({ ok: false, message: '入学年份需为 4 位数字' });
      d.year = v;
    }
    if (!Object.keys(d).length)
      return res.status(400).json({ ok: false, message: '没有可更新的字段' });
    await updateProfile(req.user.id, d);
    const user = await findUserWithContext(req.user.id);
    res.json({ ok: true, data: profileUser(user) });
  } catch (e) { next(e); }
});

/* 注册：选校 + 后缀校验 + pending，不建会话 */
authRouter.post('/register', authLimiter, async (req, res, next) => {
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

/* 登录：学生直登；管理员两段式（先账密换 ticket） */
authRouter.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const user = await findByEmail(email || '');
    const okPwd = user && await bcrypt.compare(password || '', user.password_hash);
    if (!user || !okPwd)
      return res.status(401).json({ ok: false, message: '邮箱或密码不正确' });
    if (user.status_db === 'pending')
      return res.status(403).json({ ok: false, message: '账号审核中，请等待管理员通过' });
    if (user.status_db === 'banned')
      return res.status(403).json({ ok: false, message: '账号已被封禁，无法登录' });
    if (user.school_status === 'disabled')
      return res.status(403).json({ ok: false, message: '学校服务已停用' });
    if (user.role === 'admin' || user.role === 'super') {
      if (!user.totp_secret)
        return res.status(403).json({ ok: false, message: '管理员尚未绑定动态口令，请联系超管' });
      const ticket = issueMfaTicket(user.id);
      return res.json({ ok: true, data: { mfaRequired: true, ticket } });
    }
    const sid = await createSession(user.id, config.sessionTtlDays);
    setSidCookie(res, sid);
    res.json({ ok: true, data: pubUser(user) });
  } catch (e) { next(e); }
});

/* 管理员第二步：ticket + 动态码 → 建会话（错码不销毁 ticket；成功才一次性消费；防重放） */
authRouter.post('/login/mfa', authLimiter, async (req, res, next) => {
  try {
    const ticket = String((req.body || {}).ticket || '');
    const userId = peekMfaTicket(ticket);
    const user = userId && await findUserWithContext(userId);
    if (!user || !user.totp_secret)
      return res.status(401).json({ ok: false, message: '动态口令校验失败，请重新登录' });
    const code = String((req.body || {}).code || '');
    const { ok, cur } = verifyTotp(decryptSecret(user.totp_secret), code);
    if (!ok)
      return res.status(401).json({ ok: false, message: '动态口令不正确' });
    if (isReplay(user.totp_last_step, code, cur))
      return res.status(401).json({ ok: false, message: '动态口令已使用，请等待下一位' });
    consumeMfaTicket(ticket);
    await updateTotpStep(user.id, encodeTotpMarker(cur, code));
    const sid = await createSession(user.id, config.sessionTtlDays);
    setSidCookie(res, sid);
    res.json({ ok: true, data: pubUser(user) });
  } catch (e) { next(e); }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    if (req.sid) await removeSession(req.sid);
    res.setHeader('Set-Cookie',
      'campus_net_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    res.json({ ok: true, data: true });
  } catch (e) { next(e); }
});
