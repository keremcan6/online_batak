import type { Card, Seat } from '../../shared/types';
import { K_CHARMS, K_RULES, evalHand, handRank, scoreHand, type KCharmId } from '../../shared/kombo';
import type { KomboGame } from './game';

/** How promising five cards are: current value plus draws toward bigger hands. */
export function potential(g: KomboGame, seat: Seat, cards: Card[]): number {
  const s = scoreHand(cards, {
    charms: g.charms[seat],
    levels: g.levels[seat],
    knocked: false,
    undercut: false,
    knockWon: false,
    knockLost: false,
    moves: g.moves[seat],
    fromPile: g.fromPile[seat],
  });
  let p = s.base;
  const suits = new Map<string, number>();
  for (const c of cards) suits.set(c.suit, (suits.get(c.suit) ?? 0) + 1);
  const maxSuit = Math.max(...suits.values());
  if (maxSuit === 4) p += 45;
  else if (maxSuit === 3) p += 10;
  const ranks = new Set(cards.map((c) => c.rank));
  if (ranks.has(14)) ranks.add(1);
  let run = 0;
  for (let h = 14; h >= 5; h--) {
    let n = 0;
    for (let k = 0; k < 5; k++) if (ranks.has(h - k)) n++;
    run = Math.max(run, n);
  }
  if (run === 4) p += 35;
  const cnt = new Map<number, number>();
  for (const c of cards) cnt.set(c.rank, (cnt.get(c.rank) ?? 0) + 1);
  for (const v of cnt.values()) if (v >= 2) p += 8 * v;
  return p;
}

/** Best card to throw from six cards. */
export function bestDiscard(g: KomboGame, seat: Seat, six: Card[]): { card: Card; value: number } {
  let best = { card: six[0], value: -Infinity };
  six.forEach((c, i) => {
    const v = potential(
      g,
      seat,
      six.filter((_, j) => j !== i),
    );
    if (v > best.value) best = { card: c, value: v };
  });
  return best;
}

export function botDraw(g: KomboGame, seat: Seat): 'deck' | 'pile' {
  const top = g.pile[g.pile.length - 1];
  if (!top) return 'deck';
  const hand = g.hands[seat];
  const withTop = bestDiscard(g, seat, [...hand, top]).value;
  return withTop > potential(g, seat, hand) + 12 ? 'pile' : 'deck';
}

export function botDiscard(g: KomboGame, seat: Seat): { card: Card; knock: boolean } {
  const { card } = bestDiscard(g, seat, g.hands[seat]);
  const keep = g.hands[seat].filter((c) => c !== card);
  let knock = false;
  if (g.knockAllowed(seat, keep)) {
    const r = handRank(evalHand(keep).type);
    const movesLeft = K_RULES.maxMoves - (g.moves[seat] + 1);
    knock = r >= handRank('straight') || (r >= handRank('trips') && movesLeft <= 2);
  }
  return { card, knock };
}

const BOT_ORDER: KCharmId[] = [
  'tac',
  'kasif',
  'davulcu',
  'cirak',
  'tetikci',
  'kuyumcu',
  'ressam',
  'sabir',
  'yerci',
  'hamal',
  'pusu',
  'kumbara',
  'gozupek',
  'tuccar',
  'gozcu',
  'karaborsa',
];

export function botShop(g: KomboGame, seat: Seat): void {
  if (g.phase !== 'roundEnd' || g.ready[seat]) return;
  // early on, an economy charm pays off
  const offers = g.shops[seat].charms;
  const order = (i: number) => {
    const o = offers[i];
    return o ? BOT_ORDER.indexOf(o.charm) : 99;
  };
  const idx = offers.map((_, i) => i).sort((a, b) => order(a) - order(b));
  for (const i of idx) {
    const o = offers[i];
    if (!o) continue;
    if (g.charms[seat].length >= K_RULES.charmSlots) break;
    if (K_CHARMS[o.charm].rare && g.charms[seat].some((c) => K_CHARMS[c].rare)) continue;
    if (g.gold[seat] >= o.price) g.buyCharm(seat, i);
  }
  const lv = g.shops[seat].level;
  if (lv && g.gold[seat] >= lv.price) g.buyLevel(seat);
  g.setReady(seat);
}

/** whole move for a bot: draw then discard (with knock when good) */
export function botMove(g: KomboGame, seat: Seat): void {
  if (g.phase !== 'playing' || g.turn !== seat) return;
  if (g.step === 'draw') g.draw(seat, botDraw(g, seat));
  if (g.phase !== 'playing' || g.step !== 'discard') return;
  const d = botDiscard(g, seat);
  g.discard(seat, d.card, d.knock);
}

