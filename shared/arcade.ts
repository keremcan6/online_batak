import type { BagId, BossId, CharmId, ModifierId, PowerId, SealId, ZodiacId } from './types';

export const MODIFIER_INFO: Record<ModifierId, { name: string; desc: string }> = {
  double: { name: 'Çifte Puan', desc: 'Bu elde bütün puanlar ×2' },
  noTrump: { name: 'Kozsuz El', desc: 'Koz yok, sadece renk büyütülür' },
  lastTrickBonus: { name: 'Son El Bonusu', desc: '13. eli alan +3 puan' },
  exactBonus: { name: 'Tam İsabet', desc: 'İhaleyi fazlasız tutturan +3' },
  heavyPenalty: { name: 'Ağır Ceza', desc: 'Batan ihalenin 2 katı eksi yazar' },
  golden: { name: 'Altın Kart', desc: 'Altın kartın düştüğü eli alan +2 puan, +2 altın' },
  bomb: { name: 'Bomba', desc: 'Bombanın düştüğü eli alan −3 puan' },
  quick: { name: 'Hızlı El', desc: 'Hamle süresi 7 saniye' },
};

export const POWER_INFO: Record<PowerId, { name: string; desc: string; when: string }> = {
  shield: { name: 'Kalkan', desc: 'Bu elde eksi puan yazarsan silinir.', when: 'İlk kart atılmadan önce' },
  scope: { name: 'Dürbün', desc: 'Bir rakibin elinden rastgele bir kartı görürsün.', when: 'İstediğin an' },
  multiplier: { name: 'Çarpan', desc: 'Bu elde aldığın her el 2 puan sayılır.', when: 'İlk kart atılmadan önce' },
  swap: { name: 'Takas', desc: 'Bir kartını rakibe verir, ondan rastgele bir kart alırsın.', when: 'İstediğin an' },
  thief: { name: 'Hırsız', desc: 'Bir rakibin rastgele bir gücünü çalarsın.', when: 'İstediğin an' },
  scepter: {
    name: 'Asa',
    desc: 'Seçtiğin kart bu elde kendi renginin en büyüğü sayılır (kozu yenemez).',
    when: 'İstediğin an, as olmayan bir kart',
  },
  secondChance: {
    name: 'İkinci Şans',
    desc: 'İhaleyi 1 farkla kaçırırsan batmazsın, aldığın eli yazarsın (bonus yok).',
    when: 'İlk kart atılmadan önce',
  },
};

export type Rarity = 'common' | 'rare';

export const CHARM_INFO: Record<CharmId, { name: string; desc: string; price: number; rarity: Rarity }> = {
  royal: { name: 'Kraliyet', desc: 'Vale, kız veya papazla aldığın her el +1 puan.', price: 4, rarity: 'common' },
  lowly: { name: 'Ayak Takımı', desc: '2–6 arası bir kartla aldığın her el +1 puan.', price: 4, rarity: 'common' },
  cutter: { name: 'Kesici', desc: 'Her kesişin +1 puan.', price: 4, rarity: 'common' },
  merchant: { name: 'Tüccar', desc: 'Marketteki her şey 1 altın ucuz.', price: 3, rarity: 'common' },
  piggy: { name: 'Kumbara', desc: 'Faiz her 3 altına 1, en fazla +3.', price: 4, rarity: 'common' },
  snowball: {
    name: 'Kartopu',
    desc: 'İhaleyi her tutturuşunda değeri kadar puan verir, sonra büyür (1→4).',
    price: 6,
    rarity: 'rare',
  },
  insurance: { name: 'Sigorta', desc: 'Eksi puanını yarıya indirir. 2 kullanımlık.', price: 5, rarity: 'common' },
  pocket: { name: 'Geniş Cep', desc: '+1 güç slotu.', price: 5, rarity: 'rare' },
  streaker: { name: 'Seri Katili', desc: 'Seri gücü 3 yerine 2 el üst üste alınca gelir.', price: 4, rarity: 'common' },
  trumpCounter: { name: 'Koz Sayacı', desc: 'Masada kalan koz sayısını görürsün.', price: 3, rarity: 'common' },
  lightStep: { name: 'Hafif Adım', desc: 'Yerdeki kartı büyütmek zorunda değilsin (renge uyma kuralı sürer).', price: 6, rarity: 'rare' },
  earlyTrump: { name: 'Erken Koz', desc: 'Koz kırılmadan kozla el açabilirsin.', price: 5, rarity: 'rare' },
  longArm: {
    name: 'Uzun Kol',
    desc: 'Her elde bir kez, renge uymadan koz olmayan istediğin kartı atabilirsin.',
    price: 6,
    rarity: 'rare',
  },
  haggler: { name: 'Pazarlıkçı', desc: 'İhaleyi ilk açan sensen 4 diyebilirsin.', price: 3, rarity: 'common' },
  sixthSense: { name: 'Altıncı His', desc: 'Her elin başında senden sonra oynayanın bir kartını görürsün.', price: 5, rarity: 'rare' },
  hunter: { name: 'Avcı', desc: 'Her kesişin sayılır; 5 kesişte bedava güç.', price: 4, rarity: 'common' },
  raider: { name: 'Yağmacı', desc: 'Kestiğin oyuncudan 1 altın alırsın.', price: 4, rarity: 'common' },
  heartLove: { name: 'Kupa Sevdası', desc: 'Kupa ile aldığın her el +1 puan.', price: 4, rarity: 'common' },
  spadeOath: { name: 'Maça Yemini', desc: 'Maça ile aldığın her el +1 puan.', price: 4, rarity: 'common' },
  clubFox: { name: 'Sinek Kurnazı', desc: 'Sinek ile aldığın her el +1 puan.', price: 4, rarity: 'common' },
  diamondMaster: { name: 'Karo Ustası', desc: 'Karo ile her kesişin +2 altın.', price: 3, rarity: 'common' },
  smallFry: { name: 'Küçük Balık', desc: '10 ve altı bir kartla aldığın her el +1 puan.', price: 4, rarity: 'common' },
  family: { name: 'Aile Sofrası', desc: 'Dört kartı da aynı renk olan eli alırsan +1 puan.', price: 5, rarity: 'rare' },
  trumpRain: { name: 'Koz Yağmuru', desc: 'İçinde 2 ya da daha çok koz olan eli alırsan +1 puan.', price: 4, rarity: 'common' },
  lastAct: { name: 'Son Perde', desc: '13. eli alırsan +2 puan.', price: 3, rarity: 'common' },
  candle: { name: 'Mum', desc: 'Her el sonunda 3, sonra 2, sonra 1 puan verir ve söner.', price: 4, rarity: 'common' },
  purse: { name: 'Kese', desc: 'El sonunda elindeki her 5 altın için +1 puan (en fazla +2).', price: 4, rarity: 'common' },
  warmUp: {
    name: 'Isınma',
    desc: 'Eksi yazmadığın her el değeri kadar puan verir ve büyür (1→3). Eksi yazınca sıfırlanır.',
    price: 5,
    rarity: 'common',
  },
  dice: { name: 'Zar', desc: 'Aldığın her elde 1/4 şansla +2 puan.', price: 4, rarity: 'common' },
};

