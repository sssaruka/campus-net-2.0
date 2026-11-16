/* 内存计数限流（单实例；auth 接口防爆破）。limiter.reset() 供测试隔离用 */
export function rateLimit({ windowMs = 60000, max = 10,
                            message = '操作太频繁，请稍后再试' } = {}) {
  const hits = new Map();
  const limiter = (req, res, next) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const item = hits.get(key);
    if (item && now < item.reset && item.count >= max)
      return res.status(429).json({ ok: false, message });
    if (!item || now >= item.reset) hits.set(key, { count: 1, reset: now + windowMs });
    else item.count++;
    next();
  };
  limiter.reset = () => hits.clear();
  return limiter;
}
