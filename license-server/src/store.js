// Store license layer: keys live in the storefront's `store_keys` collection
// (ARAZ-XXXXX-XXXXX-XXXXX-XXXXX, written by the Araz Store admin). The license
// API validates them in place and never creates indexes on shop collections.
import crypto from "node:crypto";
import mongoose from "mongoose";

// Product isolation: every license belongs to exactly one store product. The
// API product id is what the client sends; the slug is what the store sells.
// A key from any other product is rejected with WRONG_PRODUCT.
export const PRODUCTS = {
  robrun: { slug: "rob-run-hile", id: "6b21596dbc05af5665d61c45", name: "Rob Run Hile" },
  spoofer: { slug: "hwid-spoofer", id: "6b2076b997826550e2550477", name: "HWID Spoofer" },
};
export const PRODUCT_IDS = Object.keys(PRODUCTS);
export const LIFETIME = 9999999999;

const BODY = 20; // characters after the prefix, matching the store generator
const PREFIX_STORE = "ARAZ";
const PREFIX_LEGACY = "ARAS";
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTUVWXYZ";

const storeKeySchema = new mongoose.Schema(
  {
    key: String,
    productId: String,
    productSlug: String,
    productName: String,
    durationDays: Number,
    hwidLocked: Boolean,
    alias: String,
    note: String,
    activatedAt: Date,
    expiresAt: Date,
    cancelledAt: Date,
    cancelReason: String,
    hwid: String,
    hwidResetAt: Date,
    activationCount: Number,
    lastCheckAt: Date,
    lastIp: String,
    createdAt: Date,
    updatedAt: Date,
  },
  // autoIndex off: the store application owns this collection and its indexes.
  { collection: "store_keys", autoIndex: false, versionKey: false },
);

const legacySpooferSchema = new mongoose.Schema(
  {
    key_id: String,
    key_hash: String,
    product: String,
    plan: String,
    alias: String,
    note: String,
    hwid: String,
    created_at: Number,
    activated_at: Number,
    expires_at: Number,
    revoked: Number,
    last_seen: Number,
    last_ip: String,
  },
  { collection: "spoofer_keys", autoIndex: false, versionKey: false },
);

const logSchema = new mongoose.Schema(
  { actor: String, action: String, keyId: String, detail: String, at: Date },
  { collection: "store_key_logs", autoIndex: false, versionKey: false },
);

export const StoreKey = mongoose.model("StoreKey", storeKeySchema);
export const LegacySpooferKey = mongoose.model("LegacySpooferKey", legacySpooferSchema);
export const StoreLog = mongoose.model("StoreLog", logSchema);

export const sha256 = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
export const isProductId = (p) => Object.prototype.hasOwnProperty.call(PRODUCTS, p);

export const productFor = (id) => PRODUCTS[id] || null;

/** Canonical ARAZ-form. Accepts any case, spaces, missing dashes.
 *  The store panel's generator uses the full 0-9A-Z alphabet (it emits U/I/L/O),
 *  so only the shape and prefix are validated here; ALPHABET is for newStoreKey. */
