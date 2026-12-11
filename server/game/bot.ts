import type { BidValue, Card, CharmId, PowerId, Seat, Suit } from '../../shared/types';
import { CHARM_SLOTS } from '../../shared/arcade';
import { SUITS } from '../../shared/cards';
import { beats, winningEntry } from './rules';
import type { Game } from './game';

function bySuit(hand: Card[], suit: Suit): Card[] {
  return hand.filter((c) => c.suit === suit);
}

function suitStrength(hand: Card[], suit: Suit): number {
  const cards = bySuit(hand, suit);
  return cards.length * 2 + cards.filter((c) => c.rank >= 11).reduce((s, c) => s + (c.rank - 10), 0);
}

export function chooseTrumpSuit(hand: Card[]): Suit {
  return SUITS.reduce((best, s) => (suitStrength(hand, s) > suitStrength(hand, best) ? s : best));
}

/** Rough number of tricks this hand should take with the given trump (null = no-trump hand). */
export function estimateTricks(hand: Card[], trump: Suit | null): number {
  let est = 0;
  for (const suit of SUITS) {
    const cards = bySuit(hand, suit);
    const len = cards.length;
    for (const c of cards) {
      if (c.rank === 14) est += 1;
      else if (c.rank === 13) est += len >= 2 ? 0.8 : 0.2;
      else if (c.rank === 12) est += len >= 3 ? 0.5 : 0.1;
      else if (c.rank === 11) est += len >= 4 ? 0.25 : 0;
    }
    if (suit === trump) {
      // long trumps make small cards win too
      if (len > 3) est += (len - 3) * 0.9;
    } else if (trump && bySuit(hand, trump).length >= 4) {
      if (len === 0) est += 1;
      else if (len === 1) est += 0.5;
    }
  }
  return est;
}

export function botBid(game: Game, seat: Seat): BidValue {
  // Kör Masa: only the visible cards count, scaled up to a full hand
  const hand = game.visibleHand(seat);
  const scale = hand.length > 0 ? game.hands[seat].length / hand.length : 1;
  const trump = game.modifier === 'noTrump' ? null : chooseTrumpSuit(hand);
  const est = Math.floor(estimateTricks(hand, trump) * scale);
  const min = game.minBidFor(seat);
  return est >= min ? min : 'pass';
}

/** Cheapest card to throw away: lowest non-trump first. */
function cheapest(cards: Card[], trump: Suit | null): Card {
  const cost = (c: Card) => (c.suit === trump ? 100 : 0) + c.rank;
  return cards.reduce((a, b) => (cost(b) < cost(a) ? b : a));
}

/** A card nobody else can beat in its own suit (all higher cards already played or in my hand). */
function isMaster(card: Card, game: Game, seat: Seat): boolean {
  const known = [...game.played, ...game.hands[seat]];
  for (let r = card.rank + 1; r <= 14; r++) {
    if (!known.some((k) => k.suit === card.suit && k.rank === r)) return false;
  }
  return true;
}

export function botPlay(game: Game, seat: Seat): Card {
  const trump = game.playTrump;
  const legal = game.legalFor(seat);
  if (legal.length === 1) return legal[0];

  if (game.trick.length === 0) {
    const masters = legal.filter((c) => c.suit !== trump && isMaster(c, game, seat));
    if (masters.length > 0) return masters.reduce((a, b) => (b.rank > a.rank ? b : a));
    // pull trumps if I hold the top trump
    const masterTrump = legal.find((c) => c.suit === trump && isMaster(c, game, seat));
    if (masterTrump) return masterTrump;
    return cheapest(legal, trump);
  }

  const leadSuit = game.trick[0].card.suit;
  const winning = winningEntry(game.trick, trump, game.rankOf).card;
  const winners = legal.filter((c) => beats(c, winning, leadSuit, trump, game.rankOf));
  if (winners.length === 0) return cheapest(legal, trump);

  const lowestWinner = winners.reduce((a, b) => (b.rank < a.rank ? b : a));
  if (game.trick.length === 3) return lowestWinner;
  if (trump && winners[0].suit === trump && leadSuit !== trump) return lowestWinner;
  const masters = winners.filter((c) => isMaster(c, game, seat));
  if (masters.length > 0) return masters.reduce((a, b) => (b.rank < a.rank ? b : a));
  return winners.reduce((a, b) => (b.rank > a.rank ? b : a));
}

export interface PowerMove {
  power: PowerId;
  target?: Seat;
  card?: Card;
}

