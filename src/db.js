'use strict';

const { MongoClient } = require('mongodb');
const config = require('./config');

const PRODUCTS = 'store_products';
const SETTINGS = 'store_settings';
const KEYS = 'store_keys';
const KEY_LOGS = 'store_key_logs';

const PACKAGE_DEFAULTS = {
  'valorant-hile': [
    { key: 'daily', price: 149, oldPrice: 199 },
    { key: 'weekly', price: 349, oldPrice: 429 },
    { key: 'monthly', price: 599, oldPrice: 749 },
    { key: 'lifetime', price: 1499, oldPrice: null }
  ],
  'hwid-spoofer': [
    { key: 'daily', price: 79, oldPrice: 99 },
    { key: 'weekly', price: 149, oldPrice: 199 },
    { key: 'monthly', price: 249, oldPrice: 329 },
    { key: 'lifetime', price: 599, oldPrice: 799 }
  ],
  'roblox-hile': [
    { key: 'daily', price: 99, oldPrice: 129 },
    { key: 'weekly', price: 189, oldPrice: 239 },
    { key: 'monthly', price: 349, oldPrice: null },
    { key: 'lifetime', price: 899, oldPrice: null }
  ],
  'fivem-hile': [
    { key: 'daily', price: 119, oldPrice: 149 },
    { key: 'weekly', price: 229, oldPrice: 299 },
    { key: 'monthly', price: 399, oldPrice: 549 },
    { key: 'lifetime', price: 999, oldPrice: 1299 }
  ],
  'rob-run-hile': [
    { key: 'daily', price: 129, oldPrice: 159 },
    { key: 'weekly', price: 249, oldPrice: 299 },
    { key: 'monthly', price: 449, oldPrice: 549 },
    { key: 'lifetime', price: 1099, oldPrice: 1299 }
  ],
  'rob-run-spoofer': [
    { key: 'daily', price: 89, oldPrice: 109 },
    { key: 'weekly', price: 169, oldPrice: 199 },
    { key: 'monthly', price: 279, oldPrice: 329 },
    { key: 'lifetime', price: 699, oldPrice: 849 }
  ],
  'steam-pubg-hile': [
    { key: 'daily', price: 149, oldPrice: 189 },
    { key: 'weekly', price: 299, oldPrice: 369 },
    { key: 'monthly', price: 549, oldPrice: 699 },
    { key: 'lifetime', price: 1299, oldPrice: 1599 }
  ],
  'pubg-mobile-hile': [
    { key: 'daily', price: 99, oldPrice: 129 },
    { key: 'weekly', price: 199, oldPrice: 249 },
    { key: 'monthly', price: 349, oldPrice: 429 },
    { key: 'lifetime', price: 899, oldPrice: 1099 }
  ]
};

