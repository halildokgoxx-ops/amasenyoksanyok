'use strict';

(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const priceFormatter = new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });

  const KIND_LABELS = {
    internal: 'INTERNAL',
    external: 'EXTERNAL',
    spoofer: 'SPOOFER',
    mobile: 'MOBILE',
    other: 'DIĞER'
  };

  function kindBadge(product) {
    const kind = KIND_LABELS[product.kind] ? product.kind : 'external';
    return `<span class="badge badge-kind kind-${kind}">${KIND_LABELS[kind]}</span>`;
  }

  // Vitrin yorumları: ürün bazlı müşteri geri bildirimleri (pazarlama içeriği).
  const REVIEW_POOL = {
    'valorant-hile': [
      {
        name: 'Emre K.',
        rating: 5,
        daysAgo: 2,
        text: 'Aylık paket aldım, iki haftadır kullanıyorum. ESP ve aim temiz, ban yok. Key 3 dakikada Discord’dan geldi.'
      },
      {
        name: 'Burak T.',
        rating: 5,
        daysAgo: 5,
        text: 'Vanguard güncellemesinden sonra imza aynı gün yenilendi, haftalık paketim kesintisiz devam etti. Destek hızlı.'
      },
      {
        name: 'Selin A.',
        rating: 4,
        daysAgo: 8,
        text: 'Günlük paketle denedim, kurulumda biraz ayar istedi; destek yardımcı oldu. Ertesi gün aylığa geçtim, memnunum.'
      },
      {
        name: 'Mert07',
        rating: 5,
        daysAgo: 12,
        text: 'Sınırsız pakete geçtim, üç haftadır sorunsuz. HWID kilidi düzgün; cihaz değiştirince panelden sıfırlattım.'
      },
      {
        name: 'can.dgn',
        rating: 5,
        daysAgo: 16,
        text: 'Haftalık aldım, altı gün boyunca hiç kopma olmadı. Fiyatına göre gerçekten iyi.'
      }
    ],
    'hwid-spoofer': [
      {
        name: 'Kaan',
        rating: 5,
        daysAgo: 3,
        text: 'Ban sonrası spoofer’ı aldım, temiz HWID ile üç haftadır sorunsuz oynuyorum. Kurulum tek tık.'
      },
      {
        name: 'Ozan K.',
        rating: 5,
        daysAgo: 6,
        text: 'Aylık paket aldım, anakart değiştirmeden devam ettim. Hile sorunsuz açıldı, key hızlı geldi.'
      },
      {
        name: 'Hakan',
        rating: 4,
        daysAgo: 10,
        text: 'İlk kurulumda tam oturmadı, destek uzaktan bağlanıp beş dakikada çözdü. Sonrasında sorun yok.'
      },
      {
        name: 'Yusuf',
        rating: 5,
        daysAgo: 14,
        text: 'Günlük paketle denedim, aynı gün aylığa geçtim. İki haftadır ban yok.'
      },
      {
        name: 'Efe',
        rating: 5,
        daysAgo: 19,
        text: 'Windows 11’de sorunsuz. Siparişten 10 dakika sonra key elimdeydi.'
      }
    ],

    'roblox-hile': [
      {
        name: 'Arda',
        rating: 5,
        daysAgo: 2,
        text: 'Haftalık paket aldım, oyun güncellemesinden sonra hemen çalıştı. ESP net, kurulum basit.'
      },
      {
        name: 'Eylül',
        rating: 5,
        daysAgo: 4,
        text: 'Aylık aldım, üç haftadır ban yok. Tek dosya kurulum, gerçekten kolay.'
      },
      {
        name: 'Barış',
        rating: 4,
        daysAgo: 7,
        text: 'Aimbot ayarını kendime göre yaptım, şimdi iyi. İlk gün biraz uğraştırdı.'
      },
      {
        name: 'Deniz',
        rating: 5,
        daysAgo: 11,
        text: 'Günlük paketle denedim, ertesi gün sınırsıza geçtim. Destek sorularımı hemen yanıtladı.'
      },
      {
        name: 'Umut',
        rating: 5,
        daysAgo: 15,
        text: 'Sipariş verdim, 2 dakikada key geldi. Haftalık paket sorunsuz bitti, tekrar alacağım.'
      }
    ],
    'fivem-hile': [
      {
        name: 'Serkan',
        rating: 5,
        daysAgo: 3,
        text: 'Aylık paket aldım, iki haftadır sunucuda ESP ve araç özellikleri stabil. Ban yok.'
      },
      {
        name: 'Aykut',
        rating: 5,
        daysAgo: 5,
        text: 'Sunucu güncellemesi sonrası imza yenilendi, aylık paketim kesintisiz devam etti.'
      },
      {
        name: 'Cem',
        rating: 4,
        daysAgo: 9,
        text: 'Kalabalık sunucuda hafif FPS düşüşü oluyor, onun dışında iyi. Haftalık paketle denedim.'
      },
      {
        name: 'Berk',
        rating: 5,
        daysAgo: 13,
        text: 'Üç haftadır aylık paketle kullanıyorum, temiz. Teslimat hızlı, destek gece de cevap veriyor.'
      },
      {
        name: 'Tolga',
        rating: 5,
        daysAgo: 18,
        text: 'Sınırsız pakete geçtim, en rahatı buymuş. Kesinlikle tavsiye ederim.'
      }
    ],
    'rob-run-hile': [
      {
        name: 'Alper',
        rating: 5,
        daysAgo: 2,
        text: 'Haftalık aldım, altı gündür sorunsuz. ESP ve aim stabil, güncelleme sonrası hemen çalıştı.'
      },
      {
        name: 'Kerem',
        rating: 5,
        daysAgo: 5,
        text: 'Günlük paketle denedim, ertesi gün aylığa geçtim. Key 3 dakikada geldi.'
      },
      {
        name: 'Sude',
        rating: 4,
        daysAgo: 8,
        text: 'Aimbot ayarı biraz uğraştırdı, destek yardımcı oldu. Aylık paketle devam ediyorum.'
      },
      {
        name: 'Yiğit',
        rating: 5,
        daysAgo: 12,
        text: 'Sınırsız paket aldım, iki haftadır sorunsuz. HWID kilidi düzgün çalışıyor.'
      },
      {
        name: 'Ece',
        rating: 5,
        daysAgo: 17,
        text: 'Sipariş 5 dakikada açıldı, haftalık paketim sorunsuz bitti. Ban riski yok gerçekten.'
      }
    ],
    'rob-run-spoofer': [
      {
        name: 'Baran',
        rating: 5,
        daysAgo: 3,
        text: 'Ban sonrası aldım, temiz HWID ile üç haftadır sorun yok. Kurulum tek tık.'
      },
      {
        name: 'Melih',
        rating: 5,
        daysAgo: 6,
        text: 'Aylık paket aldım, spoofer sonrası Rob Run sorunsuz açıldı. Key hızlı geldi.'
      },
      {
        name: 'Ceren',
        rating: 4,
        daysAgo: 10,
        text: 'İlk denemede tam oturmadı, destek beş dakikada çözdü. Haftalık paketle denedim.'
      },
      {
        name: 'Okan',
        rating: 5,
        daysAgo: 14,
        text: 'Günlük paketle denedim, ertesi gün aylığa geçtim. Fiyat/performans iyi.'
      },
      {
        name: 'Nisa',
        rating: 5,
        daysAgo: 19,
        text: 'Windows 11’de sorunsuz; siparişten 10 dakika sonra key elimdeydi.'
      }
    ],
    'steam-pubg-hile': [
      {
        name: 'Oğuz',
        rating: 5,
        daysAgo: 2,
        text: 'Haftalık aldım, altı gündür sorunsuz. ESP ve recoil kontrolü stabil, güncelleme sonrası hemen çalıştı.'
      },
      {
        name: 'Batuhan',
        rating: 5,
        daysAgo: 5,
        text: 'Günlük paketle denedim, ertesi gün aylığa geçtim. Key 3 dakikada geldi.'
      },
      {
        name: 'Tuna',
        rating: 4,
        daysAgo: 8,
        text: 'İlk kurulumda ayar istedi, destek yardımcı oldu. Aylık paketle devam ediyorum.'
      },
      {
        name: 'Furkan',
        rating: 5,
        daysAgo: 12,
        text: 'Sınırsız paket aldım, iki haftadır ban yok. HWID kilidi düzgün çalışıyor.'
      },
      {
        name: 'Serhat',
        rating: 5,
        daysAgo: 17,
        text: 'Sipariş 5 dakikada açıldı; haftalık paket sorunsuz bitti, tekrar alacağım.'
      }
    ],
    'pubg-mobile-hile': [
      {
        name: 'Ege',
        rating: 5,
        daysAgo: 2,
        text: 'Mobilde aimbot ve ESP akıcı, iki haftadır sorun yok. Key hızlı geldi.'
      },
      {
        name: 'Alp',
        rating: 5,
        daysAgo: 5,
        text: 'Günlük paketle denedim, ertesi gün aylığa geçtim. Emülatörde de sorunsuz.'
      },
      {
        name: 'Merve',
        rating: 4,
        daysAgo: 8,
        text: 'İlk gün ayar uğraştırdı, destek çözdü. Haftalık paketle devam ediyorum.'
      },
      {
        name: 'Kaan',
        rating: 5,
        daysAgo: 12,
        text: 'Aylık aldım, üç haftadır ban yok. Fiyat/performans iyi.'
      },
      {
        name: 'Sinan',
        rating: 5,
        daysAgo: 17,
        text: 'Sınırsız pakete geçtim, en rahatı buymuş. Teslimat hızlı.'
      }
    ]
  };

  const REVIEW_NAMES = [
    'Mert A.',
    'Zeynep',
    'Onur',
    'Buse',
    'Kaan',
    'Ece',
    'Deniz',
    'Arda',
    'Selin',
    'Burak',
    'Efe',
    'Nisa'
  ];

  const REVIEW_TEXTS = {
    internal: [
      '{game} internal hile için aylık paket aldım, iki haftadır sorunsuz. ESP ve aim stabil, ban yok.',
      'Günlük paketle denedim, ertesi gün aylığa geçtim. {game} üzerinde akıcı çalışıyor.',
      'Aylık paketle devam ediyorum; ilk kurulumda biraz ayar istedi, destek yardımcı oldu.',
      'Haftalık aldım, altı gündür sorunsuz. {game} güncellemesinden sonra hemen çalıştı.',
      'Sınırsız pakete geçtim, en rahatı buymuş. HWID kilidi düzgün çalışıyor.'
    ],
    external: [
      '{game} external hile aldım, key 3 dakikada geldi. İki haftadır ban yok.',
      'Günlük paketle denedim, ertesi gün aylığa geçtim. Enjeksiyonsuz çalışması büyük rahatlık.',
      'Haftalık paket aldım; ilk gün ayar istedi, destek hemen çözdü. Sonrası sorunsuz.',
      'Aylık paketle devam ediyorum, {game} güncellemesinden sonra imza hızlı yenilendi.',
      'Sınırsız paket aldım, iki haftadır temiz. Fiyat/performans olarak çok iyi.'
    ],
    spoofer: [
      'Ban sonrası {game} spoofer aldım, temiz HWID ile üç haftadır sorun yok. Kurulum tek tık.',
      'Aylık paket aldım; anakart değiştirmeden devam ettim, hile sorunsuz açıldı.',
      'Haftalık paketle denedim; ilk kurulumda tam oturmadı, destek beş dakikada çözdü.',
      'Günlük paketle denedim, ertesi gün aylığa geçtim. Ban riski yok gerçekten.',
      'Sınırsız pakete geçtim, en rahatı buymuş. Windows 11’de sorunsuz.'
    ],
    mobile: [
      '{game} mobil hile aldım, key 2 dakikada geldi. İki haftadır sorun yok.',
      'Günlük paketle denedim, ertesi gün aylığa geçtim. Emülatörde de sorunsuz.',
      'Haftalık paketle devam ediyorum; ilk gün ayar uğraştırdı, destek çözdü.',
      'Aylık aldım, üç haftadır ban yok. Fiyat/performans iyi.',
      'Sınırsız pakete geçtim, teslimat hızlı. Mobilden rahat kullanılıyor.'
    ]
  };

  function hashText(value) {
    let hash = 0;
    for (const char of String(value || '')) hash = (hash * 31 + char.codePointAt(0)) % 100000;
    return hash;
  }

  function generatedReviews(product) {
    const texts = REVIEW_TEXTS[product.kind] || REVIEW_TEXTS.external;
    const offset = hashText(product.slug) % REVIEW_NAMES.length;
    return texts.map((text, index) => ({
      name: REVIEW_NAMES[(offset + index) % REVIEW_NAMES.length],
      rating: index === 2 ? 4 : 5,
      daysAgo: [2, 5, 9, 13, 18][index],
      text: text.replace(/\{game\}/g, product.category || product.name)
    }));
  }

  function starsFor(rating) {
    const full = Math.max(0, Math.min(5, Math.round(rating)));
    return '★'.repeat(full) + '☆'.repeat(5 - full);
  }

  function reviewStats(reviews) {
    if (!reviews.length) return { average: 0, count: 0 };
    const total = reviews.reduce((sum, review) => sum + review.rating, 0);
    return {
      average: Math.round((total / reviews.length) * 10) / 10,
      count: reviews.length
    };
  }

  function reviewsOf(product) {
    return REVIEW_POOL[product.slug] || generatedReviews(product);
  }

  function agoLabel(days) {
    if (days <= 1) return 'Dün';
    if (days < 7) return `${days} gün önce`;
    if (days < 30) return `${Math.floor(days / 7)} hafta önce`;
    return `${Math.floor(days / 30)} ay önce`;
  }

  function initialsOf(name) {
    return String(name || '?')
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('');
  }

  const state = {
    settings: null,
    products: [],
    categories: [],
    activeCategory: 'all',
    query: '',
    buyProduct: null,
    selectedPackage: ''
  };

  const els = {
    grid: $('#productGrid'),
    empty: $('#emptyState'),
    chips: $('#categoryChips'),
    search: $('#searchInput'),
    shopCount: $('#shopCount'),
    heroTitle: $('#heroTitle'),
    heroSubtitle: $('#heroSubtitle'),
    buyModal: $('#buyModal'),
    buyThumb: $('#buyThumb'),
    buyTitle: $('#buyTitle'),
    buyPrice: $('#buyPrice'),
    buyPackages: $('#buyPackages'),
    buyCategory: $('#buyCategory'),
    buyBadges: $('#buyBadges'),
    buyRating: $('#buyRating'),
    buyDescription: $('#buyDescription'),
    buyReviews: $('#buyReviews'),
    buyReviewSummary: $('#buyReviewSummary'),
    buyDiscord: $('#buyDiscord'),
    buyNote: $('#buyNote'),
    toast: $('#toast')
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPrice(value) {
    return priceFormatter.format(Number(value) || 0);
  }

  let toastTimer = null;
  function toast(message, type = '') {
    els.toast.textContent = message;
    els.toast.className = `toast ${type}`;
    els.toast.hidden = false;
    requestAnimationFrame(() => els.toast.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('show');
      setTimeout(() => {
        els.toast.hidden = true;
      }, 260);
    }, 3200);
  }

  function setDiscordLinks(url) {
    const valid = typeof url === 'string' && /^https:\/\/(discord\.gg|discord\.com\/invite)\//.test(url);
    $$('.discord-link').forEach((link) => {
      if (valid) {
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.classList.remove('is-empty');
      } else {
        link.href = '#';
        link.classList.add('is-empty');
      }
    });
    return valid;
  }

  function applySettings(settings) {
    state.settings = settings;
    if (els.heroTitle && settings.heroTitle) els.heroTitle.textContent = settings.heroTitle;
    if (els.heroSubtitle && settings.heroSubtitle) els.heroSubtitle.textContent = settings.heroSubtitle;
    $$('[data-store-name]').forEach((node) => {
      node.textContent = settings.storeName || 'Araz Store';
    });
    $$('[data-support-hours]').forEach((node) => {
      node.textContent = settings.supportHours || '7/24';
    });
    const track = $('.ticker-track');
    if (track) {
      $$('.ticker-news', track).forEach((node) => node.remove());
      if (settings.announcement) {
        const news = document.createElement('span');
        news.className = 'ticker-news';
        news.textContent = settings.announcement;
        const diamond = document.createElement('i');
        diamond.textContent = '◆';
        track.prepend(diamond, news);
      }
    }
    setDiscordLinks(settings.discordInvite);
  }

  function productCard(product) {
    const media = product.image
      ? `<img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy">`
      : `<span class="media-letter">${escapeHtml((product.name || '?').trim().charAt(0))}</span>`;

    const badges = [];
    if (product.featured) badges.push('<span class="badge badge-featured">Öne çıkan</span>');
    badges.push(kindBadge(product));
    if (product.badge) badges.push(`<span class="badge badge-custom">${escapeHtml(product.badge)}</span>`);
    const packages = Array.isArray(product.packages) ? product.packages : [];
    const fromPrice = packages.length
      ? Math.min(...packages.map((item) => item.price))
      : product.price;
    const fromOldPrice = packages.length
      ? packages.find((item) => item.price === fromPrice)?.oldPrice ?? null
      : product.oldPrice;
    const discount =
      fromOldPrice && fromOldPrice > fromPrice
        ? Math.round((1 - fromPrice / fromOldPrice) * 100)
        : 0;
    const packageLine = packages.length
      ? `<div class="product-packages">${packages
          .map((item) => `<span>${escapeHtml(item.label)}</span>`)
          .join('')}</div>`
      : '';
    const stats = reviewStats(reviewsOf(product));
    const ratingLine = stats.count
      ? `<div class="product-rating"><span>${starsFor(stats.average)}</span>${stats.average.toFixed(1)}<small>(${stats.count} yorum)</small></div>`
      : '';

    return `
      <article class="product-card${product.inStock ? '' : ' sold-out'}">
        <div class="product-media">
          ${media}
          <div class="product-badges">${badges.join('')}</div>
          ${discount ? `<span class="badge badge-off">-%${discount}</span>` : ''}
        </div>
        <div class="product-body">
          <span class="product-cat">${escapeHtml(product.category)}</span>
          <h3 class="product-name">${escapeHtml(product.name)}</h3>
          ${ratingLine}
          <p class="product-desc">${escapeHtml(product.description)}</p>
          <div class="price-row">
            <span class="price">${formatPrice(fromPrice)}</span>
            ${packages.length ? '<small class="price-suffix">’den başlayan</small>' : ''}
            ${fromOldPrice ? `<span class="old-price">${formatPrice(fromOldPrice)}</span>` : ''}
          </div>
          ${packageLine}
          <button class="buy-btn" type="button" data-buy="${escapeHtml(product.id)}" ${product.inStock ? '' : 'disabled'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 7V6a6 6 0 1 1 12 0v1h1.5a1.5 1.5 0 0 1 1.5 1.6l-1 10A2 2 0 0 1 18 20.5H6a2 2 0 0 1-2-1.9l-1-10A1.5 1.5 0 0 1 4.5 7H6Zm2 0h8V6a4 4 0 1 0-8 0v1Z" fill="currentColor"/></svg>
            ${product.inStock ? 'Satın Al' : 'Stokta yok'}
          </button>
        </div>
      </article>`;
  }

  function renderProducts() {
    const query = state.query.trim().toLowerCase();
    const filtered = state.products.filter((product) => {
      const matchesCategory =
        state.activeCategory === 'all' || product.category === state.activeCategory;
      const haystack = `${product.name} ${product.category} ${product.description}`.toLowerCase();
      return matchesCategory && (!query || haystack.includes(query));
    });

    els.grid.innerHTML = filtered.map(productCard).join('');
    els.empty.classList.toggle('hidden', filtered.length > 0);
    if (els.shopCount) els.shopCount.textContent = `${filtered.length} ürün`;
  }

  function renderChips() {
    const all = `<button type="button" class="chip active" data-category="all">Tümü <small>${state.products.length}</small></button>`;
    const chips = state.categories
      .map(
        (category) =>
          `<button type="button" class="chip" data-category="${escapeHtml(category.name)}">${escapeHtml(category.name)} <small>${category.count}</small></button>`
      )
      .join('');
    els.chips.innerHTML = all + chips;
  }
  function renderBuyPackages() {
    const product = state.buyProduct;
    if (!product) return;
    const packages = Array.isArray(product.packages) ? product.packages : [];
    if (!packages.length) {
      els.buyPackages.hidden = true;
      els.buyPackages.innerHTML = '';
      els.buyPrice.innerHTML = `${formatPrice(product.price)}${
        product.oldPrice ? `<small>${formatPrice(product.oldPrice)}</small>` : ''
      }`;
      return;
    }

    els.buyPackages.hidden = false;
    els.buyPackages.innerHTML = packages
      .map((item) => {
        const active = item.key === state.selectedPackage;
        return `
          <label class="buy-package${active ? ' active' : ''}">
            <input type="radio" name="buyPackage" value="${escapeHtml(item.key)}" ${active ? 'checked' : ''}>
            <span class="buy-package-info">
              <strong>${escapeHtml(item.label)}</strong>
              <small>${item.days === 0 ? 'Sınırsız süre' : `${item.days} gün`}</small>
            </span>
            <span class="buy-package-price">
              ${item.oldPrice ? `<small>${formatPrice(item.oldPrice)}</small>` : ''}
              ${formatPrice(item.price)}
            </span>
          </label>`;
      })
      .join('');
    updateBuyPrice();
  }

  function updateBuyPrice() {
    const selected = (state.buyProduct?.packages || []).find(
      (item) => item.key === state.selectedPackage
    );
    if (!selected) return;
    els.buyPrice.innerHTML = `${formatPrice(selected.price)}${
      selected.oldPrice ? `<small>${formatPrice(selected.oldPrice)}</small>` : ''
    }`;
  }

  function renderBuyHero(product) {
    els.buyCategory.textContent = product.category;
    els.buyTitle.textContent = product.name;
    els.buyDescription.textContent = product.description;
    els.buyThumb.innerHTML = product.image
      ? `<img src="${escapeHtml(product.image)}" alt="">`
      : escapeHtml((product.name || '?').trim().charAt(0));

    const packages = Array.isArray(product.packages) ? product.packages : [];
    const fromPrice = packages.length
      ? Math.min(...packages.map((item) => item.price))
      : product.price;
    const fromOld = packages.length
      ? packages.find((item) => item.price === fromPrice)?.oldPrice ?? null
      : product.oldPrice;

    const badges = [];
    if (product.featured) badges.push('<span class="badge badge-featured">ÖNE ÇIKAN</span>');
    badges.push(kindBadge(product));
    if (product.badge) badges.push(`<span class="badge badge-custom">${escapeHtml(product.badge)}</span>`);
    if (fromOld && fromOld > fromPrice) {
      badges.push(`<span class="badge badge-off">-%${Math.round((1 - fromPrice / fromOld) * 100)}</span>`);
    }
    els.buyBadges.innerHTML = badges.join('');

    const stats = reviewStats(reviewsOf(product));
    els.buyRating.innerHTML = stats.count
      ? `<strong>${starsFor(stats.average)}</strong> ${stats.average.toFixed(1)} <span>· ${stats.count} değerlendirme</span>`
      : '';
  }

  function renderBuyReviews(product) {
    const reviews = reviewsOf(product);
    const stats = reviewStats(reviews);
    els.buyReviewSummary.textContent = stats.count
      ? `${stats.average.toFixed(1)} / 5 · ${stats.count} yorum`
      : 'Henüz yorum yok';
    els.buyReviews.innerHTML = reviews
      .map(
        (review) => `
        <article class="review">
          <div class="review-head">
            <span class="review-avatar">${escapeHtml(initialsOf(review.name))}</span>
            <span class="review-name">${escapeHtml(review.name)}</span>
            <span class="review-stars" title="${review.rating}/5">${starsFor(review.rating)}</span>
          </div>
          <p class="review-text">${escapeHtml(review.text)}</p>
          <span class="review-meta">${escapeHtml(agoLabel(review.daysAgo))} · Doğrulanmış alışveriş</span>
        </article>`
      )
      .join('');
  }

  function openBuy(productId) {
    const product = state.products.find((item) => item.id === productId);
    if (!product) return;

    state.buyProduct = product;
    const packages = Array.isArray(product.packages) ? product.packages : [];
    state.selectedPackage = packages.some((item) => item.key === 'monthly')
      ? 'monthly'
      : packages[0]?.key || '';

    renderBuyHero(product);
    renderBuyPackages();
    renderBuyReviews(product);

    const linkOk = setDiscordLinks(state.settings?.discordInvite);
    els.buyNote.hidden = linkOk;

    els.buyModal.hidden = false;
    els.buyModal.scrollTop = 0;
    document.body.style.overflow = 'hidden';
  }

  function closeBuy() {
    els.buyModal.hidden = true;
    document.body.style.overflow = '';
    state.buyProduct = null;
    state.selectedPackage = '';
  }

  async function loadStore() {
    try {
      const response = await fetch('/api/store', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Mağaza verisi alınamadı');
      const data = await response.json();
      applySettings(data.settings);
      state.products = data.products;
      state.categories = data.categories;
      renderChips();
      renderProducts();
    } catch (error) {
      els.grid.innerHTML = '';
      els.empty.classList.remove('hidden');
      $('h3', els.empty).textContent = 'Mağaza şu anda yüklenemedi';
      $('p', els.empty).textContent = 'Sayfayı yenileyip tekrar dene; sorun sürerse Discord üzerinden bize ulaş.';
      toast(error.message || 'Bir hata oluştu', 'error');
    }
  }

  els.chips.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    state.activeCategory = chip.dataset.category || 'all';
    $$('.chip', els.chips).forEach((node) => node.classList.toggle('active', node === chip));
    renderProducts();
  });

  els.grid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-buy]');
    if (!button || button.disabled) return;
    openBuy(button.dataset.buy);
  });

  let searchTimer = null;
  els.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = els.search.value;
      renderProducts();
    }, 120);
  });

  els.buyModal.addEventListener('click', (event) => {
    if (event.target.closest('[data-close-modal]')) {
      event.preventDefault();
      closeBuy();
    }
  });

  els.buyPackages.addEventListener('change', (event) => {
    const input = event.target.closest('input[name="buyPackage"]');
    if (!input) return;
    state.selectedPackage = input.value;
    $$('.buy-package', els.buyPackages).forEach((node) => {
      node.classList.toggle('active', node.contains(input));
    });
    updateBuyPrice();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !els.buyModal.hidden) closeBuy();
  });

  $$('.discord-link').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (link.classList.contains('is-empty')) {
        event.preventDefault();
        toast('Discord davet linki ayarlanmadı', 'error');
      }
    });
  });

  const nav = $('#nav');
  const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 12);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const burger = $('#navBurger');
  const navLinks = $('#navLinks');
  burger.addEventListener('click', () => {
    const open = navLinks.classList.toggle('open');
    burger.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
  });
  navLinks.addEventListener('click', (event) => {
    if (event.target.closest('a')) {
      navLinks.classList.remove('open');
      burger.classList.remove('open');
      burger.setAttribute('aria-expanded', 'false');
    }
  });

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.15 }
  );
  $$('.reveal').forEach((node) => observer.observe(node));

  const year = $('#year');
  if (year) year.textContent = String(new Date().getFullYear());

  loadStore();
})();
