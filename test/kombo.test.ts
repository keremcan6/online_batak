import { describe, expect, it } from 'vitest';
import type { Seat } from '../shared/types';
import { cardId, parseCard } from '../shared/cards';
import { emptyLevels, evalHand, K_CHARMS, K_RULES, scoreHand, type KCharmId } from '../shared/kombo';
import { KomboGame } from '../server/kombo/game';
import { botDiscard, botDraw, botMove, botShop } from '../server/kombo/bot';
import { mulberry32 } from './helpers';

const C = (ids: string) => ids.split(' ').map((s) => parseCard(s)!);
const ctx = (over: Partial<Parameters<typeof scoreHand>[1]> = {}) => ({
  charms: [] as KCharmId[],
  levels: emptyLevels(),
  knocked: false,
  undercut: false,
  knockWon: false,
  knockLost: false,
  moves: 0,
  fromPile: 0,
  ...over,
});

/** A deal where seat 1 (first to play, dealer 0) holds trips and the others hold junk. */
function fixedGame(hands: string[], deck: string, pile = 'C2') {
  return new KomboGame({
    rng: mulberry32(1),
    dealer: 0 as Seat,
    deal: { hands: hands.map(C), deck: C(deck), pile: parseCard(pile)! },
  });
}

describe('el değerlendirme', () => {
  it('poker el tipleri doğru', () => {
    expect(evalHand(C('H10 H11 H12 H13 H14')).type).toBe('straightFlush');
    expect(evalHand(C('S14 S2 S3 S4 S5')).type).toBe('straightFlush'); // as aşağıdan
    expect(evalHand(C('S9 H9 D9 C9 H2')).type).toBe('quads');
    expect(evalHand(C('S9 H9 D9 C3 H3')).type).toBe('full');
    expect(evalHand(C('H2 H7 H9 H11 H13')).type).toBe('flush');
    expect(evalHand(C('S5 H6 D7 C8 H9')).type).toBe('straight');
    expect(evalHand(C('S14 H2 D3 C4 H5')).type).toBe('straight');
    expect(evalHand(C('S13 H14 D2 C3 H4')).type).toBe('high'); // köşeden dönmez
    expect(evalHand(C('S9 H9 D9 C3 H4')).type).toBe('trips');
    expect(evalHand(C('S9 H9 D3 C3 H4')).type).toBe('twoPair');
    expect(evalHand(C('S9 H9 D2 C3 H4')).type).toBe('pair');
    expect(evalHand(C('S9 H10 D2 C3 H5')).type).toBe('high');
  });

  it('çip × çarpan: sadece komboyu oluşturan kartlar çip ekler', () => {
    // Üçlü 9: 30 + 27 çip, ×2
    const s = scoreHand(C('S9 H9 D9 C3 H4'), ctx());
    expect([s.chips, s.mult, s.base]).toEqual([57, 2, 114]);
    // Kent 5-9: 30 + 35, ×3
    expect(scoreHand(C('S5 H6 D7 C8 H9'), ctx()).base).toBe(195);
    // as 11, resimler 10
    expect(scoreHand(C('S14 H14 D2 C3 H5'), ctx()).chips).toBe(10 + 22);
  });

  it('seviye ve tılsımlar', () => {
    const lv = emptyLevels();
    lv.trips = 2;
    const s = scoreHand(C('S9 H9 D9 C3 H4'), ctx({ levels: lv }));
    expect([s.chips, s.mult]).toEqual([57 + 20, 4]);
    const c = scoreHand(C('S11 H11 D11 C3 H4'), ctx({ charms: ['cirak', 'ressam'] }));
    expect(c.chips).toBe(30 + 30 + 15 + 30);
    const h = scoreHand(C('S2 H2 D2 C13 H4'), ctx({ charms: ['hamal'] }));
    expect(h.chips).toBe(30 + 6 + 24);
    expect(scoreHand(C('S9 H9 D3 C3 H4'), ctx({ charms: ['davulcu'] })).mult).toBe(4);
    expect(scoreHand(C('S5 H6 D7 C8 H9'), ctx({ charms: ['kasif'] })).mult).toBe(6);
    expect(scoreHand(C('H2 H7 H9 H11 H13'), ctx({ charms: ['kuyumcu'] })).chips).toBe(35 + 38 + 40);
    expect(scoreHand(C('S9 H9 D9 C3 H3'), ctx({ charms: ['tac'] })).xmult).toBe(1.5);
    expect(scoreHand(C('S9 H9 D9 C3 H4'), ctx({ charms: ['tac'] })).xmult).toBe(1);
    expect(scoreHand(C('S9 H9 D9 C3 H4'), ctx({ charms: ['tetikci'], knocked: true })).mult).toBe(4);
    expect(scoreHand(C('S9 H9 D9 C3 H4'), ctx({ charms: ['pusu'], undercut: true })).mult).toBe(6);
    expect(scoreHand(C('S9 H9 D9 C3 H4'), ctx({ charms: ['yerci'], fromPile: 5 })).mult).toBe(5);
    expect(scoreHand(C('S9 H9 D9 C3 H4'), ctx({ charms: ['sabir'], moves: 5 })).mult).toBe(5);
    expect(scoreHand(C('S9 H9 D9 C3 H4'), ctx({ charms: ['gozupek'], knockWon: true })).xmult).toBe(2);
  });
});

