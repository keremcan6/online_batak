import type { Card, Seat, Suit } from '../../shared/types';
import { cardId, sameCard } from '../../shared/cards';
import {
  K_CHARMS,
  K_CHARM_IDS,
  K_GOLD,
  K_HANDS,
  K_LEVEL_MAX,
  K_RULES,
  canKnockWith,
  emptyLevels,
  kLevelPrice,
  kSellPrice,
  scoreHand,
  type KCharmId,
  type KHand,
  type KLine,
  type KRoundResult,
  type KSeat,
  type KShopView,
} from '../../shared/kombo';

const SEATS: Seat[] = [0, 1, 2, 3];
const SUITS: Suit[] = ['S', 'H', 'D', 'C'];

export type KPhase = 'playing' | 'roundEnd' | 'gameOver';

interface Shop {
  charms: ({ charm: KCharmId; price: number } | null)[];
  level: { hand: KHand; price: number } | null;
}

export interface KomboOptions {
  rng?: () => number;
  dealer?: Seat;
  rounds?: number;
  /** fixed deal for tests: hands then the rest of the deck (top = last) */
  deal?: { hands: Card[][]; deck: Card[]; pile: Card };
}

/** Pure state machine for the Kombo mode. Every action returns null or a Turkish error. */
export class KomboGame {
  rng: () => number;
  phase: KPhase = 'playing';
  round = 0;
  totalRounds: number;
  dealer: Seat;
  turn: Seat = 0;
  step: 'draw' | 'discard' = 'draw';
  deck: Card[] = [];
  pile: Card[] = [];
  hands: Card[][] = [[], [], [], []];
  moves = [0, 0, 0, 0];
  fromPile = [0, 0, 0, 0];
  knocker: Seat | null = null;
  finalLeft = 0;
  discards: { seat: Seat; card: Card; fromPile?: boolean }[] = [];
  peeks: ({ seat: Seat; card: Card } | null)[] = [null, null, null, null];

  scores = [0, 0, 0, 0];
  gold = [K_RULES.startGold, K_RULES.startGold, K_RULES.startGold, K_RULES.startGold];
  charms: KCharmId[][] = [[], [], [], []];
  levels: Record<KHand, number>[] = SEATS.map(() => emptyLevels());
  shops: Shop[] = SEATS.map(() => ({ charms: [], level: null }));
  ready = [false, false, false, false];
  rerolls = [0, 0, 0, 0];
  history: KRoundResult[] = [];

  constructor(opts: KomboOptions = {}) {
    this.rng = opts.rng ?? Math.random;
    this.totalRounds = opts.rounds ?? K_RULES.rounds;
    this.dealer = opts.dealer ?? (Math.floor(this.rng() * 4) as Seat);
    // startRound rotates the dealer
    this.dealer = ((this.dealer + 3) % 4) as Seat;
    this.startRound(opts.deal);
  }

  get last(): KRoundResult | null {
    return this.history[this.history.length - 1] ?? null;
  }