/**
 * Simple arcade bot: at most one power per decision.
 *  - multiplier when it looks like a good hand (bidder who expects to make it, or 3+ tricks)
 *  - shield when it is the bidder or expects to take nothing
 *  - swap its lowest card for a random one early in the hand
 *  - scope just to use the slot (frees room for new powers)
 */
export function botPower(game: Game, seat: Seat): PowerMove | null {
  if (!game.arcade || game.boss === 'silent') return null;
  const mine = game.powers[seat];
  if (mine.length === 0) return null;
  const hand = game.visibleHand(seat);
  const trump = game.modifier === 'noTrump' ? null : (game.trump ?? chooseTrumpSuit(hand));
  const est = estimateTricks(hand, trump);
  const isBidder = game.highBidder === seat && game.phase !== 'bidding';
  const opponents = ([0, 1, 2, 3] as Seat[]).filter((s) => s !== seat && game.hands[s].length > 0);
  const random = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

  if (game.beforeFirstCard) {
    if (mine.includes('multiplier') && !game.active[seat].includes('multiplier')) {
      if ((isBidder && est >= game.highBid) || (!isBidder && est >= 3)) return { power: 'multiplier' };
    }
    if (mine.includes('shield') && !game.active[seat].includes('shield')) {
      if (isBidder || est < 1) return { power: 'shield' };
    }
    if (mine.includes('secondChance') && isBidder && !game.active[seat].includes('secondChance')) {
      return { power: 'secondChance' };
    }
  }
  if (mine.includes('thief') && game.phase === 'bidding') {
    const rich = opponents.filter((t) => game.powers[t].length > 0);
    if (rich.length > 0) return { power: 'thief', target: random(rich) };
  }
  if (mine.includes('scepter') && game.phase === 'playing' && game.turn === seat && !game.scepters.some((x) => x.seat === seat)) {
    // crown a king or queen that isn't the top card yet
    const crown = hand.filter((c) => c.suit !== trump && (c.rank === 13 || c.rank === 12));
    if (crown.length > 0) return { power: 'scepter', card: crown[0] };
  }
  if (mine.includes('swap') && game.phase === 'bidding' && opponents.length > 0 && hand.length > 0) {
    return { power: 'swap', target: random(opponents), card: cheapest(hand, trump) };
  }
  if (mine.includes('scope') && game.phase === 'playing') {
    // only someone with a card this bot hasn't spotted yet
    const fresh = opponents.filter((t) =>
      game.hands[t].some((c) => !game.peeks[seat].some((p) => p.seat === t && p.card.suit === c.suit && p.card.rank === c.rank)),
    );
    if (fresh.length > 0) return { power: 'scope', target: random(fresh) };
  }
  return null;
}

/** Bots love points first, then economy. */
const BOT_CHARM_ORDER: CharmId[] = [
  'snowball',
  'royal',
  'cutter',
  'lowly',
  'insurance',
  'pocket',
  'streaker',
  'piggy',
  'merchant',
  'lightStep',
  'longArm',
  'hunter',
  'raider',
  'earlyTrump',
  'sixthSense',
  'trumpCounter',
  'haggler',
  'warmUp',
  'smallFry',
  'heartLove',
  'spadeOath',
  'clubFox',
  'trumpRain',
  'family',
  'dice',
  'candle',
  'purse',
  'lastAct',
  'diamondMaster',
];

/** Spend gold in the shop, then say ready. Never rerolls. */
export function botShop(game: Game, seat: Seat): void {
  // free seal first (Hazine pays gold right away)
  const seals = game.shopView(seat)?.seals;
  if (seals && seals.length > 0) game.pickSeal(seat, seals.includes('treasure') ? 'treasure' : seals[0]);
  for (let guard = 0; guard < 8; guard++) {
    const shop = game.shopView(seat);
    if (!shop || shop.ready) return;
    const offers = shop.charms
      .map((o, i) => (o ? { ...o, i } : null))
      .filter((o): o is NonNullable<typeof o> => o !== null && o.price <= game.gold[seat])
      .sort((a, b) => BOT_CHARM_ORDER.indexOf(a.charm) - BOT_CHARM_ORDER.indexOf(b.charm));
    if (offers.length > 0 && game.charms[seat].length < CHARM_SLOTS && !game.buyCharm(seat, offers[0].i)) continue;
    if (shop.power && shop.power.price <= game.gold[seat] && !game.buyPower(seat)) continue;
    if (shop.zodiac && shop.zodiac.price <= game.gold[seat] && !game.buyZodiac(seat)) continue;
    break;
  }
  game.setReady(seat);
}
