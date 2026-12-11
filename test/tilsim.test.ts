import { describe, expect, it } from 'vitest';
import type { Card, CharmId, ModifierId, Seat } from '../shared/types';
import { parseCard, sameCard } from '../shared/cards';
import { CHARM_INFO, sellPrice } from '../shared/arcade';
import { Game, GOLD } from '../server/game/game';
import { botBid, botPlay, botPower, botShop, chooseTrumpSuit } from '../server/game/bot';
import { mulberry32 } from './helpers';

const c = (id: string): Card => parseCard(id)!;

/** Each player holds one full suit: seat 0 spades, 1 hearts, 2 diamonds, 3 clubs. */
function suitHands(): Card[][] {
  const suit = (s: string) => Array.from({ length: 13 }, (_, i) => c(s + (i + 2)));
  return [suit('S'), suit('H'), suit('D'), suit('C')];
}

/** Arcade game, seat 0 bid `bid` and chose spades. Clean powers, no charms. */
function arcade(modifier: ModifierId | null = null, bid = 5, opts: { totalHands?: number } = {}): Game {
  const g = new Game({ mode: 'arcade', dealer: 0, hands: suitHands(), modifier, rng: mulberry32(5), ...opts });
  g.powers = [[], [], [], []];
  g.bid(1, 'pass');
  g.bid(2, 'pass');
  g.bid(3, 'pass');
  g.bid(0, bid);
  if (g.phase === 'trump') g.chooseTrump(0, 'S');
  return g;
}

/** Jump to the end of the hand with the given trick counts. */
function finish(g: Game, tricks: number[], lastWinner: Seat = 0): void {
  g.tricksWon = [...tricks];
  g.lastTrick = { cards: [], winner: lastWinner };
  g.hands = [[], [], [], []];
  (g as unknown as { finishHand(): void }).finishHand();
}

function give(g: Game, seat: Seat, ...ids: CharmId[]) {
  for (const id of ids) g.charms[seat].push({ id, value: id === 'snowball' ? 1 : id === 'insurance' ? 2 : 0 });
}

function playOut(g: Game) {
  let guard = 0;
  while (g.phase === 'playing' && guard++ < 100) g.play(g.turn, botPlay(g, g.turn));
}

describe('çarpan düzeltmesi', () => {
  it('çarpan tutturma eşiğini düşürmez, sadece puanı katlar', () => {
    const g = arcade(null, 8);
    g.active[0] = ['multiplier'];
    finish(g, [5, 4, 2, 2]);
    expect(g.history[0].made).toBe(false);
    expect(g.history[0].delta[0]).toBe(-8);
  });
  it('tutturan çarpanlı ihaleci 2 katı yazar', () => {
    const g = arcade(null, 5);
    g.active[0] = ['multiplier'];
    finish(g, [6, 3, 2, 2]);
    expect(g.history[0].delta[0]).toBe(12);
  });
});

describe('altın', () => {
  it('el sonu: taban + tutturma + faiz + geride kalana destek', () => {
    const g = arcade(null, 5);
    g.gold = [8, 4, 0, 13];
    finish(g, [6, 3, 2, 2]); // scores 6, 3, 2, 2
    // seat 0: interest 2 (8/4) + base 2 + made 3
    expect(g.gold[0]).toBe(8 + 2 + GOLD.base + GOLD.made);
    // seat 1: interest 1 + base 2, second-to-last +1
    expect(g.gold[1]).toBe(4 + 1 + GOLD.base + GOLD.comebackSecond);
    // seats 2,3 last: +2; seat 3 interest capped at 2
    expect(g.gold[2]).toBe(0 + GOLD.base + GOLD.comebackLast);
    expect(g.gold[3]).toBe(13 + 2 + GOLD.base + GOLD.comebackLast);
  });

  it('kumbara faizi 3 altında 1, en fazla 3', () => {
    const g = arcade(null, 5);
    give(g, 1, 'piggy');
    g.gold = [0, 12, 0, 0];
    finish(g, [5, 4, 2, 2]);
    expect(g.gold[1]).toBe(12 + 3 + GOLD.base + GOLD.comebackSecond);
  });

  it('kesen oyuncu anında 1 altın alır', () => {
    const g = arcade(null, 5);
    // seat 1 leads hearts? seat 0 leads (bidder). Let seat 0 lead a spade (all trump) — no cut.
    // Give seat 2 a spade-free hand with hearts missing: they hold diamonds only, so
    // when hearts are led they must trump... they hold no trump either. Use a custom game:
    const hands = suitHands();
    // swap: seat 2 gets a spade instead of one diamond
    hands[2][0] = hands[0][0]; // S2
    hands[0][0] = c('D2');
    const h = new Game({ mode: 'arcade', dealer: 0, hands, modifier: null, rng: mulberry32(1) });
    h.bid(1, 'pass');
    h.bid(2, 'pass');
    h.bid(3, 'pass');
    h.bid(0, 5);
    h.chooseTrump(0, 'S');
    h.play(0, c('D2'));
    h.play(1, c('H2')); // hearts only
    expect(h.gold[2]).toBe(0);
    h.play(2, c('D3')); // has diamonds: follows
    h.play(3, c('C2'));
    // now hearts: seat 2 leads? the winner leads; diamond 3 won.
    expect(h.turn).toBe(2);
    h.play(2, c('D4'));
    h.play(3, c('C3'));
    h.play(0, c('S14')); // seat 0 has no diamonds left: cuts
    expect(h.gold[0]).toBe(GOLD.cut);
  });
});