describe('akış', () => {
  // seat order: dealer 0, so seat 1 plays first
  const hands = ['S2 S3 S4 S6 S8', 'H9 D9 C9 H3 D4', 'C5 C7 D11 S12 H13', 'D2 D3 H5 H7 C14'];

  it('çek, at; sıra geçer; kapatma kuralları', () => {
    const g = fixedGame(hands, 'S5 S7 S9 S10 D8 C8 H8 S11 S13 S14 C13 C12');
    expect(g.turn).toBe(1);
    expect(g.discard(1, parseCard('H3')!)).toMatch(/çekmelisin/);
    expect(g.draw(2, 'deck')).toMatch(/Sıra/);
    expect(g.draw(1, 'pile')).toBeNull(); // C2
    expect(g.draw(1, 'deck')).toMatch(/atmalısın/);
    // first move: knocking is too early
    expect(g.discard(1, parseCard('C2')!, true)).toMatch(/en az 2 hamle/);
    expect(g.discard(1, parseCard('C2')!)).toBeNull();
    expect(g.turn).toBe(2);
    expect(g.pile[g.pile.length - 1]).toEqual(parseCard('C2'));
    for (const s of [2, 3, 0] as Seat[]) {
      g.draw(s, 'deck');
      g.discard(s, g.hands[s][0]);
    }
    // second move of seat 1: trips → may knock
    g.draw(1, 'deck');
    const junk = g.hands[1].find((c) => c.rank !== 9)!;
    expect(g.discard(1, junk, true)).toBeNull();
    expect(g.knocker).toBe(1);
    expect(g.finalLeft).toBe(3);
    // the three others get one last move
    for (const s of [2, 3, 0] as Seat[]) {
      expect(g.phase).toBe('playing');
      expect(g.discard(s, g.hands[s][0], true)).toMatch(/çekmelisin/);
      g.draw(s, 'deck');
      expect(g.discard(s, g.hands[s][0], true)).toMatch(/zaten kapatıldı/);
      g.discard(s, g.hands[s][0]);
    }
    expect(g.phase).toBe('roundEnd');
    const r = g.last!;
    expect(r.end).toBe('knock');
    expect(r.knocker).toBe(1);
  });

  it('kapatan en iyiyse ×2, alttan geçilirse 0 ve en iyi ×1,5', () => {
    // seat 1 knocks with trips, seat 2 sits on a straight
    const hs = ['S2 S3 S4 S6 S8', 'H9 D9 C9 H3 D4', 'C5 H6 D7 C8 S10', 'D2 D3 H5 H7 C14'];
    const g = fixedGame(hs, 'S13 S12 S11 C13 C12 H13 H12 D13 D12 S9 S14 H14');
    const deckMove = (s: Seat, throwId: string) => {
      g.draw(s, 'deck');
      return g.discard(s, parseCard(throwId)!);
    };
    // deck top is the end of the array
    deckMove(1, 'H14'); // 1 draws H14, throws it
    deckMove(2, 'S14');
    g.draw(3, 'deck');
    g.discard(3, parseCard('S9')!);
    g.draw(0, 'deck');
    g.discard(0, parseCard('D12')!);
    g.draw(1, 'deck'); // D13
    expect(g.discard(1, parseCard('D13')!, true)).toBeNull();
    g.draw(2, 'pile'); // D13
    g.discard(2, parseCard('D13')!); // keeps the straight C5 H6 D7 C8 + S10? no: needs a 9
    g.draw(3, 'deck');
    g.discard(3, g.hands[3][0]);
    g.draw(0, 'deck');
    g.discard(0, g.hands[0][0]);
    const r = g.last!;
    const l1 = r.lines[1];
    const best = Math.max(...r.lines.map((l) => l.base));
    if (l1.base >= best) {
      expect(l1.factor).toBe(2);
      expect(l1.points).toBe(l1.base * 2);
    } else {
      expect(r.undercut).toBe(true);
      expect(l1.points).toBe(0);
      const u = r.lines.find((l) => l.factor === 1.5)!;
      expect(u.base).toBe(best);
    }
    expect(g.scores).toEqual(r.lines.map((l) => l.points));
  });

  it('alttan geçme: kesin senaryo', () => {
    const hs = ['S2 S3 S4 S6 S8', 'H9 D9 C9 H3 D4', 'C5 H6 D7 C8 S9', 'D2 D3 H5 H7 C14'];
    const g = fixedGame(hs, 'C12 C13 S12 S13 H12 H13 D12 D13 S11 S14 H14 H11');
    for (let round = 0; round < 1; round++)
      for (const s of [1, 2, 3, 0] as Seat[]) {
        g.draw(s, 'deck');
        // everyone throws the drawn card, so hands stay as dealt
        g.discard(s, g.hands[s][5]);
      }
    g.draw(1, 'deck');
    expect(g.discard(1, g.hands[1][5], true)).toBeNull();
    for (const s of [2, 3, 0] as Seat[]) {
      g.draw(s, 'deck');
      g.discard(s, g.hands[s][5]);
    }
    const r = g.last!;
    expect(r.undercut).toBe(true);
    expect(r.lines[1].points).toBe(0); // trips 9 lost
    expect(r.lines[2].type).toBe('straight');
    expect(r.lines[2].factor).toBe(1.5);
    expect(r.lines[2].points).toBe(Math.round(r.lines[2].base * 1.5));
  });

  it('kimse kapatmazsa 6 hamle sonra el açılır, bonus yok', () => {
    const g = new KomboGame({ rng: mulberry32(9) });
    let guard = 0;
    while (g.phase === 'playing' && guard++ < 100) {
      const s = g.turn;
      g.draw(s, 'deck');
      g.discard(s, g.hands[s][5]);
    }
    expect(g.last!.end).toBe('moves');
    expect(g.moves).toEqual([6, 6, 6, 6]);
    expect(g.last!.lines.every((l) => l.factor === 1)).toBe(true);
  });

  it('Karaborsa: yerden alınca atandan 1 altın', () => {
    const g = new KomboGame({ rng: mulberry32(3) });
    const first = g.turn;
    const next = ((first + 1) % 4) as Seat;
    g.charms[next] = ['karaborsa'];
    g.draw(first, 'deck');
    g.discard(first, g.hands[first][0]);
    const [a, b] = [g.gold[first], g.gold[next]];
    g.draw(next, 'pile');
    expect([g.gold[first], g.gold[next]]).toEqual([a - 1, b + 1]);
    expect(g.discards[0].fromPile).toBe(true);
  });

  it('Gözcü: sonraki oyuncunun bir kartını görür', () => {
    const g = new KomboGame({ rng: mulberry32(4) });
    g.charms[2] = ['gozcu'];
    g.startRound();
    const p = g.peekFor(2)!;
    expect(p.seat).toBe(3);
    expect(g.hands[3].map(cardId)).toContain(cardId(p.card));
    expect(g.peekFor(1)).toBeNull();
  });
});

