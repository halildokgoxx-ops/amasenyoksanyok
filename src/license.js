'use strict';

// Hile istemcisi icin lisans uclari (magaza uygulamasinin icinde).
//
//   POST /api/auth    {key, hwid, product} -> RSA imzali token
//   POST /api/verify  {token, hwid, product} -> tazelenmis token
//   GET  /api/health
//
// Anahtarlar magazanin `store_keys` koleksiyonunda kalir; bu modul yalnizca
// okur/aktive eder, yeni koleksiyon acmaz. Admin ucu YOKTUR: anahtar uretimi,
// iptali ve HWID sifirlama magaza panelinden (/yoksunuz, sifre+oturum) yapilir.

const crypto = require('node:crypto');
const config = require('./config');

const KEYS = 'store_keys';
const KEY_LOGS = 'store_key_logs';
const TOKEN_TTL_SEC = 1800;
const LIFETIME = 9999999999;
const DAY_MS = 24 * 60 * 60 * 1000;
const HWID_RE = /^[0-9a-f]{64}$/;
// Hile istemcisinin gonderdigi urun kimligi -> magaza urun slug'i.
const PRODUCT_SLUGS = { robrun: 'rob-run-hile' };

// Magaza paneli anahtarlari 2-9/A-Z (0,1,I,L,O yok) uretir; eski CLI anahtarlari
// 0 ve L icerebilir. Ikisini de kabul eden siki bir normalizasyon: yalnizca
// ARAZ oneki + 20 alfanumerik karakter; DB'de yazildigi gibi aranir.
function normalizeLicenseKey(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim().toUpperCase().replace(/\s+/g, '');
  if (!s.startsWith('ARAZ')) return null;
  const body = s.slice(4).replace(/-/g, '');
  if (!/^[A-Z0-9]{20}$/.test(body)) return null;
  return `ARAZ-${body.slice(0, 5)}-${body.slice(5, 10)}-${body.slice(10, 15)}-${body.slice(15, 20)}`;
}

const nowSec = () => Math.floor(Date.now() / 1000);

function b64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function claimsString(c) {
  return ['v1', c.key_id, c.product, c.hwid, c.plan, String(c.exp), String(c.iat), c.jti].join('|');
}

function issueToken(privateKey, c) {
  const body = b64url(Buffer.from(claimsString(c), 'utf8'));
  const signed = `v1.${body}`;
  const sig = crypto.sign('sha256', Buffer.from(signed, 'utf8'), privateKey);
  return `${signed}.${b64url(sig)}`;
}