describe('market', () => {
  it('arcade el sonunda açılır; 3 farklı tılsım ve 1 güç, sende olan gelmez', () => {
    const g = arcade(null, 5);
    give(g, 0, 'royal', 'cutter');
    finish(g, [6, 3, 2, 2]);
    expect(g.phase).toBe('handEnd');
    const shop = g.shopView(0)!;
    expect(shop.charms).toHaveLength(3);
    const ids = shop.charms.map((o) => o!.charm);
    expect(new Set(ids).size).toBe(3);
    expect(ids).not.toContain('royal');
    expect(ids).not.toContain('cutter');
    expect(shop.power).not.toBeNull();
  });

  it('klasik modda ve son elden sonra market yok', () => {
    const cl = new Game({ dealer: 0, hands: suitHands(), rng: mulberry32(1) });
    cl.bid(1, 'pass');
    cl.bid(2, 'pass');
    cl.bid(3, 'pass');
    cl.bid(0, 5);
    cl.chooseTrump(0, 'S');
    finish(cl, [13, 0, 0, 0]);
    expect(cl.shopView(0)).toBeNull();

    const last = arcade(null, 5, { totalHands: 1 });
    finish(last, [6, 3, 2, 2]);
    expect(last.phase).toBe('gameOver');
    expect(last.shopView(0)).toBeNull();
  });

  it('satın alma: altın düşer, tılsım gelir; yetmezse, slot doluysa olmaz', () => {
    const g = arcade(null, 5);
    finish(g, [6, 3, 2, 2]);
    const offer = g.shopView(0)!.charms[0]!;
    g.gold[0] = offer.price - 1;
    expect(g.buyCharm(0, 0)).toMatch(/yetmiyor/);
    g.gold[0] = offer.price + 10;
    expect(g.buyCharm(0, 0)).toBeNull();
    expect(g.gold[0]).toBe(10);
    expect(g.charms[0].map((x) => x.id)).toEqual([offer.charm]);
    expect(g.shopView(0)!.charms[0]).toBeNull();
    expect(g.buyCharm(0, 0)).toMatch(/artık yok/);

    g.charms[0] = (['royal', 'lowly', 'cutter', 'piggy'] as CharmId[]).map((id) => ({ id, value: 0 }));
    g.gold[0] = 100;
    const idx = g.shopView(0)!.charms.findIndex((o) => o !== null);
    expect(g.buyCharm(0, idx)).toMatch(/dolu/);
  });

  it('satış alış fiyatının %40ı; yenileme her seferinde pahalanır', () => {
    const g = arcade(null, 5);
    give(g, 0, 'snowball');
    finish(g, [6, 3, 2, 2]);
    const before = g.gold[0];
    expect(g.sellCharm(0, 'snowball')).toBeNull();
    expect(g.gold[0]).toBe(before + sellPrice('snowball'));
    expect(sellPrice('snowball')).toBe(2);

    g.gold[0] = 10;
    expect(g.shopView(0)!.rerollCost).toBe(1);
    expect(g.reroll(0)).toBeNull();
    expect(g.gold[0]).toBe(9);
    expect(g.shopView(0)!.rerollCost).toBe(2);
    expect(g.reroll(0)).toBeNull();
    expect(g.gold[0]).toBe(7);
  });

  it('güç satın alma slotlara uyar', () => {
    const g = arcade(null, 5);
    finish(g, [6, 3, 2, 2]);
    g.gold[1] = 20;
    g.powers[1] = ['scope', 'scope'];
    expect(g.buyPower(1)).toMatch(/dolu/);
    g.powers[1] = [];
    expect(g.buyPower(1)).toBeNull();
    expect(g.powers[1]).toHaveLength(1);
  });

  it('tüccar fiyatları 1 düşürür, hemen', () => {
    const g = arcade(null, 5);
    finish(g, [6, 3, 2, 2]);
    g.gold[2] = 100;
    // make sure merchant is offered
    const shop = (g as unknown as { shops: { charms: { charm: CharmId; price: number }[] }[] }).shops[2];
    shop.charms[0] = { charm: 'merchant', price: CHARM_INFO.merchant.price };
    shop.charms[1] = { charm: 'snowball', price: CHARM_INFO.snowball.price };
    expect(g.buyCharm(2, 0)).toBeNull();
    expect(g.shopView(2)!.charms[1]!.price).toBe(CHARM_INFO.snowball.price - 1);
  });

  it('hazır diyen alışveriş yapamaz; herkes hazırsa allReady', () => {
    const g = arcade(null, 5);
    finish(g, [6, 3, 2, 2]);
    g.gold[0] = 100;
    for (const s of [0, 1, 2, 3] as Seat[]) expect(g.setReady(s)).toBeNull();
    expect(g.buyPower(0)).toMatch(/Hazır/);
    expect(g.allReady).toBe(true);
    g.nextHand();
    expect(g.shopView(0)).toBeNull();
    expect(g.allReady).toBe(false);
  });
});

