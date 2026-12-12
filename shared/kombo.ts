// Kombo modu: Konken çek-at + Gin Rummy "Kapat" + poker el tipleri + tılsım dükkânı.
// Sunucu ve istemci ortak kullanır (el değerlendirme, tablolar, görünüm tipleri).
import type { Card, Seat } from './types';

export type KHand = 'high' | 'pair' | 'twoPair' | 'trips' | 'straight' | 'flush' | 'full' | 'quads' | 'straightFlush';
export const K_HANDS: KHand[] = ['high', 'pair', 'twoPair', 'trips', 'straight', 'flush', 'full', 'quads', 'straightFlush'];

export const K_HAND_INFO: Record<KHand, { name: string; chips: number; mult: number }> = {
  high: { name: 'Yüksek Kart', chips: 5, mult: 1 },
  pair: { name: 'Çift', chips: 10, mult: 2 },
  twoPair: { name: 'İki Çift', chips: 20, mult: 2 },
  trips: { name: 'Üçlü', chips: 30, mult: 2 },
  straight: { name: 'Kent', chips: 30, mult: 3 },
  flush: { name: 'Floş', chips: 35, mult: 3 },
  full: { name: 'Full', chips: 40, mult: 3 },
  quads: { name: 'Kare', chips: 50, mult: 4 },
  straightFlush: { name: 'Floş Kent', chips: 60, mult: 5 },
};

/** each level of a hand type adds this much */
export const K_LEVEL_CHIPS = 10;
export const K_LEVEL_MULT = 1;
export const K_LEVEL_MAX = 3;
export const kLevelPrice = (level: number) => 3 + 2 * level;

export const K_RULES = {
  handSize: 5,
  rounds: 12,
  /** each player makes at most this many moves in a round */
  maxMoves: 6,
  /** you can only knock after this many of your own moves in the round */
  minKnockMoves: 2,
  /** weakest hand you may knock with */
  minKnock: 'trips' as KHand,
  knockWin: 2,
  undercut: 1.5,
  charmSlots: 4,
  startGold: 4,
};

export const K_GOLD = { base: 3, knock: 2, best: 2, last: 2, interestPer: 5, interestMax: 2 };

export type KCharmId =
  | 'cirak'
  | 'kuyumcu'
  | 'ressam'
  | 'hamal'
  | 'davulcu'
  | 'kasif'
  | 'tetikci'
  | 'pusu'
  | 'yerci'
  | 'sabir'
  | 'tac'
  | 'gozupek'
  | 'kumbara'
  | 'tuccar'
  | 'gozcu'
  | 'karaborsa';

export type KFamily = 'chips' | 'mult' | 'xmult' | 'gold' | 'info';

export const K_CHARMS: Record<KCharmId, { name: string; desc: string; price: number; rare?: boolean; family: KFamily; icon: string }> = {
  cirak: { name: 'Çırak', desc: 'Her elde +15 çip.', price: 3, family: 'chips', icon: '🔨' },
  kuyumcu: { name: 'Kuyumcu', desc: 'Floş ve Floş Kent: +40 çip.', price: 4, family: 'chips', icon: '💍' },
  ressam: { name: 'Ressam', desc: 'Puanlanan her J, Q, K: +10 çip.', price: 4, family: 'chips', icon: '🎨' },
  hamal: { name: 'Hamal', desc: 'Puanlanan her 2–6 kartı: +8 çip.', price: 4, family: 'chips', icon: '📦' },
  davulcu: { name: 'Davulcu', desc: 'Çift, İki Çift ve Full: +2 çarpan.', price: 4, family: 'mult', icon: '🥁' },
  kasif: { name: 'Kâşif', desc: 'Kent ve Floş Kent: +3 çarpan.', price: 5, family: 'mult', icon: '🧭' },
  tetikci: { name: 'Tetikçi', desc: 'Kapattığın elde +2 çarpan.', price: 4, family: 'mult', icon: '🎯' },
  pusu: { name: 'Pusu', desc: 'Kapatanı alttan geçtiğin elde +4 çarpan.', price: 5, family: 'mult', icon: '🕸️' },
  yerci: { name: 'Yerci', desc: 'O elde yerden çektiğin her kart +1 çarpan (en fazla +3).', price: 4, family: 'mult', icon: '🧺' },
  sabir: { name: 'Sabır', desc: 'O elde en az 5 hamle yaptıysan +3 çarpan.', price: 4, family: 'mult', icon: '⏳' },
  tac: { name: 'Taç', desc: 'Full ve üstü ellerde ×1,5.', price: 7, rare: true, family: 'xmult', icon: '👑' },
  gozupek: {
    name: 'Gözüpek',
    desc: 'Kapatıp kazanırsan ek ×2 (toplam ×4). Alttan geçilirsen −60 puan.',
    price: 7,
    rare: true,
    family: 'xmult',
    icon: '🔥',
  },
  kumbara: { name: 'Kumbara', desc: 'Faiz her 4 altına 1, en fazla 3.', price: 3, family: 'gold', icon: '🐷' },
  tuccar: { name: 'Tüccar', desc: 'Dükkândaki her şey 1 altın ucuz.', price: 3, family: 'gold', icon: '⚖️' },
  gozcu: { name: 'Gözcü', desc: 'Her elin başında senden sonraki oyuncunun bir kartını görürsün.', price: 4, family: 'info', icon: '🔭' },
  karaborsa: { name: 'Karaborsa', desc: 'Bir rakibin attığı kartı yerden aldığında ondan 1 altın alırsın.', price: 4, family: 'info', icon: '🕶️' },
};
export const K_CHARM_IDS = Object.keys(K_CHARMS) as KCharmId[];
export const kSellPrice = (id: KCharmId) => Math.max(1, Math.floor(K_CHARMS[id].price * 0.4));