describe('dükkân', () => {
  function atShop() {
    const g = new KomboGame({ rng: mulberry32(5) });
    while (g.phase === 'playing') botMove(g, g.turn);
    expect(g.phase).toBe('roundEnd');
    return g;
  }

  it('al, sat, seviye, yenile, hazır; sınırlar', () => {
    const g = atShop();
    const s = 0 as Seat;
    g.gold[s] = 100;
    const offer = g.shops[s].charms[0]!;
    expect(g.buyCharm(s, 0)).toBeNull();
    expect(g.charms[s]).toContain(offer.charm);
    expect(g.buyCharm(s, 0)).toMatch(/yok/);
    const lv = g.shops[s].level!;
    expect(g.buyLevel(s)).toBeNull();
    expect(g.levels[s][lv.hand]).toBe(1);
    const gold = g.gold[s];
    expect(g.sell(s, offer.charm)).toBeNull();
    expect(g.gold[s]).toBe(gold + Math.max(1, Math.floor(K_CHARMS[offer.charm].price * 0.4)));
    expect(g.reroll(s)).toBeNull();
    expect(g.rerollCost(s)).toBe(2);
    // slots
    g.charms[s] = ['cirak', 'hamal', 'davulcu', 'kasif'];
    const free = g.shops[s].charms.findIndex((o) => o);
    expect(g.buyCharm(s, free)).toMatch(/En fazla 4/);
    // one rare at most
    g.charms[s] = ['tac'];
    g.shops[s].charms[0] = { charm: 'gozupek', price: 7 };
    expect(g.buyCharm(s, 0)).toMatch(/Nadir/);
    expect(g.setReady(s)).toBeNull();
    expect(g.buyLevel(s)).toMatch(/Hazır/);
  });

  it('Tüccar her şeyi ucuzlatır', () => {
    const g = atShop();
    g.charms[1] = ['tuccar'];
    g.gold[1] = 50;
    g.reroll(1);
    for (const o of g.shops[1].charms) if (o) expect(o.price).toBe(Math.max(1, K_CHARMS[o.charm].price - 1));
    expect(g.rerollCost(1)).toBe(1);
  });

  it('el sonunda herkes altın kazanır, sonuncu ek altın alır', () => {
    const g = atShop();
    for (const l of g.last!.lines) expect(l.gold).toBeGreaterThanOrEqual(3);
  });
});

