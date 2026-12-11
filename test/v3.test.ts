import { describe, expect, it } from 'vitest';
import type { BagId, BossId, Card, CharmId, ModifierId, Seat } from '../shared/types';
import { cardId, parseCard } from '../shared/cards';
import { CHARM_INFO } from '../shared/arcade';
import { charmStart, Game, GOLD } from '../server/game/game';
import { botBid, botPlay, botPower, botShop, chooseTrumpSuit } from '../server/game/bot';
import { mulberry32 } from './helpers';

const c = (id: string): Card => parseCard(id)!;
const cards = (s: string): Card[] => s.split(' ').filter(Boolean).map(c);

function suitHands(): Card[][] {
  const suit = (s: string) => Array.from({ length: 13 }, (_, i) => c(s + (i + 2)));
  return [suit('S'), suit('H'), suit('D'), suit('C')];
}

function give(g: Game, seat: Seat, ...list: CharmId[]) {
  for (const id of list) g.charms[seat].push({ id, value: charmStart(id) });
}

function arcade(
  opts: { hands?: Card[][]; modifier?: ModifierId | null; boss?: BossId | null; bid?: number; rng?: number; bags?: BagId[] } = {},
): Game {
  const g = new Game({
    mode: 'arcade',
    dealer: 3,
    hands: opts.hands ?? suitHands(),
    modifier: opts.modifier ?? null,
    boss: opts.boss ?? null,
    rng: mulberry32(opts.rng ?? 11),
    bags: opts.bags,
  });
  if (!opts.bags) g.powers = [[], [], [], []];
  return g;
}

function bidAndTrump(g: Game, bid = 5, trump: 'S' | 'H' | 'D' | 'C' = 'S') {
  for (const s of [0, 1, 2, 3] as Seat[]) g.bid(s, s === 0 ? bid : 'pass');
  if (g.phase === 'trump') g.chooseTrump(0, trump);
}

function finish(g: Game, tricks: number[], lastWinner: Seat = 0) {
  g.tricksWon = [...tricks];
  g.lastTrick = { cards: [], winner: lastWinner };
  g.hands = [[], [], [], []];
  (g as unknown as { finishHand(): void }).finishHand();
}

function playOut(g: Game) {
  let guard = 0;
  while (g.phase === 'playing' && guard++ < 100) g.play(g.turn, botPlay(g, g.turn));
}

