import type { BidValue, Card, HandResult, Phase, Seat, Suit, TrickCard } from '../../shared/types';
import { SUITS, sameCard } from '../../shared/cards';
import { deal, legalCards, nextSeat, scoreHand, winningEntry, type Rng } from './rules';

export const MIN_BID = 5;
export const MAX_BID = 13;
export const FORCED_BID = 4;
export const TOTAL_HANDS = 11;

export type GamePhase = Exclude<Phase, 'lobby'>;

/**
 * Pure game state machine. No timers, no networking.
 * Every action returns null on success or a Turkish error message.
 */
export class Game {
  phase: GamePhase = 'bidding';
  handNo = 0;
  readonly totalHands: number;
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
  private rng: Rng;

  constructor(opts: { dealer?: Seat; rng?: Rng; totalHands?: number; hands?: Card[][] } = {}) {
    this.rng = opts.rng ?? Math.random;
    this.totalHands = opts.totalHands ?? TOTAL_HANDS;
    // startHand() rotates the dealer, so start one seat behind.
    this.dealer = (((opts.dealer ?? 0) + 3) % 4) as Seat;
    this.startHand(opts.hands);
  }

  /** Begin the next hand. Can also be given fixed hands (for tests). */
  startHand(fixedHands?: Card[][]): void {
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

    // Single round: everybody speaks once.
    if (this.bids.every((b) => b !== null)) {
      if (this.highBidder === null) {
        this.forced = true;
        this.highBidder = this.firstSpeaker;
        this.highBid = FORCED_BID;
      }
      this.phase = 'trump';
      this.turn = this.highBidder;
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
    return null;
  }

  legalFor(seat: Seat): Card[] {
    if (this.phase !== 'playing' || seat !== this.turn || !this.trump) return [];
    return legalCards(this.hands[seat], this.trick, this.trump, this.trumpBroken);
  }

  play(seat: Seat, card: Card): string | null {
    if (this.phase !== 'playing' || !this.trump) return 'Şu an kart oynama zamanı değil.';
    if (seat !== this.turn) return 'Sıra sizde değil.';
    const hand = this.hands[seat];
    const idx = hand.findIndex((c) => sameCard(c, card));
    if (idx < 0) return 'Bu kart elinizde yok.';
    if (!this.legalFor(seat).some((c) => sameCard(c, card))) return this.explainIllegal(seat, card);

    hand.splice(idx, 1);
    this.trick.push({ seat, card });
    this.played.push(card);
    if (card.suit === this.trump) this.trumpBroken = true;

    if (this.trick.length < 4) {
      this.turn = nextSeat(seat);
      return null;
    }

    const winner = winningEntry(this.trick, this.trump).seat;
    this.tricksWon[winner]++;
    this.lastTrick = { cards: this.trick, winner };
    this.trick = [];
    this.turn = winner;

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

  private finishHand(): void {
    const bidder = this.highBidder!;
    const delta = scoreHand(this.tricksWon, bidder, this.highBid);
    delta.forEach((d, i) => (this.scores[i] += d));
    this.history.push({
      handNo: this.handNo,
      bidder,
      bid: this.highBid,
      trump: this.trump!,
      tricks: [...this.tricksWon],
      delta,
      forced: this.forced,
    });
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
