# license-server — ROB RUN lisans API'si (mağaza anahtarları)

Araz Store'un `store_keys` koleksiyonunu **yerinde** doğrular; ayrı koleksiyon
açmaz, admin ucu yayınlamaz. Anahtar üretimi/iptali mağaza panelinden
(`/yoksunuz`) yapılır; anahtarlar MongoDB'de kalır.

## Endpoint'ler

| Endpoint | İş |
|---|---|
| `POST /api/auth` | `{key, hwid, product}` → RSA imzalı token, ilk girişte HWID kilidi |
| `POST /api/verify` | token + hwid → tazelenmiş token |
| `GET /api/health` | servis sağlığı |

`/api/admin/*` **yoktur**; bu servise yalnız lisans istemcisi erişir.

## Ortam değişkenleri (Render)

| Değişken | İş |
|---|---|
| `MONGO_URI` | Atlas URI (`.../aras`) — mağazayla aynı veritabanı |
| `RSA_PRIVATE_KEY_PKCS8_B64` | Token imza anahtarı (DER/base64) |
| `RSA_PUBLIC_KEY_SPKI_B64` | Doğrulama anahtarı (DLL'deki public key ile aynı) |
| `TRUST_CF` | Doğrudan Render arkasında `0` |
| `AUTH_RATE_MAX` / `HW_RATE_MAX` | 5 dk pencerede IP/HWID auth limiti |

`PORT` Render tarafından verilir. Plan ücretsizse servis uykuya geçer; ilk
istek soğuk başlangıç nedeniyle 20-60 sn sürebilir (loader 30 sn bekler).
