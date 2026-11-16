import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT || 3000),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'campus_app',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'campus_net'
  },
  uploadsDir: process.env.UPLOADS_DIR || './uploads',
  uploadQuota: Number(process.env.UPLOAD_QUOTA_BYTES || 2147483648),
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS || 7),
  totpEncKey: process.env.TOTP_ENC_KEY || ''
};