describe('botlarla tam maçlar', () => {
  it('300 maç: kural dışı hamle yok, puanlar tutarlı, el her zaman biter', () => {
    const types = new Map<string, number>();
    let knocks = 0;
    let undercuts = 0;
    let rounds = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const g = new KomboGame({ rng: mulberry32(seed * 31) });
      let guard = 0;
      while (g.phase !== 'gameOver' && guard++ < 2000) {
        if (g.phase === 'playing') {
          const s = g.turn;
          expect(g.draw(s, botDraw(g, s))).toBeNull();
          expect(g.hands[s]).toHaveLength(6);
          const d = botDiscard(g, s);
          expect(g.discard(s, d.card, d.knock)).toBeNull();
          if (g.phase === 'playing') for (const h of g.hands) expect(h).toHaveLength(K_RULES.handSize);
        } else if (g.phase === 'roundEnd') {
          for (const s of [0, 1, 2, 3] as Seat[]) {
            if (seed % 3 === 0) g.gold[s] += 4;
            botShop(g, s);
            expect(g.charms[s].length).toBeLessThanOrEqual(K_RULES.charmSlots);
            expect(g.charms[s].filter((c) => K_CHARMS[c].rare).length).toBeLessThanOrEqual(1);
            expect(g.gold[s]).toBeGreaterThanOrEqual(0);
          }
          g.nextRound();
        }
      }
      expect(g.phase).toBe('gameOver');
      expect(g.history).toHaveLength(K_RULES.rounds);
      const sum = [0, 0, 0, 0];
      for (const r of g.history) {
        rounds++;
        if (r.knocker !== null) knocks++;
        if (r.undercut) undercuts++;
        for (const l of r.lines) {
          sum[l.seat] += l.points;
          types.set(l.type, (types.get(l.type) ?? 0) + 1);
          // all 52 cards distinct per round
        }
        const ids = r.lines.flatMap((l) => l.cards.map(cardId));
        expect(new Set(ids).size).toBe(20);
      }
      expect(g.scores).toEqual(sum);
    }
    // the knock is the heart of the mode: it must happen often, and undercuts must exist
    expect(knocks / rounds).toBeGreaterThan(0.5);
    expect(undercuts).toBeGreaterThan(0);
  }, 60_000);
});

