import type { Card, Suit } from './types';

export const SUITS: Suit[] = ['S', 'H', 'C', 'D'];

export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAME: Record<Suit, string> = { S: 'Maça', H: 'Kupa', D: 'Karo', C: 'Sinek' };

export function rankLabel(rank: number): string {
  return rank <= 10 ? String(rank) : ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' } as Record<number, string>)[rank];
}

export function cardId(c: Card): string {
  return c.suit + c.rank;
}

export function parseCard(id: string): Card | null {
  const m = /^([SHDC])(\d{1,2})$/.exec(id);
  if (!m) return null;
  const rank = Number(m[2]);
  if (rank < 2 || rank > 14) return null;
  return { suit: m[1] as Suit, rank };
}

export function sameCard(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

/** Sort a hand by suit (alternating colours) then by descending rank. */
export function sortHand(hand: Card[]): Card[] {
  return [...hand].sort((a, b) =>
    a.suit === b.suit ? b.rank - a.rank : SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit),
  );
}
