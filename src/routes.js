'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const express = require('express');
const { ObjectId } = require('mongodb');
const config = require('./config');
const { PRODUCTS, SETTINGS, KEYS, KEY_LOGS } = require('./db');
const {
  DAY_MS,
  generateKey,
  durationLabel,
  keyStatus,
  statusFilter,
  validateKeyCreate,
  validateKeyUpdate,
  validateKeyLookup,
  serializeKey,
  checkPayload
} = require('./keys');

const {
  slugify,
  validateProduct,
  validateSettings,
  publicProduct,
  adminProduct,
  publicSettings,
  PRODUCT_KINDS
} = require('./store');
const {
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  setSessionCookie,
  clearSessionCookie,
  throttleState,
  recordFailure,
  resetFailures,
  parseCookies,
  csrfGuard,
  COOKIE_NAME
} = require('./auth');
const { createLicenseApi } = require('./license');

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const IMAGE_SIGNATURES = [
  { ext: 'jpg', match: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', match: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  {
    ext: 'webp',
    match: (b) =>
      b.subarray(0, 4).toString('ascii') === 'RIFF' &&
      b.subarray(8, 12).toString('ascii') === 'WEBP'
  }
];

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function isObjectId(value) {
  return typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value) && ObjectId.isValid(value);
}

async function removeUploadedImage(imagePath) {
  if (typeof imagePath !== 'string' || !imagePath.startsWith('/uploads/')) return;
  const fileName = path.basename(imagePath);
  if (!/^[a-z0-9-]+\.(jpg|jpeg|png|webp)$/i.test(fileName)) return;
  await fs.unlink(path.join(config.uploadsDir, fileName)).catch(() => {});
}

async function uniqueSlug(db, base, excludeId) {
  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const candidate = attempt === 1 ? base : `${base}-${attempt}`;
    const filter = { slug: candidate };
    if (excludeId) filter._id = { $ne: excludeId };
    const exists = await db.collection(PRODUCTS).findOne(filter, { projection: { _id: 1 } });
    if (!exists) return candidate;
  }
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

function decodeImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return { error: 'Görsel verisi eksik.' };
  const match = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) return { error: 'Yalnızca PNG, JPG veya WEBP görseller yüklenebilir.' };
  const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    return { error: 'Görsel boyutu 4 MB sınırını aşıyor.' };
  }
  const signature = IMAGE_SIGNATURES.find((entry) => entry.match(buffer));
  if (!signature) return { error: 'Dosya içeriği geçerli bir görsel değil.' };
  return { buffer, signature };
}

