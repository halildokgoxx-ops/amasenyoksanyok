'use strict';

// Tüm oyun kataloğunu upsert eder; mevcut ürünlerin slug/paketlerini korur.
// Kullanım: node scripts/seed-catalog.js

const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { MongoClient } = require('mongodb');

const KIND_META = {
  internal: {
    label: 'Internal Hile',
    badge: 'INTERNAL',
    prices: [
      { key: 'daily', price: 179, oldPrice: 219 },
      { key: 'weekly', price: 349, oldPrice: 429 },
      { key: 'monthly', price: 649, oldPrice: 799 },
      { key: 'lifetime', price: 1499, oldPrice: 1799 }
    ]
  },
  external: {
    label: 'External Hile',
    badge: 'EXTERNAL',
    prices: [
      { key: 'daily', price: 129, oldPrice: 159 },
      { key: 'weekly', price: 249, oldPrice: 299 },
      { key: 'monthly', price: 449, oldPrice: 549 },
      { key: 'lifetime', price: 1099, oldPrice: 1299 }
    ]
  },
  spoofer: {
    label: 'Spoofer',
    badge: 'SPOOFER',
    prices: [
      { key: 'daily', price: 79, oldPrice: 99 },
      { key: 'weekly', price: 149, oldPrice: 199 },
      { key: 'monthly', price: 249, oldPrice: 329 },
      { key: 'lifetime', price: 599, oldPrice: 799 }
    ]
  },
  mobile: {
    label: 'Mobil Hile',
    badge: 'MOBİL',
    prices: [
      { key: 'daily', price: 99, oldPrice: 129 },
      { key: 'weekly', price: 199, oldPrice: 249 },
      { key: 'monthly', price: 349, oldPrice: 429 },
      { key: 'lifetime', price: 899, oldPrice: 1099 }
    ]
  }
};

const PC_GAMES = [
  { slug: 'valorant', name: 'Valorant', legacy: 'valorant-hile', featured: true },
  { slug: 'cs2', name: 'CS2' },
  { slug: 'roblox', name: 'Roblox', legacy: 'roblox-hile' },
  { slug: 'fortnite', name: 'Fortnite' },
  { slug: 'apex-legends', name: 'Apex Legends' },
  { slug: 'rust', name: 'Rust' },
  { slug: 'fivem', name: 'FiveM', legacy: 'fivem-hile' },
  { slug: 'steam-pubg', name: 'PUBG', legacy: 'steam-pubg-hile' },
  { slug: 'escape-from-tarkov', name: 'Escape from Tarkov' },
  { slug: 'rainbow-six-siege', name: 'Rainbow Six Siege' }
];

function descriptionFor(gameName, kind) {
  if (kind === 'internal') {
    return `${gameName} için internal hile: aimbot, ESP ve görsel modüller tek pakette. Günlük, haftalık, aylık ve sınırsız paketler; key anında teslim edilir, ilk girişte HWID’ne kilitlenir. Ban riski yok: imza oyun güncellemelerinde yenilenir.`;
  }
  if (kind === 'external') {
    return `${gameName} için external hile: aimbot, ESP ve görsel modüller; oyuna enjeksiyon yapmadan çalışır. Günlük, haftalık, aylık ve sınırsız paketler; key ile anında teslim. Ban riski yok.`;
  }
  if (kind === 'spoofer') {
    return `${gameName} için HWID spoofer: donanım kimliğini temizler, ban sonrası yeni HWID ile devam edersin. Günlük, haftalık, aylık ve sınırsız paketler, tek tık kurulum. Ban riski yok.`;
  }
  return `${gameName} için mobil hile: aimbot, ESP ve hız modülleri. Günlük, haftalık, aylık ve sınırsız paketler; key ile teslim, mobil ve emülatör uyumlu. Ban riski yok.`;
}

function newProduct(slug, name, category, kind, createdAt) {
  const meta = KIND_META[kind];
  const cheapest = meta.prices.reduce((min, item) => (item.price < min.price ? item : min), meta.prices[0]);
  return {
    slug,
    name,
    category,
    kind,
    price: cheapest.price,
    oldPrice: cheapest.oldPrice,
    packages: meta.prices.map((item) => ({ ...item })),
    description: descriptionFor(category, kind),
    badge: '',
    image: '',
    inStock: true,
    hidden: false,
    featured: false,
    createdAt,
    updatedAt: createdAt
  };
}

(async () => {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db();
  const products = db.collection('store_products');
  const now = new Date();
  let inserted = 0;
  let migrated = 0;
  const slugs = [];

  async function upsert(doc) {
    const result = await products.updateOne(
      { slug: doc.slug },
      { $setOnInsert: doc },
      { upsert: true }
    );
    if (result.upsertedCount) inserted += 1;
    slugs.push(doc.slug);
  }

  async function migrateLegacy(slug, updates) {
    const result = await products.updateOne({ slug }, { $set: { ...updates, updatedAt: now } });
    if (result.matchedCount) migrated += 1;
    slugs.push(slug);
  }

  for (const game of PC_GAMES) {
    if (game.legacy) {
      await migrateLegacy(game.legacy, {
        name: `${game.name} External Hile`,
        category: game.name,
        kind: 'external',
        description: descriptionFor(game.name, 'external')
      });
    } else {
      await upsert(newProduct(`${game.slug}-external`, `${game.name} External Hile`, game.name, 'external', now));
    }
    await upsert(newProduct(`${game.slug}-internal`, `${game.name} Internal Hile`, game.name, 'internal', now));
    await upsert(newProduct(`${game.slug}-spoofer`, `${game.name} Spoofer`, game.name, 'spoofer', now));
  }

  await migrateLegacy('pubg-mobile-hile', {
    name: 'PUBG Mobile Hile',
    category: 'PUBG Mobile',
    kind: 'mobile'
  });
  await upsert(newProduct('pubg-mobile-spoofer', 'PUBG Mobile Spoofer', 'PUBG Mobile', 'spoofer', now));

  await migrateLegacy('rob-run-hile', { name: 'Rob Run Hile', category: 'Rob Run', kind: 'mobile' });
  await migrateLegacy('rob-run-spoofer', { name: 'Rob Run Spoofer', category: 'Rob Run', kind: 'spoofer' });
  await migrateLegacy('hwid-spoofer', { name: 'HWID Spoofer', category: 'HWID', kind: 'spoofer' });

  // Keylere game/kind kopyala (mevcut keyler silinmez)
  const allProducts = await products.find({}, { projection: { slug: 1, category: 1, kind: 1 } }).toArray();
  const map = new Map(allProducts.map((product) => [product.slug, product]));
  const keys = await db.collection('store_keys').find({}).toArray();
  let keyUpdates = 0;
  for (const key of keys) {
    const product = map.get(key.productSlug);
    if (!product) continue;
    await db.collection('store_keys').updateOne(
      { _id: key._id },
      { $set: { game: product.category, kind: product.kind || 'external' } }
    );
    keyUpdates += 1;
  }

  const uniqueSlugs = [...new Set(slugs)].sort();
  const categories = await products
    .aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }, { $sort: { _id: 1 } }])
    .toArray();
  console.log(
    JSON.stringify(
      {
        inserted,
        migrated,
        keyUpdates,
        products: await products.countDocuments(),
        categories,
        slugs: uniqueSlugs
      },
      null,
      2
    )
  );
  await client.close();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

