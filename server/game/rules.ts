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

/** Effective rank of a card (arcade: the scepter power makes a card the top of its suit). */
export type RankOf = (c: Card) => number;
const printed: RankOf = (c) => c.rank;

/** Does card a beat card b, given the led suit and trump (null = no-trump hand)? */
export function beats(a: Card, b: Card, leadSuit: Suit, trump: Suit | null, rankOf: RankOf = printed): boolean {
  if (a.suit === b.suit) return rankOf(a) > rankOf(b);
  if (trump && a.suit === trump) return true;
  if (trump && b.suit === trump) return false;
  return a.suit === leadSuit;
}

/** The entry currently winning the (possibly partial) trick. */
export function winningEntry(trick: TrickCard[], trump: Suit | null, rankOf: RankOf = printed): TrickCard {
  const leadSuit = trick[0].card.suit;
  return trick.reduce((best, cur) => (beats(cur.card, best.card, leadSuit, trump, rankOf) ? cur : best));
}

/** Arcade charms that bend the play rules for one player. */
export interface RuleBends {
  /** Hafif Adım: no obligation to beat the winning card */
  noBeat?: boolean;
  /** Erken Koz: may lead trump before it is broken */
  earlyTrump?: boolean;
  /** Uzun Kol (unused this hand): while following, any non-trump card is allowed */
  free?: boolean;
  rankOf?: RankOf;
}

/**
 * Cards the player may legally play.
 *  - Leading: trump may not be led until trump is broken, unless the hand is all trumps.
 *  - Following: must follow suit; if void, must play trump; otherwise anything.
 *  - Within the allowed set, the player must beat the currently winning card if able.
 *  - trump = null (arcade no-trump hand): no trump rules at all.
 */
export function legalCards(
  hand: Card[],
  trick: TrickCard[],
  trump: Suit | null,
  trumpBroken: boolean,
  bends: RuleBends = {},
): Card[] {
  if (hand.length === 0) return [];
  if (trick.length === 0) {
    if (trump && !trumpBroken && !bends.earlyTrump) {
      const nonTrump = hand.filter((c) => c.suit !== trump);
      if (nonTrump.length > 0) return nonTrump;
    }
    return hand;
  }
  const leadSuit = trick[0].card.suit;
  const rankOf = bends.rankOf ?? printed;
  const winning = winningEntry(trick, trump, rankOf).card;

  let allowed = hand.filter((c) => c.suit === leadSuit);
  if (allowed.length === 0 && trump) allowed = hand.filter((c) => c.suit === trump);
  if (allowed.length === 0) allowed = hand; // no lead suit, no trump: discard anything
  else if (!bends.noBeat) {
    const higher = allowed.filter((c) => beats(c, winning, leadSuit, trump, rankOf));
    if (higher.length > 0) allowed = higher;
  }
  if (bends.free) {
    const extra = hand.filter((c) => c.suit !== trump && !allowed.includes(c));
    allowed = [...allowed, ...extra];
  }
  return allowed;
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