const DEMO_PRODUCTS = [
  {
    name: 'Valorant Hile',
    category: 'Hile',
    price: 149,
    oldPrice: 199,
    packages: PACKAGE_DEFAULTS['valorant-hile'],
    description:
      'Aimbot, ESP ve skin changer tek pakette. Günlük, haftalık, aylık ve sınırsız paket seçenekleriyle key anında teslim edilir; ilk girişte HWID’ne kilitlenir, süre o anda başlar. Ban riski yok: düşük tespit oranlı imza her Vanguard güncellemesinde yenilenir.',
    badge: 'EN ÇOK SATAN',
    featured: true
  },
  {
    name: 'HWID Spoofer',
    category: 'Spoofer',
    price: 79,
    oldPrice: 99,
    packages: PACKAGE_DEFAULTS['hwid-spoofer'],
    description:
      'Donanım kimliğini kalıcı olarak yeniler; ban sonrası temiz HWID ile devam edersin. Günlük, haftalık, aylık ve sınırsız paketler, tek tık kurulum, Windows 10/11 64-bit. Ban riski yok.',
    badge: 'HWID',
    featured: true
  },
  {
    name: 'Roblox Hile',
    category: 'Hile',
    price: 99,
    oldPrice: 129,
    packages: PACKAGE_DEFAULTS['roblox-hile'],
    description:
      'ESP, speed ve aim modülleri. Günlük, haftalık, aylık ve sınırsız paket seçenekleri; key ile teslim, oyun güncellemelerinde imza kısa sürede yenilenir. Ban riski yok.',
    badge: 'YENİ',
    featured: false
  },
  {
    name: 'FiveM Hile',
    category: 'Hile',
    price: 119,
    oldPrice: 149,
    packages: PACKAGE_DEFAULTS['fivem-hile'],
    description:
      'FiveM sunucularında ESP, araç ve aim özellikleri. Günlük, haftalık, aylık ve sınırsız paketler; key ile teslim, sunucu koruma güncellemelerinde destek Discord üzerinden verilir. Ban riski yok.',
    badge: '',
    featured: true
  },
  {
    name: 'Rob Run Hile',
    category: 'Hile',
    price: 129,
    oldPrice: 159,
    packages: PACKAGE_DEFAULTS['rob-run-hile'],
    description:
      'Rob Run için aimbot, ESP ve hız modülleri tek pakette. Günlük, haftalık, aylık ve sınırsız seçenekleriyle key anında teslim edilir; ilk girişte HWID’ne kilitlenir, süre o anda başlar. Ban riski yok.',
    badge: 'YENİ',
    featured: false
  },
  {
    name: 'Rob Run Spoofer',
    category: 'Spoofer',
    price: 89,
    oldPrice: 109,
    packages: PACKAGE_DEFAULTS['rob-run-spoofer'],
    description:
      'Rob Run için donanım kimliğini temizler; ban sonrası yeni HWID ile devam edersin. Günlük, haftalık, aylık ve sınırsız paketler, tek tık kurulum. Ban riski yok.',
    badge: 'YENİ',
    featured: false
  },
  {
    name: 'Steam PUBG Hile',
    category: 'Hile',
    price: 149,
    oldPrice: 189,
    packages: PACKAGE_DEFAULTS['steam-pubg-hile'],
    description:
      'Steam PUBG için aimbot, ESP ve recoil kontrolü tek pakette. Günlük, haftalık, aylık ve sınırsız seçenekleriyle key anında teslim edilir; ilk girişte HWID’ne kilitlenir, süre o anda başlar. Ban riski yok.',
    badge: 'YENİ',
    featured: false
  },
  {
    name: 'PUBG Mobile Hile',
    category: 'Hile',
    price: 99,
    oldPrice: 129,
    packages: PACKAGE_DEFAULTS['pubg-mobile-hile'],
    description:
      'PUBG Mobile için aimbot, ESP ve hız modülleri. Günlük, haftalık, aylık ve sınırsız paketler; key ile teslim, mobil ve emülatör uyumlu. Ban riski yok.',
    badge: 'MOBİL',
    featured: false
  }
];

let client = null;

async function connectDatabase() {
  client = new MongoClient(config.mongoUri, {
    serverSelectionTimeoutMS: 8000,
    appName: 'ArazStoreWeb'
  });
  try {
    await client.connect();
    const db = client.db();
    await db.command({ ping: 1 });
    console.log(`[db] MongoDB bağlantısı tamam → veritabanı: ${db.databaseName}`);
    return db;
  } catch (error) {
    await client.close().catch(() => {});
    client = null;
    throw new Error(
      `MongoDB bağlantısı kurulamadı: ${error.message}\n` +
        "İpucu: yerel veritabanı için 'npm run db' ile mongod'u başlatın veya .env içindeki MONGODB_URI'yi kontrol edin."
    );
  }
}

async function closeDatabase() {
  if (client) {
    await client.close();
    client = null;
  }
}

