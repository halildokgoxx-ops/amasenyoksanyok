'use strict';
const crypto = require('crypto');
const config = require('./config');
const db = require('./db');

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const KEY_PREFIX = 'OBS';

const PLAN_SECONDS = {
  '1h': 3600,
  '3h': 10800,
  '6h': 21600,
  '12h': 43200,
  '1d': 86400,
  '3d': 259200,
  '7d': 604800,
  '14d': 1209600,
  '30d': 2592000,
  '90d': 7776000,
  lifetime: 100 * 365 * 86400,
};

function now() {
  return Math.floor(Date.now() / 1000);
}

function randomToken(len) {
  let out = '';
  for (let i = 0; i < len; i++) out += CROCKFORD[crypto.randomInt(CROCKFORD.length)];
  return out;
}

function canonicalKey(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashKey(raw) {
  return crypto.createHash('sha256').update(canonicalKey(raw)).digest('hex');
}

function generateKey() {
  const s = randomToken(16);
  return `${KEY_PREFIX}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`;
}

function planToSeconds(plan) {
  if (PLAN_SECONDS[plan]) return PLAN_SECONDS[plan];
  const m = /^(\d+)([hd])$/.exec(String(plan || '').toLowerCase());
  if (!m) return null;
  return parseInt(m[1], 10) * (m[2] === 'h' ? 3600 : 86400);
}

async function logAudit(actor, action, keyId, detail) {
  try {
    const { audit } = db;
    await audit().insertOne({ actor, action, key_id: keyId || '', detail, ts: now() });
  } catch {
    // audit must never break auth flow
  }
}

async function findByRawKey(raw) {
  // only keys minted for the fivem product are valid for this panel
  return db.keys().findOne({ key_hash: hashKey(raw), product: 'fivem' });
}

async function findById(keyId) {
  return db.keys().findOne({ key_id: keyId });
}

async function createKeys({ count = 1, plan = '1d', tier = 'basic', alias = '', note = '' }) {
  const seconds = planToSeconds(plan);
  if (seconds === null) throw new Error(`unknown plan: ${plan}`);
  const created = [];
  for (let i = 0; i < count; i++) {
    const raw = generateKey();
    const doc = {
      key_id: randomToken(32).toLowerCase(),
      key_hash: hashKey(raw),
      product: 'fivem',
      plan: String(plan).toLowerCase(),
      tier,
      alias,
      note,
      hwid: '',
      token_epoch: 0,
      created_at: now(),
      activated_at: 0,
      expires_at: 0,
      revoked: 0,
      last_seen: 0,
      last_ip: '',
    };
    await db.keys().insertOne(doc);
    await logAudit('cli', 'create', doc.key_id, `1x fivem/${plan} ${alias}`.trim());
    created.push({ key: raw, key_id: doc.key_id, plan: doc.plan, tier });
  }
  return created;
}

// Binds the key to a hardware id on first use and starts the clock from that moment.
async function activateIfNeeded(doc, hwid, ip) {
  const ts = now();
  if (doc.hwid) return doc;
  const seconds = planToSeconds(doc.plan) ?? 86400;
  const expires = doc.plan === 'lifetime' ? 4102444800 : ts + seconds;
  const { keys } = db;
  const result = await keys().findOneAndUpdate(
    { _id: doc._id, hwid: '' },
    {
      $set: {
        hwid,
        activated_at: ts,
        expires_at: expires,
        last_seen: ts,
        last_ip: ip,
      },
    },
    { returnDocument: 'after' }
  );
  await logAudit('auth', 'activate', doc.key_id, `hwid=${hwid.slice(0, 16)}`);
  return result || doc;
}

async function touch(doc, ip) {
  await db.keys().updateOne(
    { _id: doc._id },
    { $set: { last_seen: now(), last_ip: ip } }
  );
}

async function setRevoked(keyId, revoked) {
  const r = await db.keys().updateOne({ key_id: keyId }, { $set: { revoked: revoked ? 1 : 0 } });
  await logAudit('cli', revoked ? 'revoke' : 'unrevoke', keyId, '');
  return r.matchedCount > 0;
}

async function resetHwid(keyId) {
  const r = await db.keys().updateOne(
    { key_id: keyId },
    { $set: { hwid: '', activated_at: 0, expires_at: 0 } }
  );
  await logAudit('cli', 'reset_hwid', keyId, '');
  return r.matchedCount > 0;
}

async function extend(keyId, seconds) {
  const doc = await findById(keyId);
  if (!doc) return false;
  const base = doc.expires_at > now() ? doc.expires_at : now();
  await db.keys().updateOne({ key_id: keyId }, { $set: { expires_at: base + seconds } });
  await logAudit('cli', 'extend', keyId, `+${seconds}s`);
  return true;
}

// Bumping the epoch invalidates every token issued before the bump; the key stays
// valid, so the next login (with the right hwid) gets a fresh token. Logins call
// this too, which enforces one active session per key.
async function kick(keyId) {
  const r = await db.keys().findOneAndUpdate(
    { key_id: keyId },
    { $inc: { token_epoch: 1 } },
    { returnDocument: 'after' }
  );
  await logAudit('cli', 'kick', keyId, '');
  return r !== null;
}

async function bumpEpoch(keyId) {
  const r = await db.keys().findOneAndUpdate(
    { key_id: keyId },
    { $inc: { token_epoch: 1 } },
    { returnDocument: 'after' }
  );
  return r ? r.token_epoch || 0 : 0;
}

async function history(keyId, limit = 8) {
  return db
    .audit()
    .find({ key_id: keyId })
    .sort({ ts: -1 })
    .limit(Math.min(Math.max(limit, 1), 20))
    .toArray();
}

async function deleteKeys(keyIds) {
  const r = await db.keys().deleteMany({ key_id: { $in: keyIds } });
  await logAudit('cli', 'delete', keyIds.join(','), `${r.deletedCount} deleted`);
  return r.deletedCount;
}

async function listKeys({ limit = 50, alias = '' } = {}) {
  const filter = {};
  if (alias) filter.alias = alias;
  return db
    .keys()
    .find(filter)
    .sort({ created_at: -1 })
    .limit(Math.min(Math.max(limit, 1), 200))
    .toArray();
}

function maskKeyId(keyId) {
  if (!keyId || keyId.length < 8) return '****';
  return `${keyId.slice(0, 4)}****${keyId.slice(-4)}`;
}

function keyStatus(doc) {
  const ts = now();
  if (doc.revoked) return 'revoked';
  if (doc.expires_at && doc.expires_at < ts) return 'expired';
  if (!doc.hwid) return 'unused';
  return 'active';
}

module.exports = {
  now,
  canonicalKey,
  hashKey,
  generateKey,
  planToSeconds,
  findByRawKey,
  findById,
  createKeys,
  activateIfNeeded,
  touch,
  setRevoked,
  resetHwid,
  extend,
  kick,
  bumpEpoch,
  history,
  deleteKeys,
  listKeys,
  maskKeyId,
  keyStatus,
  logAudit,
};
