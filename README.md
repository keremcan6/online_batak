# İhaleli Batak

Arkadaşlarla üye olmadan, linkle oynanan 4 kişilik online ihaleli batak.
Telefonda ve bilgisayarda çalışır. Eksik oyuncunun yerine bot oynar.

## Çalıştırma

```bash
npm install
npm run dev        # sunucu :3001, arayüz http://localhost:5173
```

Aynı bilgisayarda 4 sekmeyle denemek için adresin sonuna `?test` ekle
(örn. `http://localhost:5173/?test`). Böylece her sekme ayrı oyuncu sayılır.

```bash
npm test           # kural ve sunucu testleri (vitest)
npm run typecheck
npm run build      # dist/ klasörüne üretim çıktısı
npm start          # üretim sunucusu (PORT ortam değişkeni, varsayılan 3001)
BATAK_FAST=1 npm start   # botlar ve bekleme süreleri çok hızlı (deneme için)
```

## Yapı

| Klasör | İçerik |
|---|---|
| `shared/` | Sunucu ve arayüzün ortak tipleri, kart yardımcıları |
| `server/game/rules.ts` | Saf kurallar: oynanabilir kartlar, el kazananı, puanlama |
| `server/game/game.ts` | Oyun durum makinesi: ihale → koz → oyun → el sonu → maç sonu |
| `server/game/bot.ts` | Bot ihale ve kart seçimi |
| `server/rooms.ts` | Odalar, koltuklar, yeniden bağlanma, bot devralma, oyuncuya özel görünüm |
| `server/app.ts` | Express + Socket.IO, girdi doğrulama |
| `client/` | React (Vite) arayüz |
| `test/` | Kural, oyun ve uçtan uca socket testleri |

Tüm kurallar sunucuda işlenir. Her oyuncuya yalnızca kendi kartları ve oynayabileceği
kartların listesi gönderilir; diğer ellerden sadece kart sayısı gider.

## Kurallar

- Tek deste, herkese 13 kart, herkes kendi için oynar.
- İhale dağıtanın solundan başlar, herkes bir kez konuşur, en az 5. En yüksek veren kozu seçer ve ilk eli açar.
- Herkes pas geçerse ilk konuşan 4'e alır.
- Renge uymak zorunlu; o renk yoksa koz atmak zorunlu; mümkünse yerdeki kartı büyütmek zorunlu.
- Koz kırılmadan kozla el açılamaz (elde başka renk varsa).
- İhaleyi tutturan aldığı el kadar yazar, batan ihalesi kadar eksi yazar.
- Diğerleri aldığı el kadar yazar; hiç el alamayan ihale kadar eksi yazar.
- 11 el sonunda en yüksek puan kazanır.

## Bağlantı kopması

Oyuncunun kimliği tarayıcıda saklanan rastgele bir anahtardır. Sayfa yenilenir ya da
bağlantı koparsa aynı koltuğa aynı elle döner. 60 saniye içinde dönmezse yerine bot
oynar; geri geldiğinde koltuğunu bottan devralır. Oyun sırasında gelen yeni biri de
bir botun yerine geçebilir.

Odalar sunucu belleğinde tutulur. Sunucu yeniden başlarsa açık oyunlar silinir.

## Deploy (Render, ücretsiz)

Repo GitHub'dayken Render'da **New → Blueprint** seçip repoyu bağlamak yeterli.
`render.yaml` ayarları hazır. Ücretsiz planda servis 15 dakika boşta kalınca uyur;
ilk giriş 30–60 saniye sürebilir ve uyurken açık odalar silinir.
