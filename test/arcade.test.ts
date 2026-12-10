import { describe, expect, it } from 'vitest';
import type { Card, ModifierId, Seat } from '../shared/types';
import { cardId, parseCard } from '../shared/cards';
import { Game } from '../server/game/game';
import { legalCards, winningEntry } from '../server/game/rules';
import { botBid, botPlay, botPower, chooseTrumpSuit } from '../server/game/bot';
import { mulberry32 } from './helpers';

const c = (id: string): Card => parseCard(id)!;
const cards = (s: string): Card[] => s.split(' ').filter(Boolean).map(c);
const ids = (cs: Card[]) => cs.map(cardId).sort();

/** Each player holds one full suit: seat 0 spades, 1 hearts, 2 diamonds, 3 clubs. */
function suitHands(): Card[][] {
  const suit = (s: string) => Array.from({ length: 13 }, (_, i) => c(s + (i + 2)));
  return [suit('S'), suit('H'), suit('D'), suit('C')];
}

/** Arcade game in the playing phase where seat 0 bid `bid` and chose spades (unless no-trump). */
function arcade(modifier: ModifierId | null, bid = 5, hands = suitHands()): Game {
  const g = new Game({ mode: 'arcade', dealer: 0, hands, modifier, rng: mulberry32(3) });
  g.powers = [[], [], [], []]; // start clean; tests hand out powers explicitly
  g.bid(1, 'pass');
  g.bid(2, 'pass');
  g.bid(3, 'pass');
  g.bid(0, bid);
  if (g.phase === 'trump') g.chooseTrump(0, 'S');
  return g;
}

function playOut(g: Game) {
  let guard = 0;
  while (g.phase === 'playing' && guard++ < 100) g.play(g.turn, botPlay(g, g.turn));
}

describe('kozsuz el', () => {
  it('kozsuzda renk yoksa istenen kart atılır, koz zorunluluğu yok', () => {
    const hand = cards('D14 S3 S9 C2');
    expect(ids(legalCards(hand, [{ seat: 0, card: c('H10') }], null, false))).toEqual(ids(hand));
  });
  it('kozsuzda başka renk eli alamaz', () => {
    const t = [
      { seat: 0 as Seat, card: c('H5') },
      { seat: 1 as Seat, card: c('S14') },
      { seat: 2 as Seat, card: c('H9') },
    ];
    expect(winningEntry(t, null).seat).toBe(2);
  });
  it('kozsuz elde koz seçimi atlanır, ihaleci açar', () => {
    const g = arcade('noTrump');
    expect(g.phase).toBe('playing');
    expect(g.trump).toBeNull();
    expect(g.turn).toBe(0);
    expect(g.legalFor(0)).toHaveLength(13); // can lead anything
  });
});

