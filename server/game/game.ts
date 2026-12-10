import type {
  BidValue,
  Card,
  GameEvent,
  GameEventData,
  GameMode,
  HandResult,
  ModifierId,
  Phase,
  PowerId,
  ScoreNote,
  Seat,
  Suit,
  TrickCard,
} from '../../shared/types';
import { SUITS, sameCard } from '../../shared/cards';
import { deal, legalCards, nextSeat, scoreHand, winningEntry, type Rng } from './rules';

export const MIN_BID = 5;
export const MAX_BID = 13;
export const FORCED_BID = 4;
export const TOTAL_HANDS = 11;

export const MODIFIERS: ModifierId[] = ['double', 'noTrump', 'lastTrickBonus', 'exactBonus', 'heavyPenalty'];
export const POWERS: PowerId[] = ['shield', 'scope', 'multiplier', 'swap'];
export const POWER_SLOTS = 2;
export const STREAK_FOR_POWER = 3;
export const LAST_TRICK_BONUS = 3;
export const EXACT_BONUS = 3;
const EVENT_LOG = 30;

export type GamePhase = Exclude<Phase, 'lobby'>;

/**
 * Pure game state machine. No timers, no networking.
 * Every action returns null on success or a Turkish error message.
 */
export class Game {
  phase: GamePhase = 'bidding';
  handNo = 0;
  readonly totalHands: number;
  readonly mode: GameMode;
  dealer: Seat;
  hands: Card[][] = [[], [], [], []];
  bids: (BidValue | null)[] = [null, null, null, null];
  turn: Seat = 0;
  highBid = 0;
  highBidder: Seat | null = null;
  forced = false;
  trump: Suit | null = null;
  trumpBroken = false;
  trick: TrickCard[] = [];
  lastTrick: { cards: TrickCard[]; winner: Seat } | null = null;
  tricksWon = [0, 0, 0, 0];
  /** every card played so far in this hand (used by bots) */
  played: Card[] = [];
  scores = [0, 0, 0, 0];
  history: HandResult[] = [];

  // ----- arcade -----
  modifier: ModifierId | null = null;
  streak: { seat: Seat; count: number } | null = null;
  powers: PowerId[][] = [[], [], [], []];
  /** shield / multiplier switched on for the current hand */
  active: PowerId[][] = [[], [], [], []];
  /** cards each seat has spotted with the scope power (private) */
  peeks: { seat: Seat; card: Card }[][] = [[], [], [], []];
  private streakRewarded = new Set<Seat>();
  events: GameEvent[] = [];
  private eventId = 0;
  private rng: Rng;

  constructor(
    opts: {
      dealer?: Seat;
      rng?: Rng;
      totalHands?: number;
      hands?: Card[][];
      mode?: GameMode;
      /** force the first hand's modifier (tests) */
      modifier?: ModifierId | null;
    } = {},
  ) {
    this.rng = opts.rng ?? Math.random;
    this.totalHands = opts.totalHands ?? TOTAL_HANDS;
    this.mode = opts.mode ?? 'classic';
    if (this.arcade) for (const s of [0, 1, 2, 3] as Seat[]) this.givePower(s, 'start');
    // startHand() rotates the dealer, so start one seat behind.
    this.dealer = (((opts.dealer ?? 0) + 3) % 4) as Seat;
    this.startHand(opts.hands, opts.modifier);
  }

  get arcade(): boolean {
    return this.mode === 'arcade';
  }

  private log(e: GameEventData): void {
    this.events.push({ ...e, id: ++this.eventId });
    if (this.events.length > EVENT_LOG) this.events.shift();
  }

  /** Begin the next hand. Can also be given fixed hands / modifier (for tests). */
  startHand(fixedHands?: Card[][], modifier?: ModifierId | null): void {
    this.handNo++;
    this.dealer = nextSeat(this.dealer);
    this.hands = fixedHands ? fixedHands.map((h) => [...h]) : deal(this.dealer, this.rng);
    this.bids = [null, null, null, null];
    this.turn = nextSeat(this.dealer);
    this.highBid = 0;
    this.highBidder = null;
    this.forced = false;
    this.trump = null;
    this.trumpBroken = false;
    this.trick = [];
    this.lastTrick = null;
    this.tricksWon = [0, 0, 0, 0];
    this.played = [];
    this.phase = 'bidding';
    this.streak = null;
    this.streakRewarded.clear();
    this.active = [[], [], [], []];
    this.peeks = [[], [], [], []];
    this.modifier = !this.arcade
      ? null
      : modifier !== undefined
        ? modifier
        : MODIFIERS[Math.floor(this.rng() * MODIFIERS.length)];
    this.log({ kind: 'deal', handNo: this.handNo, modifier: this.modifier });
  }

  get firstSpeaker(): Seat {
    return nextSeat(this.dealer);
  }