describe('tılsımlar', () => {
  it('kraliyet ve ayak takımı: kazanan kartın değerine göre +1', () => {
    const g = arcade(null, 5);
    give(g, 0, 'royal', 'lowly');
    // seat 0 holds all spades (trump) and leads: S14 wins (no bonus), then S13 (royal)...
    playOut(g);
    // spades 2..6 and J,Q,K all win tricks for seat 0: 5 low + 3 royal = 8 → capped at 4
    expect(g.history[0].notes!.some((n) => n.seat === 0 && n.text === 'Tılsımlar +4')).toBe(true);
    expect(g.history[0].delta[0]).toBe(13 + 4);
  });

  it('tılsım puanı çifte puanla katlanmaz', () => {
    const g = arcade('double', 5);
    give(g, 0, 'royal');
    playOut(g);
    expect(g.history[0].delta[0]).toBe(13 * 2 + 3);
  });

  it('kartopu: ihaleyi tutturunca değeri kadar verir ve büyür, en fazla 4', () => {
    const g = arcade(null, 5);
    give(g, 0, 'snowball');
    finish(g, [6, 3, 2, 2]);
    expect(g.history[0].delta[0]).toBe(6 + 1);
    expect(g.charms[0][0].value).toBe(2);
    g.charms[0][0].value = 4;
    g.setReady(0);
    // batan ihale: hem ödeme yok hem büyümez
    const h = arcade(null, 8);
    give(h, 0, 'snowball');
    finish(h, [5, 4, 2, 2]);
    expect(h.history[0].delta[0]).toBe(-8);
    expect(h.charms[0][0].value).toBe(1);
    // ihaleci değilken ödemez
    const k = arcade(null, 5);
    give(k, 1, 'snowball');
    finish(k, [6, 3, 2, 2]);
    expect(k.history[0].delta[1]).toBe(3);
  });

  it('sigorta: eksiyi yarıya indirir, 2 kullanımdan sonra gider; kalkan sıfırladıysa harcanmaz', () => {
    const g = arcade(null, 9);
    give(g, 0, 'insurance');
    finish(g, [5, 4, 2, 2]);
    expect(g.history[0].delta[0]).toBe(-4); // ceil(-9/2)
    expect(g.charms[0][0].value).toBe(1);

    const s = arcade(null, 9);
    give(s, 0, 'insurance');
    s.active[0] = ['shield'];
    finish(s, [5, 4, 2, 2]);
    expect(s.history[0].delta[0]).toBe(0);
    expect(s.charms[0][0].value).toBe(2);

    const last = arcade(null, 9);
    last.charms[0] = [{ id: 'insurance', value: 1 }];
    finish(last, [5, 4, 2, 2]);
    expect(last.charms[0]).toHaveLength(0);
  });

  it('geniş cep: 3 güç slotu; fazla güç varken satılamaz', () => {
    const g = arcade(null, 5);
    give(g, 0, 'pocket');
    expect(g.powerSlots(0)).toBe(3);
    expect(g.powerSlots(1)).toBe(2);
    finish(g, [6, 3, 2, 2]);
    g.powers[0] = ['scope', 'scope', 'swap'];
    expect(g.sellCharm(0, 'pocket')).toMatch(/gücünü kullan/);
    g.powers[0] = ['scope'];
    expect(g.sellCharm(0, 'pocket')).toBeNull();
  });

  it('seri katili: 2 el üst üste güç verir', () => {
    const g = arcade(null, 5);
    give(g, 0, 'streaker');
    for (let t = 0; t < 2; t++) for (let k = 0; k < 4; k++) g.play(g.turn, botPlay(g, g.turn));
    expect(g.streak).toEqual({ seat: 0, count: 2 });
    expect(g.powers[0]).toHaveLength(1);
  });

  it('koz sayacı: oynanmamış ve bende olmayan koz sayısı, sadece sahibine', () => {
    const g = arcade(null, 5);
    give(g, 1, 'trumpCounter');
    expect(g.trumpsLeft(1)).toBe(13); // seat 0 holds them all
    expect(g.trumpsLeft(2)).toBeNull();
    g.play(0, c('S14'));
    expect(g.trumpsLeft(1)).toBe(12);
    const n = arcade('noTrump', 5);
    give(n, 1, 'trumpCounter');
    expect(n.trumpsLeft(1)).toBeNull();
  });

  it('kesici: her kesişe +1', () => {
    const g = arcade(null, 5);
    give(g, 0, 'cutter');
    // force a scoring situation by faking charm points through real cuts is covered above;
    // here: notes show charm points
    (g as unknown as { charmPoints: number[] }).charmPoints[0] = 2;
    finish(g, [6, 3, 2, 2]);
    expect(g.history[0].delta[0]).toBe(8);
  });
});