describe('el kartları ve puanlama', () => {
  // With suitHands and spades trump, seat 0 wins every trick it leads... let bots play it out
  // and compare against the classic score of the same tricks.
  function result(modifier: ModifierId | null, bid = 5) {
    const g = arcade(modifier, bid);
    playOut(g);
    return g.history[0];
  }

  it('klasik modda el kartı yok', () => {
    const g = new Game({ dealer: 0, rng: mulberry32(1) });
    expect(g.modifier).toBeNull();
    expect(g.powers.every((p) => p.length === 0)).toBe(true);
  });

  it('arcade modda her elde bir el kartı çekilir', () => {
    const g = new Game({ mode: 'arcade', rng: mulberry32(9) });
    expect(g.modifier).not.toBeNull();
    expect(g.events.some((e) => e.kind === 'deal' && e.modifier === g.modifier)).toBe(true);
  });

  it('çifte puan: herkesin puanı 2 katı', () => {
    const plain = result(null);
    const dbl = result('double');
    expect(dbl.tricks).toEqual(plain.tricks);
    expect(dbl.delta).toEqual(plain.delta.map((d) => d * 2));
  });

  it('son el bonusu: 13. eli alan +3', () => {
    const plain = result(null);
    const r = result('lastTrickBonus');
    const diff = r.delta.map((d, i) => d - plain.delta[i]);
    expect(diff.filter((d) => d === 3)).toHaveLength(1);
    expect(diff.filter((d) => d === 0)).toHaveLength(3);
  });

  it('tam isabet: ihaleyi fazlasız tutturan +3, fazlası olan almaz', () => {
    const plain = result(null, 13);
    const exact = result('exactBonus', 13);
    // seat 0 holds all 13 spades as trump: takes all 13 = exactly the bid
    expect(plain.tricks[0]).toBe(13);
    expect(exact.delta[0]).toBe(plain.delta[0] + 3);
    const over = result('exactBonus', 5);
    expect(over.delta[0]).toBe(13);
  });

  it('ağır ceza: batan ihalenin iki katı eksi yazar', () => {
    // seat 1 bids 7 but names spades trump, and seat 0 holds every spade: seat 1 takes nothing
    const g = new Game({ mode: 'arcade', dealer: 0, hands: suitHands(), modifier: 'heavyPenalty' });
    g.powers = [[], [], [], []];
    g.bid(1, 7);
    g.bid(2, 'pass');
    g.bid(3, 'pass');
    g.bid(0, 'pass');
    g.chooseTrump(1, 'S');
    playOut(g);
    const r = g.history[0];
    expect(r.tricks[1]).toBeLessThan(7);
    expect(r.delta[1]).toBe(-14);
    expect(r.notes?.some((n) => n.text.includes('Ağır ceza'))).toBe(true);
  });
});

