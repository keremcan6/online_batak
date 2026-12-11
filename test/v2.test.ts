import { describe, expect, it } from 'vitest';
import type { Card, CharmId, ModifierId, Seat } from '../shared/types';
import { cardId, parseCard } from '../shared/cards';
import { Game, GOLD } from '../server/game/game';
import { legalCards } from '../server/game/rules';
import { botBid, botPlay, botPower, botShop, chooseTrumpSuit } from '../server/game/bot';
import { mulberry32 } from './helpers';

const c = (id: string): Card => parseCard(id)!;
const cards = (s: string): Card[] => s.split(' ').filter(Boolean).map(c);
const ids = (cs: Card[]) => cs.map(cardId).sort();

function suitHands(): Card[][] {
  const suit = (s: string) => Array.from({ length: 13 }, (_, i) => c(s + (i + 2)));
  return [suit('S'), suit('H'), suit('D'), suit('C')];
}

/** Mixed hands: seat 0 gets S2-S8 + H2-H7, seat 1 S9-SA + H8-HA? keep it simple and explicit. */
function mixedHands(): Card[][] {
  return [
    cards('S2 S3 S4 S5 S6 S7 H2 H3 H4 D2 D3 C2 C3'),
    cards('S8 S9 S10 H5 H6 H7 H8 D4 D5 D6 C4 C5 C6'),
    cards('S11 S12 H9 H10 H11 D7 D8 D9 D10 C7 C8 C9 C10'),
    cards('S13 S14 H12 H13 H14 D11 D12 D13 D14 C11 C12 C13 C14'),
  ];
}

function give(g: Game, seat: Seat, ...list: CharmId[]) {
  for (const id of list) g.charms[seat].push({ id, value: id === 'longArm' ? 1 : 0 });
}

/** Arcade game in play: seat `bidder` bid, trump spades. */
function arcade(opts: { hands?: Card[][]; modifier?: ModifierId | null; bid?: number; bidder?: Seat } = {}): Game {
  const g = new Game({ mode: 'arcade', dealer: 3, hands: opts.hands ?? mixedHands(), modifier: opts.modifier ?? null, rng: mulberry32(7) });
  g.powers = [[], [], [], []];
  const bidder = opts.bidder ?? 0;
  for (const s of [0, 1, 2, 3] as Seat[]) g.bid(s, s === bidder ? (opts.bid ?? 5) : 'pass');
  if (g.phase === 'trump') g.chooseTrump(bidder, 'S');
  return g;
}

describe('kural büken tılsımlar', () => {
  it('rules: hafif adım büyütme zorunluluğunu kaldırır, renge uyma sürer', () => {
    const hand = cards('H2 H14 S5');
    const trick = [{ seat: 0 as Seat, card: c('H10') }];
    expect(ids(legalCards(hand, trick, 'S', false))).toEqual(['H14']);
    expect(ids(legalCards(hand, trick, 'S', false, { noBeat: true }))).toEqual(ids(cards('H2 H14')));
  });

  it('rules: erken koz kozla açmaya izin verir', () => {
    const hand = cards('S2 H5');
    expect(ids(legalCards(hand, [], 'S', false))).toEqual(['H5']);
    expect(ids(legalCards(hand, [], 'S', false, { earlyTrump: true }))).toEqual(ids(hand));
  });

  it('rules: uzun kol koz olmayan her kartı açar ama rengin varken kestirmez', () => {
    const hand = cards('H2 H14 S5 D3');
    const trick = [{ seat: 0 as Seat, card: c('H10') }];
    expect(ids(legalCards(hand, trick, 'S', false, { free: true }))).toEqual(ids(cards('H14 H2 D3')));
  });

  it('uzun kol elde bir kez harcanır, yeni elde yenilenir', () => {
    const g = arcade({ bidder: 0 });
    give(g, 1, 'longArm');
    // seat 0 leads a heart; seat 1 has hearts but plays a diamond via Uzun Kol
    expect(g.play(0, c('H2'))).toBeNull();
    expect(g.play(1, c('D4'))).toBeNull();
    expect(g.charms[1][0].value).toBe(0);
    expect(g.events.some((e) => e.kind === 'charm' && e.charm === 'longArm')).toBe(true);
    // playing a legal card does not spend it
    const h = arcade({ bidder: 0 });
    give(h, 1, 'longArm');
    h.play(0, c('H2'));
    h.play(1, c('H8'));
    expect(h.charms[1][0].value).toBe(1);
  });

  it('pazarlıkçı: ihaleyi ilk açan 4 diyebilir, sonra gelenler yine 5ten', () => {
    const g = new Game({ mode: 'arcade', dealer: 3, hands: mixedHands(), modifier: null, rng: mulberry32(1) });
    expect(g.bid(0, 4)).toMatch(/5 ile/);
    give(g, 0, 'haggler');
    expect(g.minBidFor(0)).toBe(4);
    expect(g.bid(0, 4)).toBeNull();
    expect(g.minBidFor(1)).toBe(5);
    g.bid(1, 'pass');
    g.bid(2, 'pass');
    g.bid(3, 'pass');
    expect(g.highBid).toBe(4);
    expect(g.forced).toBe(false);
  });

  it('altıncı his: elin başında sonraki oyuncunun bir kartını görür', () => {
    const g = new Game({ mode: 'arcade', dealer: 3, rng: mulberry32(2) });
    give(g, 2, 'sixthSense');
    g.startHand();
    expect(g.peeks[2]).toHaveLength(1);
    expect(g.peeks[2][0].seat).toBe(3);
    expect(g.hands[3].some((x) => cardId(x) === cardId(g.peeks[2][0].card))).toBe(true);
  });

  it('yağmacı: kestiği oyuncudan 1 altın alır; avcı 5 kesişte güç verir', () => {
    // seat 0 leads clubs; seat 1 void in clubs cuts with a spade
    const hands = [cards('C2 S2'), cards('S9 H5'), cards('C7 H9'), cards('C11 H12')];
    const g = new Game({ mode: 'arcade', dealer: 3, hands, modifier: null, rng: mulberry32(3), totalHands: 1 });
    g.powers = [[], [], [], []];
    for (const s of [0, 1, 2, 3] as Seat[]) g.bid(s, s === 0 ? 5 : 'pass');
    g.chooseTrump(0, 'S');
    give(g, 1, 'raider', 'hunter');
    g.charms[1][1].value = 4;
    g.gold = [3, 0, 0, 0];
    g.play(0, c('C2'));
    g.play(1, c('S9'));
    expect(g.gold[0]).toBe(2);
    expect(g.gold[1]).toBe(GOLD.cut + 1);
    expect(g.powers[1]).toHaveLength(1);
    expect(g.charms[1][1].value).toBe(0);
  });
});

