'use strict';

const path = require('node:path');
const express = require('express');
const config = require('./src/config');
const { connectDatabase, closeDatabase, ensureSchema, seedDemoData, backfillProductPackages } = require('./src/db');
const { buildRouter } = require('./src/routes');

function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-DNS-Prefetch-Control': 'off',
    'X-Permitted-Cross-Domain-Policies': 'none',
    'Content-Security-Policy': [
      "default-src 'self'",
      "img-src 'self' data: https:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "connect-src 'self'",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'"
    ].join('; ')
  });
  if (config.cookieSecure) {
    res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
}

async function main() {
  const db = await connectDatabase();
  await ensureSchema(db);
  await seedDemoData(db);
  await backfillProductPackages(db);

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(express.json({ limit: '6mb' }));
  // Araz Store FiveM auth API (isolated under /authapi; secrets come from service env)
  try {
    const arazDb = require('./araz-auth/db');
    arazDb.connect()
      .then(() => console.log('[araz-auth] db connected'))
      .catch((err) => console.error('[araz-auth] db error:', err.message));
    const { createApp: createArazAuthApp } = require('./araz-auth/api');
    app.use('/authapi', createArazAuthApp());
    console.log('[araz-auth] mounted at /authapi');
  } catch (err) {
    console.error('[araz-auth] mount failed:', err.message);
  }

  // API yanıtları key/oturum verisi taşır; hiçbir katmanda önbelleklenmemeli.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });
  app.use('/api', buildRouter(db));

  // Yönetim paneli menüde yok; yalnızca bu gizli adresten açılır.
  const sendAdminPage = (req, res) => {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Robots-Tag': 'noindex, nofollow, noarchive'
    });
    res.sendFile(path.join(config.viewsDir, 'admin.html'));
  };
  app.get([config.adminPath, `${config.adminPath}/`], sendAdminPage);

  app.use(
    express.static(config.publicDir, {
      extensions: ['html'],
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}uploads${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        } else {
          // HTML/CSS/JS her açılışta doğrulanır; güncelleme sonrası eski dosya kullanılmaz.
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        }
      }
    })
  );

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Uç nokta bulunamadı.' });
    }
    res.status(404).sendFile(path.join(config.publicDir, '404.html'));
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: 'İstek gövdesi çok büyük.' });
    }
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Geçersiz JSON gövdesi.' });
    }
    console.error('[server] istek hatası:', error);
    res.status(500).json({ error: 'Sunucu hatası.' });
  });

  const server = app.listen(config.port, () => {
    console.log(`[server] Araz Store hazır → http://localhost:${config.port}`);
    console.log(`[server] Yönetim paneli → http://localhost:${config.port}${config.adminPath}`);
  });

  const shutdown = (signal) => {
    console.log(`\n[server] ${signal} alındı, kapatılıyor...`);
    server.close(async () => {
      await closeDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[server] Başlatılamadı:', error.message);
  process.exit(1);
});