export function normalizeKey(input) {
  const s = String(input || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  let prefix = "";
  let body = "";
  if (s.startsWith(PREFIX_STORE)) {
    prefix = PREFIX_STORE;
    body = s.slice(PREFIX_STORE.length);
  } else if (s.startsWith(PREFIX_LEGACY)) {
    prefix = PREFIX_LEGACY;
    body = s.slice(PREFIX_LEGACY.length);
  } else if (s.length === BODY) {
    prefix = PREFIX_STORE;
    body = s;
  } else {
    return "";
  }
  if (body.length !== BODY) return "";
  return `${prefix}-${body.slice(0, 5)}-${body.slice(5, 10)}-${body.slice(10, 15)}-${body.slice(15, 20)}`;
}

export function newStoreKey() {
  const r = crypto.randomBytes(BODY);
  let s = "";
  for (const b of r) s += ALPHABET[b % ALPHABET.length];
  return `${PREFIX_STORE}-${s.slice(0, 5)}-${s.slice(5, 10)}-${s.slice(10, 15)}-${s.slice(15, 20)}`;
}

/** durationDays -> token plan string. 0 / missing = ömür boyu. */
export function planFor(row) {
  const days = Number(row.durationDays);
  if (!Number.isFinite(days) || days <= 0) return "life";
  if (days === 1) return "1d";
  if (days === 7) return "7d";
  if (days === 30) return "30d";
  return `${Math.floor(days)}d`.slice(0, 8);
}

export function daysForPlan(plan) {
  switch (String(plan)) {
    case "1d": return 1;
    case "7d": return 7;
    case "30d": return 30;
    case "life": return 0;
    default: return Number.NaN;
  }
}

/** Expiry in unix seconds, or LIFETIME for a non-expiring key. */
export function expirySeconds(row) {
  const days = Number(row.durationDays);
  if (!Number.isFinite(days) || days <= 0) return LIFETIME;
  if (!row.expiresAt) return 0;
  return Math.floor(row.expiresAt.getTime() / 1000);
}

export function isActive(row, nowMs) {
  if (row.cancelledAt) return false;
  const days = Number(row.durationDays);
  if (!Number.isFinite(days) || days <= 0) return true; // lifetime
  if (!row.expiresAt) return false; // bought but never activated
  return row.expiresAt.getTime() > nowMs;
}

/** Looks the key up by exact value; the caller decides what a mismatch means. */
export async function findKey(key) {
  if (!key) return null;
  return StoreKey.findOne({ key }).lean();
}

export async function findKeyById(id) {
  if (!/^[0-9a-f]{24}$/i.test(String(id || ""))) return null;
  try {
    return await StoreKey.findById(id).lean();
  } catch {
    return null;
  }
}

/** Legacy ARAS spoofer keys keep working so older licenses do not die. */
export async function findLegacySpoofer(key) {
  if (!key || !key.startsWith(PREFIX_LEGACY)) return null;
  return LegacySpooferKey.findOne({ key_hash: sha256(key) }).lean();
}

/** First activation: stamp activatedAt, start the clock, lock the HWID. */
export async function activateKey(row, hwid, nowMs, ip) {
  const days = Number(row.durationDays);
  const set = {
    activatedAt: new Date(nowMs),
    expiresAt: days > 0 ? new Date(nowMs + days * 86400000) : null,
    activationCount: 1,
    lastCheckAt: new Date(nowMs),
    lastIp: String(ip || "").slice(0, 64),
    updatedAt: new Date(nowMs),
  };
  if (row.hwidLocked !== false) set.hwid = hwid;
  const res = await StoreKey.updateOne({ _id: row._id, activatedAt: null }, { $set: set });
  return res.modifiedCount > 0;
}

/** Re-lock after a shop-side HWID reset (hwid cleared, expiry untouched). */
export async function rebindKey(row, hwid, nowMs, ip) {
  const res = await StoreKey.updateOne(
    { _id: row._id, hwid: "" },
    {
      $set: {
        hwid,
        lastCheckAt: new Date(nowMs),
        lastIp: String(ip || "").slice(0, 64),
        updatedAt: new Date(nowMs),
      },
      $inc: { activationCount: 1 },
    },
  );
  return res.modifiedCount > 0;
}

export async function touchKey(row, nowMs, ip) {
  await StoreKey.updateOne(
    { _id: row._id },
    {
      $set: {
        lastCheckAt: new Date(nowMs),
        lastIp: String(ip || "").slice(0, 64),
        updatedAt: new Date(nowMs),
      },
    },
  );
}


const mask = (key) => (key ? `${key.slice(0, 9)}…${key.slice(-4)}` : "");

/** Admin view: the raw key is shown once at creation, never again here. */
export function view(row) {
  const days = Number(row.durationDays);
  return {
    key_id: row._id ? row._id.toString() : "",
    key: mask(row.key),
    product: row.productSlug,
    product_name: row.productName,
    duration_days: Number.isFinite(days) ? days : null,
    plan: planFor(row),
    alias: row.alias || "",
    note: row.note || "",
    hwid_locked: row.hwidLocked !== false,
    hwid: row.hwid ? `${row.hwid.slice(0, 12)}…` : "",
    bound: !!row.hwid,
    activated_at: row.activatedAt ? Math.floor(row.activatedAt.getTime() / 1000) : 0,
    expires_at: expirySeconds(row),
    cancelled: !!row.cancelledAt,
    cancel_reason: row.cancelReason || "",
    activation_count: Number(row.activationCount) || 0,
    last_check_at: row.lastCheckAt ? Math.floor(row.lastCheckAt.getTime() / 1000) : 0,
    created_at: row.createdAt ? Math.floor(row.createdAt.getTime() / 1000) : 0,
  };
}

/** Admin list filter: key prefix, alias or note, never a raw regex injection. */
export function listFilter(query) {
  const q = String(query || "").trim().slice(0, 64);
  if (!q) return {};
  const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return {
    $or: [
      { key: { $regex: safe, $options: "i" } },
      { alias: { $regex: safe, $options: "i" } },
      { note: { $regex: safe, $options: "i" } },
    ],
  };
}

export async function listStoreKeys({ query, limit, product } = {}) {
  const filter = listFilter(query);
  if (product && PRODUCTS[product]) filter.productSlug = PRODUCTS[product].slug;
  const cap = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return StoreKey.find(filter).sort({ createdAt: -1 }).limit(cap).lean();
}

/** Creates store-format keys for the admin API / CLI. Returns plaintext once. */
export async function createStoreKeys({ count, durationDays, alias, note, product }) {
  const meta = PRODUCTS[product];
  if (!meta) throw new Error("unknown product");
  const now = new Date();
  const out = [];
  for (let i = 0; i < count; i++) {
    let key = newStoreKey();
    for (let tries = 0; tries < 4 && (await StoreKey.exists({ key })); tries++) {
      key = newStoreKey();
    }
    const doc = await StoreKey.create({
      key,
      productId: meta.id,
      productSlug: meta.slug,
      productName: meta.name,
      durationDays,
      hwidLocked: true,
      alias: count > 1 && alias ? `${alias} #${i + 1}` : alias || "",
      note: note || "",
      activatedAt: null,
      expiresAt: null,
      cancelledAt: null,
      cancelReason: "",
      hwid: "",
      hwidResetAt: null,
      activationCount: 0,
      lastCheckAt: null,
      lastIp: "",
      createdAt: now,
      updatedAt: now,
    });
    out.push({ key, key_id: doc._id.toString() });
  }
  const label = durationDays > 0 ? `${durationDays} gün` : "Ömür boyu";
  await log("api", "create", "", `${count}x ${meta.name} / ${label} ${alias || ""}`.trim());
  return out;
}

export async function updateStoreKey(id, patch) {
  const row = await findKeyById(id);
  if (!row) return null;
  await StoreKey.updateOne({ _id: row._id }, { $set: { ...patch, updatedAt: new Date() } });
  return findKeyById(row._id);
}

export async function resetHwid(id) {
  const row = await findKeyById(id);
  if (!row) return null;
  await StoreKey.updateOne(
    { _id: row._id },
    {
      $set: { hwid: "", hwidResetAt: new Date(), lastIp: "", updatedAt: new Date() },
      $inc: { activationCount: 1 },
    },
  );
  return findKeyById(row._id);
}

export async function log(actor, action, keyId, detail) {
  try {
    await StoreLog.create({
      actor: String(actor).slice(0, 64),
      action: String(action).slice(0, 32),
      keyId: String(keyId || ""),
      detail: String(detail || "").slice(0, 200),
      at: new Date(),
    });
  } catch {
    // An audit write failing must not fail the customer's login.
  }
}