describe('yeni tılsımlar', () => {
  it('renk tılsımları ve küçük balık: kazanan karta bakar; tavan 4', () => {
    const g = arcade();
    bidAndTrump(g);
    give(g, 0, 'spadeOath', 'smallFry');
    playOut(g); // seat 0 wins all 13 tricks with spades
    // spadeOath 13 + smallFry (S2..S10 = 9) → capped at 4
    expect(g.history[0].notes).toContainEqual({ seat: 0, text: 'Tılsımlar +4' });
  });

  it('aile sofrası ve koz yağmuru', () => {
    // seat 0: two spades and two hearts; others follow so that trick 1 is all hearts, trick 2 has 2 trumps
    const hands = [cards('H14 S3'), cards('H2 S2'), cards('H3 C5'), cards('H4 C6')];
    const g = new Game({ mode: 'arcade', dealer: 3, hands, modifier: null, boss: null, rng: mulberry32(1), totalHands: 1 });
    g.powers = [[], [], [], []];
    for (const s of [0, 1, 2, 3] as Seat[]) g.bid(s, s === 0 ? 5 : 'pass');
    g.chooseTrump(0, 'S');
    give(g, 0, 'family', 'trumpRain');
    for (const [s, id] of [[0, 'H14'], [1, 'H2'], [2, 'H3'], [3, 'H4']] as const) g.play(s, c(id));
    expect(g.charmPointsOf(0)).toBe(1); // family
    for (const [s, id] of [[0, 'S3'], [1, 'S2'], [2, 'C5'], [3, 'C6']] as const) g.play(s, c(id));
    expect(g.history[0].notes).toContainEqual({ seat: 0, text: 'Tılsımlar +2' }); // + trumpRain
  });

  it('son perde: 13. eli alan +2', () => {
    const g = arcade();
    bidAndTrump(g);
    give(g, 0, 'lastAct');
    playOut(g);
    expect(g.history[0].notes).toContainEqual({ seat: 0, text: 'Tılsımlar +2' });
  });

  it('mum: 3, 2, 1 verir sonra söner', () => {
    const g = arcade();
    bidAndTrump(g);
    give(g, 1, 'candle');
    finish(g, [6, 3, 2, 2]);
    expect(g.history[0].delta[1]).toBe(3 + 3);
    expect(g.charms[1][0].value).toBe(2);
    g.charms[1][0].value = 1;
    for (const s of [0, 1, 2, 3] as Seat[]) g.setReady(s);
    g.nextHand();
    g.highBidder = 0;
    g.highBid = 5;
    finish(g, [6, 3, 2, 2]);
    expect(g.charms[1]).toHaveLength(0);
  });

  it('kese: her 5 altına +1, en fazla +2, gelir eklenmeden önce', () => {
    const g = arcade();
    bidAndTrump(g);
    give(g, 1, 'purse');
    g.gold[1] = 14;
    finish(g, [6, 3, 2, 2]);
    expect(g.history[0].delta[1]).toBe(3 + 2);
  });

  it('ısınma: eksi yazmayınca verir ve büyür, eksi yazınca sıfırlanır; kalkan eksi sayılmaz', () => {
    const g = arcade();
    bidAndTrump(g);
    give(g, 1, 'warmUp');
    finish(g, [6, 3, 2, 2]);
    expect(g.history[0].delta[1]).toBe(3 + 1);
    expect(g.charms[1][0].value).toBe(2);

    const h = arcade();
    bidAndTrump(h);
    give(h, 1, 'warmUp');
    h.charms[1][0].value = 3;
    finish(h, [7, 0, 3, 3]); // seat 1 took nothing: −5
    expect(h.history[0].delta[1]).toBe(-5);
    expect(h.charms[1][0].value).toBe(1);

    const k = arcade();
    bidAndTrump(k);
    give(k, 1, 'warmUp');
    k.active[1] = ['shield'];
    finish(k, [7, 0, 3, 3]);
    expect(k.history[0].delta[1]).toBe(0); // −5 + 1 charm = −4, shield → 0
    expect(k.charms[1][0].value).toBe(2);
  });

  it('zar: 1/4 şansla +2, sunucunun rastgele sayısıyla', () => {
    let hits = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const g = arcade({ rng: seed });
      bidAndTrump(g);
      give(g, 0, 'dice');
      g.play(0, c('S14'));
      for (const s of [1, 2, 3] as Seat[]) g.play(s, g.legalFor(s)[0]);
      hits += g.charmPointsOf(0) / 2;
    }
    expect(hits).toBeGreaterThan(25);
    expect(hits).toBeLessThan(80);
  });

  it('karo ustası: karo ile kesince +2 altın', () => {
    const hands = [cards('C2 S2'), cards('D9 H5'), cards('C7 H9'), cards('C11 H12')];
    const g = new Game({ mode: 'arcade', dealer: 3, hands, modifier: null, boss: null, rng: mulberry32(3), totalHands: 1 });
    for (const s of [0, 1, 2, 3] as Seat[]) g.bid(s, s === 0 ? 5 : 'pass');
    g.chooseTrump(0, 'D');
    give(g, 1, 'diamondMaster');
    g.play(0, c('C2'));
    g.play(1, c('D9'));
    expect(g.gold[1]).toBe(GOLD.cut + 2);
  });
});

