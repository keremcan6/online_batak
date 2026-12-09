import { describe, expect, it } from 'vitest';
import type { Card, Seat } from '../shared/types';
import { cardId, parseCard } from '../shared/cards';
import { Game } from '../server/game/game';
import { botBid, botPlay, chooseTrumpSuit } from '../server/game/bot';
import { mulberry32 } from './helpers';

const c = (id: string): Card => parseCard(id)!;
const cards = (s: string): Card[] => s.split(' ').filter(Boolean).map(c);

/** Each player holds one full suit: easy to reason about. */
function suitHands(): Card[][] {
  const suit = (s: string) => Array.from({ length: 13 }, (_, i) => c(s + (i + 2)));
  return [suit('S'), suit('H'), suit('D'), suit('C')];
}

describe('ihale', () => {
  it('dağıtıcının solundaki ilk konuşur, ihale 5ten başlar', () => {
    const g = new Game({ dealer: 0, rng: mulberry32(1) });
    expect(g.dealer).toBe(0);
    expect(g.turn).toBe(1);
    expect(g.minBid).toBe(5);
    expect(g.bid(1, 4)).toMatch(/5 ile 13/);
    expect(g.bid(2, 'pass')).toMatch(/Sıra/);
  });

  it('her teklif bir öncekinden büyük olmalı', () => {
    const g = new Game({ dealer: 0, rng: mulberry32(1) });
    expect(g.bid(1, 6)).toBeNull();
    expect(g.bid(2, 6)).toMatch(/7 ile 13/);
    expect(g.bid(2, 14)).toMatch(/7 ile 13/);
    expect(g.bid(2, 8)).toBeNull();
    expect(g.minBid).toBe(9);
  });

  it('en yüksek veren kozu seçer ve ilk eli açar', () => {
    const g = new Game({ dealer: 0, rng: mulberry32(1) });
    g.bid(1, 5);
    g.bid(2, 'pass');
    g.bid(3, 7);
    g.bid(0, 'pass');
    expect(g.phase).toBe('trump');
    expect(g.highBidder).toBe(3);
    expect(g.highBid).toBe(7);
    expect(g.chooseTrump(1, 'H')).toMatch(/ihaleyi alan/);
    expect(g.chooseTrump(3, 'H')).toBeNull();
    expect(g.phase).toBe('playing');
    expect(g.turn).toBe(3);
  });

  it('herkes pas geçerse ilk konuşan 4e alır', () => {
    const g = new Game({ dealer: 2, rng: mulberry32(1) });
    for (const s of [3, 0, 1, 2] as Seat[]) expect(g.bid(s, 'pass')).toBeNull();
    expect(g.phase).toBe('trump');
    expect(g.highBidder).toBe(3);
    expect(g.highBid).toBe(4);
    expect(g.forced).toBe(true);
  });
});