function buildRouter(db) {
  const router = express.Router();
  const products = () => db.collection(PRODUCTS);
  const settings = () => db.collection(SETTINGS);
  const keys = () => db.collection(KEYS);
  const keyLogs = () => db.collection(KEY_LOGS);
  const licenseApi = createLicenseApi(db);

  // Hile istemcisi lisans uclari: /api/auth, /api/verify, /api/health.
  // Admin ucu yoktur; anahtar yonetimi paneldedir (/yoksunuz).
  router.post('/auth', asyncHandler(licenseApi.auth));
  router.post('/verify', asyncHandler(licenseApi.verify));
  router.get('/health', licenseApi.health);

  async function writeKeyLog(entry) {
    try {
      await keyLogs().insertOne({ ...entry, at: new Date() });
    } catch (error) {
      console.error('[keys] log kaydı yazılamadı:', error.message);
    }
  }

  // Aynı key için saatte bir kez eşleşme kaydı düşülür; saldırganın log'u doldurmasını engeller.
  async function logHwidMismatch(doc, hwid, ip) {
    try {
      const recent = await keyLogs().findOne({
        keyId: String(doc._id),
        action: 'hwid_mismatch',
        at: { $gte: new Date(Date.now() - 60 * 60 * 1000) }
      });
      if (recent) return;
    } catch (error) {
      console.error('[keys] eşleşme kontrolü yapılamadı:', error.message);
      return;
    }
    await writeKeyLog({
      actor: 'system',
      action: 'hwid_mismatch',
      keyId: String(doc._id),
      detail: `hwid=${String(hwid || '').slice(0, 16)} ip=${ip}`
    });
  }

  function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function buildKeyScope(query) {
    const base = [];
    const productId = typeof query.productId === 'string' ? query.productId : '';
    if (isObjectId(productId)) base.push({ productId: new ObjectId(productId) });
    const q = typeof query.q === 'string' ? query.q.trim().slice(0, 80) : '';
    if (q) {
      const pattern = new RegExp(escapeRegex(q), 'i');
      base.push({
        $or: [{ key: pattern }, { alias: pattern }, { note: pattern }, { hwid: pattern }]
      });
    }
    const kind =
      typeof query.kind === 'string' && PRODUCT_KINDS.includes(query.kind) ? query.kind : '';
    if (kind) base.push({ kind });
    const status =
      typeof query.status === 'string' && ['unused', 'active', 'expired', 'cancelled'].includes(query.status)
        ? query.status
        : '';
    const conditions = [...base];
    if (status) conditions.push(statusFilter(status));
    return { base, conditions, status, q };
  }

  async function keyCounts(baseConditions) {
    const now = new Date();
    const scope = baseConditions.length ? { $and: baseConditions } : {};
    const statuses = ['unused', 'active', 'expired', 'cancelled'];
    const results = await Promise.all(
      statuses.map((status) => keys().countDocuments({ ...scope, ...statusFilter(status, now) }))
    );
    const counts = {};
    statuses.forEach((status, index) => {
      counts[status] = results[index];
    });
    counts.total = results.reduce((sum, value) => sum + value, 0);
    return counts;
  }

  async function keyCountsByProduct() {
    const now = new Date();
    const rows = await keys()
      .aggregate([
        {
          $group: {
            _id: '$productId',
            total: { $sum: 1 },
            unused: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$activatedAt', null] }, { $eq: ['$cancelledAt', null] }] },
                  1,
                  0
                ]
              }
            },
            cancelled: { $sum: { $cond: [{ $ne: ['$cancelledAt', null] }, 1, 0] } },
            expired: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$cancelledAt', null] },
                      { $ne: ['$expiresAt', null] },
                      { $lte: ['$expiresAt', now] }
                    ]
                  },
                  1,
                  0
                ]
              }
            }
          }
        }
      ])
      .toArray();
    const map = new Map();
    for (const row of rows) {
      if (!row._id) continue;
      map.set(String(row._id), {
        total: row.total,
        unused: row.unused,
        cancelled: row.cancelled,
        expired: row.expired,
        active: Math.max(0, row.total - row.unused - row.cancelled - row.expired)
      });
    }
    return map;
  }

  // Hile istemcileri için IP başına dakikalık istek sınırı; kaba kuvvetle key denemeyi yavaşlatır.
  const RATE_WINDOW_MS = 60 * 1000;
  const RATE_LIMIT_MAX = 60;
  const RATE_FAILED_MAX = 15;
  const rateBuckets = new Map();

  function rateLimit(ip) {
    const now = Date.now();
    let bucket = rateBuckets.get(ip);
    if (!bucket || now - bucket.start >= RATE_WINDOW_MS) {
      bucket = { start: now, used: 0, failed: 0 };
      rateBuckets.set(ip, bucket);
    }
    bucket.used += 1;
    if (bucket.used > RATE_LIMIT_MAX || bucket.failed > RATE_FAILED_MAX) {
      return {
        limited: true,
        retryAfter: Math.max(1, Math.ceil((bucket.start + RATE_WINDOW_MS - now) / 1000))
      };
    }
    return { limited: false };
  }

  function markRateFailure(ip) {
    const bucket = rateBuckets.get(ip);
    if (bucket) bucket.failed += 1;
  }

  setInterval(() => {
    const now = Date.now();
    for (const [ip, bucket] of rateBuckets) {
      if (now - bucket.start >= RATE_WINDOW_MS) rateBuckets.delete(ip);
    }
  }, 5 * 60 * 1000).unref();


  async function getSessionEpoch() {
    const doc = await settings().findOne(
      { _id: 'site' },
      { projection: { sessionEpoch: 1 } }
    );
    return doc && Number.isInteger(doc.sessionEpoch) ? doc.sessionEpoch : 1;
  }

  const adminOnly = asyncHandler(async (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    const payload = verifySessionToken(cookies[COOKIE_NAME]);
    if (!payload) {
      return res.status(401).json({ error: 'Oturum geçersiz veya süresi doldu.' });
    }
    const epoch = await getSessionEpoch();
    if (payload.ep !== epoch) {
      return res.status(401).json({ error: 'Oturum sonlandırıldı. Yeniden giriş yap.' });
    }
    req.admin = payload;
    next();
  });

  router.get(
    '/store',
    asyncHandler(async (req, res) => {
      const [settingsDoc, productDocs, categoryRows] = await Promise.all([
        settings().findOne({ _id: 'site' }),
        products().find({ hidden: { $ne: true } }).sort({ featured: -1, createdAt: -1 }).toArray(),
        products()
          .aggregate([
            { $match: { hidden: { $ne: true } } },
            { $group: { _id: '$category', count: { $sum: 1 } } },
            { $sort: { count: -1, _id: 1 } }
          ])
          .toArray()
      ]);
      if (!settingsDoc) return res.status(503).json({ error: 'Mağaza ayarları henüz hazır değil.' });
      res.json({
        settings: publicSettings(settingsDoc),
        products: productDocs.map(publicProduct),
        categories: categoryRows.map((row) => ({ name: row._id, count: row.count }))
      });
    })
  );

  // ---- Hile istemci API'si: key doğrulama ve müşteri HWID sıfırlama ----

  router.post(
    '/keys/validate',
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const ip = req.ip || '';
      const hit = rateLimit(ip);
      if (hit.limited) {
        res.set('Retry-After', String(hit.retryAfter));
        return res.status(429).json({ valid: false, reason: 'rate_limited', retryAfter: hit.retryAfter });
      }

      const { errors, value } = validateKeyLookup(req.body);
      if (!value) return res.status(400).json({ valid: false, reason: 'invalid_request', errors });

      const doc = await keys().findOne({ key: value.key });
      if (!doc) {
        markRateFailure(ip);
        return res.json({ valid: false, reason: 'not_found' });
      }

      const now = new Date();
      const status = keyStatus(doc, now.getTime());
      if (status === 'cancelled') {
        return res.json({ valid: false, reason: 'cancelled', status });
      }
      if (status === 'expired') {
        return res.json({ valid: false, reason: 'expired', status, expiresAt: doc.expiresAt });
      }
      if (value.product && value.product !== doc.productSlug) {
        markRateFailure(ip);
        return res.json({
          valid: false,
          reason: 'product_mismatch',
          product: { slug: doc.productSlug, name: doc.productName }
        });
      }

      if (doc.hwidLocked) {
        if (!value.hwid) {
          markRateFailure(ip);
          return res.json({ valid: false, reason: 'hwid_required' });
        }
        if (doc.hwid && doc.hwid !== value.hwid) {
          markRateFailure(ip);
          await logHwidMismatch(doc, value.hwid, ip);
          return res.json({ valid: false, reason: 'hwid_mismatch', hwidLocked: true });
        }
      }

      // Aktivasyon ve HWID kilidi tek koşullu güncellemeyle yazılır; iki istemci aynı anda
      // ilk giriş yaparsa yalnızca biri kilidi alır.
      const activates = !doc.activatedAt;
      const binds = doc.hwidLocked && !doc.hwid && Boolean(value.hwid);
      const filter = { _id: doc._id };
      if (activates) filter.activatedAt = null;
      if (binds) filter.hwid = { $in: ['', null] };

      const update = {
        $set: {
          lastCheckAt: now,
          lastIp: ip,
          updatedAt: now,
          ...(binds ? { hwid: value.hwid } : {}),
          ...(activates
            ? {
                activatedAt: now,
                expiresAt:
                  doc.durationDays > 0 ? new Date(now.getTime() + doc.durationDays * DAY_MS) : null
              }
            : {})
        },
        ...(activates ? { $inc: { activationCount: 1 } } : {})
      };

      let current = await keys().findOneAndUpdate(filter, update, { returnDocument: 'after' });
      if (!current) {
        const fresh = await keys().findOne({ _id: doc._id });
        if (!fresh) {
          markRateFailure(ip);
          return res.json({ valid: false, reason: 'not_found' });
        }
        if (fresh.hwid && value.hwid && fresh.hwid !== value.hwid) {
          markRateFailure(ip);
          await logHwidMismatch(fresh, value.hwid, ip);
          return res.json({ valid: false, reason: 'hwid_mismatch', hwidLocked: Boolean(fresh.hwidLocked) });
        }
        current = fresh;
      } else if (activates) {
        await writeKeyLog({
          actor: 'system',
          action: 'activate',
          keyId: String(doc._id),
          detail: `hwid=${String(value.hwid || '').slice(0, 16)} ip=${ip}`
        });
      }

      res.json(checkPayload(current));
    })
  );

  router.post(
    '/keys/reset-hwid',
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const ip = req.ip || '';
      const hit = rateLimit(ip);
      if (hit.limited) {
        res.set('Retry-After', String(hit.retryAfter));
        return res.status(429).json({ ok: false, reason: 'rate_limited', retryAfter: hit.retryAfter });
      }

      const { errors, value } = validateKeyLookup({ key: req.body?.key });
      if (!value) return res.status(400).json({ ok: false, reason: 'invalid_request', errors });

      const doc = await keys().findOne({ key: value.key });
      if (!doc) {
        markRateFailure(ip);
        return res.json({ ok: false, reason: 'not_found' });
      }
      const now = new Date();
      const status = keyStatus(doc, now.getTime());
      if (status === 'cancelled') return res.json({ ok: false, reason: 'cancelled', status });
      if (status === 'expired') return res.json({ ok: false, reason: 'expired', status });

      const cooldownMs = 24 * 60 * 60 * 1000;
      if (doc.hwidResetAt) {
        const lastReset = new Date(doc.hwidResetAt).getTime();
        const nextResetAt = new Date(lastReset + cooldownMs);
        if (now.getTime() < nextResetAt.getTime()) {
          return res.json({ ok: false, reason: 'cooldown', nextResetAt });
        }
      }

      await keys().updateOne(
        { _id: doc._id },
        { $set: { hwid: '', hwidResetAt: now, updatedAt: now } }
      );
      await writeKeyLog({
        actor: 'customer',
        action: 'hwid_reset',
        keyId: String(doc._id),
        detail: `ip=${ip}`
      });
      res.json({ ok: true, nextResetAt: new Date(now.getTime() + cooldownMs) });
    })
  );

  router.post(
    '/admin/login',
    csrfGuard,
    asyncHandler(async (req, res) => {
      const ip = req.ip || 'bilinmeyen';
      const state = throttleState(ip);
      if (state.blocked) {
        res.set('Retry-After', String(state.retryAfter || 600));
        return res.status(429).json({
          error: `Çok fazla hatalı deneme. ${Math.ceil((state.retryAfter || 600) / 60)} dakika sonra tekrar deneyin.`
        });
      }
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!verifyPassword(password)) {
        recordFailure(ip);
        return res.status(401).json({ error: 'Şifre hatalı.' });
      }
      resetFailures(ip);
      setSessionCookie(res, createSessionToken(await getSessionEpoch()));
      res.json({ ok: true });
    })
  );

  router.post(
    '/admin/logout',
    csrfGuard,
    asyncHandler(async (req, res) => {
      await settings().updateOne({ _id: 'site' }, { $inc: { sessionEpoch: 1 } });
      clearSessionCookie(res);
      res.json({ ok: true });
    })
  );

  router.get(
    '/admin/session',
    asyncHandler(async (req, res) => {
      const cookies = parseCookies(req.headers.cookie);
      const payload = verifySessionToken(cookies[COOKIE_NAME]);
      const epoch = await getSessionEpoch();
      res.json({ authenticated: Boolean(payload && payload.ep === epoch) });
    })
  );

  router.get(
    '/admin/products',
    adminOnly,
    asyncHandler(async (req, res) => {
      const [docs, stats] = await Promise.all([
        products().find().sort({ createdAt: -1 }).toArray(),
        keyCountsByProduct()
      ]);
      res.json({
        products: docs.map((doc) => ({
          ...adminProduct(doc),
          keyStats: stats.get(String(doc._id)) || {
            total: 0,
            active: 0,
            unused: 0,
            expired: 0,
            cancelled: 0
          }
        }))
      });
    })
  );

  router.get(
    '/admin/settings',
    adminOnly,
    asyncHandler(async (req, res) => {
      const doc = await settings().findOne({ _id: 'site' });
      if (!doc) return res.status(503).json({ error: 'Ayarlar bulunamadı.' });
      res.json({ settings: publicSettings(doc) });
    })
  );

  router.post(
    '/admin/products',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      const { errors, value } = validateProduct(req.body);
      if (!value) return res.status(400).json({ errors });
      const now = new Date();
      const doc = {
        ...value,
        slug: await uniqueSlug(db, slugify(value.name)),
        createdAt: now,
        updatedAt: now
      };
      const result = await products().insertOne(doc);
      res.status(201).json({ product: adminProduct({ ...doc, _id: result.insertedId }) });
    })
  );

  router.put(
    '/admin/products/:id',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      if (!isObjectId(req.params.id)) return res.status(400).json({ error: 'Geçersiz ürün kimliği.' });
      const id = new ObjectId(req.params.id);
      const existing = await products().findOne({ _id: id });
      if (!existing) return res.status(404).json({ error: 'Ürün bulunamadı.' });

      const { errors, value } = validateProduct(req.body);
      if (!value) return res.status(400).json({ errors });

      const slug =
        value.name === existing.name
          ? existing.slug
          : await uniqueSlug(db, slugify(value.name), id);
      await products().updateOne(
        { _id: id },
        { $set: { ...value, slug, updatedAt: new Date() } }
      );
      if (existing.image && existing.image !== value.image) {
        await removeUploadedImage(existing.image);
      }
      const updated = await products().findOne({ _id: id });
      res.json({ product: adminProduct(updated) });
    })
  );

  router.patch(
    '/admin/products/:id',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      if (!isObjectId(req.params.id)) return res.status(400).json({ error: 'Geçersiz ürün kimliği.' });
      const id = new ObjectId(req.params.id);
      const patch = {};
      for (const key of ['hidden', 'featured', 'inStock']) {
        if (typeof req.body?.[key] === 'boolean') patch[key] = req.body[key];
      }
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ error: 'Güncellenecek alan yok.' });
      }
      patch.updatedAt = new Date();
      const result = await products().findOneAndUpdate(
        { _id: id },
        { $set: patch },
        { returnDocument: 'after' }
      );
      if (!result) return res.status(404).json({ error: 'Ürün bulunamadı.' });
      res.json({ product: adminProduct(result) });
    })
  );

  router.delete(
    '/admin/products/:id',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      if (!isObjectId(req.params.id)) return res.status(400).json({ error: 'Geçersiz ürün kimliği.' });
      const result = await products().findOneAndDelete({ _id: new ObjectId(req.params.id) });
      if (!result) return res.status(404).json({ error: 'Ürün bulunamadı.' });
      await removeUploadedImage(result.image);
      res.json({ ok: true });
    })
  );

  router.get(
    '/admin/keys',
    adminOnly,
    asyncHandler(async (req, res) => {
      const { base, conditions } = buildKeyScope(req.query);
      const limitRaw = Number(req.query.limit);
      const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 1000) : 500;
      const filter = conditions.length ? { $and: conditions } : {};
      const [docs, counts] = await Promise.all([
        keys().find(filter).sort({ createdAt: -1 }).limit(limit).toArray(),
        keyCounts(base)
      ]);
      res.json({ keys: docs.map((doc) => serializeKey(doc)), counts });
    })
  );

  router.get(
    '/admin/keys/logs',
    adminOnly,
    asyncHandler(async (req, res) => {
      const limitRaw = Number(req.query.limit);
      const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 20;
      const docs = await keyLogs().find().sort({ at: -1 }).limit(limit).toArray();
      const ids = docs
        .map((doc) => (isObjectId(String(doc.keyId || '')) ? new ObjectId(doc.keyId) : null))
        .filter(Boolean);
      const keyDocs = ids.length
        ? await keys()
            .find({ _id: { $in: ids } }, { projection: { key: 1, productName: 1 } })
            .toArray()
        : [];
      const keyMap = new Map(keyDocs.map((doc) => [String(doc._id), doc]));
      res.json({
        logs: docs.map((doc) => {
          const keyDoc = keyMap.get(String(doc.keyId || ''));
          return {
            id: String(doc._id),
            actor: doc.actor || '',
            action: doc.action || '',
            key: keyDoc ? keyDoc.key : '',
            productName: keyDoc ? keyDoc.productName || '' : '',
            detail: doc.detail || '',
            at: doc.at
          };
        })
      });
    })
  );

  router.get(
    '/admin/keys/export',
    adminOnly,
    asyncHandler(async (req, res) => {
      const { conditions } = buildKeyScope(req.query);
      const filter = conditions.length ? { $and: conditions } : {};
      const docs = await keys().find(filter).sort({ createdAt: -1 }).limit(10000).toArray();
      const statusLabels = {
        unused: 'Kullanılmamış',
        active: 'Aktif',
        expired: 'Süresi doldu',
        cancelled: 'İptal'
      };
      const fmt = (value) => (value ? new Date(value).toISOString() : '');
      const cell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const header = [
        'Key',
        'Ürün',
        'Alias',
        'Süre (gün)',
        'Durum',
        'Aktivasyon',
        'Bitiş',
        'Kalan (sn)',
        'HWID',
        'Son IP',
        'Son kontrol',
        'Not',
        'Oluşturma'
      ];
      const lines = [header.map(cell).join(';')];
      for (const doc of docs) {
        const item = serializeKey(doc);
        lines.push(
          [
            item.key,
            item.productName,
            item.alias,
            item.durationDays === 0 ? 'Ömür boyu' : item.durationDays,
            statusLabels[item.status] || item.status,
            fmt(item.activatedAt),
            fmt(item.expiresAt),
            item.remainingSeconds === null ? '' : item.remainingSeconds,
            item.hwid,
            item.lastIp,
            fmt(item.lastCheckAt),
            item.note,
            fmt(item.createdAt)
          ]
            .map(cell)
            .join(';')
        );
      }
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="araz-keys-${Date.now()}.csv"`);
      res.send(`\uFEFF${lines.join('\r\n')}`);
    })
  );

  router.post(
    '/admin/keys',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      const { errors, value } = validateKeyCreate(req.body);
      if (!value) return res.status(400).json({ errors });
      const product = await products().findOne({ _id: new ObjectId(value.productId) });
      if (!product) return res.status(404).json({ error: 'Ürün bulunamadı.' });

      const now = new Date();
      const docs = Array.from({ length: value.count }, () => ({
        key: generateKey(),
        productId: product._id,
        productSlug: product.slug,
        productName: product.name,
        game: product.category,
        kind: product.kind || 'external',
        durationDays: value.durationDays,
        hwidLocked: value.hwidLocked,
        alias: value.alias,
        note: value.note,
        activatedAt: null,
        expiresAt: null,
        cancelledAt: null,
        cancelReason: '',
        hwid: '',
        hwidResetAt: null,
        activationCount: 0,
        lastCheckAt: null,
        lastIp: '',
        createdAt: now,
        updatedAt: now
      }));

      try {
        await keys().insertMany(docs);
      } catch (error) {
        if (error.code === 11000) {
          return res.status(409).json({ error: 'Key çakışması oluştu, tekrar deneyin.' });
        }
        throw error;
      }

      const inserted = await keys().find({ key: { $in: docs.map((doc) => doc.key) } }).toArray();
      await writeKeyLog({
        actor: 'admin',
        action: 'create',
        keyId: '',
        detail: `${docs.length}x ${product.name} / ${durationLabel(value.durationDays)}`
      });
      res.status(201).json({ keys: inserted.map((doc) => serializeKey(doc)), count: inserted.length });
    })
  );

  router.put(
    '/admin/keys/:id',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      if (!isObjectId(req.params.id)) return res.status(400).json({ error: 'Geçersiz key kimliği.' });
      const id = new ObjectId(req.params.id);
      const existing = await keys().findOne({ _id: id });
      if (!existing) return res.status(404).json({ error: 'Key bulunamadı.' });

      const { errors, value } = validateKeyUpdate(req.body);
      if (!value) return res.status(400).json({ errors });

      const patch = { updatedAt: new Date() };
      if (value.durationDays !== undefined) {
        patch.durationDays = value.durationDays;
        if (existing.activatedAt) {
          patch.expiresAt =
            value.durationDays === 0
              ? null
              : new Date(new Date(existing.activatedAt).getTime() + value.durationDays * DAY_MS);
        }
      }
      if (value.alias !== undefined) patch.alias = value.alias;
      if (value.note !== undefined) patch.note = value.note;
      if (value.hwidLocked !== undefined) patch.hwidLocked = value.hwidLocked;

      await keys().updateOne({ _id: id }, { $set: patch });
      const updated = await keys().findOne({ _id: id });
      await writeKeyLog({
        actor: 'admin',
        action: 'edit',
        keyId: String(id),
        detail: `süre=${durationLabel(updated.durationDays)} hwidKilit=${updated.hwidLocked ? 'açık' : 'kapalı'}`
      });
      res.json({ key: serializeKey(updated) });
    })
  );

  router.patch(
    '/admin/keys/:id',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      if (!isObjectId(req.params.id)) return res.status(400).json({ error: 'Geçersiz key kimliği.' });
      const id = new ObjectId(req.params.id);
      const existing = await keys().findOne({ _id: id });
      if (!existing) return res.status(404).json({ error: 'Key bulunamadı.' });

      const action = typeof req.body?.action === 'string' ? req.body.action : '';
      const now = new Date();
      const patch = { updatedAt: now };
      let logDetail = '';

      switch (action) {
        case 'cancel': {
          const reason =
            typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 140) : '';
          patch.cancelledAt = now;
          patch.cancelReason = reason;
          logDetail = reason || 'sebep belirtilmedi';
          break;
        }
        case 'restore':
          patch.cancelledAt = null;
          patch.cancelReason = '';
          logDetail = 'iptal geri alındı';
          break;
        case 'reset-hwid':
          patch.hwid = '';
          patch.hwidResetAt = null;
          logDetail = existing.hwid ? 'HWID sıfırlandı' : 'HWID zaten boştu';
          break;
        case 'reset-timer':
          patch.activatedAt = now;
          patch.expiresAt =
            existing.durationDays > 0 ? new Date(now.getTime() + existing.durationDays * DAY_MS) : null;
          logDetail = `sayaç sıfırlandı (${durationLabel(existing.durationDays)})`;
          break;
        case 'extend': {
          if (existing.durationDays === 0) {
            return res.status(400).json({ error: 'Ömür boyu keyin süresi uzatılamaz.' });
          }
          const days = Number(req.body?.days);
          if (!Number.isInteger(days) || days < 1 || days > 3650) {
            return res.status(400).json({ error: 'Eklenecek gün 1-3650 arasında olmalı.' });
          }
          patch.durationDays = existing.durationDays + days;
          if (existing.activatedAt) {
            const base = existing.expiresAt
              ? Math.max(now.getTime(), new Date(existing.expiresAt).getTime())
              : now.getTime();
            patch.expiresAt = new Date(base + days * DAY_MS);
          }
          logDetail = `+${days} gün`;
          break;
        }
        default:
          return res.status(400).json({ error: 'Geçersiz işlem.' });
      }

      await keys().updateOne({ _id: id }, { $set: patch });
      const updated = await keys().findOne({ _id: id });
      await writeKeyLog({ actor: 'admin', action, keyId: String(id), detail: logDetail });
      res.json({ key: serializeKey(updated) });
    })
  );

  router.delete(
    '/admin/keys/:id',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      if (!isObjectId(req.params.id)) return res.status(400).json({ error: 'Geçersiz key kimliği.' });
      const result = await keys().findOneAndDelete({ _id: new ObjectId(req.params.id) });
      if (!result) return res.status(404).json({ error: 'Key bulunamadı.' });
      await writeKeyLog({
        actor: 'admin',
        action: 'delete',
        keyId: '',
        detail: `${result.key} (${result.productName || 'ürün yok'})`
      });
      res.json({ ok: true });
    })
  );

  router.put(
    '/admin/settings',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      const { errors, value } = validateSettings(req.body);
      if (!value) return res.status(400).json({ errors });
      await settings().updateOne({ _id: 'site' }, { $set: value }, { upsert: true });
      const doc = await settings().findOne({ _id: 'site' });
      res.json({ settings: publicSettings(doc) });
    })
  );

  router.get(
    '/admin/overview',
    adminOnly,
    asyncHandler(async (req, res) => {
      const now = new Date();
      const soon = new Date(now.getTime() + 7 * DAY_MS);
      const [all, keyTotals, perProductMap, expiringDocs] = await Promise.all([
        products()
          .find(
            {},
            { projection: { name: 1, category: 1, hidden: 1, featured: 1, createdAt: 1, updatedAt: 1 } }
          )
          .toArray(),
        keyCounts([]),
        keyCountsByProduct(),
        keys()
          .find({ cancelledAt: null, activatedAt: { $ne: null }, expiresAt: { $gt: now, $lte: soon } })
          .sort({ expiresAt: 1 })
          .limit(6)
          .toArray()
      ]);
      const categories = new Set(all.map((doc) => doc.category));
      const latest = all.reduce((max, doc) => {
        const stamp = new Date(doc.updatedAt || doc.createdAt || 0).getTime();
        return stamp > max ? stamp : max;
      }, 0);
      res.json({
        overview: {
          total: all.length,
          visible: all.filter((doc) => !doc.hidden).length,
          hidden: all.filter((doc) => doc.hidden).length,
          featured: all.filter((doc) => doc.featured).length,
          categories: categories.size,
          lastUpdated: latest ? new Date(latest).toISOString() : null,
          keys: {
            ...keyTotals,
            expiringSoon: expiringDocs.map((doc) => ({
              id: String(doc._id),
              key: doc.key,
              productName: doc.productName || '',
              expiresAt: doc.expiresAt
            })),
            perProduct: all
              .map((product) => {
                const stats = perProductMap.get(String(product._id)) || {
                  total: 0,
                  active: 0,
                  unused: 0,
                  expired: 0,
                  cancelled: 0
                };
                return { productId: String(product._id), name: product.name, ...stats };
              })
              .filter((row) => row.total > 0)
              .sort((left, right) => right.total - left.total)
          }
        }
      });
    })
  );

  router.post(
    '/admin/upload',
    adminOnly,
    csrfGuard,
    asyncHandler(async (req, res) => {
      const decoded = decodeImageDataUrl(req.body?.dataUrl);
      if (decoded.error) return res.status(400).json({ error: decoded.error });
      const fileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${decoded.signature.ext}`;
      await fs.mkdir(config.uploadsDir, { recursive: true });
      await fs.writeFile(path.join(config.uploadsDir, fileName), decoded.buffer);
      res.status(201).json({ url: `/uploads/${fileName}` });
    })
  );

  return router;
}

module.exports = { buildRouter };