describe('patron elleri', () => {
  it('4. ve 8. elde patron gelir, el kartı yerine; 11. elde gelmez', () => {
    const g = new Game({ mode: 'arcade', rng: mulberry32(5) });
    const seen: (string | null)[] = [];
    while (g.phase !== 'gameOver') {
      seen.push(g.boss);
      if (g.boss) expect(g.modifier).toBeNull();
      if (g.phase === 'bidding') {
        for (const s of [0, 1, 2, 3]) {
          const t = g.turn;
          g.bid(t, botBid(g, t));
          void s;
        }
      }
      if (g.phase === 'trump') g.chooseTrump(g.turn, chooseTrumpSuit(g.visibleHand(g.turn)));
      playOut(g);
      if (g.phase === 'handEnd') g.nextHand();
    }
    expect(seen.map((b, i) => (b ? i + 1 : 0)).filter(Boolean)).toEqual([4, 8]);
  });

  it('sessiz masa: güç kullanılamaz, botlar da denemez', () => {
    const g = arcade({ boss: 'silent' });
    g.powers[0] = ['shield', 'scope'];
    expect(g.usePower(0, 'shield')).toMatch(/Sessiz/);
    expect(botPower(g, 0)).toBeNull();
  });

  it('ağır koz: ilk 3 el kozsuz, sonra koz sayılır', () => {
    const hands = [
      cards('H2 H3 H4 H5 S2 S3 S4 S5 S6 S7 S8 S9 S10'),
      cards('H14 H13 H12 H11 C2 C3 C4 C5 C6 C7 C8 C9 C10'),
      cards('D2 D3 D4 D5 D6 D7 D8 D9 D10 D11 D12 D13 D14'),
      cards('H6 H7 H8 H9 H10 S11 S12 S13 S14 C11 C12 C13 C14'),
    ];
    const g = new Game({ mode: 'arcade', dealer: 3, hands, modifier: null, boss: 'heavyTrump', rng: mulberry32(2) });
    g.powers = [[], [], [], []];
    for (const s of [0, 1, 2, 3] as Seat[]) g.bid(s, s === 0 ? 5 : 'pass');
    g.chooseTrump(0, 'S');
    expect(g.playTrump).toBeNull();
    // seat 0 may lead a spade: it is just a suit now
    expect(g.legalFor(0).some((x) => x.suit === 'S')).toBe(true);
    g.play(0, c('H2'));
    g.play(1, c('H14'));
    // seat 2 is void in hearts and holds no trump: anything goes
    g.play(2, c('D2'));
    g.play(3, c('H6'));
    expect(g.lastTrick!.winner).toBe(1);
    expect(g.trumpBroken).toBe(false);
    for (let t = 0; t < 2; t++) for (let k = 0; k < 4; k++) g.play(g.turn, botPlay(g, g.turn));
    expect(g.tricksDone).toBe(3);
    expect(g.playTrump).toBe('S');
  });

  it('kör masa: ihalede 6 kart kapalı, kapalı kart takasa verilemez, koz seçilince açılır', () => {
    const g = new Game({ mode: 'arcade', dealer: 3, modifier: null, boss: 'blind', rng: mulberry32(8) });
    g.powers = [['swap'], [], [], []];
    expect(g.visibleHand(0)).toHaveLength(7);
    const hiddenCard = g.hidden[0][0];
    expect(g.usePower(0, 'swap', { target: 1, card: hiddenCard })).toMatch(/Kapalı/);
    // bots bid from visible cards only (no crash, valid bid)
    for (const s of [0, 1, 2, 3] as Seat[]) expect(g.bid(g.turn, botBid(g, g.turn))).toBeNull();
    if (g.phase === 'trump') {
      expect(g.visibleHand(g.turn)).toHaveLength(7);
      g.chooseTrump(g.turn, chooseTrumpSuit(g.visibleHand(g.turn)));
    }
    expect(g.visibleHand(0)).toHaveLength(13);
  });

  it('patron elini tutturan ihaleci +3 altın ve mühür seçimi', () => {
    const g = arcade({ boss: 'silent' });
    bidAndTrump(g);
    finish(g, [6, 3, 2, 2]);
    expect(g.gold[0]).toBe(GOLD.base + GOLD.made + 3);
    const shop = g.shopView(0)!;
    expect(shop.seals).toHaveLength(2);
    expect(g.pickSeal(0, 'treasure' === shop.seals![0] ? 'savings' : ('nope' as never))).toMatch(/seçilemez/);
    const before = g.gold[0];
    expect(g.pickSeal(0, shop.seals![0])).toBeNull();
    if (shop.seals![0] === 'treasure') expect(g.gold[0]).toBe(before + 6);
    else expect(g.seals[0]).toEqual([shop.seals![0]]);
    expect(g.shopView(0)!.seals).toBeNull();
  });

  it('mühürler: geniş tezgâh 4 teklif, cephane 3 slot (en fazla 3), usta pazarlık ilk yenileme bedava', () => {
    const g = arcade();
    bidAndTrump(g);
    g.seals[1] = ['wideShop', 'armory', 'haggle'];
    give(g, 1, 'pocket');
    expect(g.powerSlots(1)).toBe(3);
    finish(g, [6, 3, 2, 2]);
    expect(g.shopView(1)!.charms).toHaveLength(4);
    expect(g.shopView(1)!.rerollCost).toBe(0);
  });
});

