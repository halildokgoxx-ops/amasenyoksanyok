'use strict';
const crypto = require('crypto');
const { ObjectId } = require('mongodb');
const db = require('./db');

// The store panel (Araz Store) keeps keys in `store_keys`, one row per key, tagged
// with the product slug. Each client product authenticates against its own slug.
const FIVEM_SLUG = 'fivem-hile';
const FIVEM_PRODUCT_ID = '6b2076b997826550e2550479';
const FIVEM_PRODUCT_NAME = 'FiveM Hile';

const PUBG_SLUG = 'steam-pubg-hile';
const PUBG_PRODUCT_ID = '6b22864af02449e54ab06164';
const PUBG_PRODUCT_NAME = 'Steam PUBG Hile';

const PRODUCT_DEFAULTS = {
  [FIVEM_SLUG]: { id: FIVEM_PRODUCT_ID, name: FIVEM_PRODUCT_NAME },
  [PUBG_SLUG]: { id: PUBG_PRODUCT_ID, name: PUBG_PRODUCT_NAME },
};

async function resolveProduct(slug) {
  if (PRODUCT_DEFAULTS[slug]) return PRODUCT_DEFAULTS[slug];
  try {
    const doc = await db.storeProducts().findOne({ slug });
    if (doc) return { id: String(doc._id), name: doc.name || slug };
  } catch {
    // product row missing: keys still authenticate, the panel just shows the raw slug
  }
  return { id: '', name: slug };
}

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function now() {
  return Math.floor(Date.now() / 1000);
}

function randomToken(len) {
  let out = '';
  for (let i = 0; i < len; i++) out += CROCKFORD[crypto.randomInt(CROCKFORD.length)];
  return out;
}

// store format: ARAZ-XXXXX-XXXXX-XXXXX-XXXXX (24 alnum chars, 4 groups of 5)
function generateStoreKey() {
  const s = randomToken(20);
  return `ARAZ-${s.slice(0, 5)}-${s.slice(5, 10)}-${s.slice(10, 15)}-${s.slice(15, 20)}`;
}

function formatArazKey(stripped) {
  return `ARAZ-${stripped.slice(4, 9)}-${stripped.slice(9, 14)}-${stripped.slice(14, 19)}-${stripped.slice(19, 24)}`;
}

// Accepts any typography (spaces, lowercase, missing dashes) and rebuilds the
// canonical forms the store row could be keyed by.
function candidateKeys(raw) {
  const upperTrim = String(raw || '').trim().toUpperCase();
  const stripped = upperTrim.replace(/[^A-Z0-9]/g, '');
  const candidates = new Set([upperTrim]);
  if (stripped.startsWith('ARAZ') && stripped.length === 24) {
    candidates.add(formatArazKey(stripped));
  }
  return [...candidates];
}

// Panel-created rows use ObjectId ids while some tooling writes plain hex strings;
// every lookup accepts the string form and matches both storage types.
function idFilter(keyId) {
  const ids = [keyId];
  if (typeof keyId === 'string' && /^[a-f0-9]{24}$/i.test(keyId)) {
    ids.push(new ObjectId(keyId));
  }
  return { _id: { $in: ids } };
}

async function findByKey(raw, slug = FIVEM_SLUG) {
  const candidates = candidateKeys(raw);
  if (candidates.length === 0) return null;
  return db.storeKeys().findOne({ key: { $in: candidates }, productSlug: slug });
}

async function findById(keyId, slug = FIVEM_SLUG) {
  return db.storeKeys().findOne({ productSlug: slug, ...idFilter(keyId) });
}

function expiryUnix(doc) {
  if (!doc.expiresAt) return 0; // lifetime / not started
  const time = new Date(doc.expiresAt).getTime();
  return Number.isFinite(time) ? Math.floor(time / 1000) : 0;
}

function status(doc) {
  if (doc.cancelledAt) return 'revoked';
  const exp = expiryUnix(doc);
  if (exp && exp < now()) return 'expired';
  if (!doc.hwid) return 'unused';
  return 'active';
}

function view(doc) {
  const days = Number(doc.durationDays) || 0;
  return {
    key_id: `ARAZ ${String(doc._id).slice(0, 4)}****${String(doc._id).slice(-4)}`,
    plan: days > 0 ? (Number.isInteger(days) ? `${days}d` : `${(days * 24).toFixed(0)}h`) : 'lifetime',
    tier: 'store',
    product: doc.productSlug || FIVEM_SLUG,
    expires_at: expiryUnix(doc),
    activated_at: doc.activatedAt ? Math.floor(new Date(doc.activatedAt).getTime() / 1000) : 0,
    status: status(doc),
  };
}

async function log(actor, action, keyId, detail) {
  try {
    await db.storeLogs().insertOne({
      actor,
      action,
      keyId: keyId ? String(keyId) : '',
      detail: detail || '',
      at: new Date(),
    });
  } catch {
    // store log mirroring must never break auth
  }
}