// ---------- hand evaluation ----------

const pip = (rank: number) => (rank === 14 ? 11 : rank >= 11 ? 10 : rank);

function straightHigh(ranks: number[]): number {
  const set = new Set(ranks);
  if (set.has(14)) set.add(1);
  for (let h = 14; h >= 5; h--) {
    let ok = true;
    for (let k = 0; k < 5; k++)
      if (!set.has(h - k)) {
        ok = false;
        break;
      }
    if (ok) return h;
  }
  return 0;
}

export interface KEval {
  type: KHand;
  /** the cards that make the combination (they add their own chips) */
  scoring: Card[];
}

/** The poker hand made by (exactly) five cards. Fewer cards are allowed: only pairs and sets count then. */
export function evalHand(cards: Card[]): KEval {
  const byRank = new Map<number, Card[]>();
  for (const c of cards) byRank.set(c.rank, [...(byRank.get(c.rank) ?? []), c]);
  const groups = [...byRank.values()].sort((a, b) => b.length - a.length || b[0].rank - a[0].rank);
  const flush = cards.length === 5 && cards.every((c) => c.suit === cards[0].suit);
  const sh = cards.length === 5 && byRank.size === 5 ? straightHigh(cards.map((c) => c.rank)) : 0;
  const sorted = [...cards].sort((a, b) => b.rank - a.rank);
  if (flush && sh) return { type: 'straightFlush', scoring: sorted };
  if (groups[0]?.length === 4) return { type: 'quads', scoring: groups[0] };
  if (groups[0]?.length === 3 && groups[1]?.length === 2) return { type: 'full', scoring: sorted };
  if (flush) return { type: 'flush', scoring: sorted };
  if (sh) return { type: 'straight', scoring: sorted };
  if (groups[0]?.length === 3) return { type: 'trips', scoring: groups[0] };
  if (groups[0]?.length === 2 && groups[1]?.length === 2) return { type: 'twoPair', scoring: [...groups[0], ...groups[1]] };
  if (groups[0]?.length === 2) return { type: 'pair', scoring: groups[0] };
  return { type: 'high', scoring: sorted.slice(0, 1) };
}

export const handRank = (t: KHand) => K_HANDS.indexOf(t);

export interface KScoreCtx {
  charms: KCharmId[];
  levels: Record<KHand, number>;
  /** this seat knocked this round */
  knocked: boolean;
  /** this seat out-scored the knocker */
  undercut: boolean;
  /** this seat knocked and won */
  knockWon: boolean;
  /** this seat knocked and got undercut */
  knockLost: boolean;
  moves: number;
  fromPile: number;
}

export interface KScore {
  type: KHand;
  scoring: Card[];
  chips: number;
  mult: number;
  xmult: number;
  /** chips × mult × xmult, before the knock factor */
  base: number;
  notes: string[];
}

