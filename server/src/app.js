import express from 'express';
import multer from 'multer';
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
app.use(express.json({ limit: '64kb' }));
app.use(withAuth);
app.use(withSchool);

app.get('/api/health', (req, res) =>
  res.json({ ok: true, data: { name: 'campus-net-api' } }));

app.use('/api/auth', authRouter);
app.use('/api/schools', schoolsRouter);
app.use('/api/site', siteRouter);
app.use('/api/paths', pathsRouter);
app.use('/api/exams', examsRouter);
app.use('/api/posts', postsRouter);
app.use('/api/admin', adminRouter);

/* multer 上传超限 → 友好 400（默认会抛 500） */
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE')
    return res.status(400).json({ ok: false, message: '图片过大，请压缩到 1MB 以内后重试' });
  next(err);
});

app.use(errorHandler);
