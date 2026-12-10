import type { Card, Seat, Suit, TrickCard } from '../../shared/types';
import { SUITS } from '../../shared/cards';

export type Rng = () => number;

export function newDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ suit, rank });
  return deck;
}

export function shuffle<T>(arr: T[], rng: Rng = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Deal 13 cards each, starting with the player after the dealer. */
export function deal(dealer: Seat, rng: Rng = Math.random): Card[][] {
  const deck = shuffle(newDeck(), rng);
  const hands: Card[][] = [[], [], [], []];
  deck.forEach((card, i) => hands[(dealer + 1 + i) % 4].push(card));
  return hands;
}

export function nextSeat(s: Seat): Seat {
  return ((s + 1) % 4) as Seat;
}

/** Does card a beat card b, given the led suit and trump (null = no-trump hand)? */
export function beats(a: Card, b: Card, leadSuit: Suit, trump: Suit | null): boolean {
  if (a.suit === b.suit) return a.rank > b.rank;
  if (trump && a.suit === trump) return true;
  if (trump && b.suit === trump) return false;
  return a.suit === leadSuit;
}

/** The entry currently winning the (possibly partial) trick. */
export function winningEntry(trick: TrickCard[], trump: Suit | null): TrickCard {
  const leadSuit = trick[0].card.suit;
  return trick.reduce((best, cur) => (beats(cur.card, best.card, leadSuit, trump) ? cur : best));
}

/**
 * Cards the player may legally play.
 *  - Leading: trump may not be led until trump is broken, unless the hand is all trumps.
 *  - Following: must follow suit; if void, must play trump; otherwise anything.
 *  - Within the allowed set, the player must beat the currently winning card if able.
 *  - trump = null (arcade no-trump hand): no trump rules at all.
 */
export function legalCards(hand: Card[], trick: TrickCard[], trump: Suit | null, trumpBroken: boolean): Card[] {
  if (hand.length === 0) return [];
  if (trick.length === 0) {
    if (trump && !trumpBroken) {
      const nonTrump = hand.filter((c) => c.suit !== trump);
      if (nonTrump.length > 0) return nonTrump;
    }
    return hand;
  }
  const leadSuit = trick[0].card.suit;
  const winning = winningEntry(trick, trump).card;

  let allowed = hand.filter((c) => c.suit === leadSuit);
  if (allowed.length === 0 && trump) allowed = hand.filter((c) => c.suit === trump);
  if (allowed.length === 0) return hand; // no lead suit, no trump: discard anything

  const higher = allowed.filter((c) => beats(c, winning, leadSuit, trump));
  return higher.length > 0 ? higher : allowed;
}

/**
 * Score one hand.
 *  - Bidder: made it → +tricks taken, failed → −bid.
 *  - Others: +tricks taken, but zero tricks → −bid.
 */
export function scoreHand(tricks: number[], bidder: Seat, bid: number): number[] {
  return tricks.map((t, seat) => {
    if (seat === bidder) return t >= bid ? t : -bid;
    return t > 0 ? t : -bid;
  });
}
