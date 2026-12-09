import type { BidValue, Card, Seat, Suit } from '../../shared/types';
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

/** Rough number of tricks this hand should take with the given trump. */
export function estimateTricks(hand: Card[], trump: Suit): number {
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
    } else if (bySuit(hand, trump).length >= 4) {
      if (len === 0) est += 1;
      else if (len === 1) est += 0.5;
    }
  }
  return est;
}

export function botBid(game: Game, seat: Seat): BidValue {
  const hand = game.hands[seat];
  const est = Math.floor(estimateTricks(hand, chooseTrumpSuit(hand)));
  return est >= game.minBid ? game.minBid : 'pass';
}

/** Cheapest card to throw away: lowest non-trump first. */
function cheapest(cards: Card[], trump: Suit): Card {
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
  const trump = game.trump!;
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
  const winning = winningEntry(game.trick, trump).card;
  const winners = legal.filter((c) => beats(c, winning, leadSuit, trump));
  if (winners.length === 0) return cheapest(legal, trump);

  const lowestWinner = winners.reduce((a, b) => (b.rank < a.rank ? b : a));
  if (game.trick.length === 3) return lowestWinner;
  if (winners[0].suit === trump && leadSuit !== trump) return lowestWinner;
  const masters = winners.filter((c) => isMaster(c, game, seat));
  if (masters.length > 0) return masters.reduce((a, b) => (b.rank < a.rank ? b : a));
  return winners.reduce((a, b) => (b.rank > a.rank ? b : a));
}
