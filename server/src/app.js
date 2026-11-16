import express from 'express';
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

app.use(errorHandler);
