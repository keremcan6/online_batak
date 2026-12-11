import type { CharmId, ModifierId, PowerId } from './types';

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