  startRound(deal?: KomboOptions['deal']): void {
    this.round++;
    this.dealer = ((this.dealer + 1) % 4) as Seat;
    if (deal) {
      this.hands = deal.hands.map((h) => [...h]);
      this.deck = [...deal.deck];
      this.pile = [deal.pile];
    } else {
      const deck: Card[] = [];
      for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ suit, rank });
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      this.hands = SEATS.map(() => deck.splice(0, K_RULES.handSize));
      this.pile = [deck.pop()!];
      this.deck = deck;
    }
    this.turn = ((this.dealer + 1) % 4) as Seat;
    this.step = 'draw';
    this.moves = [0, 0, 0, 0];
    this.fromPile = [0, 0, 0, 0];
    this.knocker = null;
    this.finalLeft = 0;
    this.discards = [];
    this.ready = [false, false, false, false];
    this.peeks = SEATS.map((s) => {
      if (!this.charms[s].includes('gozcu')) return null;
      const next = ((s + 1) % 4) as Seat;
      const h = this.hands[next];
      return { seat: next, card: h[Math.floor(this.rng() * h.length)] };
    });
    this.phase = 'playing';
  }

  // ---------- play ----------

  draw(seat: Seat, from: 'deck' | 'pile'): string | null {
    if (this.phase !== 'playing') return 'Şu an kart çekilmez.';
    if (seat !== this.turn) return 'Sıra sende değil.';
    if (this.step !== 'draw') return 'Önce bir kart atmalısın.';
    if (from === 'pile') {
      const top = this.pile.pop();
      if (!top) return 'Yerde kart yok.';
      this.hands[seat].push(top);
      this.fromPile[seat]++;
      const prev = this.discards[this.discards.length - 1];
      if (prev && sameCard(prev.card, top)) {
        prev.fromPile = true;
        // Karaborsa: take 1 gold from the player who threw it
        if (this.charms[seat].includes('karaborsa') && prev.seat !== seat && this.gold[prev.seat] > 0) {
          this.gold[prev.seat]--;
          this.gold[seat]++;
        }
      }
    } else {
      const c = this.deck.pop();
      if (!c) return 'Deste bitti.';
      this.hands[seat].push(c);
    }
    this.step = 'discard';
    return null;
  }

  /** Is `seat` allowed to knock while keeping `keep`? */
  knockAllowed(seat: Seat, keep: Card[]): boolean {
    return (
      this.phase === 'playing' &&
      this.knocker === null &&
      this.moves[seat] + 1 >= K_RULES.minKnockMoves &&
      canKnockWith(keep)
    );
  }

  discard(seat: Seat, card: Card, knock = false): string | null {
    if (this.phase !== 'playing') return 'Şu an kart atılmaz.';
    if (seat !== this.turn) return 'Sıra sende değil.';
    if (this.step !== 'discard') return 'Önce kart çekmelisin.';
    const hand = this.hands[seat];
    const i = hand.findIndex((c) => sameCard(c, card));
    if (i < 0) return 'Bu kart elinde yok.';
    const keep = hand.filter((_, j) => j !== i);
    if (knock) {
      if (this.knocker !== null) return 'Bu elde zaten kapatıldı.';
      if (this.moves[seat] + 1 < K_RULES.minKnockMoves)
        return `Kapatmak için en az ${K_RULES.minKnockMoves} hamle yapmış olmalısın.`;
      if (!canKnockWith(keep)) return 'Kapatmak için en az Üçlü gerekir.';
    }
    hand.splice(i, 1);
    this.pile.push(card);
    this.discards.push({ seat, card });
    this.moves[seat]++;
    if (knock) {
      this.knocker = seat;
      this.finalLeft = 3;
    } else if (this.knocker !== null) this.finalLeft--;

    const allDone = SEATS.every((s) => this.moves[s] >= K_RULES.maxMoves);
    if (this.knocker !== null && this.finalLeft === 0) return this.finishRound('knock'), null;
    if (this.knocker === null && allDone) return this.finishRound('moves'), null;
    if (this.deck.length === 0) return this.finishRound('deck'), null;
    this.turn = ((this.turn + 1) % 4) as Seat;
    this.step = 'draw';
    return null;
  }

  // ---------- scoring ----------

  private ctxFor(seat: Seat, extra: { undercut?: boolean; knockWon?: boolean; knockLost?: boolean }) {
    return {
      charms: this.charms[seat],
      levels: this.levels[seat],
      knocked: this.knocker === seat,
      undercut: !!extra.undercut,
      knockWon: !!extra.knockWon,
      knockLost: !!extra.knockLost,
      moves: this.moves[seat],
      fromPile: this.fromPile[seat],
    };
  }

  finishRound(end: KRoundResult['end']): void {
    const k = this.knocker;
    let scored = SEATS.map((s) => scoreHand(this.hands[s], this.ctxFor(s, {})));
    const top = Math.max(...scored.map((x) => x.base));
    const knockWon = k !== null && scored[k].base >= top;
    const undercutters = k !== null && !knockWon ? SEATS.filter((s) => s !== k && scored[s].base === top) : [];
    // recompute with the knock outcome known (Pusu, Gözüpek)
    scored = SEATS.map((s) =>
      scoreHand(
        this.hands[s],
        this.ctxFor(s, { undercut: undercutters.includes(s), knockWon: knockWon && s === k, knockLost: k === s && !knockWon }),
      ),
    );
    const lines: KLine[] = SEATS.map((s) => {
      let factor = 1;
      const notes = [...scored[s].notes];
      if (k === s) factor = knockWon ? K_RULES.knockWin : 0;
      else if (undercutters.includes(s)) factor = K_RULES.undercut;
      let points = Math.round(scored[s].base * factor);
      if (k === s && !knockWon && this.charms[s].includes('gozupek')) {
        points -= 60;
        notes.push('Gözüpek −60');
      }
      return {
        seat: s,
        cards: [...this.hands[s]],
        type: scored[s].type,
        chips: scored[s].chips,
        mult: scored[s].mult,
        xmult: scored[s].xmult,
        base: scored[s].base,
        factor,
        points,
        gold: 0,
        notes,
      };
    });
    lines.forEach((l) => (this.scores[l.seat] += l.points));

    // gold
    const lowest = Math.min(...this.scores);
    for (const l of lines) {
      const s = l.seat;
      let g = K_GOLD.base;
      if (k === s && knockWon) g += K_GOLD.knock;
      if (undercutters.includes(s) || (k === null && scored[s].base === top)) g += K_GOLD.best;
      if (this.scores[s] === lowest && this.scores.filter((x) => x === lowest).length === 1) g += K_GOLD.last;
      const piggy = this.charms[s].includes('kumbara');
      g += Math.min(piggy ? 3 : K_GOLD.interestMax, Math.floor(this.gold[s] / (piggy ? 4 : K_GOLD.interestPer)));
      this.gold[s] += g;
      l.gold = g;
    }

    this.history.push({ round: this.round, knocker: k, undercut: undercutters.length > 0, end, lines });
    if (this.round >= this.totalRounds) {
      this.phase = 'gameOver';
      return;
    }
    this.phase = 'roundEnd';
    for (const s of SEATS) {
      this.rerolls[s] = 0;
      this.rollShop(s);
    }
  }

  // ---------- shop ----------

  private discount(seat: Seat): number {
    return this.charms[seat].includes('tuccar') ? 1 : 0;
  }

  private rollShop(seat: Seat): void {
    const owned = new Set(this.charms[seat]);
    const pool = K_CHARM_IDS.filter((id) => !owned.has(id));
    const picks: KCharmId[] = [];
    while (picks.length < 3 && pool.length) {
      // rares show up less often
      const weights = pool.map((id) => (K_CHARMS[id].rare ? 0.35 : 1));
      let x = this.rng() * weights.reduce((a, b) => a + b, 0);
      let i = 0;
      while (x > weights[i]) x -= weights[i++];
      picks.push(pool.splice(Math.min(i, pool.length - 1), 1)[0]);
    }
    const d = this.discount(seat);
    const lvlPool = K_HANDS.filter((h) => h !== 'high' && this.levels[seat][h] < K_LEVEL_MAX);
    const hand = lvlPool.length ? lvlPool[Math.floor(this.rng() * lvlPool.length)] : null;
    this.shops[seat] = {
      charms: picks.map((charm) => ({ charm, price: Math.max(1, K_CHARMS[charm].price - d) })),
      level: hand ? { hand, price: Math.max(1, kLevelPrice(this.levels[seat][hand]) - d) } : null,
    };
  }

  private shopOpen(seat: Seat): string | null {
    if (this.phase !== 'roundEnd') return 'Dükkân kapalı.';
    if (this.ready[seat]) return 'Hazır dedin, dükkân kapandı.';
    return null;
  }

  rerollCost(seat: Seat): number {
    return Math.max(0, 1 + this.rerolls[seat] - this.discount(seat));
  }

  buyCharm(seat: Seat, index: number): string | null {
    const err = this.shopOpen(seat);
    if (err) return err;
    const offer = this.shops[seat].charms[index];
    if (!offer) return 'Bu tılsım yok.';
    if (this.charms[seat].length >= K_RULES.charmSlots) return `En fazla ${K_RULES.charmSlots} tılsım taşıyabilirsin. Önce birini sat.`;
    if (K_CHARMS[offer.charm].rare && this.charms[seat].some((c) => K_CHARMS[c].rare))
      return 'Nadir tılsımdan sadece bir tane taşıyabilirsin.';
    if (this.gold[seat] < offer.price) return 'Altının yetmiyor.';
    this.gold[seat] -= offer.price;
    this.charms[seat].push(offer.charm);
    this.shops[seat].charms[index] = null;
    return null;
  }

  buyLevel(seat: Seat): string | null {
    const err = this.shopOpen(seat);
    if (err) return err;
    const offer = this.shops[seat].level;
    if (!offer) return 'Seviye teklifi yok.';
    if (this.gold[seat] < offer.price) return 'Altının yetmiyor.';
    this.gold[seat] -= offer.price;
    this.levels[seat][offer.hand]++;
    this.shops[seat].level = null;
    return null;
  }

  sell(seat: Seat, charm: KCharmId): string | null {
    const err = this.shopOpen(seat);
    if (err) return err;
    const i = this.charms[seat].indexOf(charm);
    if (i < 0) return 'Bu tılsım sende yok.';
    this.charms[seat].splice(i, 1);
    this.gold[seat] += kSellPrice(charm);
    return null;
  }

  reroll(seat: Seat): string | null {
    const err = this.shopOpen(seat);
    if (err) return err;
    const cost = this.rerollCost(seat);
    if (this.gold[seat] < cost) return 'Altının yetmiyor.';
    this.gold[seat] -= cost;
    this.rerolls[seat]++;
    this.rollShop(seat);
    return null;
  }

  setReady(seat: Seat): string | null {
    if (this.phase !== 'roundEnd') return 'Dükkân kapalı.';
    this.ready[seat] = true;
    return null;
  }

  get allReady(): boolean {
    return this.ready.every(Boolean);
  }

  nextRound(): void {
    if (this.phase !== 'roundEnd') return;
    this.startRound();
  }

  // ---------- views ----------

  seatView(s: Seat): KSeat {
    return {
      score: this.scores[s],
      gold: this.gold[s],
      charms: [...this.charms[s]],
      levels: { ...this.levels[s] },
      moves: this.moves[s],
      fromPile: this.fromPile[s],
      cardCount: this.hands[s].length,
      ready: this.ready[s],
    };
  }

  shopView(seat: Seat): KShopView | null {
    if (this.phase !== 'roundEnd') return null;
    const sh = this.shops[seat];
    return {
      charms: sh.charms.map((c) => (c ? { ...c } : null)),
      level: sh.level ? { ...sh.level } : null,
      rerollCost: this.rerollCost(seat),
      ready: this.ready[seat],
    };
  }

  peekFor(seat: Seat): { seat: Seat; card: Card } | null {
    const p = this.peeks[seat];
    if (!p || this.phase !== 'playing') return null;
    return this.hands[p.seat].some((c) => sameCard(c, p.card)) ? p : null;
  }

  /** a stable key for the current decision, used for turn timers */
  get moveKey(): string {
    return `${this.round}|${this.phase}|${this.turn}|${this.step}|${this.discards.length}`;
  }

  cardIds(seat: Seat): string[] {
    return this.hands[seat].map(cardId);
  }
}
