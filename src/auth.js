'use strict';

const crypto = require('node:crypto');
const config = require('./config');

const COOKIE_NAME = 'araz_admin';
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const SCRYPT_KEYLEN = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 256) {
    return false;
  }
  if (config.adminPasswordHash) {
    const parts = config.adminPasswordHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    if (salt.length !== 16 || expected.length !== SCRYPT_KEYLEN) return false;
    const actual = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
    return crypto.timingSafeEqual(actual, expected);
  }
  // Düz şifre karşılaştırması da sabit zamanlı yapılır; hash kullanımı önerilir.
  const a = crypto.createHash('sha256').update(password).digest();
  const b = crypto.createHash('sha256').update(config.adminPassword).digest();
  return crypto.timingSafeEqual(a, b);
}

function createSessionToken(epoch = 1) {
  const payload = Buffer.from(
    JSON.stringify({ v: 1, ep: epoch, exp: Date.now() + SESSION_TTL_SECONDS * 1000 })
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function verifySessionToken(token) {
  if (typeof token !== 'string' || token.length < 10 || token.length > 512) return null;
  const separator = token.indexOf('.');
  if (separator < 1) return null;
  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  const expected = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(payload)
    .digest('base64url');
  const given = Buffer.from(signature);
  const want = Buffer.from(expected);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.v !== 1 || typeof data.exp !== 'number' || data.exp <= Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(header) {
  const cookies = Object.create(null);
  if (!header) return cookies;
  for (const pair of header.split(';')) {
    const index = pair.indexOf('=');
    if (index < 1) continue;
    cookies[pair.slice(0, index).trim()] = pair.slice(index + 1).trim();
  }
  return cookies;
}

function setSessionCookie(res, token) {
  const parts = [
    `${COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${SESSION_TTL_SECONDS}`
  ];
  if (config.cookieSecure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.append('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}

// Basit kaba kuvvet kilidi: IP başına 10 dakikada 8 hatalı denemeden sonra kilit.
const MAX_FAILURES = 8;
const LOCK_MS = 10 * 60 * 1000;
const attempts = new Map();

function throttleState(ip) {
  const record = attempts.get(ip);
  if (!record) return { blocked: false };
  if (record.lockedUntil && record.lockedUntil > Date.now()) {
    return { blocked: true, retryAfter: Math.ceil((record.lockedUntil - Date.now()) / 1000) };
  }
  if (record.lockedUntil && record.lockedUntil <= Date.now()) {
    attempts.delete(ip);
  }
  return { blocked: false };
}

function recordFailure(ip) {
  const record = attempts.get(ip) || { failures: 0, lockedUntil: 0 };
  record.failures += 1;
  if (record.failures >= MAX_FAILURES) {
    record.lockedUntil = Date.now() + LOCK_MS;
  }
  attempts.set(ip, record);
}

function resetFailures(ip) {
  attempts.delete(ip);
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of attempts) {
    if (record.lockedUntil && record.lockedUntil <= now) attempts.delete(ip);
  }
}, 60 * 1000).unref();

function csrfGuard(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.get('x-araz-csrf') !== '1') {
    return res.status(403).json({ error: 'İstek doğrulanamadı (CSRF).' });
  }
  const origin = req.get('origin');
  if (origin) {
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch {
      return res.status(403).json({ error: 'Geçersiz istek kaynağı.' });
    }
    if (originHost !== req.get('host')) {
      return res.status(403).json({ error: 'İstek kaynağı uyuşmuyor.' });
    }
  }
  next();
}

module.exports = {
  COOKIE_NAME,
  hashPassword,
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  setSessionCookie,
  clearSessionCookie,
  throttleState,
  recordFailure,
  resetFailures,
  parseCookies,
  csrfGuard
};
