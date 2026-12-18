# Araz Store — Web Mağaza + Yönetim Paneli

MongoDB destekli, tek sayfalık premium mağaza vitrini ve şifre korumalı yönetim paneli.
Logo, renk paleti ve Discord satın-alım akışı Araz Store markasına göre kuruldu.

## Özellikler

- Neon kırmızı/cyan temalı, animasyonlu ve tamamen responsive vitrin (Araz Store logosu entegre)
- Ürün grid'i, kategori filtreleri, canlı arama, indirim rozetleri ve satın alım modalı
- Satın alım, Discord davet linki + adım adım yönlendirme ile yürütülür
- Gizli panel adresi (`/yoksunuz`, menüde bağlantı yok): scrypt ile hashlenmiş şifre, imzalı HttpOnly oturum çerezi, kaba kuvvet kilidi
- Panelden ürün ekleme, düzenleme, silme; stok / gizli / öne çıkan durumları
- Ürün paketleri: Günlük, Haftalık, Aylık ve Sınırsız — her biri için ayrı fiyat/eski fiyat; vitrinde “X ₺’den başlayan”, satın alma penceresinde paket seçimi, tamamı panelden yönetilir
- Tam ekran ürün detayı: ürün görseli, tam açıklama, güven etiketleri (ban riski yok, anında teslim), paket seçimi ve müşteri yorumları (yorum metinleri `public/js/app.js` içindeki `REVIEW_POOL`)
- **Key sistemi:** panelden key üretimi (tekli/toplu 100'e kadar), düzenleme, silme, iptal/geri alma, süre uzatma, HWID sıfırlama, canlı kalan süre sayacı, durum/ürün filtresi, CSV dışa aktarma ve key hareket logları
- Hilelerin kullanacağı `POST /api/keys/validate` ucu: HWID kilidi, ürün eşleşmesi, otomatik aktivasyon ve rate limit
- Görsel yükleme (PNG/JPG/WEBP, en fazla 4 MB, dosya imzası doğrulamalı) veya harici `https://` görsel adresi
- Site ayarları: mağaza adı, ana/alt başlık, duyuru şeridi, Discord davet linki, destek saatleri
- Mongo koleksiyonları: `store_products`, `store_settings`, `store_keys`, `store_key_logs` (veritabanı: `aras`)

## Hızlı Başlangıç

Gereksinim: **Node.js 20+** (bu makinede v26 kurulu).

```powershell
cd C:\Users\halil\araz-store-web
npm install        # ilk seferde
npm start          # siteyi başlatır (Atlas bağlantısı)
```

Aç:

- Mağaza: http://localhost:3000
- Panel: http://localhost:3000/yoksunuz — adres sitede hiçbir yerde bağlantılı değildir.
- Giriş şifresi `.env` içinde `ADMIN_PASSWORD_HASH` olarak durur; değiştirmek için aşağıdaki komutu kullan.

### Yönetici şifresini değiştirme

```powershell
npm run set-password -- "YeniGucluSifre"
# .env içine ADMIN_PASSWORD_HASH yazılır, düz metin şifre satırı kaldırılır.
# Ardından sunucuyu yeniden başlat.
```

## MongoDB

Aktif bağlantı: **Atlas** — `keyler.ouebvbl.mongodb.net`, veritabanı `aras`.
Keyler bu kümede `store_keys` koleksiyonunda tutulur; hile istemcileri aynı kümeye HTTP API üzerinden erişir.

Yerel alternatif (geliştirme için) hâlâ mevcut:

- Çalıştırıcı: `.mongodb\bin\mongod.exe` (yalnızca `127.0.0.1` dinler, kimlik doğrulaması yok)
- Veri dizini: `.mongo-data`
- Başlatma/durdurma: `npm run db` / `npm run db:stop`
- Kullanmak için `.env` içindeki `MONGODB_URI` satırını yerel adresle değiştir.

Atlas panelinde erişim listesine sunucunun IP'si eklenmeli (sunucu barındırılıyorsa sabit IP veya güvenli aralık).

Koleksiyonlar ilk açılışta otomatik oluşturulur. Varsayılan `SEED_DEMO=false`:
mağaza tamamen gerçek veriyle çalışır, örnek ürün/key üretilmez.
`SEED_DEMO=true` yaparsan yalnızca boş veritabanına 8 başlangıç ürünü eklenir; key hiçbir zaman otomatik üretilmez.

## Discord Linki

Panelde **Site Ayarları → Discord davet linki** alanına gerçek davetini gir. Format:

- `https://discord.gg/xxxx`
- `https://discord.com/invite/xxxx`

Boş bırakılırsa sitedeki tüm Discord butonları "davet linki ayarlanmadı" uyarısı verir.
`.env` içindeki `DISCORD_INVITE` yalnızca ilk ayar oluşturulurken kullanılır; sonrası panelden yönetilir.

## Proje Yapısı

```
araz-store-web/
├─ server.js              Express sunucusu, statik dosyalar, güvenlik başlıkları
├─ src/
│  ├─ config.js           .env doğrulaması
│  ├─ db.js               Mongo bağlantısı, indeksler, ilk veri
│  ├─ auth.js             scrypt hash, HMAC oturum, CSRF, deneme kilidi
│  ├─ store.js            ürün/ayar doğrulama ve slug üretimi
│  ├─ keys.js             key üretimi, normalize, durum/kalan süre, doğrulama
│  └─ routes.js           /api/store, /api/keys ve /api/admin uçları
├─ public/
│  ├─ index.html           vitrin + mağaza + SSS
│  ├─ 404.html
│  ├─ css/  base.css · styles.css · admin.css
│  ├─ js/   app.js · admin.js
│  ├─ assets/ araz-logo.jpg · favicon.png
│  └─ uploads/             panelden yüklenen ürün görselleri
├─ views/
│  └─ admin.html           yönetim paneli (yalnızca /yoksunuz rotasından servis edilir)
├─ scripts/ set-password.js · start-db.ps1 · stop-db.ps1
├─ .env / .env.example
└─ .shots/ (yerel doğrulama ekran görüntüleri)
```

## Ortam Değişkenleri (`.env`)

| Anahtar | Açıklama |
|---|---|
| `MONGODB_URI` | Mongo bağlantı adresi (aktif: Atlas `keyler.../aras`; yerel: `mongodb://127.0.0.1:27017/arazstore`) |
| `SESSION_SECRET` | Çerez imza anahtarı, en az 32 karakter rastgele hex |
| `ADMIN_PASSWORD` | Düz şifre (yalnızca hash yoksa kullanılır) |
| `ADMIN_PASSWORD_HASH` | `scrypt$...` biçiminde hash; varsa düz şifre yerine geçer |
| `DISCORD_INVITE` | İlk kurulumdaki varsayılan davet linki |
| `PORT` | Varsayılan `3000` |
| `COOKIE_SECURE` | HTTPS arkasında `true` yap (HSTS de bu durumda açılır) |
| `TRUST_PROXY` | Nginx/Cloudflare gibi tek proxy arkasında `true` yap (doğru IP için) |
| `SEED_DEMO` | `true` ise yalnızca boş veritabanına başlangıç ürünleri ekler (varsayılan `false`) |

## Key Sistemi

Keyler `store_keys` koleksiyonunda tutulur. Format: `ARAZ-XXXXX-XXXXX-XXXXX-XXXXX`
(alfabede karışan 0/O ve 1/I/L yok). Panelde **Keyler** sekmesinden yönetilir.

| İşlem | Nereden |
|---|---|
| Üretim (1-100 adet), özel süre, alias/not | Keyler → Key Üret |
| Düzenleme (süre, alias, not, HWID kilidi) | satır → kalem simgesi |
| Süre uzatma (+7/+30/+90) | düzenleme penceresindeki ekleme butonları |
| İptal / geri alma | satır → yasak / onay simgesi |
| HWID sıfırlama | satır → çip simgesi |
| Silme | satır → çöp kutusu (onaylı) |
| CSV dışa aktarma | filtrelerin yanındaki “CSV indir” |

Süre modeli:

- Key oluşturulunca **kullanılmamış** durumdadır; sayaç, hile keyi ilk kez doğruladığında başlar (`activatedAt`).
- `durationDays = 0` ömür boyu keydir; `expiresAt` boş kalır.
- Durumlar: kullanılmamış → aktif → süresi doldu; her durumda iptal edilebilir (iptal önceliklidir).
- Panelde kalan süre her saniye güncellenir; 24 saatten az kalan keyler turuncu gösterilir.
- Mağaza paketleri key üretimindeki hazır sürelerle aynıdır: Günlük = 1, Haftalık = 7, Aylık = 30 gün, Sınırsız = ömür boyu.

### Hile entegrasyonu

Hile istemcisi açılışta keyi ve makinenin HWID'sini gönderir:

```http
POST /api/keys/validate
Content-Type: application/json

{
  "key": "ARAZ-ABCDE-FGHJK-MNPQR-STUVW",
  "hwid": "3f2c9a...c0ffee",
  "product": "valorant-hile"
}
```

Başarılı yanıt (`200`):

```json
{
  "valid": true,
  "status": "active",
  "product": { "slug": "valorant-hile", "name": "Valorant Hile" },
  "plan": { "durationDays": 30, "label": "30 gün" },
  "hwidLocked": true,
  "activatedAt": "2026-12-15T10:00:00.000Z",
  "expiresAt": "2027-01-14T10:00:00.000Z",
  "remainingSeconds": 2592000,
  "checkedAt": "2026-12-15T10:00:00.000Z"
}
```

Başarısız sonuçlar da `200` gövdesinde `valid: false` olarak döner; yalnızca rate limit `429` döner:

| `reason` | Anlamı |
|---|---|
| `not_found` | Key yok |
| `cancelled` | Panelden iptal edilmiş |
| `expired` | Süresi dolmuş |
| `product_mismatch` | Key başka ürüne ait (`product` alanı ile) |
| `hwid_required` | HWID kilidi açık ama `hwid` gönderilmemiş |
| `hwid_mismatch` | Key başka cihaza kilitli |
| `rate_limited` | IP başına dakikada 60 istek sınırı |

Davranış:

- İlk başarılı doğrulama `activatedAt`/`expiresAt` yazar ve HWID'yi kilitler; kilitli key farklı HWID ile reddedilir.
- Eşleşme denemeleri `store_key_logs`'a saatte en fazla bir kez yazılır (panelde “Key hareketleri”).
- Müşteri makine değiştirecekse `POST /api/keys/reset-hwid` gövdesinde `{ "key": "..." }` ile HWID'yi 24 saatte bir kez sıfırlayabilir.

Not: eski `keys` / `spoofer_keys` / `fivem_keys` koleksiyonları bu projeye ait değildir, dokunulmaz.

### Program keyi kabul etmiyor — kontrol listesi

Mağaza keyleri **`aras` veritabanındaki `store_keys` koleksiyonuna** yazılır. Belgede key düz metin olarak
`key` alanında durur (`ARAZ-XXXXX-XXXXX-XXXXX-XXXXX`), ürün de `productSlug` / `productName` alanlarındadır.
`fivem_keys`, `spoofer_keys`, `keys` gibi koleksiyonlar ayrı/eski programların **hash'li** şemasıdır; mağaza oraya yazmaz.

Program tarafında kontrol:

1. Program anahtarı **`POST /api/keys/validate`** ile doğruluyor mu? Doğrudan `store_keys` dışındaki bir koleksiyonu okuyorsa mağaza keyi orada olmadığı için reddeder.
2. `product` alanı anahtarla aynı slug olmalı: `valorant-hile`, `hwid-spoofer`, `roblox-hile`, `fivem-hile`, `rob-run-hile`, `rob-run-spoofer`.
3. `hwid` gönderilmeli (HWID kilidi açıksa). Başka cihaza kilitli anahtar `hwid_mismatch` döner; panelden "HWID sıfırla" yapılabilir.
4. Anahtar iptal edilmiş (`cancelled`) veya süresi dolmuş (`expired`) olabilir — paneldeki Keyler sekmesinden durumuna bak.
5. Yanıt gövdesindeki `reason` alanı reddin nedenini söyler (`not_found`, `product_mismatch`, `hwid_required`, `hwid_mismatch`, `cancelled`, `expired`).

## Güvenlik Notları

- Şifre scrypt ile saklanır; karşılaştırma sabit zamanlıdır.
- Panel menüde bağlantısız, gizli `/yoksunuz` adresinden açılır; `/admin` ve `/admin.html` 404 döner.
- Panel HTML'i `public/` dışında (`views/`) tutulur, `Cache-Control: no-store` ve `X-Robots-Tag: noindex` ile servis edilir.
- Tüm `/api` yanıtları `no-store` — key/oturum verisi hiçbir ara katmanda önbelleklenmez.
- Oturum çerezi: `HttpOnly`, `SameSite=Strict`, HMAC-SHA256 imzalı, 12 saat ömürlü.
- Çıkış, sunucudaki `sessionEpoch` değerini artırır ve eski token'ları anında geçersiz kılar.
- Tüm yazma uçları `x-araz-csrf` başlığı ve Origin/Host eşleşmesi ister.
- Girişte IP başına 10 dakikada 8 hatalı denemede kilit devreye girer.
- Key doğrulama ve HWID sıfırlama uçları IP başına dakikada 60 istek ve 15 hatalı deneme ile sınırlıdır.
- Yüklenen görseller boyut, MIME ve dosya imzası (magic bytes) kontrolünden geçer; dosya adı sunucuda üretilir.
- CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` başlıkları açıktır; `COOKIE_SECURE=true` iken HSTS eklenir.

Üretimde: HTTPS arkasında `COOKIE_SECURE=true`, güçlü `SESSION_SECRET`, gerçek şifre hash'i ve yerel Mongo yerine kimlik doğrulamalı bir kümeyle çalıştır.

## Oyun kataloğu ve modern vitrin

- Veritabanında **35 ürün / 13 oyun kategorisi** bulunur: Valorant, CS2, Roblox, Fortnite, Apex Legends, Rust, FiveM, PUBG, Escape from Tarkov, Rainbow Six Siege, PUBG Mobile, Rob Run, HWID.
- Her PC oyunu için `internal`, `external`, `spoofer`; mobil oyunlarda hile ve spoofer varyantları vardır.
- Ürünlerde `kind` alanı (`internal | external | spoofer | mobile | other`) tutulur; anahtarlar oluşturulurken `game` ve `kind` bilgisini snapshot olarak taşır.
- Admin panelinde ürün formunda **Oyun / Kategori** ve **Tür** alanları; Keyler sekmesinde tür filtresi ve tür kolonu vardır.
- Katalog kurulumu: `npm run seed:catalog` (mevcut ürünleri ve keyleri silmeden upsert eder).
- Vitrin tasarımı `public/css/neon.css` katmanıyla modernize edilir; statik dosyalar `?v=20261215d` sürüm etiketiyle servis edilir.
- Hile istemcisi lisans uçları: `POST /api/auth`, `POST /api/verify`, `GET /api/health` (lisans sistemi ayrıca `src/license.js` ve `araz-auth/` içinde).

