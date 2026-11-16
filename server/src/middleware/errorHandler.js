export function errorHandler(err, req, res, next) {
  console.error('[error]', req.method, req.originalUrl, err.message);
  res.status(500).json({ ok: false, message: '服务器开小差了，请稍后重试' });
}
