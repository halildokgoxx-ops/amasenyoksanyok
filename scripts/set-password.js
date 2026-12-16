'use strict';

// Kullanım: npm run set-password -- "YeniGucluSifre"
// .env içindeki ADMIN_PASSWORD satırını kaldırır, ADMIN_PASSWORD_HASH yazar.

const fs = require('node:fs');
const path = require('node:path');
const { hashPassword } = require('../src/auth');

const password = process.argv[2];
if (!password || password.length < 8 || password.length > 128) {
  console.error('Kullanım: npm run set-password -- "YeniGucluSifre" (8-128 karakter)');
  process.exit(1);
}

const envPath = path.join(__dirname, '..', '.env');
if (!fs.existsSync(envPath)) {
  console.error('.env bulunamadı. Önce .env.example dosyasını kopyalayın.');
  process.exit(1);
}

const hash = hashPassword(password);
const lines = fs
  .readFileSync(envPath, 'utf8')
  .split(/\r?\n/)
  .filter((line) => !/^\s*ADMIN_PASSWORD(_HASH)?\s*=/.test(line));

while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
lines.push(`ADMIN_PASSWORD_HASH=${hash}`, '');
fs.writeFileSync(envPath, lines.join('\n'), 'utf8');

console.log('ADMIN_PASSWORD_HASH .env dosyasına yazıldı. Sunucuyu yeniden başlatın.');