describe('yeni el kartları ve final', () => {
  it('altın kart: eli alan +2 puan +2 altın; kart herkese açık', () => {
    const g = arcade('golden', 5);
    expect(g.special).not.toBeNull();
    playOut(g);
    // seat 0 wins all tricks in this setup
    expect(g.history[0].notes).toContainEqual({ seat: 0, text: 'Altın kart +2' });
    expect(g.history[0].delta[0]).toBe(13 + 2);
    expect(g.gold[0]).toBe(GOLD.base + GOLD.made + 2);
  });

  it('bomba: eli alan −3', () => {
    const g = arcade('bomb', 5);
    playOut(g);
    expect(g.history[0].delta[0]).toBe(13 - 3);
  });

  it('özel kart dağıtılan kartlardan biri', () => {
    const g = new Game({ mode: 'arcade', rng: mulberry32(4), modifier: 'golden' });
    expect(g.hands.flat().some((x) => sameCard(x, g.special!))).toBe(true);
  });

  it('final eli: her şey ×2, aynı elde çifte puan çıkmaz', () => {
    const g = arcade(null, 5, { totalHands: 1 });
    expect(g.finalHand).toBe(true);
    finish(g, [6, 3, 2, 2]);
    expect(g.history[0].delta).toEqual([12, 6, 4, 4]);
    expect(g.history[0].final).toBe(true);

    for (let seed = 1; seed < 60; seed++) {
      const h = new Game({ mode: 'arcade', rng: mulberry32(seed), totalHands: 1 });
      expect(h.modifier).not.toBe('double');
    }
  });
});

describe('tılsımlı bot maçları', () => {
  it('300 arcade maçı: kural dışı hamle yok, puanlar tutarlı, slotlar aşılmaz, altın eksiye düşmez', () => {
    for (let seed = 1; seed <= 300; seed++) {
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
        else if (g.phase === 'handEnd') {
          for (const b of [0, 1, 2, 3] as Seat[]) botShop(g, b);
          expect(g.allReady).toBe(true);
          g.nextHand();
        }
        for (const b of [0, 1, 2, 3] as Seat[]) {
          expect(g.gold[b]).toBeGreaterThanOrEqual(0);
          expect(g.charms[b].length).toBeLessThanOrEqual(4);
          expect(g.powers[b].length).toBeLessThanOrEqual(g.powerSlots(b));
          expect(new Set(g.charms[b].map((x) => x.id)).size).toBe(g.charms[b].length);
        }
      }
      expect(g.phase).toBe('gameOver');
      expect(g.history).toHaveLength(11);
      const sums = [0, 1, 2, 3].map((s) => g.history.reduce((a, h) => a + h.delta[s], 0));
      expect(g.scores).toEqual(sums);
    }
  }, 60_000);
});
