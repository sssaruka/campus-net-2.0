/* 种子入口：npm run seed（连 .env 指定的库；先应用 schema 再播种） */
import bcrypt from 'bcryptjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from '../src/config.js';
import { pool, query } from '../src/db.js';
import { generateTotpSecret, encryptSecret, otpauthUrl } from '../src/totp.js';
import { seedAll } from './seed-lib.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ddl = readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
for (const stmt of ddl.split(';')) {
  const s = stmt.trim();
  if (s) await query(s, []);
}

const printed = await seedAll({
  hash: p => bcrypt.hash(p, 10),
  newTotp: () => { const s = generateTotpSecret(); return { secret: s, cipher: encryptSecret(s) }; }
});

console.log(`种子数据已写入数据库 ${config.db.database}：2 所学校 / 9 个账号 / 演示内容`);
console.log('\n========== 管理员 TOTP 绑定（仅本次展示，请立即绑定） ==========');
for (const a of printed.admins) {
  console.log(`\n[${a.email}]`);
  console.log(`  密钥(手输): ${a.secret}`);
  console.log(`  otpauth:    ${otpauthUrl(a.email, a.secret)}`);
}
console.log('\n打开微信「腾讯身份验证器」小程序 → 添加令牌 → 手动输入密钥完成绑定。');
await pool.end();
