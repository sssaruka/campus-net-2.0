import supertest from 'supertest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { query, pool } from '../src/db.js';
import { app } from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const req = supertest(app);

/* DDL 按分号拆开逐条执行（schema 中不含字符串内分号，安全） */
export async function resetDb() {
  const ddl = readFileSync(path.join(__dirname, '../scripts/schema.sql'), 'utf8');
  for (const stmt of ddl.split(';')) {
    const s = stmt.trim();
    if (s) await query(s, []);
  }
}

/* 每个测试文件结束时关连接池，进程才能退出（文件级隔离，各跑各的进程） */
export const teardownPool = () => pool.end();
