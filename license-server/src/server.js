import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import mongoose from "mongoose";

import { issueToken, verifyToken, TOKEN_TTL_SEC } from "./token.js";
import {
  LIFETIME,
  LegacySpooferKey,
  activateKey,
  createStoreKeys,
  daysForPlan,
  expirySeconds,
  findKey,
  findKeyById,
  findLegacySpoofer,
  isActive,
  isProductId,
  listStoreKeys,
  log,
  normalizeKey,
  planFor,
  productFor,
  rebindKey,
  resetHwid,
  touchKey,
  updateStoreKey,
  view,
} from "./store.js";

const app = express();
app.disable("x-powered-by");
// Behind Cloudflare the edge address is authoritative only when the operator
// says so. Otherwise a client could forge cf-connecting-ip and skip the limiter.
app.set("trust proxy", process.env.TRUST_CF === "1" ? "cloudflare" : false);
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Cache-Control", "no-store");
  next();
});
app.use(express.json({ limit: "4kb", strict: true }));

const PORT = Number(process.env.PORT || 8080);
const PRIVATE_KEY = crypto.createPrivateKey({
  key: Buffer.from(process.env.RSA_PRIVATE_KEY_PKCS8_B64 || "", "base64"),
  format: "der",
  type: "pkcs8",
});
const PUBLIC_KEY = crypto.createPublicKey({
  key: Buffer.from(process.env.RSA_PUBLIC_KEY_SPKI_B64 || "", "base64"),
  format: "der",
  type: "spki",
});
const HWID_RE = /^[0-9a-f]{64}$/;
const AUTH_RATE_MAX = Math.max(1, Number(process.env.AUTH_RATE_MAX) || 12);
const HW_RATE_MAX = Math.max(1, Number(process.env.HW_RATE_MAX) || 20);
const nowSec = () => Math.floor(Date.now() / 1000);
const fail = (res, status, error, extra) =>
  res.status(status).json({ ok: false, error, ...(extra || {}) });

// ------------------------------------------------------------------ limits

const buckets = new Map();
function hit(bucket, windowSec, max) {
  const slot = Math.floor(nowSec() / windowSec);
  const key = `${bucket}:${slot}`;
  const hits = (buckets.get(key) || 0) + 1;
  buckets.set(key, hits);
  if (buckets.size > 8192) {
    for (const k of buckets.keys()) {
      const s = Number(k.slice(k.lastIndexOf(":") + 1));
      if (s < slot - 2) buckets.delete(k);
    }
  }
  return hits <= max;
}

function clientIp(req) {
  if (process.env.TRUST_CF === "1") {
    const cf = req.headers["cf-connecting-ip"];
    if (typeof cf === "string" && cf.length <= 64) return cf;
  }
  return req.socket?.remoteAddress || "0.0.0.0";
}

function ctEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  let diff = ba.length ^ bb.length;
  const n = Math.max(ba.length, bb.length);
  for (let i = 0; i < n; i++) diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

// ------------------------------------------------------------------ tokens

function grantStore(row, product, hwid) {
  const now = nowSec();
  const plan = planFor(row);
  const expires = expirySeconds(row);
  const exp = Math.min(now + TOKEN_TTL_SEC, expires);
  const keyId = row._id.toString();
  const token = issueToken(PRIVATE_KEY, {
    key_id: keyId,
    product,
    hwid,
    plan,
    exp,
    iat: now,
    jti: crypto.randomBytes(8).toString("hex"),
  });
  return {
    ok: true,
    token,
    product,
    plan,
    expires,
    key_id: keyId,
    ttl: exp - now,
    server_time: now,
  };
}

function grantLegacy(row, product, hwid) {
  const now = nowSec();
  const plan = row.plan === "life" ? "life" : String(row.plan || "30d");
  const expires = row.plan === "life" ? LIFETIME : Number(row.expires_at) || 0;
  const exp = Math.min(now + TOKEN_TTL_SEC, expires);
  const token = issueToken(PRIVATE_KEY, {
    key_id: row.key_id,
    product,
    hwid,
    plan,
    exp,
    iat: now,
    jti: crypto.randomBytes(8).toString("hex"),
  });
  return {
    ok: true,
    token,
    product,
    plan,
    expires,
    key_id: row.key_id,
    ttl: exp - now,
    server_time: now,
  };
}