function verifyToken(publicKey, token, now) {
  if (typeof token !== 'string' || token.length < 32 || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const [, body, sigB64] = parts;
  const sig = Buffer.from(sigB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (sig.length !== 256) return null;
  if (!crypto.verify('sha256', Buffer.from(`v1.${body}`, 'utf8'), publicKey, sig)) return null;
  const payload = Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(
    'utf8'
  );
  const p = payload.split('|');
  if (p.length !== 8 || p[0] !== 'v1') return null;
  const [, keyId, product, hwid, plan, exp, iat, jti] = p;
  if (!/^[0-9a-f]{24}$/.test(keyId) && !/^[0-9a-f]{32}$/.test(keyId)) return null;
  if (!product || product.length > 32) return null;
  if (!hwid || hwid.length !== 64) return null;
  if (!plan || plan.length > 8) return null;
  const expN = Number(exp);
  const iatN = Number(iat);
  if (!Number.isFinite(expN) || !Number.isFinite(iatN) || expN <= 0 || iatN <= 0) return null;
  if (expN < now) return null;
  if (iatN > now + 300) return null;
  return { key_id: keyId, product, hwid, plan, exp: expN, iat: iatN, jti };
}

// RSA anahtarlari yalnizca ortam degiskeninden; repoda sir yok. Anahtarlar
// yoksa magaza calismaya devam eder, lisans uclari 503 doner.
let cachedKeys;
function rsaKeys() {
  if (cachedKeys !== undefined) return cachedKeys;
  const privB64 = (config.rsaPrivateB64 || '').trim();
  const pubB64 = (config.rsaPublicB64 || '').trim();
  if (!privB64 || !pubB64) {
    cachedKeys = null;
    return null;
  }
  try {
    cachedKeys = {
      privateKey: crypto.createPrivateKey({
        key: Buffer.from(privB64, 'base64'),
        format: 'der',
        type: 'pkcs8'
      }),
      publicKey: crypto.createPublicKey({
        key: Buffer.from(pubB64, 'base64'),
        format: 'der',
        type: 'spki'
      })
    };
  } catch (error) {
    console.error('[license] RSA anahtar hatasi:', error.message);
    cachedKeys = null;
  }
  return cachedKeys;
}

function planFor(row) {
  const days = Number(row.durationDays);
  if (!Number.isFinite(days) || days <= 0) return 'life';
  return `${Math.trunc(days)}d`;
}

function expirySeconds(row) {
  const days = Number(row.durationDays);
  if (!Number.isFinite(days) || days <= 0) return LIFETIME;
  if (!row.expiresAt) return 0;
  return Math.floor(new Date(row.expiresAt).getTime() / 1000);
}

function isActive(row, nowMs) {
  if (row.cancelledAt) return false;
  const days = Number(row.durationDays);
  if (!Number.isFinite(days) || days <= 0) return true;
  if (!row.expiresAt) return false; // alinmis ama hic aktive edilmemis
  return new Date(row.expiresAt).getTime() > nowMs;
}

function grant(row, product, hwid, keys) {
  const now = nowSec();
  const plan = planFor(row);
  const expires = expirySeconds(row);
  const exp = Math.min(now + TOKEN_TTL_SEC, expires);
  const token = issueToken(keys.privateKey, {
    key_id: String(row._id),
    product,
    hwid,
    plan,
    exp,
    iat: now,
    jti: crypto.randomBytes(8).toString('hex')
  });
  return {
    ok: true,
    token,
    product,
    plan,
    expires,
    key_id: String(row._id),
    ttl: exp - now,
    server_time: now
  };
}

// ------------------------------------------------------------------ limits
const buckets = new Map();
function hit(bucket, windowSec, max) {
  const slot = Math.floor(nowSec() / windowSec);
  const key = `${bucket}:${slot}`;
  const hits = (buckets.get(key) || 0) + 1;
  buckets.set(key, hits);
  if (buckets.size > 8192) {
    for (const k of buckets.keys()) {
      const s = Number(k.slice(k.lastIndexOf(':') + 1));
      if (s < slot - 2) buckets.delete(k);
    }
  }
  return hits <= max;
}

function fail(res, status, error, extra) {
  return res.status(status).json({ ok: false, error, ...(extra || {}) });
}

function createLicenseApi(db) {
  const keys = () => db.collection(KEYS);
  const keyLogs = () => db.collection(KEY_LOGS);

  async function writeKeyLog(entry) {
    try {
      await keyLogs().insertOne({ ...entry, at: new Date() });
    } catch (error) {
      console.error('[license] log yazilamadi:', error.message);
    }
  }

  async function logMismatch(doc, hwid, ip) {
    try {
      const recent = await keyLogs().findOne({
        keyId: String(doc._id),
        action: 'hwid_mismatch',
        at: { $gte: new Date(Date.now() - 60 * 60 * 1000) }
      });
      if (recent) return;
    } catch {
      return;
    }
    await writeKeyLog({
      actor: 'system',
      action: 'hwid_mismatch',
      keyId: String(doc._id),
      detail: `hwid=${String(hwid || '').slice(0, 16)} ip=${ip}`
    });
  }

  function configured(res) {
    const k = rsaKeys();
    if (!k) {
      fail(res, 503, 'NOT_CONFIGURED');
      return null;
    }
    return k;
  }

  async function auth(req, res) {
    const k = configured(res);
    if (!k) return;
    try {
      const key = normalizeLicenseKey(req.body?.key);
      const hwid = String(req.body?.hwid || '').toLowerCase();
      const product = String(req.body?.product || 'robrun');
      const slug = PRODUCT_SLUGS[product];
      if (!key || !HWID_RE.test(hwid) || !slug) return fail(res, 400, 'BAD_REQUEST');

      const ip = req.ip || '0.0.0.0';
      if (!hit(`auth:${ip}`, 300, 12)) return fail(res, 429, 'RATE_LIMITED');
      if (!hit(`hw:${hwid}`, 300, 20)) return fail(res, 429, 'RATE_LIMITED');

      const doc = await keys().findOne({ key });
      if (!doc) return fail(res, 401, 'INVALID_KEY');
      if (doc.productSlug !== slug) return fail(res, 403, 'WRONG_PRODUCT');
      if (doc.cancelledAt) return fail(res, 401, 'REVOKED');

      const now = new Date();
      const nowMs = now.getTime();

      if (doc.activatedAt && doc.hwidLocked !== false) {
        if (doc.hwid && doc.hwid !== hwid) {
          await logMismatch(doc, hwid, ip);
          return fail(res, 401, 'HWID_MISMATCH');
        }
      }

      const activates = !doc.activatedAt;
      const binds = doc.hwidLocked !== false && !doc.hwid;
      const filter = { _id: doc._id };
      if (activates) filter.activatedAt = null;
      if (binds) filter.hwid = { $in: ['', null] };

      const update = {
        $set: {
          lastCheckAt: now,
          lastIp: ip,
          updatedAt: now,
          ...(binds ? { hwid } : {}),
          ...(activates
            ? {
                activatedAt: now,
                expiresAt:
                  Number(doc.durationDays) > 0
                    ? new Date(nowMs + Number(doc.durationDays) * DAY_MS)
                    : null
              }
            : {})
        },
        ...(activates ? { $inc: { activationCount: 1 } } : {})
      };

      let current = await keys().findOneAndUpdate(filter, update, { returnDocument: 'after' });
      if (!current) {
        const fresh = await keys().findOne({ _id: doc._id });
        if (!fresh) return fail(res, 401, 'INVALID_KEY');
        if (fresh.cancelledAt) return fail(res, 401, 'REVOKED');
        if (fresh.hwidLocked !== false && fresh.hwid && fresh.hwid !== hwid) {
          await logMismatch(fresh, hwid, ip);
          return fail(res, 401, 'HWID_MISMATCH');
        }
        current = fresh;
      } else if (activates) {
        await writeKeyLog({
          actor: 'system',
          action: 'activate',
          keyId: String(doc._id),
          detail: `hwid=${hwid.slice(0, 16)} ip=${ip}`
        });
      }

      if (current.cancelledAt) return fail(res, 401, 'REVOKED');
      if (!isActive(current, Date.now())) {
        return fail(res, 401, 'EXPIRED', {
          plan: planFor(current),
          expires: expirySeconds(current)
        });
      }
      return res.json(grant(current, product, hwid, k));
    } catch (error) {
      console.error('[license] auth:', error.message);
      return fail(res, 500, 'INTERNAL');
    }
  }

  async function verify(req, res) {
    const k = configured(res);
    if (!k) return;
    try {
      const token = String(req.body?.token || '');
      const hwid = String(req.body?.hwid || '').toLowerCase();
      const product = String(req.body?.product || 'robrun');
      const slug = PRODUCT_SLUGS[product];
      if (!token || token.length > 1024 || !HWID_RE.test(hwid) || !slug) {
        return fail(res, 400, 'BAD_REQUEST');
      }
      const ip = req.ip || '0.0.0.0';
      if (!hit(`ver:${ip}`, 60, 30)) return fail(res, 429, 'RATE_LIMITED');

      const now = nowSec();
      const claims = verifyToken(k.publicKey, token, now);
      if (!claims) return fail(res, 401, 'INVALID_TOKEN');
      if (claims.hwid !== hwid) return fail(res, 401, 'HWID_MISMATCH');
      if (claims.product !== product) return fail(res, 401, 'INVALID_TOKEN');

      if (claims.key_id.length !== 24) return fail(res, 401, 'REVOKED');
      const { ObjectId } = require('mongodb');
      const row = await keys().findOne({ _id: new ObjectId(claims.key_id) });
      if (!row) return fail(res, 401, 'REVOKED');
      if (row.productSlug !== slug) return fail(res, 401, 'INVALID_TOKEN');
      if (row.cancelledAt) return fail(res, 401, 'REVOKED');
      if (row.hwidLocked !== false && row.hwid && row.hwid !== hwid) {
        return fail(res, 401, 'HWID_MISMATCH');
      }
      if (!isActive(row, Date.now())) return fail(res, 401, 'EXPIRED');
      const last = row.lastCheckAt ? row.lastCheckAt.getTime() : 0;
      if (Date.now() - last > 3600000) {
        await keys().updateOne(
          { _id: row._id },
          { $set: { lastCheckAt: new Date(), lastIp: ip } }
        );
      }
      return res.json(grant(row, product, hwid, k));
    } catch (error) {
      console.error('[license] verify:', error.message);
      return fail(res, 500, 'INTERNAL');
    }
  }

  function health(_req, res) {
    return res.json({
      ok: true,
      service: 'araz-store-license',
      configured: Boolean(rsaKeys()),
      time: nowSec()
    });
  }

  return { auth, verify, health };
}

module.exports = { createLicenseApi };
