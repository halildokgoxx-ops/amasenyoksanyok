'use strict';

// Key sistemi saf yardımcıları: üretim, normalize, durum ve kalan süre hesabı.
// Veritabanına dokunmaz; routes/db bu modülü kullanır.

const crypto = require('node:crypto');

const KEY_PREFIX = 'ARAZ';
// 0/O ve 1/I/L karışmasın diye bu harfler alfabede yok.
const KEY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const KEY_GROUPS = 4;
const KEY_GROUP_SIZE = 5;
const MAX_DURATION_DAYS = 3650;
const MAX_KEY_COUNT = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

function generateKey() {
  const groups = [];
  for (let group = 0; group < KEY_GROUPS; group += 1) {
    let chunk = '';
    for (let index = 0; index < KEY_GROUP_SIZE; index += 1) {
      chunk += KEY_ALPHABET[crypto.randomInt(KEY_ALPHABET.length)];
    }
    groups.push(chunk);
  }
  return `${KEY_PREFIX}-${groups.join('-')}`;
}

function normalizeKey(input) {
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned.startsWith(KEY_PREFIX)) return null;
  const body = cleaned.slice(KEY_PREFIX.length).replace(/-/g, '');
  if (body.length !== KEY_GROUPS * KEY_GROUP_SIZE) return null;
  for (const char of body) {
    if (!KEY_ALPHABET.includes(char)) return null;
  }
  const groups = [];
  for (let index = 0; index < body.length; index += KEY_GROUP_SIZE) {
    groups.push(body.slice(index, index + KEY_GROUP_SIZE));
  }
  return `${KEY_PREFIX}-${groups.join('-')}`;
}

function parseDurationDays(value, fallback = null) {
  if (value === undefined || value === null) return fallback;
  const raw = typeof value === 'number' ? value : String(value).trim();
  if (raw === '') return null;
  const number = Number(raw);
  if (!Number.isInteger(number) || number < 0 || number > MAX_DURATION_DAYS) return null;
  return number;
}

function durationLabel(days) {
  if (days === 0) return 'Ömür boyu';
  return days === 1 ? '1 gün' : `${days} gün`;
}

function keyStatus(doc, now = Date.now()) {
  if (doc.cancelledAt) return 'cancelled';
  if (doc.expiresAt && new Date(doc.expiresAt).getTime() <= now) return 'expired';
  if (!doc.activatedAt) return 'unused';
  return 'active';
}

// null = sınırsız (ömür boyu); 0 = süresi bitti.
function remainingSeconds(doc, now = Date.now()) {
  const status = keyStatus(doc, now);
  if (status === 'cancelled' || status === 'expired') return 0;
  if (!doc.activatedAt) return doc.durationDays > 0 ? doc.durationDays * 86400 : null;
  if (!doc.expiresAt) return null;
  return Math.max(0, Math.ceil((new Date(doc.expiresAt).getTime() - now) / 1000));
}

function statusFilter(status, now = new Date()) {
  switch (status) {
    case 'unused':
      return { activatedAt: null, cancelledAt: null };
    case 'active':
      return {
        cancelledAt: null,
        activatedAt: { $ne: null },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }]
      };
    case 'expired':
      return { cancelledAt: null, expiresAt: { $lte: now } };
    case 'cancelled':
      return { cancelledAt: { $ne: null } };
    default:
      return {};
  }
}

function optionalText(value, max) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > max ? null : trimmed;
}

function validateKeyCreate(body) {
  if (!body || typeof body !== 'object') {
    return { errors: ['Geçersiz istek gövdesi.'], value: null };
  }
  const errors = [];

  const productId =
    typeof body.productId === 'string' && /^[a-f0-9]{24}$/i.test(body.productId)
      ? body.productId
      : null;
  if (!productId) errors.push('Ürün seçilmeli.');

  const durationDays = parseDurationDays(body.durationDays, 30);
  if (durationDays === null) {
    errors.push(`Süre 0-${MAX_DURATION_DAYS} gün arasında tam sayı olmalı (0 = ömür boyu).`);
  }

  const rawCount =
    body.count === undefined || body.count === null || body.count === '' ? 1 : Number(body.count);
  if (!Number.isInteger(rawCount) || rawCount < 1 || rawCount > MAX_KEY_COUNT) {
    errors.push(`Adet 1-${MAX_KEY_COUNT} arasında olmalı.`);
  }

  const alias = optionalText(body.alias, 40);
  if (alias === null) errors.push('Alias en fazla 40 karakter olabilir.');

  const note = optionalText(body.note, 120);
  if (note === null) errors.push('Not en fazla 120 karakter olabilir.');

  const hwidLocked = body.hwidLocked === undefined ? true : Boolean(body.hwidLocked);

  if (errors.length > 0) return { errors, value: null };
  return {
    errors: [],
    value: { productId, durationDays, count: rawCount, alias, note, hwidLocked }
  };
}

