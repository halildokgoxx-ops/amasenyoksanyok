'use strict';

const SLUG_CHARS = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  İ: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  Ç: 'c',
  Ğ: 'g',
  Ö: 'o',
  Ş: 's',
  Ü: 'u'
};

function slugify(text) {
  const base = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[çğıİöşüÇĞÖŞÜ]/g, (ch) => SLUG_CHARS[ch] || ch)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || 'urun';
}

function text(value, min, max) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) return null;
  return trimmed;
}

function optionalText(value, max) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length > max) return null;
  return trimmed;
}

function parsePrice(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value > 10_000_000) return null;
    return Math.round(value * 100) / 100;
  }
  let text = String(value).trim().replace(/\s/g, '').replace(/(₺|TL)$/i, '');
  // "1.299,90" gibi Türkçe biçimde nokta binlik, virgül ondalıktır; sadece nokta varsa ondalıktır.
  if (text.includes(',')) {
    text = text.replace(/\./g, '').replace(',', '.');
  }
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0 || number > 10_000_000) return null;
  return Math.round(number * 100) / 100;
}

function parseBoolean(value, fallback) {
  if (typeof value === 'boolean') return value;
  return fallback;
}

const PACKAGE_TYPES = [
  { key: 'daily', label: 'Günlük', days: 1 },
  { key: 'weekly', label: 'Haftalık', days: 7 },
  { key: 'monthly', label: 'Aylık', days: 30 },
  { key: 'lifetime', label: 'Sınırsız', days: 0 }
];

const PRODUCT_KINDS = ['internal', 'external', 'spoofer', 'mobile', 'other'];

function validatePackages(input) {
  const errors = [];
  if (input === undefined || input === null) return { errors, value: [] };
  if (!Array.isArray(input)) {
    return { errors: ['Paketler liste biçiminde olmalı.'], value: [] };
  }
  if (input.length > PACKAGE_TYPES.length) {
    return { errors: ['En fazla 4 paket tanımlanabilir.'], value: [] };
  }

  const picked = new Map();
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') {
      errors.push('Paket kaydı geçersiz.');
      continue;
    }
    const type = PACKAGE_TYPES.find((item) => item.key === entry.key);
    if (!type) {
      errors.push('Paket türü geçersiz (daily, weekly, monthly, lifetime).');
      continue;
    }
    const price = parsePrice(entry.price);
    if (price === null || price <= 0) {
      errors.push(`${type.label} paket fiyatı 0'dan büyük olmalı.`);
      continue;
    }
    let oldPrice = null;
    if (entry.oldPrice !== undefined && entry.oldPrice !== null && entry.oldPrice !== '') {
      oldPrice = parsePrice(entry.oldPrice);
      if (oldPrice === null || oldPrice <= price) {
        errors.push(`${type.label} paket eski fiyatı güncel fiyattan büyük olmalı.`);
        continue;
      }
    }
    picked.set(type.key, { key: type.key, price, oldPrice });
  }

  const value = PACKAGE_TYPES.filter((type) => picked.has(type.key)).map((type) => {
    const item = picked.get(type.key);
    return { key: type.key, price: item.price, oldPrice: item.oldPrice };
  });
  return { errors, value };
}

function packageView(item) {
  const type = PACKAGE_TYPES.find((entry) => entry.key === item.key);
  if (!type) return null;
  return {
    key: type.key,
    label: type.label,
    days: type.days,
    price: item.price,
    oldPrice: item.oldPrice ?? null
  };
}

