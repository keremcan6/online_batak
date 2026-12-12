# İhaleli Batak — Oynanış Özeti (Klasik + Arcade v3)

Kaynak tablolar: `shared/arcade.ts` (isimler/açıklamalar/fiyatlar), `server/game/game.ts` (kurallar, puan/altın).

## Klasik
- 4 oyuncu, 13'er kart, ihale (min 5; Pazarlıkçı ile ilk açan 4), ihaleyi alan kozu seçer.
- Renge uyma, büyütme zorunluluğu, koz kırılmadan kozla açılmaz.
- Tutturursa ihale kadar artı (fazla eller ayrı), batarsa ihale kadar eksi; diğerleri aldığı el kadar.
- Boş koltuğa bot, kopan oyuncu koltuğunu korur, linkle katılım, sohbet.

## Arcade
- **Hamle süresi** 15 sn (Hızlı El'de 7 sn), süre biterse otomatik oynanır. **🤖 Oto** düğmesi.
- **Seri**: 3 el üst üste alan güç kazanır (Seri Katili ile 2).
- **El modifikatörleri** (her el biri): Çifte Puan, Kozsuz El, Son El Bonusu (+3), Tam İsabet (+3),
  Ağır Ceza (batış ×2), Altın Kart (+2 puan +2 altın), Bomba (−3), Hızlı El.
- **Final eli** (son el): herkes ×2.
- **Güçler** (2 slot, Geniş Cep/Cephane ile en fazla 3): Kalkan, Dürbün, Çarpan, Takas, Hırsız, Asa, İkinci Şans.

### Patron elleri (4. ve 8. el, son el değilse)
- Sessiz Masa: güç kullanılamaz. Ağır Koz: ilk 3 el kozsuz. Kör Masa: ihale/koz seçiminde 6 kart kapalı.
- Patron elinde ihaleyi tutturan +3 altın; ardından markette herkes bedava bir **mühür** seçer:
  Geniş Tezgâh, Birikim, Usta Pazarlık, Cephane, Hazine (+6 altın).

### Altın ekonomisi
- El başı +2, tutturan +3, her kesiş +1, faiz her 4 altına 1 (en fazla 2; Kumbara 3'e 1, en fazla 3; Birikim +1 tavan).
- Geriden gelen: sonuncu +2, sondan ikinci +1.

### Market (her el sonu, 45 sn, herkes hazırsa erken biter)
- 3 tılsım (Geniş Tezgâh ile 4) + 1 güç (4 altın) + burç teklifi. Yenileme 1 + yenileme sayısı.
- Tılsım satışı fiyatın %40'ı (en az 1). Tılsım slotu 4.
- **Burçlar** (seviye 0→2, fiyat 3+2×seviye): Koç (kesiş), Aslan (tutturma), Başak (2–6 ile el).

### Tılsımlar (29)
- Puan tavanı: tılsım/burç puanı bir elde en fazla **+4**, ×2'den sonra eklenir.
- Puan: Kraliyet, Ayak Takımı, Kesici, Kartopu (1→4), Kupa Sevdası, Maça Yemini, Sinek Kurnazı,
  Küçük Balık, Aile Sofrası, Koz Yağmuru, Son Perde (+2), Mum (3-2-1), Kese, Isınma (1→3), Zar (1/4 şans +2).
- Altın: Tüccar, Kumbara, Yağmacı, Karo Ustası.
- Kural büken: Hafif Adım, Erken Koz, Uzun Kol, Pazarlıkçı.
- Bilgi: Koz Sayacı, Altıncı His.
- Koruma: Sigorta (eksi yarıya, 2 kullanım).
- Diğer: Geniş Cep (+1 güç slotu), Seri Katili, Avcı (5 kesişte bedava güç).

### Başlangıç çantaları
- Çantasız (rastgele güç), Esnaf (6 altın), Kâhin (Dürbün + Altıncı His),
  Savaşçı (Kesici, −3 puanla başlar), Kumarbaz (nadir tılsım, güç yok). Botlar rastgele seçer.

### Arayüz
- Tılsım/güç/burç/mühür üstüne gelince açıklama; altın, bomba, Asa'lı ve kapalı kartlarda da açıklama.

## Sonraya kalanlar
- Kopya Kâğıdı, kart yükseltmeleri, Fal kartları, Kurban, Yankı, tılsım sıralama (◀▶), sosyal özellikler.
