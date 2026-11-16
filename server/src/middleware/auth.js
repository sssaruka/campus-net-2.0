import { findValidSession, removeSession } from '../dao/sessions.js';
import { findUserWithContext } from '../dao/users.js';
import { findByCode, firstEnabled } from '../dao/schools.js';

/* 手工解析 Cookie（不引 cookie-parser） */
export function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

/* 会话解析：有效会话 → req.user；封禁/学校停用 → 删会话踢线 */
export function withAuth(req, res, next) {
  req.cookies = parseCookies(req.headers.cookie);
  const sid = req.cookies.campus_net_sid;
  if (!sid) return next();
  findValidSession(sid).then(async session => {
    if (!session) return next();
    const user = await findUserWithContext(session.user_id);
    if (!user) return next();
    if (user.status_db === 'banned' || user.school_status === 'disabled') {
      await removeSession(sid);
      return next();
    }
    req.user = user;
    req.sid = sid;
    next();
  }).catch(next);
}

/* 学校上下文：登录用户锁定本校（super 除外）；
   游客看选校 Cookie，没有/失效则回落默认学校（首个启用），开屏无需选择 */
export async function withSchool(req, res, next) {
  try {
    if (req.user) {
      if (req.user.role === 'super') { req.school = null; return next(); }
      req.school = { id: req.user.school_id, code: req.user.school_code,
                     name: req.user.school_name };
      return next();
    }
    const code = req.cookies.campus_net_school;
    const school = code ? await findByCode(code) : null;
    const s = school && school.status === 'enabled' ? school : await firstEnabled();
    req.school = s ? { id: s.id, code: s.code, name: s.name } : null;
    next();
  } catch (e) { next(e); }
}

export function requireSchool(req, res, next) {
  if (!req.school)
    return res.status(400).json({ ok: false, code: 'SCHOOL_REQUIRED', message: '请先选择学校' });
  next();
}

export function requireLogin(req, res, next) {
  if (!req.user) return res.status(401).json({ ok: false, message: '请先登录' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ ok: false, message: '请先登录' });
  if (req.user.role !== 'admin')
    return res.status(403).json({ ok: false, message: '需要管理员权限' });
  next();
}

export function requireSuper(req, res, next) {
  if (!req.user) return res.status(401).json({ ok: false, message: '请先登录' });
  if (req.user.role !== 'super')
    return res.status(403).json({ ok: false, message: '需要管理员权限' });
  next();
}

export function requireNotMuted(req, res, next) {
  if (req.user.status_db === 'muted')
    return res.status(403).json({ ok: false, message: '账号已被禁言' });
  next();
}