async function ensureSchema(db) {
  await db.collection(PRODUCTS).createIndexes([
    { key: { slug: 1 }, name: 'slug_unique', unique: true },
    { key: { createdAt: -1 }, name: 'created_desc' },
    { key: { hidden: 1, featured: -1, createdAt: -1 }, name: 'storefront' }
  ]);
  await db.collection(KEYS).createIndexes([
    { key: { key: 1 }, name: 'key_unique', unique: true },
    { key: { productId: 1, createdAt: -1 }, name: 'product_recent' },
    { key: { cancelledAt: 1, expiresAt: 1 }, name: 'status_scan' },
    { key: { createdAt: -1 }, name: 'created_desc' }
  ]);
  await db.collection(KEY_LOGS).createIndexes([
    { key: { at: -1 }, name: 'recent' },
    { key: { keyId: 1, at: -1 }, name: 'key_recent' }
  ]);
  await db.collection(SETTINGS).updateOne(
    { _id: 'site' },
    { $setOnInsert: defaultSettings() },
    { upsert: true }
  );
  await db.collection(SETTINGS).updateOne(
    { _id: 'site', sessionEpoch: { $exists: false } },
    { $set: { sessionEpoch: 1 } }
  );
}


function defaultSettings() {
  return {
    storeName: 'Araz Store',
    heroTitle: 'Oyununu bir üst seviyeye taşı',
    heroSubtitle:
      'Valorant, FiveM, Roblox ve HWID spoofer ürünlerinde key ile anında teslim. Günlük, haftalık, aylık ve sınırsız paket seçenekleri; ban riski yok.',
    announcement: 'Ban riski yok • Günlük, haftalık, aylık ve sınırsız paketler',
    discordInvite: config.discordInvite || '',
    supportHours: '7/24',
    sessionEpoch: 1,
    updatedAt: new Date()
  };
}

async function seedDemoData(db) {
  const settings = await db.collection(SETTINGS).findOne({ _id: 'site' });
  if (settings && !settings.discordInvite && config.discordInvite) {
    await db
      .collection(SETTINGS)
      .updateOne({ _id: 'site' }, { $set: { discordInvite: config.discordInvite } });
  }
  if (!config.seedDemo) return;

  const productCount = await db.collection(PRODUCTS).estimatedDocumentCount();
  if (productCount === 0) {
    const { slugify } = require('./store');
    const now = Date.now();
    const docs = DEMO_PRODUCTS.map((item, index) => ({
      ...item,
      slug: slugify(item.name),
      image: '',
      inStock: true,
      hidden: false,
      createdAt: new Date(now - index * 60 * 1000),
      updatedAt: new Date(now - index * 60 * 1000)
    }));
    await db.collection(PRODUCTS).insertMany(docs);
    console.log(`[db] ${docs.length} örnek ürün eklendi (SEED_DEMO=true).`);
  }
}


async function backfillProductPackages(db) {
  const marked = await db.collection(SETTINGS).findOne({ _id: 'site', packagesBackfilled: true });
  if (marked) return;

  let updated = 0;
  for (const [slug, packages] of Object.entries(PACKAGE_DEFAULTS)) {
    const cheapest = packages.reduce((min, item) => (item.price < min.price ? item : min), packages[0]);
    const result = await db.collection(PRODUCTS).updateOne(
      { slug, packages: { $exists: false } },
      { $set: { packages, price: cheapest.price, oldPrice: cheapest.oldPrice ?? null } }
    );
    updated += result.modifiedCount;
  }
  await db.collection(SETTINGS).updateOne({ _id: 'site' }, { $set: { packagesBackfilled: true } });
  if (updated > 0) console.log(`[db] ${updated} ürüne paket fiyatları eklendi.`);
}

module.exports = {
  PRODUCTS,
  SETTINGS,
  KEYS,
  KEY_LOGS,
  connectDatabase,
  closeDatabase,
  ensureSchema,
  seedDemoData,
  backfillProductPackages,
  defaultSettings
};