describe('oyun akışı', () => {
  function playingGame(): Game {
    const g = new Game({ dealer: 0, hands: suitHands() }); // seat 1 speaks first
    g.bid(1, 'pass');
    g.bid(2, 'pass');
    g.bid(3, 'pass');
    g.bid(0, 5);
    g.chooseTrump(0, 'S');
    return g;
  }

  it('elde olmayan kart ve sırası olmayan oyuncu reddedilir', () => {
    const g = playingGame();
    expect(g.turn).toBe(0);
    expect(g.play(1, c('H2'))).toMatch(/Sıra/);
    expect(g.play(0, c('H2'))).toMatch(/elinizde yok/);
  });

  it('kural dışı hamleye Türkçe sebep döner', () => {
    const g = new Game({ dealer: 0, hands: [
      cards('S14 S13 S12 H2 H3 H4 H5 H6 H7 H8 H9 H10 H11'),
      cards('S2 S3 D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12'),
      cards('S4 S5 S6 H12 H13 H14 C2 C3 C4 C5 C6 C7 C8'),
      cards('S7 S8 S9 S10 S11 D13 D14 C9 C10 C11 C12 C13 C14'),
    ] });
    for (const s of [1, 2, 3] as Seat[]) g.bid(s, 'pass');
    g.bid(0, 5);
    g.chooseTrump(0, 'S');
    expect(g.play(0, c('S14'))).toMatch(/Koz henüz kırılmadı/);
    expect(g.play(0, c('H2'))).toBeNull();
    expect(g.play(1, c('D2'))).toMatch(/koz atmak zorundasınız/);
    expect(g.play(1, c('S2'))).toBeNull();
    expect(g.trumpBroken).toBe(true);
    expect(g.play(2, c('S4'))).toMatch(/renge uymak/);
    expect(g.play(2, c('H12'))).toBeNull();
    // seat 3 has no hearts; must overtrump the S2
    expect(g.play(3, c('C9'))).toMatch(/koz atmak/);
    expect(g.play(3, c('S7'))).toBeNull();
    expect(g.lastTrick?.winner).toBe(3);
    expect(g.turn).toBe(3);
    expect(g.tricksWon).toEqual([0, 0, 0, 1]);
  });

  it('büyütme kuralı ihlali reddedilir', () => {
    const g = new Game({ dealer: 0, hands: [
      cards('H10 S2 S3 S4 S5 S6 S7 S8 S9 S10 S11 S12 S13'),
      cards('H2 H14 D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12'),
      cards('H3 H4 H5 H6 H7 H8 H9 H11 H12 H13 D13 D14 S14'),
      cards('C2 C3 C4 C5 C6 C7 C8 C9 C10 C11 C12 C13 C14'),
    ] });
    for (const s of [1, 2, 3] as Seat[]) g.bid(s, 'pass');
    g.bid(0, 5);
    g.chooseTrump(0, 'D');
    g.play(0, c('H10'));
    expect(g.play(1, c('H2'))).toMatch(/büyütmek/);
    expect(g.play(1, c('H14'))).toBeNull();
  });

  it('13 el sonunda puanlar yazılır, dağıtıcı kayar', () => {
    const g = playingGame();
    // seat 0 holds all spades (trump), others are all void in each other's suits
    let guard = 0;
    while (g.phase === 'playing' && guard++ < 100) {
      const seat = g.turn;
      g.play(seat, g.legalFor(seat)[0]);
    }
    expect(g.phase).toBe('handEnd');
    expect(g.history).toHaveLength(1);
    const r = g.history[0];
    expect(r.tricks.reduce((a, b) => a + b, 0)).toBe(13);
    expect(g.scores).toEqual(r.delta);
    expect(g.nextHand()).toBeNull();
    expect(g.dealer).toBe(1);
    expect(g.handNo).toBe(2);
  });
});

describe('maç', () => {
  function playMatch(seed: number): Game {
    const g = new Game({ rng: mulberry32(seed) });
    let guard = 0;
    while (g.phase !== 'gameOver' && guard++ < 5000) {
      const s = g.turn;
      if (g.phase === 'bidding') expect(g.bid(s, botBid(g, s))).toBeNull();
      else if (g.phase === 'trump') expect(g.chooseTrump(s, chooseTrumpSuit(g.hands[s]))).toBeNull();
      else if (g.phase === 'playing') {
        const card = botPlay(g, s);
        expect(g.legalFor(s).map(cardId)).toContain(cardId(card));
        expect(g.play(s, card)).toBeNull();
      } else if (g.phase === 'handEnd') g.nextHand();
    }
    return g;
  }

  it('11 el sonunda biter ve en yüksek puan kazanır', () => {
    const g = playMatch(42);
    expect(g.phase).toBe('gameOver');
    expect(g.history).toHaveLength(11);
    const sums = [0, 1, 2, 3].map((s) => g.history.reduce((a, h) => a + h.delta[s], 0));
    expect(g.scores).toEqual(sums);
    const max = Math.max(...g.scores);
    expect(g.winners().every((s) => g.scores[s] === max)).toBe(true);
  });

  it('dağıtıcı her elde saat yönünde döner', () => {
    const g = playMatch(7);
    // first speaker = dealer + 1, forced bidder is always first speaker
    g.history.forEach((h, i) => {
      const dealer = i % 4;
      if (h.forced) expect(h.bidder).toBe((dealer + 1) % 4);
    });
  });

  it('botlarla 200 rastgele maçta hiç kural dışı hamle yok', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const g = playMatch(seed);
      expect(g.phase).toBe('gameOver');
      for (const h of g.history) expect(h.tricks.reduce((a, b) => a + b, 0)).toBe(13);
    }
  });
});
