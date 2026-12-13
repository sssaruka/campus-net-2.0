import { Router } from 'express';
import { requireSchool } from '../middleware/auth.js';
import * as pathsDao from '../dao/paths.js';
import * as examsDao from '../dao/exams.js';
import * as postsDao from '../dao/posts.js';
import { listAnnouncements } from '../dao/announcements.js';
import { listQuick } from '../dao/quickLinks.js';
import { listCategories } from '../dao/categories.js';
import { pathRow, examRow, postRow } from '../dao/shape.js';

export const siteRouter = Router();

siteRouter.get('/home', requireSchool, async (req, res, next) => {
  try {
    const sid = req.school.id;
    res.json({ ok: true, data: {
      announce: (await listAnnouncements(sid)).map(a => a.content),
      quick: (await listQuick(sid)).map(q => ({ id: String(q.id), icon: q.icon,
        name: q.name, route: q.route, order: q.order_num, enabled: !!q.enabled })),
      categories: (await listCategories(sid)).map(c => c.name),
      paths: (await pathsDao.listOnline(sid)).map(pathRow),
      exams: (await examsDao.listApproved(sid)).map(examRow),
      posts: (await postsDao.listApproved(sid)).map(p => postRow(p, p.replies)),
      boards: ['全部'].concat(postsDao.BOARDS)
    } });
  } catch (e) { next(e); }
});
