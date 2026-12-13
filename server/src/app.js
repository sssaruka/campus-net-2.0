import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { errorHandler } from './middleware/errorHandler.js';
import { withAuth, withSchool } from './middleware/auth.js';
import { authRouter } from './routes/auth.js';
import { schoolsRouter } from './routes/schools.js';
import { siteRouter } from './routes/site.js';
import { pathsRouter } from './routes/paths.js';
import { examsRouter } from './routes/exams.js';
import { postsRouter } from './routes/posts.js';
import { adminRouter } from './routes/admin.js';

export const app = express();
/* 位于 nginx 之后；信任一层代理，用于限流按真实客户端 IP 计数 */
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

/* health 在中间件之前注册：探活不碰会话/学校/数据库 */
app.get('/api/health', (req, res) =>
  res.json({ ok: true, data: { name: 'campus-net-api' } }));

app.use(withAuth);
app.use(withSchool);

app.use('/api/auth', authRouter);
app.use('/api/schools', schoolsRouter);
app.use('/api/site', siteRouter);
app.use('/api/paths', pathsRouter);
app.use('/api/exams', examsRouter);
app.use('/api/posts', postsRouter);
app.use('/api/admin', adminRouter);

/* 静态站与上传文件（本地开发一个源直达；生产由 nginx 接管，此处仅为兜底） */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use('/', express.static(path.join(__dirname, '../../'), { index: 'index.html' }));
app.use('/uploads', express.static(path.join(config.uploadsDir)));

/* multer 上传超限 → 友好 400（默认会抛 500） */
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE')
    return res.status(400).json({ ok: false, message: '图片过大，请压缩到 1MB 以内后重试' });
  next(err);
});

app.use(errorHandler);
