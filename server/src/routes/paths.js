import { Router } from 'express';
import { requireSchool } from '../middleware/auth.js';
import * as dao from '../dao/paths.js';
import { pathRow } from '../dao/shape.js';

export const pathsRouter = Router();

pathsRouter.get('/', requireSchool, async (req, res, next) => {
  try {
    const list = await dao.listOnline(req.school.id, {
      keyword: String(req.query.keyword || ''),
      category: String(req.query.category || '') });
    res.json({ ok: true, data: { list: list.map(pathRow),
      categories: await dao.categoriesOf(req.school.id) } });
  } catch (e) { next(e); }
});
