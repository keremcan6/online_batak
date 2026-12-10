import type { ModifierId, PowerId } from './types';

export const MODIFIER_INFO: Record<ModifierId, { name: string; desc: string }> = {
  double: { name: 'Çifte Puan', desc: 'Bu elde bütün puanlar ×2' },
  noTrump: { name: 'Kozsuz El', desc: 'Koz yok, sadece renk büyütülür' },
  lastTrickBonus: { name: 'Son El Bonusu', desc: '13. eli alan +3 puan' },
  exactBonus: { name: 'Tam İsabet', desc: 'İhaleyi fazlasız tutturan +3' },
  heavyPenalty: { name: 'Ağır Ceza', desc: 'Batan ihalenin 2 katı eksi yazar' },
};

export const POWER_INFO: Record<PowerId, { name: string; desc: string; when: string }> = {
  shield: { name: 'Kalkan', desc: 'Bu elde eksi puan yazarsan silinir.', when: 'İlk kart atılmadan önce' },
  scope: { name: 'Dürbün', desc: 'Bir rakibin elinden rastgele bir kartı görürsün.', when: 'İstediğin an' },
  multiplier: { name: 'Çarpan', desc: 'Bu elde aldığın her el 2 sayılır.', when: 'İlk kart atılmadan önce' },
  swap: { name: 'Takas', desc: 'Bir kartını rakibe verir, ondan rastgele bir kart alırsın.', when: 'İstediğin an' },
};