async function create({ count = 1, days = 1, alias = '', note = '', slug = FIVEM_SLUG } = {}) {
  const product = await resolveProduct(slug);
  const created = [];
  for (let i = 0; i < count; i++) {
    const key = generateStoreKey();
    const doc = {
      _id: new ObjectId(),
      key,
      productId: product.id,
      productSlug: slug,
      productName: product.name,
      durationDays: days,
      hwidLocked: true,
      alias,
      note,
      activatedAt: null,
      expiresAt: null,
      cancelledAt: null,
      cancelReason: '',
      hwid: '',
      hwidResetAt: null,
      activationCount: 0,
      lastCheckAt: null,
      lastIp: '',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await db.storeKeys().insertOne(doc);
    const label =
      days > 0 ? (Number.isInteger(days) ? `${days} gun` : `${(days * 24).toFixed(0)} saat`) : 'lifetime';
    await log('cli', 'create', '', `1x ${product.name} / ${label}${alias ? ' ' + alias : ''}`);
    created.push({ key, key_id: String(doc._id), product: slug });
  }
  return created;
}

// First login binds the hwid and starts the clock from durationDays; later logins
// only refresh activity fields the store panel shows (lastCheckAt/lastIp).
async function activate(doc, hwid, ip) {
  const stamp = new Date();
  const set = { lastCheckAt: stamp, lastIp: ip, updatedAt: stamp };

  if (doc.hwidLocked !== false && !doc.hwid) {
    const days = Number(doc.durationDays) || 0;
    set.hwid = hwid;
    set.activatedAt = stamp;
    set.expiresAt = days > 0 ? new Date(stamp.getTime() + days * 86400 * 1000) : null;
    set.activationCount = (Number(doc.activationCount) || 0) + 1;
    await log('auth', 'activate', doc._id, `hwid=${hwid.slice(0, 16)}`);
  }

  const result = await db.storeKeys().findOneAndUpdate(
    { _id: doc._id },
    { $set: set },
    { returnDocument: 'after' }
  );
  return result || doc;
}

async function touch(doc, ip) {
  const stamp = new Date();
  await db.storeKeys().updateOne(
    { _id: doc._id },
    { $set: { lastCheckAt: stamp, lastIp: ip, updatedAt: stamp } }
  );
}

async function cancel(keyId, reason = 'cli', slug = FIVEM_SLUG) {
  const stamp = new Date();
  const r = await db.storeKeys().updateOne(
    { productSlug: slug, ...idFilter(keyId) },
    { $set: { cancelledAt: stamp, cancelReason: reason, updatedAt: stamp } }
  );
  await log('cli', 'cancel', keyId, reason);
  return r.matchedCount > 0;
}

async function uncancel(keyId, slug = FIVEM_SLUG) {
  const stamp = new Date();
  const r = await db.storeKeys().updateOne(
    { productSlug: slug, ...idFilter(keyId) },
    { $set: { cancelledAt: null, cancelReason: '', updatedAt: stamp } }
  );
  await log('cli', 'uncancel', keyId, '');
  return r.matchedCount > 0;
}

async function resetHwid(keyId, slug = FIVEM_SLUG) {
  const stamp = new Date();
  const r = await db.storeKeys().updateOne(
    { productSlug: slug, ...idFilter(keyId) },
    {
      $set: {
        hwid: '',
        hwidResetAt: stamp,
        activatedAt: null,
        expiresAt: null,
        activationCount: 0,
        updatedAt: stamp,
      },
    }
  );
  await log('cli', 'reset_hwid', keyId, '');
  return r.matchedCount > 0;
}

// Extending before activation grows durationDays (the store computes the clock at
// activation); after activation the expiry timestamp itself is shifted.
async function extend(keyId, days, slug = FIVEM_SLUG) {
  const doc = await findById(keyId, slug);
  if (!doc) return false;
  const stamp = new Date();
  if (doc.expiresAt) {
    const base = new Date(doc.expiresAt).getTime();
    const from = Number.isFinite(base) ? Math.max(base, Date.now()) : Date.now();
    await db.storeKeys().updateOne(
      { productSlug: slug, ...idFilter(keyId) },
      { $set: { expiresAt: new Date(from + days * 86400 * 1000), updatedAt: stamp } }
    );
  } else {
    const next = Number((Number(doc.durationDays || 0) + days).toFixed(4));
    await db.storeKeys().updateOne(
      { productSlug: slug, ...idFilter(keyId) },
      { $set: { durationDays: next, updatedAt: stamp } }
    );
  }
  await log('cli', 'extend', keyId, `+${days} gun`);
  return true;
}

async function kick(keyId, slug = FIVEM_SLUG) {
  const r = await db.storeKeys().updateOne(
    { productSlug: slug, ...idFilter(keyId) },
    { $inc: { token_epoch: 1 }, $set: { updatedAt: new Date() } }
  );
  await log('cli', 'kick', keyId, '');
  return r.matchedCount > 0;
}

// Every login bumps the epoch, so only the newest session of a key stays alive.
async function bumpEpoch(keyId, slug = FIVEM_SLUG) {
  const r = await db.storeKeys().findOneAndUpdate(
    { productSlug: slug, ...idFilter(keyId) },
    { $inc: { token_epoch: 1 }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after' }
  );
  return r ? r.token_epoch || 0 : 0;
}

async function list({ limit = 20, alias = '', slug = FIVEM_SLUG } = {}) {
  const filter = { productSlug: slug };
  if (alias) filter.alias = alias;
  return db
    .storeKeys()
    .find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 100))
    .toArray();
}

module.exports = {
  FIVEM_SLUG,
  FIVEM_PRODUCT_ID,
  FIVEM_PRODUCT_NAME,
  PUBG_SLUG,
  PUBG_PRODUCT_ID,
  PUBG_PRODUCT_NAME,
  now,
  candidateKeys,
  generateStoreKey,
  resolveProduct,
  findByKey,
  findById,
  expiryUnix,
  status,
  view,
  create,
  activate,
  touch,
  cancel,
  uncancel,
  resetHwid,
  extend,
  kick,
  bumpEpoch,
  list,
};

