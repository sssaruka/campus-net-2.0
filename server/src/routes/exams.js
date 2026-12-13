import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { config } from '../config.js';
import { requireSchool, requireLogin } from '../middleware/auth.js';
import * as dao from '../dao/exams.js';
import { listCategories } from '../dao/categories.js';
import { examRow } from '../dao/shape.js';

const IMG_MAX_BYTES = 1048576;                       /* 图片实存上限 1MB */
const IMG_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

/* 统一先落 tmp，业务层再按校归档或清理（diskStorage 拿不到 req.school 的时序问题） */
const TMP_DIR = path.join(config.uploadsDir, 'exams');
fsSync.mkdirSync(TMP_DIR, { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, TMP_DIR),
  filename: (req, file, cb) => cb(null, 'tmp-' + randomUUID())
});
const upload = multer({ storage, limits: { fileSize: IMG_MAX_BYTES + 65536 } });

export const examsRouter = Router();

examsRouter.get('/', requireSchool, async (req, res, next) => {
  try {
    const list = await dao.listApproved(req.school.id, {
      keyword: String(req.query.keyword || ''),
      category: String(req.query.category || '') });
    res.json({ ok: true, data: { list: list.map(examRow),
      categories: (await listCategories(req.school.id)).map(c => c.name) } });
  } catch (e) { next(e); }
});

examsRouter.get('/mine', requireLogin, async (req, res, next) => {
  try {
    const rows = req.school ? await dao.listMine(req.school.id, req.user.id) : [];
    res.json({ ok: true, data: rows.map(examRow) });
  } catch (e) { next(e); }
});

examsRouter.post('/:id/download', requireSchool, requireLogin, async (req, res, next) => {
  try {
    const e = await dao.findApprovedVisible(req.school.id, Number(req.params.id));
    if (!e)
      return res.status(404).json({ ok: false, message: '资源不存在或未公开展示' });
    await dao.bumpDownloads(e.id);
    res.json({ ok: true, data: { id: String(e.id), title: e.title, course: e.course,
      file: examRow(e).file } });
  } catch (e) { next(e); }
});

examsRouter.post('/', requireSchool, requireLogin, upload.single('file'), async (req, res, next) => {
  try {
    const { title, course, term, category } = req.body || {};
    if (!title || !course)
      return res.status(400).json({ ok: false, message: '请填写资源标题与课程名称' });
    const file = req.file;
    const regName = file ? file.originalname : String(req.body.fileName || '');
    if (!file && !regName)
      return res.status(400).json({ ok: false, message: '请先选择文件' });
    let kind = 'meta', storedPath = null, size = file ? file.size : 0, name = regName;
    if (file && IMG_TYPES[file.mimetype]) {
      if (file.size > IMG_MAX_BYTES)
        return res.status(400).json({ ok: false, message: '图片过大，请压缩到 1MB 以内后重试' });
      kind = 'image';
      storedPath = `${req.school.id}/${randomUUID()}${IMG_TYPES[file.mimetype]}`;
      const dest = path.join(config.uploadsDir, 'exams', storedPath);
      fsSync.mkdirSync(path.dirname(dest), { recursive: true });
      await fs.rename(file.path, dest);
    } else if (file) {
      await fs.unlink(file.path).catch(() => {});   /* meta 不留文件本体 */
    }
    const id = await dao.insertExam({
      school_id: req.school.id, title, course, term: term || '',
      category: category || '未分类', uploader_id: req.user.id,
      uploader: req.user.nickname, kind, name, size, storedPath });
    res.status(201).json({ ok: true, data: { id: String(id), message: '已提交，待管理员审核' } });
  } catch (e) { next(e); }
});