// ------------------------------------------------------------------ auth

async function handleStoreRow(res, row, product, hwid, ip) {
  const nowMs = Date.now();
  if (row.cancelledAt) return fail(res, 401, "REVOKED");

  if (!row.activatedAt) {
    const ok = await activateKey(row, hwid, nowMs, ip);
    if (!ok) {
      // Two first logins raced: the loser still wins when the winner is this HWID.
      const again = await findKeyById(row._id);
      if (again && (again.hwid === hwid || again.hwidLocked === false)) {
        return res.json(grantStore(again, product, hwid));
      }
      return fail(res, 401, "HWID_MISMATCH");
    }
    const bound = await findKeyById(row._id);
    await log("auth", "activate", row._id.toString(), `hwid=${hwid.slice(0, 16)}`);
    return res.json(grantStore(bound, product, hwid));
  }

  if (row.hwidLocked !== false) {
    if (row.hwid && row.hwid !== hwid) return fail(res, 401, "HWID_MISMATCH");
    if (!row.hwid) {
      // The shop cleared the HWID; the new machine claims it, expiry untouched.
      const ok = await rebindKey(row, hwid, nowMs, ip);
      if (!ok) return fail(res, 401, "HWID_MISMATCH");
      const fresh = await findKeyById(row._id);
      await log("auth", "rebind", row._id.toString(), `hwid=${hwid.slice(0, 16)}`);
      return res.json(grantStore(fresh, product, hwid));
    }
  }

  if (!isActive(row, nowMs)) {
    return fail(res, 401, "EXPIRED", { plan: planFor(row), expires: expirySeconds(row) });
  }
  const last = row.lastCheckAt ? row.lastCheckAt.getTime() : 0;
  if (nowMs - last > 3600000) await touchKey(row, nowMs, ip);
  return res.json(grantStore(row, product, hwid));
}

async function handleLegacyRow(res, row, hwid, ip) {
  const now = nowSec();
  if (row.revoked) return fail(res, 401, "REVOKED");
  if (!row.hwid) {
    const plan = row.plan === "life" ? "life" : String(row.plan || "30d");
    const secs = { "1d": 86400, "7d": 604800, "30d": 2592000 }[plan] || 0;
    const expires = plan === "life" ? LIFETIME : now + secs;
    const upd = await LegacySpooferKey.updateOne(
      { key_id: row.key_id, hwid: "" },
      { $set: { hwid, activated_at: now, expires_at: expires, last_seen: now, last_ip: ip } },
    );
    if (!upd.modifiedCount) {
      const again = await LegacySpooferKey.findOne({ key_id: row.key_id }).lean();
      if (again && again.hwid === hwid) return res.json(grantLegacy(again, "spoofer", hwid));
      return fail(res, 401, "HWID_MISMATCH");
    }
    await log("auth", "activate", row.key_id, `legacy hwid=${hwid.slice(0, 16)}`);
    const fresh = await LegacySpooferKey.findOne({ key_id: row.key_id }).lean();
    return res.json(grantLegacy(fresh, "spoofer", hwid));
  }
  if (row.hwid !== hwid) return fail(res, 401, "HWID_MISMATCH");
  if (row.plan !== "life" && Number(row.expires_at) <= now) return fail(res, 401, "EXPIRED");
  return res.json(grantLegacy(row, "spoofer", hwid));
}


