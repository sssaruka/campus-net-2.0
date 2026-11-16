import { Router } from 'express';
import { pubUser } from '../dao/users.js';

export const authRouter = Router();

authRouter.get('/me', (req, res) =>
  res.json({ ok: true, data: req.user ? pubUser(req.user) : null }));