describe('burç ve çantalar', () => {
  it('burç: seviye alınır, en fazla 2; koç kesişlerde, aslan tutturunca puan verir', () => {
    const g = arcade();
    bidAndTrump(g);
    g.zodiac[0].made = 2;
    finish(g, [6, 3, 2, 2]);
    expect(g.history[0].notes).toContainEqual({ seat: 0, text: 'Tılsımlar +2' });
    const shop = g.shopView(2)!;
    expect(shop.zodiac).not.toBeNull();
    g.gold[2] = 50;
    expect(g.buyZodiac(2)).toBeNull();
    expect(g.zodiac[2][shop.zodiac!.zodiac]).toBe(1);
    expect(g.buyZodiac(2)).toMatch(/artık yok/);
  });

  it('çantalar: esnaf 6 altın, kâhin dürbün + altıncı his, savaşçı kesici ve −3, kumarbaz nadir tılsım güçsüz', () => {
    const g = new Game({ mode: 'arcade', rng: mulberry32(4), bags: ['esnaf', 'kahin', 'savasci', 'kumarbaz'] });
    expect(g.gold[0]).toBe(6);
    expect(g.powers[0]).toHaveLength(1);
    expect(g.powers[1]).toEqual(['scope']);
    expect(g.charms[1].map((x) => x.id)).toEqual(['sixthSense']);
    expect(g.peeks[1]).toHaveLength(1);
    expect(g.charms[2].map((x) => x.id)).toEqual(['cutter']);
    expect(g.scores[2]).toBe(-3);
    expect(g.powers[3]).toHaveLength(0);
    expect(CHARM_INFO[g.charms[3][0].id].rarity).toBe('rare');
  });
});

describe('v3 bot maçları', () => {
  it('300 maç, çantalar + patronlar + mühür + burç: kural dışı hamle yok, puanlar tutarlı, gizli kart sızmaz', () => {
    const bagIds: BagId[] = ['none', 'esnaf', 'kahin', 'savasci', 'kumarbaz'];
    for (let seed = 1; seed <= 300; seed++) {
      const bags = [0, 1, 2, 3].map((i) => bagIds[(seed + i) % 5]);
      const g = new Game({ mode: 'arcade', rng: mulberry32(seed * 17), bags });
      let guard = 0;
      while (g.phase !== 'gameOver' && guard++ < 6000) {
        const s = g.turn;
        if (g.boss === 'blind' && g.phase === 'bidding') {
          for (const b of [0, 1, 2, 3] as Seat[]) {
            const vis = g.visibleHand(b).map(cardId);
            for (const h of g.hidden[b]) expect(vis).not.toContain(cardId(h));
          }
        }
        if (['bidding', 'trump', 'playing'].includes(g.phase)) {
          const pm = botPower(g, s);
          if (pm) expect(g.usePower(s, pm.power, { target: pm.target, card: pm.card })).toBeNull();
        }
        if (g.phase === 'bidding') expect(g.bid(s, botBid(g, s))).toBeNull();
        else if (g.phase === 'trump') expect(g.chooseTrump(s, chooseTrumpSuit(g.visibleHand(s)))).toBeNull();
        else if (g.phase === 'playing') expect(g.play(s, botPlay(g, s))).toBeNull();
        else if (g.phase === 'handEnd') {
          for (const b of [0, 1, 2, 3] as Seat[]) {
            if (seed % 2 === 0) g.gold[b] += 5;
            botShop(g, b);
          }
          g.nextHand();
        }
        for (const b of [0, 1, 2, 3] as Seat[]) {
          expect(g.gold[b]).toBeGreaterThanOrEqual(0);
          expect(g.powers[b].length).toBeLessThanOrEqual(g.powerSlots(b));
          expect(g.powerSlots(b)).toBeLessThanOrEqual(3);
          expect(g.charms[b].length).toBeLessThanOrEqual(4);
          expect(g.zodiac[b].cut + 0).toBeLessThanOrEqual(2);
        }
      }
      expect(g.phase).toBe('gameOver');
      for (const h of g.history) {
        expect(h.tricks.reduce((a, b) => a + b, 0)).toBe(13);
        for (const n of h.notes ?? []) {
          const m = /Tılsımlar \+(\d+)/.exec(n.text);
          if (m) expect(Number(m[1])).toBeLessThanOrEqual(4);
        }
      }
      const sums = [0, 1, 2, 3].map((s) => g.startScores[s] + g.history.reduce((a, h) => a + h.delta[s], 0));
      expect(g.scores).toEqual(sums);
    }
  }, 120_000);
});
