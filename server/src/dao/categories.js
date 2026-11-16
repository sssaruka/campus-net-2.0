import { query } from '../db.js';

export const listCategories = async sid =>
  (await query(`SELECT name FROM categories WHERE school_id=? ORDER BY id`, [sid]))[0];

export const listAll = listCategories;