  /** Smallest bid currently allowed. */
  get minBid(): number {
    return Math.max(MIN_BID, this.highBid + 1);
  }

  bid(seat: Seat, value: BidValue): string | null {
    if (this.phase !== 'bidding') return 'Şu an ihale zamanı değil.';
    if (seat !== this.turn) return 'Sıra sizde değil.';
    if (value !== 'pass') {
      if (!Number.isInteger(value) || value < this.minBid || value > MAX_BID)
        return `İhale ${this.minBid} ile ${MAX_BID} arasında olmalı.`;
      this.highBid = value;
      this.highBidder = seat;
    }
    this.bids[seat] = value;
    this.log({ kind: 'bid', seat, value });

    // Single round: everybody speaks once.
    if (this.bids.every((b) => b !== null)) {
      if (this.highBidder === null) {
        this.forced = true;
        this.highBidder = this.firstSpeaker;
        this.highBid = FORCED_BID;
      }
      this.turn = this.highBidder;
      if (this.modifier === 'noTrump') {
        // no trump to choose: the bidder leads right away
        this.phase = 'playing';
        this.log({ kind: 'trump', seat: this.highBidder, suit: null });
      } else {
        this.phase = 'trump';
      }
    } else {
      this.turn = nextSeat(this.turn);
    }
    return null;
  }

  chooseTrump(seat: Seat, suit: Suit): string | null {
    if (this.phase !== 'trump') return 'Şu an koz seçme zamanı değil.';
    if (seat !== this.highBidder) return 'Kozu ihaleyi alan seçer.';
    if (!SUITS.includes(suit)) return 'Geçersiz renk.';
    this.trump = suit;
    this.phase = 'playing';
    this.turn = seat; // bid winner leads the first trick
    this.log({ kind: 'trump', seat, suit });
    return null;
  }

  legalFor(seat: Seat): Card[] {
    if (this.phase !== 'playing' || seat !== this.turn) return [];
    return legalCards(this.hands[seat], this.trick, this.trump, this.trumpBroken);
  }

  play(seat: Seat, card: Card): string | null {
    if (this.phase !== 'playing') return 'Şu an kart oynama zamanı değil.';
    if (seat !== this.turn) return 'Sıra sizde değil.';
    const hand = this.hands[seat];
    const idx = hand.findIndex((c) => sameCard(c, card));
    if (idx < 0) return 'Bu kart elinizde yok.';
    if (!this.legalFor(seat).some((c) => sameCard(c, card))) return this.explainIllegal(seat, card);

    const cut = this.trick.length > 0 && card.suit === this.trump && this.trick[0].card.suit !== this.trump;
    hand.splice(idx, 1);
    this.trick.push({ seat, card });
    this.played.push(card);
    if (card.suit === this.trump) this.trumpBroken = true;
    this.log({ kind: 'play', seat, cut });

    if (this.trick.length < 4) {
      this.turn = nextSeat(seat);
      return null;
    }

    const winner = winningEntry(this.trick, this.trump).seat;
    this.tricksWon[winner]++;
    this.lastTrick = { cards: this.trick, winner };
    this.trick = [];
    this.turn = winner;
    this.streak = this.streak?.seat === winner ? { seat: winner, count: this.streak.count + 1 } : { seat: winner, count: 1 };
    this.log({ kind: 'trick', seat: winner, streak: this.streak.count });
    if (this.arcade && this.streak.count >= STREAK_FOR_POWER && !this.streakRewarded.has(winner)) {
      this.streakRewarded.add(winner);
      this.givePower(winner, 'streak');
    }

    if (this.hands.every((h) => h.length === 0)) this.finishHand();
    return null;
  }

  private explainIllegal(seat: Seat, card: Card): string {
    const hand = this.hands[seat];
    if (this.trick.length === 0) return 'Koz henüz kırılmadı, kozla el açamazsınız.';
    const lead = this.trick[0].card.suit;
    if (card.suit !== lead && hand.some((c) => c.suit === lead)) return 'Yerdeki renge uymak zorundasınız.';
    if (card.suit !== lead && card.suit !== this.trump && hand.some((c) => c.suit === this.trump))
      return 'Elinizde o renk yok, koz atmak zorundasınız.';
    return 'Yerdeki kartı büyütmek zorundasınız.';
  }

  // ---------- powers ----------

  private givePower(seat: Seat, reason: 'start' | 'made' | 'streak'): void {
    if (this.powers[seat].length >= POWER_SLOTS) return;
    const power = POWERS[Math.floor(this.rng() * POWERS.length)];
    this.powers[seat].push(power);
    this.log({ kind: 'powerGained', seat, power, reason });
  }

  /** Shield and multiplier must be switched on before the first card of the hand. */
  get beforeFirstCard(): boolean {
    return this.phase === 'bidding' || this.phase === 'trump' || (this.phase === 'playing' && this.played.length === 0);
  }