/** Score a five-card hand with the owner's levels and charms. Knock factors are applied by the game. */
export function scoreHand(cards: Card[], ctx: KScoreCtx): KScore {
  const { type, scoring } = evalHand(cards);
  const info = K_HAND_INFO[type];
  const lvl = ctx.levels[type] ?? 0;
  let chips = info.chips + lvl * K_LEVEL_CHIPS + scoring.reduce((a, c) => a + pip(c.rank), 0);
  let mult = info.mult + lvl * K_LEVEL_MULT;
  let xmult = 1;
  const notes: string[] = [];
  if (lvl) notes.push(`${info.name} sv.${lvl}`);
  const has = (id: KCharmId) => ctx.charms.includes(id);
  const add = (id: KCharmId, c: number, m: number) => {
    chips += c;
    mult += m;
    notes.push(`${K_CHARMS[id].name} ${c ? `+${c} çip` : `+${m} çarpan`}`);
  };
  if (has('cirak')) add('cirak', 15, 0);
  if (has('kuyumcu') && (type === 'flush' || type === 'straightFlush')) add('kuyumcu', 40, 0);
  if (has('ressam')) {
    const n = scoring.filter((c) => c.rank >= 11 && c.rank <= 13).length;
    if (n) add('ressam', 10 * n, 0);
  }
  if (has('hamal')) {
    const n = scoring.filter((c) => c.rank <= 6).length;
    if (n) add('hamal', 8 * n, 0);
  }
  if (has('davulcu') && (type === 'pair' || type === 'twoPair' || type === 'full')) add('davulcu', 0, 2);
  if (has('kasif') && (type === 'straight' || type === 'straightFlush')) add('kasif', 0, 3);
  if (has('tetikci') && ctx.knocked) add('tetikci', 0, 2);
  if (has('pusu') && ctx.undercut) add('pusu', 0, 4);
  if (has('yerci') && ctx.fromPile > 0) add('yerci', 0, Math.min(3, ctx.fromPile));
  if (has('sabir') && ctx.moves >= 5) add('sabir', 0, 3);
  if (has('tac') && handRank(type) >= handRank('full')) {
    xmult *= 1.5;
    notes.push('Taç ×1,5');
  }
  if (has('gozupek') && ctx.knockWon) {
    xmult *= 2;
    notes.push('Gözüpek ×2');
  }
  return { type, scoring, chips, mult, xmult, base: Math.round(chips * mult * xmult), notes };
}

export function emptyLevels(): Record<KHand, number> {
  return { high: 0, pair: 0, twoPair: 0, trips: 0, straight: 0, flush: 0, full: 0, quads: 0, straightFlush: 0 };
}

/** Can a player who keeps these five cards knock right now? */
export function canKnockWith(cards: Card[]): boolean {
  return cards.length === K_RULES.handSize && handRank(evalHand(cards).type) >= handRank(K_RULES.minKnock);
}

// ---------- views ----------

export interface KSeat {
  score: number;
  gold: number;
  charms: KCharmId[];
  levels: Record<KHand, number>;
  moves: number;
  /** cards taken from the pile this round (public) */
  fromPile: number;
  cardCount: number;
  ready: boolean;
}

export interface KLine {
  seat: Seat;
  cards: Card[];
  type: KHand;
  chips: number;
  mult: number;
  xmult: number;
  base: number;
  /** ×2 knock win, ×1.5 undercut, 0 knocked and lost, 1 otherwise */
  factor: number;
  points: number;
  gold: number;
  notes: string[];
}

export interface KRoundResult {
  round: number;
  knocker: Seat | null;
  undercut: boolean;
  /** why the round ended */
  end: 'knock' | 'moves' | 'deck';
  lines: KLine[];
}

export interface KShopView {
  charms: ({ charm: KCharmId; price: number } | null)[];
  level: { hand: KHand; price: number } | null;
  rerollCost: number;
  ready: boolean;
}

export interface KomboView {
  phase: 'playing' | 'roundEnd' | 'gameOver';
  round: number;
  totalRounds: number;
  dealer: Seat;
  turn: Seat | null;
  step: 'draw' | 'discard';
  deckCount: number;
  pileTop: Card | null;
  knocker: Seat | null;
  /** last turns left after a knock */
  finalLeft: number;
  /** my own hand */
  hand: Card[];
  seats: KSeat[];
  /** public: discards of this round, newest last */
  discards: { seat: Seat; card: Card; fromPile?: boolean }[];
  /** private: a card I spotted with Gözcü (still in that hand) */
  peek: { seat: Seat; card: Card } | null;
  last: KRoundResult | null;
  history: KRoundResult[];
  shop: KShopView | null;
  shopMsLeft: number | null;
  shopMsTotal: number;
}

export type KomboAction =
  | { action: 'draw'; from: 'deck' | 'pile' }
  | { action: 'discard'; card: string; knock: boolean }
  | { action: 'buyCharm'; index: number }
  | { action: 'buyLevel' }
  | { action: 'sell'; charm: KCharmId }
  | { action: 'reroll' }
  | { action: 'ready' };