describe('yeni güçler', () => {
  it('hırsız: rakibin gücünü çalar; gücü olmayandan çalamaz', () => {
    const g = arcade();
    g.powers[2] = ['thief'];
    g.powers[1] = ['shield'];
    expect(g.usePower(2, 'thief', { target: 3 })).toMatch(/çalınacak/);
    expect(g.usePower(2, 'thief', { target: 1 })).toBeNull();
    expect(g.powers[2]).toEqual(['shield']);
    expect(g.powers[1]).toEqual([]);
  });

  it('asa: seçilen kart rengin en büyüğü sayılır ama kozu yenemez; as seçilemez', () => {
    const g = arcade({ bidder: 0 });
    g.powers[1] = ['scepter', 'scepter'];
    expect(g.usePower(1, 'scepter', {})).toMatch(/kart seç/);
    expect(g.usePower(1, 'scepter', { card: c('H8') })).toBeNull();
    expect(g.usePower(1, 'scepter', { card: c('H7') })).toMatch(/zaten/);
    g.play(0, c('H2'));
    g.play(1, c('H8'));
    // seat 2 holds H9 H10 H11 but cannot beat the crowned H8: may play any heart
    expect(ids(g.legalFor(2))).toEqual(ids(cards('H9 H10 H11')));
    g.play(2, c('H9'));
    g.play(3, c('H14'));
    expect(g.lastTrick!.winner).toBe(1);

    const t = arcade({ bidder: 3 });
    t.powers[3] = ['scepter'];
    expect(t.usePower(3, 'scepter', { card: c('H14') })).toMatch(/As/);
  });

  it('ikinci şans: 1 farkla batan ihaleci aldığını yazar, bonus ve altın almaz', () => {
    const g = arcade({ bid: 6, modifier: 'heavyPenalty' });
    g.powers[0] = ['secondChance'];
    expect(g.usePower(0, 'secondChance')).toBeNull();
    g.tricksWon = [5, 4, 2, 2];
    g.lastTrick = { cards: [], winner: 0 };
    g.hands = [[], [], [], []];
    (g as unknown as { finishHand(): void }).finishHand();
    const h = g.history[0];
    expect(h.made).toBe(false);
    expect(h.saved).toBe(true);
    expect(h.delta[0]).toBe(5);
    expect(g.gold[0]).toBe(GOLD.base); // leader: no "made" gold, no comeback gold
  });

  it('ikinci şans 2 farkı kurtarmaz', () => {
    const g = arcade({ bid: 7 });
    g.active[0] = ['secondChance'];
    g.tricksWon = [5, 4, 2, 2];
    g.lastTrick = { cards: [], winner: 0 };
    (g as unknown as { finishHand(): void }).finishHand();
    expect(g.history[0].delta[0]).toBe(-7);
  });
});

describe('v2 bot maçları', () => {
  it('300 maç, bütün tılsımlar mümkün: kural dışı hamle yok, puanlar tutarlı', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const g = new Game({ mode: 'arcade', rng: mulberry32(seed * 31) });
      let guard = 0;
      while (g.phase !== 'gameOver' && guard++ < 6000) {
        const s = g.turn;
        if (['bidding', 'trump', 'playing'].includes(g.phase)) {
          const pm = botPower(g, s);
          if (pm) expect(g.usePower(s, pm.power, { target: pm.target, card: pm.card })).toBeNull();
        }
        if (g.phase === 'bidding') expect(g.bid(s, botBid(g, s))).toBeNull();
        else if (g.phase === 'trump') expect(g.chooseTrump(s, chooseTrumpSuit(g.hands[s]))).toBeNull();
        else if (g.phase === 'playing') expect(g.play(s, botPlay(g, s))).toBeNull();
        else if (g.phase === 'handEnd') {
          for (const b of [0, 1, 2, 3] as Seat[]) {
            // give bots plenty of gold now and then so rare charms show up
            if (seed % 3 === 0) g.gold[b] += 6;
            botShop(g, b);
          }
          g.nextHand();
        }
        for (const b of [0, 1, 2, 3] as Seat[]) {
          expect(g.gold[b]).toBeGreaterThanOrEqual(0);
          expect(g.powers[b].length).toBeLessThanOrEqual(g.powerSlots(b));
        }
      }
      expect(g.phase).toBe('gameOver');
      for (const h of g.history) expect(h.tricks.reduce((a, b) => a + b, 0)).toBe(13);
      const sums = [0, 1, 2, 3].map((s) => g.history.reduce((a, h) => a + h.delta[s], 0));
      expect(g.scores).toEqual(sums);
    }
  }, 90_000);
});