describe('güçler', () => {
  it('klasik modda güç kullanılamaz', () => {
    const g = new Game({ dealer: 0, rng: mulberry32(1) });
    g.powers[1] = ['shield'];
    expect(g.usePower(1, 'shield')).toMatch(/Arcade/);
  });

  it('arcade başında herkese 1 güç verilir', () => {
    const g = new Game({ mode: 'arcade', rng: mulberry32(5) });
    expect(g.powers.map((p) => p.length)).toEqual([1, 1, 1, 1]);
  });

  it('elde olmayan güç kullanılamaz, kullanılan güç harcanır', () => {
    const g = arcade(null);
    expect(g.usePower(1, 'shield')).toMatch(/sende yok/);
    g.powers[1] = ['shield'];
    expect(g.usePower(1, 'shield')).toBeNull();
    expect(g.powers[1]).toEqual([]);
    expect(g.active[1]).toEqual(['shield']);
    expect(g.events.at(-1)).toMatchObject({ kind: 'power', seat: 1, power: 'shield' });
  });

  it('kalkan: eksi puanı siler', () => {
    // seat 1 (hearts only) takes nothing with spades trump -> normally −bid
    const g = arcade(null, 6);
    g.powers[1] = ['shield'];
    expect(g.usePower(1, 'shield')).toBeNull();
    playOut(g);
    const r = g.history[0];
    expect(r.tricks[1]).toBe(0);
    expect(r.delta[1]).toBe(0);
    expect(r.delta[2]).toBe(r.tricks[2] > 0 ? r.tricks[2] : -6);
  });

  it('kalkan ve çarpan ilk karttan sonra açılamaz', () => {
    const g = arcade(null);
    g.play(0, g.legalFor(0)[0]);
    g.powers[1] = ['shield', 'multiplier'];
    expect(g.usePower(1, 'shield')).toMatch(/ilk kart/);
    expect(g.usePower(1, 'multiplier')).toMatch(/ilk kart/);
    expect(g.powers[1]).toEqual(['shield', 'multiplier']);
  });

  it('çarpan: alınan eller 2 sayılır (ihaleyi tutturmak için de)', () => {
    const g = arcade(null, 13);
    g.powers[0] = ['multiplier'];
    expect(g.usePower(0, 'multiplier')).toBeNull();
    playOut(g);
    expect(g.history[0].tricks[0]).toBe(13);
    expect(g.history[0].delta[0]).toBe(26);
  });

  it('dürbün: rakipten bir kart görülür, sadece kullanana', () => {
    const g = arcade(null);
    g.powers[2] = ['scope'];
    expect(g.usePower(2, 'scope')).toMatch(/rakip seç/);
    expect(g.usePower(2, 'scope', { target: 2 })).toMatch(/rakip seç/);
    expect(g.usePower(2, 'scope', { target: 1 })).toBeNull();
    expect(g.peeks[2]).toHaveLength(1);
    expect(g.peeks[2][0].seat).toBe(1);
    expect(g.peeks[2][0].card.suit).toBe('H'); // seat 1 holds only hearts
    expect(g.peeks[0]).toHaveLength(0);
    expect(g.peeks[1]).toHaveLength(0);
  });

  it('takas: verilen kart rakibe gider, ondan rastgele bir kart gelir', () => {
    const g = arcade(null);
    g.powers[3] = ['swap'];
    expect(g.usePower(3, 'swap', { target: 1 })).toMatch(/kartı seç/);
    expect(g.usePower(3, 'swap', { target: 1, card: c('H2') })).toMatch(/kartı seç/); // not mine
    expect(g.usePower(3, 'swap', { target: 1, card: c('C2') })).toBeNull();
    expect(g.hands[3]).toHaveLength(13);
    expect(g.hands[1]).toHaveLength(13);
    expect(g.hands[1].some((x) => cardId(x) === 'C2')).toBe(true);
    expect(g.hands[3].filter((x) => x.suit === 'H')).toHaveLength(1);
    // 52 unique cards still
    expect(new Set(g.hands.flat().map(cardId)).size).toBe(52);
  });

  it('ihaleyi tutturan güç kazanır; slot doluysa kazanmaz', () => {
    const g = arcade(null, 5);
    playOut(g);
    // one for the 3-trick streak, one for making the bid
    expect(g.powers[0]).toHaveLength(2);
    expect(g.events.some((e) => e.kind === 'powerGained' && e.seat === 0 && e.reason === 'made')).toBe(true);

    const full = arcade(null, 5);
    full.powers[0] = ['scope', 'scope'];
    playOut(full);
    expect(full.powers[0]).toEqual(['scope', 'scope']);
  });

  it('3 el üst üste alan güç kazanır (elde bir kez)', () => {
    const g = arcade(null, 5);
    g.powers[0] = [];
    // seat 0 holds every trump and leads: wins tricks in a row
    for (let t = 0; t < 3; t++) for (let k = 0; k < 4; k++) g.play(g.turn, botPlay(g, g.turn));
    expect(g.streak).toEqual({ seat: 0, count: 3 });
    expect(g.powers[0]).toHaveLength(1);
    for (let k = 0; k < 4; k++) g.play(g.turn, botPlay(g, g.turn));
    expect(g.streak?.count).toBe(4);
    expect(g.powers[0]).toHaveLength(1);
  });
});

describe('arcade botlar', () => {
  it('200 arcade maçında hiç kural dışı hamle yok, puanlar tutarlı', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const g = new Game({ mode: 'arcade', rng: mulberry32(seed) });
      let guard = 0;
      while (g.phase !== 'gameOver' && guard++ < 5000) {
        const s = g.turn;
        if (['bidding', 'trump', 'playing'].includes(g.phase)) {
          const pm = botPower(g, s);
          if (pm) expect(g.usePower(s, pm.power, { target: pm.target, card: pm.card })).toBeNull();
        }
        if (g.phase === 'bidding') expect(g.bid(s, botBid(g, s))).toBeNull();
        else if (g.phase === 'trump') expect(g.chooseTrump(s, chooseTrumpSuit(g.hands[s]))).toBeNull();
        else if (g.phase === 'playing') expect(g.play(s, botPlay(g, s))).toBeNull();
        else if (g.phase === 'handEnd') g.nextHand();
      }
      expect(g.phase).toBe('gameOver');
      expect(g.history).toHaveLength(11);
      for (const h of g.history) expect(h.tricks.reduce((a, b) => a + b, 0)).toBe(13);
      const sums = [0, 1, 2, 3].map((s) => g.history.reduce((a, h) => a + h.delta[s], 0));
      expect(g.scores).toEqual(sums);
      expect(g.powers.every((p) => p.length <= 2)).toBe(true);
    }
  });
});
