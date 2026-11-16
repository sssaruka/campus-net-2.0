import mysql from 'mysql2/promise';
import { config } from './config.js';

/* dateStrings: DATE/DATETIME 以字符串返回，dao 直接格式化，避免时区换算 */
export const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 10,
  timezone: 'Z',
  dateStrings: true
});

export const query = (sql, params) => pool.query(sql, params);
