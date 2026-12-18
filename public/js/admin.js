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

  const state = {
    products: [],
    settings: null,
    editingId: null,
    currentImage: '',
    query: '',
    keys: [],
    keyCounts: { total: 0, unused: 0, active: 0, expired: 0, cancelled: 0 },
    keyQuery: '',
    keyProduct: '',
    keyKind: '',
    keyStatus: '',
    revealedKeys: new Set(),
    editingKeyId: null,
    confirmAction: null
  };

  const els = {
    loginScreen: $('#loginScreen'),
    loginForm: $('#loginForm'),
    loginPassword: $('#loginPassword'),
    loginError: $('#loginError'),
    loginSubmit: $('#loginSubmit'),
    passwordToggle: $('#passwordToggle'),
    app: $('#adminApp'),
    panelTitle: $('#panelTitle'),
    productsBody: $('#productsBody'),
    productsEmpty: $('#productsEmpty'),
    productCount: $('#productCount'),
    productSearch: $('#productSearch'),
    productModal: $('#productModal'),
    productModalTitle: $('#productModalTitle'),
    productForm: $('#productForm'),
    productErrors: $('#productErrors'),
    confirmModal: $('#confirmModal'),
    confirmText: $('#confirmText'),
    settingsForm: $('#settingsForm'),
    settingsErrors: $('#settingsErrors'),
    settingsSaved: $('#settingsSaved'),
    toast: $('#adminToast'),
    setStoreName: $('#setStoreName'),
    setHeroTitle: $('#setHeroTitle'),
    setHeroSubtitle: $('#setHeroSubtitle'),
    setAnnouncement: $('#setAnnouncement'),
    setDiscord: $('#setDiscord'),
    setSupport: $('#setSupport'),
    keysBody: $('#keysBody'),
    keysEmpty: $('#keysEmpty'),
    keyCount: $('#keyCount'),
    keySearch: $('#keySearch'),
    keyProductFilter: $('#keyProductFilter'),
    keyKindFilter: $('#keyKindFilter'),
    keyStatusFilter: $('#keyStatusFilter'),
    keysExport: $('#keysExport'),
    keyModal: $('#keyModal'),
    keyForm: $('#keyForm'),
    keyErrors: $('#keyErrors'),
    keyModalTitle: $('#keyModalTitle'),
    keyModalSub: $('#keyModalSub'),
    keyLogList: $('#keyLogList'),
    expiringList: $('#expiringList'),
    perProductList: $('#perProductList'),
    confirmTitle: $('#confirmTitle')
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

  async function api(path, { method = 'GET', body } = {}) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['x-araz-csrf'] = '1';
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const response = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin'
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (response.status === 401 && !path.endsWith('/login')) {
      showLogin('Oturumun sona erdi, yeniden giriş yap.');
      throw new Error('Oturum sona erdi');
    }

    if (!response.ok) {
      const error = new Error((data && data.error) || 'İstek başarısız oldu');
      error.details = data;
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function showLogin(message = '') {
    els.app.classList.add('hidden');
    els.loginScreen.classList.remove('hidden');
    els.loginError.textContent = message;
    els.loginError.classList.toggle('hidden', !message);
    els.loginPassword.focus();
  }

  function showApp() {
    els.loginScreen.classList.add('hidden');
    els.app.classList.remove('hidden');
    loadAll();
  }

  const panelTitles = {
    overview: 'Genel Bakış',
    products: 'Ürünler',
    keys: 'Keyler',
    settings: 'Site Ayarları'
  };

  function setPanel(name) {
    $$('.side-link').forEach((button) => {
      button.classList.toggle('active', button.dataset.panel === name);
    });
    $$('.panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${name}`);
    });
    els.panelTitle.textContent = panelTitles[name] || 'Panel';
    if (name === 'overview') loadOverview();
    if (name === 'keys') {
      loadKeys();
      loadKeyLogs();
    }
  }

  async function loadAll() {
    try {
      const [productsData, settingsData, overviewData, keysData, logsData] = await Promise.all([
        api('/api/admin/products'),
        api('/api/admin/settings'),
        api('/api/admin/overview'),
        api('/api/admin/keys?limit=500'),
        api('/api/admin/keys/logs?limit=20')
      ]);
      state.products = productsData.products;
      state.settings = settingsData.settings;
      state.keys = keysData.keys;
      state.keyCounts = keysData.counts;
      renderProductTable();
      renderKeys();
      renderKeyLogs(logsData.logs);
      fillSettingsForm(settingsData.settings);
      fillKeyProductFilter();
      renderOverview(overviewData.overview);
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
    }
  }

  async function loadKeys() {
    try {
      const data = await api('/api/admin/keys?limit=500');
      state.keys = data.keys;
      state.keyCounts = data.counts;
      renderKeys();
      fillKeyProductFilter();
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
    }
  }

  async function loadKeyLogs() {
    try {
      const data = await api('/api/admin/keys/logs?limit=20');
      renderKeyLogs(data.logs);
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
    }
  }

  async function loadOverview() {
    try {
      const data = await api('/api/admin/overview');
      renderOverview(data.overview);
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
    }
  }

  function setStat(id, value) {
    const node = $(`#${id}`);
    if (!node) return;
    if (node.textContent !== String(value)) {
      node.textContent = value;
      node.classList.remove('bump');
      void node.offsetWidth;
      node.classList.add('bump');
    }
  }

  function renderOverview(overview) {
    setStat('statTotal', overview.total);
    setStat('statVisible', overview.visible);
    setStat('statHidden', overview.hidden);
    setStat('statFeatured', overview.featured);
    $('#statCategories').textContent = String(overview.categories);
    $('#statUpdated').textContent = overview.lastUpdated
      ? new Date(overview.lastUpdated).toLocaleString('tr-TR', {
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit'
        })
      : '—';

    const keys = overview.keys || {};
    setStat('statKeysTotal', keys.total ?? 0);
    setStat('statKeysActive', keys.active ?? 0);
    setStat('statKeysUnused', keys.unused ?? 0);
    setStat('statKeysCancelled', keys.cancelled ?? 0);
    renderExpiring(keys.expiringSoon || []);
    renderPerProduct(keys.perProduct || []);
  }

  function renderExpiring(items) {
    if (!els.expiringList) return;
    if (!items.length) {
      els.expiringList.innerHTML = '<li class="muted small">Önümüzdeki 7 günde bitecek key yok.</li>';
      return;
    }
    els.expiringList.innerHTML = items
      .map(
        (item) => `
        <li>
          <span>
            <span class="key-code masked">${escapeHtml(maskKey(item.key))}</span>
            <span class="expiry-meta">${escapeHtml(item.productName)}</span>
          </span>
          <span class="expiry-right">${escapeHtml(formatDate(item.expiresAt))}</span>
        </li>`
      )
      .join('');
  }

  function renderPerProduct(rows) {
    if (!els.perProductList) return;
    if (!rows.length) {
      els.perProductList.innerHTML = '<li class="muted small">Henüz key üretilmedi.</li>';
      return;
    }
    els.perProductList.innerHTML = rows
      .map(
        (row) => `
        <li>
          <span>${escapeHtml(row.name)}</span>
          <span class="expiry-right"><b>${row.active}</b> aktif / ${row.total}</span>
        </li>`
      )
      .join('');
  }

  function formatDate(value) {
    if (!value) return '—';
    return new Date(value).toLocaleString('tr-TR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function maskKey(key) {
    const parts = String(key || '').split('-');
    if (parts.length < 5) return key || '';
    return `${parts[0]}-•••••-•••••-•••••-${parts[4]}`;
  }

  function maskHwid(hwid) {
    const text = String(hwid || '');
    return text.length <= 12 ? text : `${text.slice(0, 12)}…`;
  }

  function formatRemaining(seconds) {
    if (seconds === null || seconds === undefined) return 'Sınırsız';
    if (seconds <= 0) return 'Bitti';
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    if (days > 0) return `${days}g ${hours}sa`;
    if (hours > 0) return `${hours}sa ${mins}dk`;
    if (mins > 0) return `${mins}dk ${secs}sn`;
    return `${secs}sn`;
  }

  const KIND_LABELS = {
    internal: 'Internal',
    external: 'External',
    spoofer: 'Spoofer',
    mobile: 'Mobile',
    other: 'Diğer'
  };

  function kindPill(kind) {
    const value = KIND_LABELS[kind] ? kind : 'external';
    return `<span class="pill kind-${value}">${KIND_LABELS[value]}</span>`;
  }

  function keyStatusPill(status) {
    if (status === 'active') return '<span class="pill live">Aktif</span>';
    if (status === 'unused') return '<span class="pill off">Kullanılmamış</span>';
    if (status === 'expired') return '<span class="pill sold">Süresi doldu</span>';
    return '<span class="pill warn">İptal</span>';
  }

  const KEY_ICONS = {
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5c5 0 8.7 4.2 9.8 6.2a1.7 1.7 0 0 1 0 1.6C20.7 14.8 17 19 12 19s-8.7-4.2-9.8-6.2a1.7 1.7 0 0 1 0-1.6C3.3 9.2 7 5 12 5Zm0 2C8.4 7 5.5 10 4.2 12c1.3 2 4.2 5 7.8 5s6.5-3 7.8-5C18.5 10 15.6 7 12 7Zm0 2.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6Z" fill="currentColor"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h11v13h-2V5H8V3ZM5 7h10v14H5V7Zm2 2v10h6V9H7Z" fill="currentColor"/></svg>',
    chip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h2v2h2V3h2v2h2.5A1.5 1.5 0 0 1 19 6.5V9h2v2h-2v2h2v2h-2v2.5a1.5 1.5 0 0 1-1.5 1.5H15v2h-2v-2h-2v2H9v-2H6.5A1.5 1.5 0 0 1 5 17.5V15H3v-2h2v-2H3V9h2V6.5A1.5 1.5 0 0 1 6.5 5H9V3Zm1 6v6h4V9h-4Z" fill="currentColor"/></svg>',
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4.5L20 8.5 15.5 4 4 15.5V20Zm2-3.1 9.5-9.5 1.6 1.6L7.6 18.5H6v-1.6Z" fill="currentColor"/></svg>',
    ban: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM4 12a8 8 0 0 1 12.9-6.3L5.7 16.9A7.9 7.9 0 0 1 4 12Zm8 8a7.9 7.9 0 0 1-4.9-1.7L18.3 7.1A8 8 0 0 1 12 20Z" fill="currentColor"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4.3 12.9 4.9 4.9L19.9 7l-2-2-8.7 8.8-2.9-2.9-2 2Z" fill="currentColor"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l1 2h4v2H4V5h4l1-2ZM6 9h12l-1 12H7L6 9Zm3 2v8h2v-8H9Zm4 0v8h2v-8h-2Z" fill="currentColor"/></svg>'
  };

  function keyRow(key) {
    const revealed = state.revealedKeys.has(key.id);
    const shown = revealed ? key.key : maskKey(key.key);
    const hasTimer = key.remainingSeconds !== null && key.remainingSeconds !== undefined;
    const live = key.status === 'active' && hasTimer;
    const soon = key.status === 'active' && hasTimer && key.remainingSeconds < 86400;
    const countdownClass = key.status === 'active' ? `countdown${soon ? ' warn' : ''}` : 'countdown dead';
    const timerCell = hasTimer
      ? `<span class="${countdownClass}"${live ? ` data-base="${key.remainingSeconds}" data-anchor="${Date.now()}"` : ''}>${formatRemaining(key.remainingSeconds)}</span>`
      : '<span class="countdown">Sınırsız</span>';
    const hwid = key.hwid
      ? `<span class="hwid-cell" title="${escapeHtml(key.hwid)}">${escapeHtml(maskHwid(key.hwid))}</span>`
      : `<span class="hwid-cell empty">${key.hwidLocked ? 'Kilit bekliyor' : 'Kilitsiz'}</span>`;
    const subParts = [];
    if (key.alias) subParts.push(key.alias);
    if (key.note) subParts.push(key.note);

    return `
      <tr>
        <td>
          <div class="key-cell">
            <div class="key-main">
              <span class="key-code${revealed ? '' : ' masked'}">${escapeHtml(shown)}</span>
              <span class="key-sub">${escapeHtml(subParts.join(' · ') || '—')}</span>
            </div>
            <div class="key-tools">
              <button type="button" class="icon-btn" data-action="reveal" data-id="${key.id}" title="${revealed ? 'Gizle' : 'Göster'}">${KEY_ICONS.eye}</button>
              <button type="button" class="icon-btn" data-action="copy" data-id="${key.id}" title="Kopyala">${KEY_ICONS.copy}</button>
            </div>
          </div>
        </td>
        <td>${escapeHtml(key.productName || '—')}</td>
        <td>${kindPill(key.kind)}</td>
        <td>${escapeHtml(key.durationLabel)}</td>
        <td>${timerCell}</td>
        <td>${keyStatusPill(key.status)}</td>
        <td>${hwid}</td>
        <td>${escapeHtml(formatDate(key.lastCheckAt))}${key.lastIp ? `<span class="key-sub">${escapeHtml(key.lastIp)}</span>` : ''}</td>
        <td class="right">
          <div class="row-actions">
            <button type="button" class="icon-btn" data-action="hwid" data-id="${key.id}" title="HWID sıfırla">${KEY_ICONS.chip}</button>
            <button type="button" class="icon-btn" data-action="edit" data-id="${key.id}" title="Düzenle">${KEY_ICONS.edit}</button>
            ${
              key.status === 'cancelled'
                ? `<button type="button" class="icon-btn" data-action="restore" data-id="${key.id}" title="İptali geri al">${KEY_ICONS.check}</button>`
                : `<button type="button" class="icon-btn danger" data-action="cancel" data-id="${key.id}" title="İptal et">${KEY_ICONS.ban}</button>`
            }
            <button type="button" class="icon-btn danger" data-action="delete" data-id="${key.id}" title="Sil">${KEY_ICONS.trash}</button>
          </div>
        </td>
      </tr>`;
  }

  function renderKeys() {
    if (!els.keysBody) return;
    const query = state.keyQuery.trim().toLowerCase();
    const filtered = state.keys.filter((key) => {
      if (state.keyProduct && key.productId !== state.keyProduct) return false;
      if (state.keyKind && key.kind !== state.keyKind) return false;
      if (state.keyStatus && key.status !== state.keyStatus) return false;
      if (!query) return true;
      const haystack = `${key.key} ${key.alias} ${key.note} ${key.hwid} ${key.productName} ${key.game} ${KIND_LABELS[key.kind] || ''}`.toLowerCase();
      return haystack.includes(query);
    });

    els.keyCount.textContent = `${filtered.length} / ${state.keys.length} key`;
    els.keysEmpty.classList.toggle('hidden', filtered.length > 0);
    els.keysBody.innerHTML = filtered.map(keyRow).join('');
    syncExportLink();
  }

  function renderKeyTimers() {
    const now = Date.now();
    $$('.countdown[data-base]').forEach((node) => {
      const base = Number(node.dataset.base);
      if (!Number.isFinite(base)) return;
      const anchor = Number(node.dataset.anchor) || now;
      const left = base - Math.max(0, Math.round((now - anchor) / 1000));
      node.textContent = formatRemaining(Math.max(0, left));
      node.classList.toggle('dead', left <= 0);
    });
  }

  async function copyKey(key) {
    try {
      await navigator.clipboard.writeText(key);
      toast('Key kopyalandı', 'success');
    } catch {
      const area = document.createElement('textarea');
      area.value = key;
      document.body.append(area);
      area.select();
      const done = document.execCommand('copy');
      area.remove();
      toast(done ? 'Key kopyalandı' : 'Kopyalanamadı', done ? 'success' : 'error');
    }
  }

  const KEY_ACTION_LABELS = {
    create: 'Oluşturma',
    edit: 'Düzenleme',
    cancel: 'İptal',
    restore: 'Geri alma',
    'reset-hwid': 'HWID sıfırlama',
    hwid_reset: 'HWID sıfırlama',
    'reset-timer': 'Sayaç sıfırlama',
    extend: 'Süre ekleme',
    delete: 'Silme',
    activate: 'Aktivasyon',
    hwid_mismatch: 'HWID uyuşmazlığı'
  };

  function renderKeyLogs(logs) {
    if (!els.keyLogList) return;
    if (!logs.length) {
      els.keyLogList.innerHTML = '<li class="muted small">Henüz işlem kaydı yok.</li>';
      return;
    }
    els.keyLogList.innerHTML = logs
      .map((log) => {
        const label = KEY_ACTION_LABELS[log.action] || log.action;
        const bits = [];
        if (log.productName) bits.push(log.productName);
        if (log.key) bits.push(maskKey(log.key));
        if (log.detail) bits.push(log.detail);
        const actor = log.actor === 'admin' ? 'panel' : log.actor === 'customer' ? 'müşteri' : 'sistem';
        return `<li>
          <span class="key-log-action">${escapeHtml(label)}</span>
          <span class="key-log-detail">${escapeHtml(bits.join(' · ') || '—')} <span class="muted">(${escapeHtml(actor)})</span></span>
          <span class="key-log-time">${escapeHtml(formatDate(log.at))}</span>
        </li>`;
      })
      .join('');
  }

  function syncExportLink() {
    if (!els.keysExport) return;
    const params = new URLSearchParams();
    if (state.keyProduct) params.set('productId', state.keyProduct);
    if (state.keyKind) params.set('kind', state.keyKind);
    if (state.keyStatus) params.set('status', state.keyStatus);
    if (state.keyQuery.trim()) params.set('q', state.keyQuery.trim());
    const suffix = params.toString();
    els.keysExport.href = `/api/admin/keys/export${suffix ? `?${suffix}` : ''}`;
  }

  function fillKeyProductFilter() {
    if (!els.keyProductFilter) return;
    const current = els.keyProductFilter.value;
    const groups = new Map();
    for (const product of state.products) {
      if (!groups.has(product.category)) groups.set(product.category, []);
      groups.get(product.category).push(product);
    }
    els.keyProductFilter.innerHTML =
      '<option value="">Tüm ürünler</option>' +
      [...groups.entries()]
        .sort((left, right) => left[0].localeCompare(right[0], 'tr'))
        .map(
          ([category, items]) =>
            `<optgroup label="${escapeHtml(category)}">${items
              .map(
                (product) =>
                  `<option value="${product.id}">${escapeHtml(product.name)} · ${KIND_LABELS[product.kind] || 'External'}</option>`
              )
              .join('')}</optgroup>`
        )
        .join('');
    els.keyProductFilter.value = state.keyProduct || current || '';
  }

  function statusPill(product) {
    if (product.hidden) return '<span class="pill off">Gizli</span>';
    if (!product.inStock) return '<span class="pill sold">Stokta yok</span>';
    return '<span class="pill live">Yayında</span>';
  }

  function renderProductTable() {
    const query = state.query.trim().toLowerCase();
    const filtered = state.products.filter((product) => {
      if (!query) return true;
      return `${product.name} ${product.category}`.toLowerCase().includes(query);
    });

    els.productCount.textContent = `${filtered.length} / ${state.products.length} ürün`;
    els.productsEmpty.classList.toggle('hidden', filtered.length > 0);
    if (state.products.length === 0) {
      els.productsEmpty.textContent = 'Henüz ürün yok. “Yeni Ürün” ile ilk ürününü ekle.';
    } else if (filtered.length === 0) {
      els.productsEmpty.textContent = 'Aramanla eşleşen ürün bulunamadı.';
    }

    els.productsBody.innerHTML = filtered
      .map((product) => {
        const keyStats = product.keyStats || { total: 0, active: 0 };
        const packages = Array.isArray(product.packages) ? product.packages : [];
        const fromPrice = packages.length
          ? Math.min(...packages.map((item) => item.price))
          : product.price;
        const packageNote = packages.length
          ? `<span class="prod-slug">${packages.length} paket</span>`
          : '';
        const thumb = product.image
          ? `<img src="${escapeHtml(product.image)}" alt="">`
          : escapeHtml((product.name || '?').charAt(0));
        return `
          <tr>
            <td>
              <div class="prod-cell">
                <span class="prod-thumb">${thumb}</span>
                <span>
                  <span class="prod-name">${escapeHtml(product.name)}</span>
                  <span class="prod-slug">/urun/${escapeHtml(product.slug)}</span>
                </span>
              </div>
            </td>
            <td>${escapeHtml(product.category)}</td>
            <td>${kindPill(product.kind)}</td>
            <td>${formatPrice(fromPrice)}${packageNote}</td>
            <td>${statusPill(product)}</td>
            <td>
              <span class="count-badge${keyStats.total ? '' : ' zero'}"><b>${keyStats.active}</b> aktif / ${keyStats.total}</span>
            </td>
            <td class="center">
              <button type="button" class="icon-btn star${product.featured ? ' on' : ''}" data-action="star" data-id="${product.id}" title="Öne çıkar" aria-label="Öne çıkar">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9 2.9-6Z" fill="${product.featured ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
              </button>
            </td>
            <td class="right">
              <div class="row-actions">
                <button type="button" class="icon-btn" data-action="keys" data-id="${product.id}" title="Keyleri gör" aria-label="Keyleri gör">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 3a6.5 6.5 0 0 0-6.2 8.5L3 16.8V21h4.2l5.3-5.3A6.5 6.5 0 1 0 14.5 3Zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm0 2.2a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6Z" fill="currentColor"/></svg>
                </button>
                <button type="button" class="icon-btn" data-action="edit" data-id="${product.id}" title="Düzenle" aria-label="Düzenle">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4.5L20 8.5 15.5 4 4 15.5V20Zm2-3.1 9.5-9.5 1.6 1.6L7.6 18.5H6v-1.6Z" fill="currentColor"/></svg>
                </button>
                <button type="button" class="icon-btn danger" data-action="delete" data-id="${product.id}" title="Sil" aria-label="Sil">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l1 2h4v2H4V5h4l1-2ZM6 9h12l-1 12H7L6 9Zm3 2v8h2v-8H9Zm4 0v8h2v-8h-2Z" fill="currentColor"/></svg>
                </button>
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }
  function fillSettingsForm(settings) {
    if (!settings) return;
    els.setStoreName.value = settings.storeName || '';
    els.setHeroTitle.value = settings.heroTitle || '';
    els.setHeroSubtitle.value = settings.heroSubtitle || '';
    els.setAnnouncement.value = settings.announcement || '';
    els.setDiscord.value = settings.discordInvite || '';
    els.setSupport.value = settings.supportHours || '';
  }

  function fillPackageRows(packages = []) {
    $$('#packageRows .package-row').forEach((row) => {
      const item = packages.find((pkg) => pkg.key === row.dataset.package);
      row.querySelector('[data-price]').value = item ? item.price : '';
      row.querySelector('[data-old-price]').value = item && item.oldPrice ? item.oldPrice : '';
    });
  }

  function collectPackages() {
    return $$('#packageRows .package-row')
      .map((row) => {
        const price = row.querySelector('[data-price]').value.trim();
        const oldPrice = row.querySelector('[data-old-price]').value.trim();
        if (price === '') return null;
        return {
          key: row.dataset.package,
          price,
          oldPrice: oldPrice === '' ? null : oldPrice
        };
      })
      .filter(Boolean);
  }

  function fillCategoryOptions() {
    const datalist = $('#categoryOptions');
    const categories = Array.from(new Set(state.products.map((product) => product.category))).sort((a, b) =>
      a.localeCompare(b, 'tr')
    );
    datalist.innerHTML = categories
      .map((category) => `<option value="${escapeHtml(category)}"></option>`)
      .join('');
  }

  function updatePreview() {
    const wrap = $('#uploadPreview');
    const img = $('#uploadPreviewImg');
    if (state.currentImage) {
      img.src = state.currentImage;
      wrap.hidden = false;
    } else {
      img.removeAttribute('src');
      wrap.hidden = true;
    }
  }

  function resetProductForm() {
    $('#productId').value = '';
    $('#pName').value = '';
    $('#pCategory').value = '';
    $('#pKind').value = 'external';
    $('#pBadge').value = '';
    $('#pPrice').value = '';
    $('#pOldPrice').value = '';
    $('#pDescription').value = '';
    $('#pImage').value = '';
    $('#pInStock').checked = true;
    $('#pFeatured').checked = false;
    $('#pHidden').checked = false;
    $('#pImageFile').value = '';
    fillPackageRows([]);
    els.productErrors.classList.add('hidden');
    els.productErrors.innerHTML = '';
    state.currentImage = '';
    state.editingId = null;
    updatePreview();
  }

  function openProductModal(product = null) {
    resetProductForm();
    fillCategoryOptions();
    els.productModalTitle.textContent = product ? 'Ürünü Düzenle' : 'Yeni Ürün';

    if (product) {
      state.editingId = product.id;
      state.currentImage = product.image || '';
      $('#productId').value = product.id;
      $('#pName').value = product.name;
      $('#pCategory').value = product.category;
      $('#pKind').value = product.kind || 'external';
      $('#pBadge').value = product.badge || '';
      $('#pPrice').value = product.price;
      $('#pOldPrice').value = product.oldPrice ?? '';
      $('#pDescription').value = product.description;
      $('#pImage').value = product.image || '';
      $('#pInStock').checked = product.inStock;
      $('#pFeatured').checked = product.featured;
      $('#pHidden').checked = product.hidden;
      fillPackageRows(product.packages || []);
      updatePreview();
    }

    els.productModal.hidden = false;
    $('#pName').focus();
  }

  function closeProductModal() {
    els.productModal.hidden = true;
    state.editingId = null;
  }

  // ---- Key modal ve işlemleri ----
  function openKeyModal(key = null) {
    if (!state.products.length) {
      toast('Önce bir ürün ekle', 'error');
      return;
    }
    state.editingKeyId = key ? key.id : null;
    clearFormErrors(els.keyErrors);

    const productGroups = new Map();
    for (const product of state.products) {
      if (!productGroups.has(product.category)) productGroups.set(product.category, []);
      productGroups.get(product.category).push(product);
    }
    $('#kProduct').innerHTML = [...productGroups.entries()]
      .sort((left, right) => left[0].localeCompare(right[0], 'tr'))
      .map(
        ([category, items]) =>
          `<optgroup label="${escapeHtml(category)}">${items
            .map(
              (product) =>
                `<option value="${product.id}">${escapeHtml(product.name)} · ${KIND_LABELS[product.kind] || 'External'}</option>`
            )
            .join('')}</optgroup>`
      )
      .join('');
    $('#kProduct').value = key ? key.productId : state.keyProduct || state.products[0].id;
    $('#kProduct').disabled = Boolean(key);
    $('#keyId').value = key ? key.id : '';
    els.keyModalTitle.textContent = key ? 'Keyi Düzenle' : 'Key Üret';
    els.keyModalSub.textContent = key
      ? `${key.key} · ${key.productName}`
      : 'Ürün ve süreyi seç; key otomatik oluşturulur.';
    $('#keySubmit').textContent = key ? 'Kaydet' : 'Oluştur';
    $('#kAlias').value = key ? key.alias : '';
    $('#kNote').value = key ? key.note : '';
    $('#kHwidLocked').checked = key ? key.hwidLocked : true;
    $('#kCount').value = '1';
    $('#kCountWrap').classList.toggle('hidden', Boolean(key));
    $('#kExtendRow').classList.toggle('hidden', !key || key.durationDays === 0);

    const duration = key ? key.durationDays : 30;
    if (['1', '7', '30', '90', '365', '0'].includes(String(duration))) {
      $('#kDuration').value = String(duration);
      $('#kCustomDays').value = '';
    } else {
      $('#kDuration').value = 'custom';
      $('#kCustomDays').value = String(duration);
    }
    $('#kCustomDaysWrap').classList.toggle('hidden', $('#kDuration').value !== 'custom');

    els.keyModal.hidden = false;
    $('#kAlias').focus();
  }

  function closeKeyModal() {
    els.keyModal.hidden = true;
    state.editingKeyId = null;
  }

  function selectedDurationDays() {
    const raw = $('#kDuration').value;
    return raw === 'custom' ? Number($('#kCustomDays').value) : Number(raw);
  }

  async function saveKey(event) {
    event.preventDefault();
    clearFormErrors(els.keyErrors);
    const submit = $('#keySubmit');
    submit.disabled = true;
    submit.textContent = 'Kaydediliyor...';
    try {
      const durationDays = selectedDurationDays();
      if (state.editingKeyId) {
        await api(`/api/admin/keys/${state.editingKeyId}`, {
          method: 'PUT',
          body: {
            durationDays,
            alias: $('#kAlias').value.trim(),
            note: $('#kNote').value.trim(),
            hwidLocked: $('#kHwidLocked').checked
          }
        });
        toast('Key güncellendi', 'success');
      } else {
        const { count } = await api('/api/admin/keys', {
          method: 'POST',
          body: {
            productId: $('#kProduct').value,
            durationDays,
            count: Number($('#kCount').value) || 1,
            alias: $('#kAlias').value.trim(),
            note: $('#kNote').value.trim(),
            hwidLocked: $('#kHwidLocked').checked
          }
        });
        toast(`${count} key oluşturuldu`, 'success');
      }
      closeKeyModal();
      await loadKeys();
      loadKeyLogs();
      loadOverview();
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') {
        showFormErrors(els.keyErrors, error.details?.errors || [error.message]);
      }
    } finally {
      submit.disabled = false;
      submit.textContent = state.editingKeyId ? 'Kaydet' : 'Oluştur';
    }
  }
  async function patchKeyMember(id, body) {
    const { key } = await api(`/api/admin/keys/${id}`, { method: 'PATCH', body });
    state.keys = state.keys.map((item) => (item.id === id ? key : item));
    renderKeys();
    loadKeyLogs();
    loadOverview();
    return key;
  }

  async function resetKeyHwid(key) {
    try {
      await patchKeyMember(key.id, { action: 'reset-hwid' });
      toast('HWID sıfırlandı', 'success');
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
    }
  }

  async function restoreKey(key) {
    try {
      await patchKeyMember(key.id, { action: 'restore' });
      toast('İptal geri alındı', 'success');
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
    }
  }

  async function extendEditingKey(days) {
    if (!state.editingKeyId) return;
    try {
      await patchKeyMember(state.editingKeyId, { action: 'extend', days });
      toast(`+${days} gün eklendi`, 'success');
      closeKeyModal();
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
    }
  }

  function openConfirm({ title, text, label, run }) {
    state.confirmAction = run;
    els.confirmTitle.textContent = title;
    els.confirmText.textContent = text;
    $('#confirmDelete').textContent = label;
    els.confirmModal.hidden = false;
  }

  async function confirmDelete() {
    if (!state.confirmAction) return;
    const action = state.confirmAction;
    const button = $('#confirmDelete');
    button.disabled = true;
    button.textContent = 'İşleniyor...';
    try {
      await action();
      els.confirmModal.hidden = true;
      state.confirmAction = null;
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Evet, sil';
    }
  }

  function askDeleteKey(key) {
    openConfirm({
      title: 'Keyi sil',
      text: `“${key.key}” kalıcı olarak silinecek. Emin misin?`,
      label: 'Evet, sil',
      run: async () => {
        await api(`/api/admin/keys/${key.id}`, { method: 'DELETE' });
        state.keys = state.keys.filter((item) => item.id !== key.id);
        renderKeys();
        toast('Key silindi', 'success');
        loadKeyLogs();
        loadOverview();
      }
    });
  }

  function askCancelKey(key) {
    openConfirm({
      title: 'Keyi iptal et',
      text: `“${key.key}” iptal edilecek; hile istemcisi bu keyi reddeder. Dilediğin zaman geri alabilirsin.`,
      label: 'Evet, iptal et',
      run: async () => {
        await patchKeyMember(key.id, { action: 'cancel' });
        toast('Key iptal edildi', 'success');
      }
    });
  }

  function showFormErrors(container, messages) {
    const list = Array.isArray(messages) ? messages : [messages];
    container.innerHTML = `<ul>${list.map((message) => `<li>${escapeHtml(message)}</li>`).join('')}</ul>`;
    container.classList.remove('hidden');
  }

  function clearFormErrors(container) {
    container.classList.add('hidden');
    container.innerHTML = '';
  }

  function productPayload() {
    return {
      name: $('#pName').value.trim(),
      category: $('#pCategory').value.trim(),
      kind: $('#pKind').value,
      badge: $('#pBadge').value.trim(),
      price: $('#pPrice').value,
      oldPrice: $('#pOldPrice').value === '' ? null : $('#pOldPrice').value,
      packages: collectPackages(),
      description: $('#pDescription').value.trim(),
      image: state.currentImage,
      inStock: $('#pInStock').checked,
      featured: $('#pFeatured').checked,
      hidden: $('#pHidden').checked
    };
  }

  async function saveProduct(event) {
    event.preventDefault();
    clearFormErrors(els.productErrors);
    const submit = $('#productSubmit');
    submit.disabled = true;
    submit.textContent = 'Kaydediliyor...';
    try {
      const payload = productPayload();
      if (state.editingId) {
        await api(`/api/admin/products/${state.editingId}`, { method: 'PUT', body: payload });
        toast('Ürün güncellendi', 'success');
      } else {
        await api('/api/admin/products', { method: 'POST', body: payload });
        toast('Ürün eklendi', 'success');
      }
      closeProductModal();
      await loadAll();
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') {
        const messages = error.details?.errors || [error.message];
        showFormErrors(els.productErrors, messages);
      }
    } finally {
      submit.disabled = false;
      submit.textContent = 'Kaydet';
    }
  }

  async function toggleStar(id) {
    const product = state.products.find((item) => item.id === id);
    if (!product) return;
    try {
      const { product: updated } = await api(`/api/admin/products/${id}`, {
        method: 'PATCH',
        body: { featured: !product.featured }
      });
      state.products = state.products.map((item) => (item.id === id ? updated : item));
      renderProductTable();
      toast(updated.featured ? 'Ürün öne çıkarıldı' : 'Öne çıkarma kaldırıldı', 'success');
      loadOverview();
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
    }
  }

  function askDelete(id) {
    const product = state.products.find((item) => item.id === id);
    if (!product) return;
    openConfirm({
      title: 'Ürünü sil',
      text: `“${product.name}” kalıcı olarak silinecek. Emin misin?`,
      label: 'Evet, sil',
      run: async () => {
        await api(`/api/admin/products/${product.id}`, { method: 'DELETE' });
        toast('Ürün silindi', 'success');
        await loadAll();
      }
    });
  }
  $('#pImage').addEventListener('input', (event) => {
    state.currentImage = event.target.value.trim();
    updatePreview();
  });

  $('#uploadRemove').addEventListener('click', () => {
    state.currentImage = '';
    $('#pImage').value = '';
    updatePreview();
  });

  $('#pImageFile').addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      toast('Yalnızca PNG, JPG veya WEBP yükleyebilirsin', 'error');
      event.target.value = '';
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast('Görsel 4 MB sınırını aşıyor', 'error');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const { url } = await api('/api/admin/upload', {
          method: 'POST',
          body: { dataUrl: reader.result }
        });
        state.currentImage = url;
        $('#pImage').value = url;
        updatePreview();
        toast('Görsel yüklendi', 'success');
      } catch (error) {
        if (error.message !== 'Oturum sona erdi') toast(error.message, 'error');
      } finally {
        event.target.value = '';
      }
    };
    reader.readAsDataURL(file);
  });

  els.productsBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === 'edit') {
      const product = state.products.find((item) => item.id === id);
      if (product) openProductModal(product);
    } else if (action === 'star') {
      toggleStar(id);
    } else if (action === 'keys') {
      state.keyProduct = id;
      setPanel('keys');
      if (els.keyProductFilter) els.keyProductFilter.value = id;
      renderKeys();
    } else if (action === 'delete') {
      askDelete(id);
    }
  });

  els.keysBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const key = state.keys.find((item) => item.id === button.dataset.id);
    if (!key) return;
    const action = button.dataset.action;
    if (action === 'reveal') {
      if (state.revealedKeys.has(key.id)) state.revealedKeys.delete(key.id);
      else state.revealedKeys.add(key.id);
      renderKeys();
    } else if (action === 'copy') {
      copyKey(key.key);
    } else if (action === 'edit') {
      openKeyModal(key);
    } else if (action === 'hwid') {
      resetKeyHwid(key);
    } else if (action === 'cancel') {
      askCancelKey(key);
    } else if (action === 'restore') {
      restoreKey(key);
    } else if (action === 'delete') {
      askDeleteKey(key);
    }
  });

  els.keySearch.addEventListener('input', () => {
    state.keyQuery = els.keySearch.value;
    renderKeys();
  });

  els.keyProductFilter.addEventListener('change', () => {
    state.keyProduct = els.keyProductFilter.value;
    renderKeys();
  });

  els.keyKindFilter.addEventListener('change', () => {
    state.keyKind = els.keyKindFilter.value;
    renderKeys();
  });

  els.keyStatusFilter.addEventListener('change', () => {
    state.keyStatus = els.keyStatusFilter.value;
    renderKeys();
  });

  els.productSearch.addEventListener('input', () => {
    state.query = els.productSearch.value;
    renderProductTable();
  });

  $$('.side-link').forEach((button) => {
    button.addEventListener('click', () => setPanel(button.dataset.panel));
  });

  $$('[data-goto]').forEach((button) => {
    button.addEventListener('click', () => setPanel(button.dataset.goto));
  });

  $('#topAddProduct').addEventListener('click', () => openProductModal());
  $('#quickAddProduct').addEventListener('click', () => openProductModal());

  els.settingsForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormErrors(els.settingsErrors);
    els.settingsSaved.textContent = '';
    const submit = $('#settingsSubmit');
    submit.disabled = true;
    submit.textContent = 'Kaydediliyor...';
    try {
      const { settings } = await api('/api/admin/settings', {
        method: 'PUT',
        body: {
          storeName: els.setStoreName.value.trim(),
          heroTitle: els.setHeroTitle.value.trim(),
          heroSubtitle: els.setHeroSubtitle.value.trim(),
          announcement: els.setAnnouncement.value.trim(),
          discordInvite: els.setDiscord.value.trim(),
          supportHours: els.setSupport.value.trim()
        }
      });
      state.settings = settings;
      toast('Ayarlar kaydedildi', 'success');
      els.settingsSaved.textContent = 'Kaydedildi ✓';
      setTimeout(() => {
        els.settingsSaved.textContent = '';
      }, 3000);
    } catch (error) {
      if (error.message !== 'Oturum sona erdi') {
        showFormErrors(els.settingsErrors, error.details?.errors || [error.message]);
      }
    } finally {
      submit.disabled = false;
      submit.textContent = 'Ayarları Kaydet';
    }
  });

  els.loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    els.loginError.classList.add('hidden');
    els.loginSubmit.disabled = true;
    els.loginSubmit.textContent = 'Giriş yapılıyor...';
    try {
      await api('/api/admin/login', {
        method: 'POST',
        body: { password: els.loginPassword.value }
      });
      els.loginPassword.value = '';
      showApp();
    } catch (error) {
      els.loginError.textContent = error.details?.error || error.message || 'Giriş başarısız';
      els.loginError.classList.remove('hidden');
    } finally {
      els.loginSubmit.disabled = false;
      els.loginSubmit.textContent = 'Giriş Yap';
    }
  });

  els.passwordToggle.addEventListener('click', () => {
    const isPassword = els.loginPassword.type === 'password';
    els.loginPassword.type = isPassword ? 'text' : 'password';
    els.passwordToggle.setAttribute('aria-label', isPassword ? 'Şifreyi gizle' : 'Şifreyi göster');
  });

  $('#logoutBtn').addEventListener('click', async () => {
    try {
      await api('/api/admin/logout', { method: 'POST' });
    } catch {
      // Çerez her durumda istemci tarafında geçersiz sayılır
    }
    showLogin('Çıkış yapıldı.');
  });

  $('#productForm').addEventListener('submit', saveProduct);
  $('#confirmDelete').addEventListener('click', confirmDelete);
  els.keyForm.addEventListener('submit', saveKey);
  $('#topAddKey').addEventListener('click', () => openKeyModal());

  $('#kDuration').addEventListener('change', () => {
    $('#kCustomDaysWrap').classList.toggle('hidden', $('#kDuration').value !== 'custom');
  });

  $$('[data-extend]').forEach((button) => {
    button.addEventListener('click', () => extendEditingKey(Number(button.dataset.extend)));
  });
  $$('[data-close-key]').forEach((button) => button.addEventListener('click', closeKeyModal));
  $$('[data-close-product]').forEach((button) => button.addEventListener('click', closeProductModal));
  $$('[data-close-confirm]').forEach((button) => {
    button.addEventListener('click', () => {
      els.confirmModal.hidden = true;
      state.confirmAction = null;
    });
  });

  els.productModal.addEventListener('click', (event) => {
    if (event.target === els.productModal) closeProductModal();
  });
  els.keyModal.addEventListener('click', (event) => {
    if (event.target === els.keyModal) closeKeyModal();
  });
  els.confirmModal.addEventListener('click', (event) => {
    if (event.target === els.confirmModal) {
      els.confirmModal.hidden = true;
      state.confirmAction = null;
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!els.productModal.hidden) closeProductModal();
    if (!els.keyModal.hidden) closeKeyModal();
    if (!els.confirmModal.hidden) {
      els.confirmModal.hidden = true;
      state.confirmAction = null;
    }
  });

  setInterval(renderKeyTimers, 1000);
  setInterval(() => {
    if (document.querySelector('#panel-keys.active')) loadKeys();
  }, 60000);

  async function boot() {
    try {
      const session = await api('/api/admin/session');
      if (session.authenticated) showApp();
      else showLogin();
    } catch {
      showLogin();
    }
  }

  boot();


})();