function validateProduct(body) {
  const errors = [];
  if (!body || typeof body !== 'object') {
    return { errors: ['Geçersiz istek gövdesi.'], value: null };
  }

  const name = text(body.name, 2, 80);
  if (!name) errors.push('Ürün adı 2-80 karakter arasında olmalı.');

  const category = text(body.category, 1, 40);
  if (!category) errors.push('Kategori 1-40 karakter arasında olmalı.');

  let kind = 'external';
  if (body.kind !== undefined && body.kind !== null && body.kind !== '') {
    if (typeof body.kind !== 'string' || !PRODUCT_KINDS.includes(body.kind)) {
      errors.push('Tür internal, external, spoofer, mobile veya other olmalı.');
    } else {
      kind = body.kind;
    }
  }

  const description = text(body.description, 5, 2000);
  if (!description) errors.push('Açıklama 5-2000 karakter arasında olmalı.');

  const packageResult = validatePackages(body.packages);
  errors.push(...packageResult.errors);
  const packages = packageResult.value;

  let price = parsePrice(body.price);
  if (price === null && packages.length === 0) {
    errors.push('Fiyat 0 ile 10.000.000 arasında olmalı ya da en az bir paket girilmeli.');
  }

  let oldPrice = null;
  if (packages.length > 0) {
    // Vitrin fiyatı her zaman en ucuz paket olur; eski fiyat da o paketten gelir.
    price = Math.min(...packages.map((item) => item.price));
    const cheapest = packages.find((item) => item.price === price);
    oldPrice = cheapest && cheapest.oldPrice ? cheapest.oldPrice : null;
  } else if (body.oldPrice !== undefined && body.oldPrice !== null && body.oldPrice !== '') {
    oldPrice = parsePrice(body.oldPrice);
    if (oldPrice === null) {
      errors.push('Eski fiyat geçersiz.');
    } else if (price !== null && oldPrice <= price) {
      errors.push('Eski fiyat, güncel fiyattan büyük olmalı.');
    }
  }

  const badge = optionalText(body.badge, 16);
  if (badge === null) errors.push('Etiket en fazla 16 karakter olabilir.');

  const image = optionalText(body.image, 500);
  if (image === null) errors.push('Görsel adresi çok uzun.');
  if (image !== null && image !== '') {
    const isUpload = image.startsWith('/uploads/');
    const isRemote = /^https:\/\/[^\s]+$/i.test(image);
    if (!isUpload && !isRemote) {
      errors.push('Görsel adresi /uploads/ yolu veya https:// URL olmalı.');
    }
  }

  if (errors.length > 0) return { errors, value: null };

  return {
    errors: [],
    value: {
      name,
      category,
      kind,
      description,
      price,
      oldPrice,
      packages,
      badge,
      image,
      featured: parseBoolean(body.featured, false),
      hidden: parseBoolean(body.hidden, false),
      inStock: parseBoolean(body.inStock, true)
    }
  };
}

const DISCORD_INVITE_PATTERN = /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,64}$/;

function validateSettings(body) {
  const errors = [];
  if (!body || typeof body !== 'object') {
    return { errors: ['Geçersiz istek gövdesi.'], value: null };
  }

  const storeName = text(body.storeName, 2, 40);
  if (!storeName) errors.push('Mağaza adı 2-40 karakter arasında olmalı.');

  const heroTitle = text(body.heroTitle, 3, 90);
  if (!heroTitle) errors.push('Ana başlık 3-90 karakter arasında olmalı.');

  const heroSubtitle = text(body.heroSubtitle, 10, 300);
  if (!heroSubtitle) errors.push('Alt başlık 10-300 karakter arasında olmalı.');

  const announcement = optionalText(body.announcement, 140);
  if (announcement === null) errors.push('Duyuru en fazla 140 karakter olabilir.');

  const supportHours = text(body.supportHours, 1, 20);
  if (!supportHours) errors.push('Destek saatleri 1-20 karakter arasında olmalı.');

  const discordInvite = optionalText(body.discordInvite, 120);
  if (discordInvite === null) {
    errors.push('Discord adresi çok uzun.');
  } else if (discordInvite !== '' && !DISCORD_INVITE_PATTERN.test(discordInvite)) {
    errors.push('Discord adresi https://discord.gg/... veya https://discord.com/invite/... olmalı.');
  }

  if (errors.length > 0) return { errors, value: null };

  return {
    errors: [],
    value: {
      storeName,
      heroTitle,
      heroSubtitle,
      announcement,
      supportHours,
      discordInvite,
      updatedAt: new Date()
    }
  };
}

function publicProduct(doc) {
  return {
    id: String(doc._id),
    name: doc.name,
    slug: doc.slug,
    category: doc.category,
    kind: doc.kind || 'external',
    price: doc.price,
    oldPrice: doc.oldPrice ?? null,
    packages: (Array.isArray(doc.packages) ? doc.packages : [])
      .map(packageView)
      .filter(Boolean),
    description: doc.description,
    image: doc.image || '',
    badge: doc.badge || '',
    featured: Boolean(doc.featured),
    inStock: Boolean(doc.inStock)
  };
}

function adminProduct(doc) {
  return {
    ...publicProduct(doc),
    hidden: Boolean(doc.hidden),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
  };
}

function publicSettings(doc) {
  return {
    storeName: doc.storeName,
    heroTitle: doc.heroTitle,
    heroSubtitle: doc.heroSubtitle,
    announcement: doc.announcement || '',
    discordInvite: doc.discordInvite || '',
    supportHours: doc.supportHours
  };
}

module.exports = {
  PACKAGE_TYPES,
  PRODUCT_KINDS,
  slugify,
  validateProduct,
  validateSettings,
  publicProduct,
  adminProduct,
  publicSettings
};
