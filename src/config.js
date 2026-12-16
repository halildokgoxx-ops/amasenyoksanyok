'use strict';

const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

function fail(message) {
  console.error(`[config] ${message}`);
  process.exit(1);
}

function required(name, minLength) {
  const value = (process.env[name] || '').trim();
  if (value.length < minLength) {
    fail(`${name} eksik veya çok kısa (en az ${minLength} karakter). .env dosyasını kontrol edin.`);
  }
  return value;
}

const port = Number(process.env.PORT);

const config = {
  mongoUri: required('MONGODB_URI', 10),
  sessionSecret: required('SESSION_SECRET', 32),
  adminPassword: (process.env.ADMIN_PASSWORD || '').trim(),
  adminPasswordHash: (process.env.ADMIN_PASSWORD_HASH || '').trim(),
  discordInvite: (process.env.DISCORD_INVITE || '').trim(),
  port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 3000,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  trustProxy: process.env.TRUST_PROXY === 'true',
  seedDemo: process.env.SEED_DEMO === 'true',
  adminPath: '/yoksunuz',
  publicDir: path.join(__dirname, '..', 'public'),
  viewsDir: path.join(__dirname, '..', 'views'),
  uploadsDir: path.join(__dirname, '..', 'public', 'uploads')
};

if (!config.adminPassword && !config.adminPasswordHash) {
  fail('ADMIN_PASSWORD veya ADMIN_PASSWORD_HASH tanımlı değil.');
}

module.exports = config;