app.post("/api/auth", async (req, res) => {
  try {
    const key = normalizeKey(req.body?.key);
    const hwid = String(req.body?.hwid || "").toLowerCase();
    const product = String(req.body?.product || "robrun");
    if (!key || !HWID_RE.test(hwid) || !isProductId(product)) {
      return fail(res, 400, "BAD_REQUEST");
    }
    const ip = clientIp(req);
    if (!hit(`auth:${ip}`, 300, AUTH_RATE_MAX)) return fail(res, 429, "RATE_LIMITED");
    if (!hit(`hw:${hwid}`, 300, HW_RATE_MAX)) return fail(res, 429, "RATE_LIMITED");

    const row = await findKey(key);
    if (row) {
      if (row.productSlug !== productFor(product).slug) {
        return fail(res, 403, "WRONG_PRODUCT");
      }
      return handleStoreRow(res, row, product, hwid, ip);
    }
    if (product === "spoofer") {
      const legacy = await findLegacySpoofer(key);
      if (legacy) return handleLegacyRow(res, legacy, hwid, ip);
    }
    return fail(res, 401, "INVALID_KEY");
  } catch (e) {
    console.error("auth:", e.message);
    return fail(res, 500, "INTERNAL");
  }
});


// ------------------------------------------------------------------ verify

app.post("/api/verify", async (req, res) => {
  try {
    const token = String(req.body?.token || "");
    const hwid = String(req.body?.hwid || "").toLowerCase();
    const product = String(req.body?.product || "robrun");
    if (!token || token.length > 1024 || !HWID_RE.test(hwid) || !isProductId(product)) {
      return fail(res, 400, "BAD_REQUEST");
    }
    const ip = clientIp(req);
    if (!hit(`ver:${ip}`, 60, 30)) return fail(res, 429, "RATE_LIMITED");

    const now = nowSec();
    const claims = verifyToken(PUBLIC_KEY, token, now);
    if (!claims) return fail(res, 401, "INVALID_TOKEN");
    if (claims.hwid !== hwid) return fail(res, 401, "HWID_MISMATCH");
    if (claims.product !== product) return fail(res, 401, "INVALID_TOKEN");

    if (claims.key_id.length === 24) {
      const row = await findKeyById(claims.key_id);
      if (!row) return fail(res, 401, "REVOKED");
      if (row.productSlug !== productFor(product).slug) return fail(res, 401, "INVALID_TOKEN");
      if (row.cancelledAt) return fail(res, 401, "REVOKED");
      if (row.hwidLocked !== false && row.hwid && row.hwid !== hwid) {
        return fail(res, 401, "HWID_MISMATCH");
      }
      if (!isActive(row, Date.now())) return fail(res, 401, "EXPIRED");
      const last = row.lastCheckAt ? row.lastCheckAt.getTime() : 0;
      if (Date.now() - last > 3600000) await touchKey(row, Date.now(), ip);
      return res.json(grantStore(row, product, hwid));
    }

    const legacy = await LegacySpooferKey.findOne({ key_id: claims.key_id }).lean();
    if (!legacy || legacy.revoked) return fail(res, 401, "REVOKED");
    if (legacy.hwid !== hwid) return fail(res, 401, "HWID_MISMATCH");
    if (legacy.plan !== "life" && Number(legacy.expires_at) <= now) {
      return fail(res, 401, "EXPIRED");
    }
    return res.json(grantLegacy(legacy, "spoofer", hwid));
  } catch (e) {
    console.error("verify:", e.message);
    return fail(res, 500, "INTERNAL");
  }
});


// ------------------------------------------------------------------ boot

app.get("/api/health", (_req, res) =>
  res.json({ ok: true, service: "robrun-license", time: nowSec() }),
);

app.use((_req, res) => fail(res, 404, "NOT_FOUND"));

const server = app.listen(PORT, () =>
  console.log(`ARAS license API (store keys): http://0.0.0.0:${PORT}`),
);
server.keepAliveTimeout = 65000;

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    server.close();
    await mongoose.disconnect().catch(() => {});
    process.exit(0);
  });
}

mongoose
  .connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/aras", {
    serverSelectionTimeoutMS: 12000,
    maxPoolSize: 8,
  })
  .catch((e) => {
    console.error("Mongo baglantisi basarisiz:", e.message);
    process.exit(1);
  });

