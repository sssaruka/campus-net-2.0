import supertest from 'supertest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { query } from '../src/db.js';
import { app } from '../src/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const req = supertest(app);

export async function resetDb() {
  const ddl = readFileSync(path.join(__dirname, '../scripts/schema.sql'), 'utf8');
  await query(ddl, []);
}