/** Charms with a running value worth showing on the chip. */
export function charmValueLabel(id: CharmId, value: number): string | null {
  switch (id) {
    case 'snowball':
    case 'candle':
    case 'warmUp':
      return `+${value}`;
    case 'insurance':
      return `${value}×`;
    case 'longArm':
      return value > 0 ? 'hazır' : 'kullanıldı';
    case 'hunter':
      return `${value}/5`;
    default:
      return null;
  }
}

export const BOSS_INFO: Record<BossId, { name: string; desc: string }> = {
  silent: { name: 'Sessiz Masa', desc: 'Bu elde kimse güç kullanamaz.' },
  heavyTrump: { name: 'Ağır Koz', desc: 'İlk 3 el kozsuz oynanır, koz 4. elden sonra sayılır.' },
  blind: { name: 'Kör Masa', desc: 'İhale ve koz seçimi sırasında 6 kartın kapalı. İlk kartta açılır.' },
};
export const BOSS_HANDS = [4, 8];
export const BOSS_GOLD = 3;

export const SEAL_INFO: Record<SealId, { name: string; desc: string }> = {
  wideShop: { name: 'Geniş Tezgâh', desc: 'Markette her zaman 1 tılsım daha çıkar.' },
  savings: { name: 'Birikim', desc: 'Faiz tavanın +1.' },
  haggle: { name: 'Usta Pazarlık', desc: 'Yenileme 1 altın ucuz.' },
  armory: { name: 'Cephane', desc: '+1 güç slotu (en fazla 3).' },
  treasure: { name: 'Hazine', desc: 'Hemen 6 altın.' },
};

export const ZODIAC_INFO: Record<ZodiacId, { name: string; desc: string }> = {
  cut: { name: 'Koç', desc: 'Her kesişin seviye başına +1 tılsım puanı.' },
  made: { name: 'Aslan', desc: 'İhaleyi tutturduğunda seviye başına +1 tılsım puanı.' },
  low: { name: 'Başak', desc: '2–6 ile aldığın her el seviye başına +1 tılsım puanı.' },
};
export const ZODIAC_MAX = 2;
export function zodiacPrice(level: number): number {
  return 3 + level * 2;
}

export const BAG_INFO: Record<BagId, { name: string; desc: string }> = {
  none: { name: 'Çantasız', desc: 'Rastgele bir güçle başlarsın.' },
  esnaf: { name: 'Esnaf', desc: '6 altınla başlarsın.' },
  kahin: { name: 'Kâhin', desc: 'Dürbün ve Altıncı His ile başlarsın.' },
  savasci: { name: 'Savaşçı', desc: 'Kesici tılsımıyla başlarsın ama puanın −3’ten başlar.' },
  kumarbaz: { name: 'Kumarbaz', desc: 'Rastgele bir nadir tılsımla başlarsın, başlangıç gücün yok.' },
};

export const CHARM_SLOTS = 4;
export const POWER_PRICE = 4;
/** charm points per hand never exceed this */
export const CHARM_POINT_CAP = 4;
export const SNOWBALL_MAX = 4;
export const INSURANCE_USES = 2;
export const HUNTER_CUTS = 5;

/** what a charm sells for: 40% of its price, at least 1 */
export function sellPrice(id: CharmId): number {
  return Math.max(1, Math.floor(CHARM_INFO[id].price * 0.4));
}
