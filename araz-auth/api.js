'use strict';
const crypto = require('crypto');
const express = require('express');
const config = require('./config');
const store = require('./store');
const storekeys = require('./storekeys');
const tokens = require('./tokens');

function clientIp(req) {
  return (req.ip || req.socket?.remoteAddress || '').replace('::ffff:', '');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Sliding-window limiter: bounded map, evicted as windows age out.
function createLimiter(limit, windowMs) {
  const buckets = new Map();
  return (req, res, next) => {
    const ip = clientIp(req) || 'unknown';
    const ts = Date.now();
    let bucket = buckets.get(ip);
    if (!bucket || ts - bucket.start > windowMs) {
      bucket = { start: ts, count: 0 };
      buckets.set(ip, bucket);
    }
    bucket.count += 1;
    if (buckets.size > 4096) {
      for (const [key, value] of buckets) {
        if (ts - value.start > windowMs) buckets.delete(key);
      }
    }
    if (bucket.count > limit) {
      res.status(429).json({ ok: false, error: 'rate_limited', message: 'too many requests' });
      return;
    }
    next();
  };
}

function authFromHeader(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  return tokens.verify(header.slice(7));
}

// Heartbeat re-reads the key from Mongo so revoke/expiry take effect within the cache window.
// Keys are namespaced: store:<id> for real store_keys rows, local:<id> for legacy fivem_keys.
function keyCache() {
  const map = new Map();
  return {
    async get(cacheKey, loader) {
      const ts = Date.now();
      const hit = map.get(cacheKey);
      if (hit && ts - hit.at < config.keyCacheTtlMs) return hit.doc;
      const doc = await loader();
      map.set(cacheKey, { doc, at: ts });
      if (map.size > 4096) {
        for (const [id, entry] of map) {
          if (ts - entry.at > config.keyCacheTtlMs) map.delete(id);
        }
      }
      return doc;
    },
    invalidate(cacheKey) {
      map.delete(cacheKey);
    },
  };
}

function keyView(doc) {
  return {
    key_id: store.maskKeyId(doc.key_id),
    plan: doc.plan,
    tier: doc.tier || 'basic',
    expires_at: doc.expires_at,
    activated_at: doc.activated_at,
    status: store.keyStatus(doc),
  };
}


function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(express.json({ limit: '16kb' }));

  const cache = keyCache();
  app.locals.cache = cache;

  const loginLimiter = createLimiter(options.loginLimit ?? config.loginLimit, 60_000);
  const heartbeatLimiter = createLimiter(options.heartbeatLimit ?? config.heartbeatLimit, 60_000);

  // real store key (store_keys row for the client's product slug) login path
  async function loginWithStoreKey(doc, hwid, ip, res, slug, product) {
    if (doc.cancelledAt) {
      return res.status(403).json({ ok: false, error: 'revoked', message: 'key cancelled' });
    }
    const expUnix = storekeys.expiryUnix(doc);
    if (expUnix && expUnix < store.now()) {
      return res.status(403).json({ ok: false, error: 'expired', message: 'key expired' });
    }
    if (doc.hwidLocked !== false && doc.hwid && doc.hwid.toLowerCase() !== hwid) {
      return res
        .status(403)
        .json({ ok: false, error: 'hwid_mismatch', message: 'key locked to another machine' });
    }

    const updated = await storekeys.activate(doc, hwid, ip);
    const epoch = await storekeys.bumpEpoch(updated._id, slug);
    cache.invalidate('store:' + slug + ':' + String(updated._id));

    const exp = Math.min(store.now() + config.tokenTtlSec,
                         storekeys.expiryUnix(updated) || 4102444800);
    const token = tokens.sign({
      kid: String(updated._id),
      hwid,
      tier: 'store',
      ep: epoch,
      src: 'store',
      pslug: slug,
      iat: store.now(),
      exp,
    });

    await store.logAudit('auth', 'login', String(updated._id), `ip=${ip}`);
    return res.json({
      ok: true,
      product,
      token,
      expires_at: exp,
      server_time: store.now(),
      key: storekeys.view(updated),
    });
  }

  app.get('/api/v1/health', (req, res) => {
    res.json({ ok: true, service: 'araz-store-auth', version: 1, time: store.now() });
  });

  app.post('/api/v1/auth/login', loginLimiter, async (req, res) => {
    try {
      const { key, hwid } = req.body || {};
      if (typeof key !== 'string' || key.trim().length < 8) {
        return res.status(400).json({ ok: false, error: 'missing_key', message: 'key required' });
      }
      if (typeof hwid !== 'string' || !/^[a-f0-9]{32,64}$/i.test(hwid)) {
        return res.status(400).json({ ok: false, error: 'bad_hwid', message: 'hwid required' });
      }

      // multi-product store: each client names its product slug; store_keys rows are
      // filtered by that slug, so a PUBG key can never unlock the FiveM product.
      const product = (req.body && req.body.product) === 'pubg' ? 'pubg' : 'fivem';
      const slug = product === 'pubg' ? storekeys.PUBG_SLUG : storekeys.FIVEM_SLUG;

      // real store keys take precedence over the legacy local key collection
      const storeDoc = await storekeys.findByKey(key, slug);
      if (storeDoc) {
        return await loginWithStoreKey(storeDoc, hwid.toLowerCase(), clientIp(req), res, slug, product);
      }

      let doc = await store.findByRawKey(key);
      if (!doc) {
        return res.status(404).json({ ok: false, error: 'invalid_key', message: 'key not found' });
      }
      if (doc.revoked) {
        return res.status(403).json({ ok: false, error: 'revoked', message: 'key revoked' });
      }
      if (doc.expires_at && doc.expires_at < store.now()) {
        return res.status(403).json({ ok: false, error: 'expired', message: 'key expired' });
      }
      if (doc.hwid && doc.hwid.toLowerCase() !== hwid.toLowerCase()) {
        return res
          .status(403)
          .json({ ok: false, error: 'hwid_mismatch', message: 'key locked to another machine' });
      }

      doc = await store.activateIfNeeded(doc, hwid.toLowerCase(), clientIp(req));
      await store.touch(doc, clientIp(req));
      const epoch = await store.bumpEpoch(doc.key_id);
      cache.invalidate('local:' + doc.key_id);

      const exp = Math.min(store.now() + config.tokenTtlSec, doc.expires_at || 4102444800);
      const token = tokens.sign({
        kid: doc.key_id,
        hwid: hwid.toLowerCase(),
        tier: doc.tier || 'basic',
        ep: epoch,
        iat: store.now(),
        exp,
      });

      await store.logAudit('auth', 'login', doc.key_id, `ip=${clientIp(req)}`);
      res.json({
        ok: true,
        product: 'fivem',
        token,
        expires_at: exp,
        server_time: store.now(),
        key: keyView(doc),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'server_error', message: err.message });
    }
  });

  app.post('/api/v1/auth/heartbeat', heartbeatLimiter, async (req, res) => {
    try {
      const payload = authFromHeader(req);
      if (!payload) {
        return res.status(401).json({ ok: false, error: 'bad_token', message: 'invalid token' });
      }
      if (payload.exp < store.now()) {
        return res.status(401).json({ ok: false, error: 'token_expired', message: 'token expired' });
      }

      const isStore = payload.src === 'store';
      const storeSlug = payload.pslug || storekeys.FIVEM_SLUG;
      const doc = await cache.get(
        (isStore ? 'store:' + storeSlug + ':' : 'local:') + payload.kid,
        isStore ? () => storekeys.findById(payload.kid, storeSlug) : () => store.findById(payload.kid)
      );
      if (!doc) {
        return res.status(403).json({ ok: false, error: 'invalid_key', message: 'key deleted' });
      }
      if (isStore) {
        if (doc.cancelledAt) {
          return res.status(403).json({ ok: false, error: 'revoked', message: 'key cancelled' });
        }
        const expUnix = storekeys.expiryUnix(doc);
        if (expUnix && expUnix < store.now()) {
          return res.status(403).json({ ok: false, error: 'expired', message: 'key expired' });
        }
        if (doc.hwidLocked !== false && doc.hwid && doc.hwid.toLowerCase() !== payload.hwid) {
          return res.status(403).json({ ok: false, error: 'hwid_mismatch', message: 'hwid changed' });
        }
        // a bumped token_epoch means the key was kicked remotely; every older token dies here
        if (payload.ep !== (doc.token_epoch || 0)) {
          return res.status(403).json({ ok: false, error: 'kicked', message: 'session kicked' });
        }

        await storekeys.touch(doc, clientIp(req));

        const exp = Math.min(store.now() + config.tokenTtlSec,
                             storekeys.expiryUnix(doc) || 4102444800);
        const token = tokens.sign({
          kid: String(doc._id),
          hwid: payload.hwid,
          tier: 'store',
          ep: doc.token_epoch || 0,
          src: 'store',
          pslug: storeSlug,
          iat: store.now(),
          exp,
        });

        return res.json({
          ok: true,
          token,
          expires_at: exp,
          server_time: store.now(),
          key: storekeys.view(doc),
        });
      }

      if (doc.revoked) {
        return res.status(403).json({ ok: false, error: 'revoked', message: 'key revoked' });
      }
      if (doc.expires_at && doc.expires_at < store.now()) {
        return res.status(403).json({ ok: false, error: 'expired', message: 'key expired' });
      }
      if (doc.hwid && doc.hwid !== payload.hwid) {
        return res.status(403).json({ ok: false, error: 'hwid_mismatch', message: 'hwid changed' });
      }
      // a bumped token_epoch means the key was kicked remotely; every older token dies here
      if (payload.ep !== (doc.token_epoch || 0)) {
        return res.status(403).json({ ok: false, error: 'kicked', message: 'session kicked' });
      }

      await store.touch(doc, clientIp(req));

      const exp = Math.min(store.now() + config.tokenTtlSec, doc.expires_at || 4102444800);
      const token = tokens.sign({
        kid: doc.key_id,
        hwid: payload.hwid,
        tier: doc.tier || 'basic',
        ep: doc.token_epoch || 0,
        iat: store.now(),
        exp,
      });

      res.json({
        ok: true,
        token,
        expires_at: exp,
        server_time: store.now(),
        key: keyView(doc),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'server_error', message: err.message });
    }
  });

  // clean logout: kills the current session server-side (any older token of the key dies too)
  app.post('/api/v1/auth/logout', heartbeatLimiter, async (req, res) => {
    try {
      const payload = authFromHeader(req);
      if (!payload) {
        return res.status(401).json({ ok: false, error: 'bad_token' });
      }
      if (payload.src === 'store') {
        await storekeys.bumpEpoch(payload.kid);
        cache.invalidate('store:' + payload.kid);
      } else {
        await store.bumpEpoch(payload.kid);
        cache.invalidate('local:' + payload.kid);
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'server_error', message: err.message });
    }
  });

  // last audit entries for the bearer's own key (login/activate/kick history)
  app.get('/api/v1/auth/history', heartbeatLimiter, async (req, res) => {
    try {
      const payload = authFromHeader(req);
      if (!payload) {
        return res.status(401).json({ ok: false, error: 'bad_token' });
      }
      if (payload.exp < store.now()) {
        return res.status(401).json({ ok: false, error: 'token_expired' });
      }
      const entries = await store.history(payload.kid, 8);
      res.json({
        ok: true,
        entries: entries.map((entry) => ({
          action: entry.action,
          ts: entry.ts,
          detail: entry.detail || '',
        })),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'server_error', message: err.message });
    }
  });

  // ---- admin ----
  const requireAdmin = (req, res, next) => {
    const provided = req.headers['x-admin-key'];
    if (!provided || !safeEqual(provided, config.adminKey)) {
      return res.status(401).json({ ok: false, error: 'admin_denied' });
    }
    next();
  };

  app.post('/api/v1/admin/keys', requireAdmin, async (req, res) => {
    try {
      const { count = 1, plan = '1d', tier = 'basic', alias = '', note = '' } = req.body || {};
      const n = Math.min(Math.max(parseInt(count, 10) || 1, 1), 50);
      if (!store.planToSeconds(plan)) {
        return res.status(400).json({ ok: false, error: 'bad_plan' });
      }
      const created = await store.createKeys({ count: n, plan, tier, alias, note });
      res.json({ ok: true, keys: created });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'server_error', message: err.message });
    }
  });

  app.get('/api/v1/admin/keys', requireAdmin, async (req, res) => {
    try {
      const docs = await store.listKeys({
        limit: parseInt(req.query.limit, 10) || 50,
        alias: req.query.alias || '',
      });
      res.json({
        ok: true,
        keys: docs.map((doc) => ({
          key_id: doc.key_id,
          plan: doc.plan,
          tier: doc.tier,
          alias: doc.alias,
          hwid: doc.hwid ? `${doc.hwid.slice(0, 12)}...` : '',
          created_at: doc.created_at,
          expires_at: doc.expires_at,
          last_seen: doc.last_seen,
          revoked: doc.revoked,
          status: store.keyStatus(doc),
        })),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'server_error', message: err.message });
    }
  });

  app.post('/api/v1/admin/keys/:kid/revoke', requireAdmin, async (req, res) => {
    const revoked = (req.body || {}).revoked !== false;
    const done = await store.setRevoked(req.params.kid, revoked);
    cache.invalidate('local:' + req.params.kid);
    res.status(done ? 200 : 404).json({ ok: done });
  });

  app.post('/api/v1/admin/keys/:kid/reset-hwid', requireAdmin, async (req, res) => {
    const done = await store.resetHwid(req.params.kid);
    cache.invalidate('local:' + req.params.kid);
    res.status(done ? 200 : 404).json({ ok: done });
  });

  app.post('/api/v1/admin/keys/:kid/extend', requireAdmin, async (req, res) => {
    const seconds = parseInt((req.body || {}).seconds, 10);
    if (!seconds || seconds < 60 || seconds > 100 * 365 * 86400) {
      return res.status(400).json({ ok: false, error: 'bad_seconds' });
    }
    const done = await store.extend(req.params.kid, seconds);
    cache.invalidate('local:' + req.params.kid);
    res.status(done ? 200 : 404).json({ ok: done });
  });

  app.post('/api/v1/admin/keys/:kid/kick', requireAdmin, async (req, res) => {
    const done = await store.kick(req.params.kid);
    cache.invalidate('local:' + req.params.kid);
    res.status(done ? 200 : 404).json({ ok: done });
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ ok: false, error: 'server_error' });
  });

  return app;
}

module.exports = { createApp };