function validateKeyUpdate(body) {
  if (!body || typeof body !== 'object') {
    return { errors: ['Geçersiz istek gövdesi.'], value: null };
  }
  const errors = [];
  const value = {};

  if (body.durationDays !== undefined) {
    const durationDays = parseDurationDays(body.durationDays, null);
    if (durationDays === null) {
      errors.push(`Süre 0-${MAX_DURATION_DAYS} gün arasında tam sayı olmalı (0 = ömür boyu).`);
    } else {
      value.durationDays = durationDays;
    }
  }

  if (body.alias !== undefined) {
    const alias = optionalText(body.alias, 40);
    if (alias === null) errors.push('Alias en fazla 40 karakter olabilir.');
    else value.alias = alias;
  }

  if (body.note !== undefined) {
    const note = optionalText(body.note, 120);
    if (note === null) errors.push('Not en fazla 120 karakter olabilir.');
    else value.note = note;
  }

  if (body.hwidLocked !== undefined) value.hwidLocked = Boolean(body.hwidLocked);

  if (errors.length > 0) return { errors, value: null };
  if (Object.keys(value).length === 0) {
    return { errors: ['Güncellenecek alan yok.'], value: null };
  }
  return { errors: [], value };
}

function validateKeyLookup(body) {
  if (!body || typeof body !== 'object') {
    return { errors: ['Geçersiz istek gövdesi.'], value: null };
  }
  const errors = [];

  const key = normalizeKey(body.key);
  if (!key) errors.push('Key biçimi geçersiz (ARAZ-XXXXX-XXXXX-XXXXX-XXXXX).');

  let hwid = '';
  if (body.hwid !== undefined && body.hwid !== null && body.hwid !== '') {
    if (
      typeof body.hwid !== 'string' ||
      body.hwid.length < 6 ||
      body.hwid.length > 128 ||
      !/^[A-Za-z0-9._:-]+$/.test(body.hwid)
    ) {
      errors.push('hwid 6-128 karakter olmalı; harf, rakam, nokta, tire, alt çizgi ve iki nokta kullanılabilir.');
    } else {
      hwid = body.hwid;
    }
  }

  let product = '';
  if (body.product !== undefined && body.product !== null && body.product !== '') {
    if (typeof body.product !== 'string' || !/^[a-z0-9-]{2,64}$/.test(body.product)) {
      errors.push('Ürün kimliği geçersiz.');
    } else {
      product = body.product;
    }
  }

  if (errors.length > 0) return { errors, value: null };
  return { errors: [], value: { key, hwid, product } };
}

function serializeKey(doc, now = Date.now()) {
  return {
    id: String(doc._id),
    key: doc.key,
    productId: doc.productId ? String(doc.productId) : null,
    productSlug: doc.productSlug || '',
    productName: doc.productName || '',
    game: doc.game || '',
    kind: doc.kind || '',
    alias: doc.alias || '',
    note: doc.note || '',
    durationDays: doc.durationDays,
    durationLabel: durationLabel(doc.durationDays),
    status: keyStatus(doc, now),
    remainingSeconds: remainingSeconds(doc, now),
    hwidLocked: Boolean(doc.hwidLocked),
    hwid: doc.hwid || '',
    hwidResetAt: doc.hwidResetAt || null,
    activationCount: doc.activationCount || 0,
    activatedAt: doc.activatedAt || null,
    expiresAt: doc.expiresAt || null,
    cancelledAt: doc.cancelledAt || null,
    cancelReason: doc.cancelReason || '',
    lastCheckAt: doc.lastCheckAt || null,
    lastIp: doc.lastIp || '',
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null
  };
}

// Hile istemcilerine dönen yanıt: kalan süre ve ürün bilgisi dahil.
function checkPayload(doc) {
  return {
    valid: true,
    status: keyStatus(doc),
    product: { slug: doc.productSlug || '', name: doc.productName || '' },
    plan: { durationDays: doc.durationDays, label: durationLabel(doc.durationDays) },
    hwidLocked: Boolean(doc.hwidLocked),
    activatedAt: doc.activatedAt || null,
    expiresAt: doc.expiresAt || null,
    remainingSeconds: remainingSeconds(doc),
    checkedAt: new Date()
  };
}

module.exports = {
  DAY_MS,
  MAX_DURATION_DAYS,
  generateKey,
  normalizeKey,
  parseDurationDays,
  durationLabel,
  keyStatus,
  remainingSeconds,
  statusFilter,
  validateKeyCreate,
  validateKeyUpdate,
  validateKeyLookup,
  serializeKey,
  checkPayload
};