  usePower(seat: Seat, power: PowerId, opts: { target?: Seat; card?: Card } = {}): string | null {
    if (!this.arcade) return 'Güçler sadece Arcade modunda var.';
    if (!['bidding', 'trump', 'playing'].includes(this.phase)) return 'Şu an güç kullanılamaz.';
    const idx = this.powers[seat].indexOf(power);
    if (idx < 0) return 'Bu güç sende yok.';

    if (power === 'shield' || power === 'multiplier') {
      if (!this.beforeFirstCard) return 'Bu güç sadece ilk kart atılmadan önce açılabilir.';
      if (this.active[seat].includes(power)) return 'Bu güç bu elde zaten açık.';
      this.active[seat].push(power);
    } else {
      const target = opts.target;
      if (target === undefined || target === seat || ![0, 1, 2, 3].includes(target)) return 'Bir rakip seç.';
      const theirs = this.hands[target];
      if (theirs.length === 0) return 'Bu oyuncunun elinde kart kalmadı.';

      if (power === 'scope') {
        const unseen = theirs.filter((c) => !this.peeks[seat].some((p) => p.seat === target && sameCard(p.card, c)));
        if (unseen.length === 0) return 'Bu oyuncunun bütün kartlarını zaten gördün.';
        const card = unseen[Math.floor(this.rng() * unseen.length)];
        this.peeks[seat].push({ seat: target, card });
      } else {
        const give = opts.card;
        const mine = this.hands[seat];
        const gi = give ? mine.findIndex((c) => sameCard(c, give)) : -1;
        if (gi < 0) return 'Vereceğin kartı seç.';
        const ti = Math.floor(this.rng() * theirs.length);
        const got = theirs[ti];
        theirs[ti] = mine[gi];
        mine[gi] = got;
      }
    }
    this.powers[seat].splice(idx, 1);
    this.log({ kind: 'power', seat, power, target: opts.target });
    return null;
  }

  /** Room calls this when a human ran out of time and a bot moved for them. */
  logTimeout(seat: Seat): void {
    this.log({ kind: 'timeout', seat });
  }

  // ---------- scoring ----------

  private finishHand(): void {
    const bidder = this.highBidder!;
    const bid = this.highBid;
    const notes: ScoreNote[] = [];
    const mult = this.active.map((a) => a.includes('multiplier'));
    const eff = this.tricksWon.map((t, i) => (mult[i] ? t * 2 : t));
    mult.forEach((m, i) => m && notes.push({ seat: i as Seat, text: `Çarpan: ${this.tricksWon[i]} el ×2` }));

    const delta = scoreHand(eff, bidder, bid);
    const made = eff[bidder] >= bid;

    if (this.modifier === 'heavyPenalty' && !made) {
      delta[bidder] = -2 * bid;
      notes.push({ seat: bidder, text: `Ağır ceza: −${2 * bid}` });
    }
    if (this.modifier === 'exactBonus' && eff[bidder] === bid) {
      delta[bidder] += EXACT_BONUS;
      notes.push({ seat: bidder, text: `Tam isabet +${EXACT_BONUS}` });
    }
    if (this.modifier === 'lastTrickBonus' && this.lastTrick) {
      const w = this.lastTrick.winner;
      delta[w] += LAST_TRICK_BONUS;
      notes.push({ seat: w, text: `Son el bonusu +${LAST_TRICK_BONUS}` });
    }
    if (this.modifier === 'double') {
      for (let i = 0; i < 4; i++) delta[i] *= 2;
      notes.push({ seat: bidder, text: 'Çifte puan: herkes ×2' });
    }
    for (let i = 0; i < 4; i++) {
      if (this.active[i].includes('shield') && delta[i] < 0) {
        notes.push({ seat: i as Seat, text: `Kalkan: ${delta[i]} silindi` });
        delta[i] = 0;
      }
    }

    delta.forEach((d, i) => (this.scores[i] += d));
    this.history.push({
      handNo: this.handNo,
      bidder,
      bid,
      trump: this.trump,
      tricks: [...this.tricksWon],
      delta,
      forced: this.forced,
      modifier: this.modifier,
      notes,
      made,
    });
    this.log({ kind: 'handEnd', bidder, made });
    if (this.arcade && made) this.givePower(bidder, 'made');
    this.phase = this.handNo >= this.totalHands ? 'gameOver' : 'handEnd';
    this.turn = bidder;
  }

  nextHand(): string | null {
    if (this.phase !== 'handEnd') return 'El henüz bitmedi.';
    this.startHand();
    return null;
  }

  /** Seats with the highest total score (more than one on a tie). */
  winners(): Seat[] {
    const max = Math.max(...this.scores);
    return ([0, 1, 2, 3] as Seat[]).filter((s) => this.scores[s] === max);
  }
}
