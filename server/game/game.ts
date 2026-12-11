import type {
  BagId,
  BidValue,
  BossId,
  Card,
  CharmId,
  CharmState,
  GameEvent,
  GameEventData,
  GameMode,
  HandResult,
  ModifierId,
  Phase,
  PowerId,
  ScoreNote,
  SealId,
  Seat,
  ShopView,
  ZodiacId,
  Suit,
  TrickCard,
} from '../../shared/types';
import { SUITS, sameCard } from '../../shared/cards';
import { deal, legalCards, nextSeat, winningEntry, type RankOf, type Rng } from './rules';
import {
  BOSS_GOLD,
  BOSS_HANDS,
  CHARM_INFO,
  CHARM_POINT_CAP,
  CHARM_SLOTS,
  HUNTER_CUTS,
  INSURANCE_USES,
  POWER_PRICE,
  SNOWBALL_MAX,
  sellPrice,
  ZODIAC_MAX,
  zodiacPrice,
} from '../../shared/arcade';

export const MIN_BID = 5;
export const MAX_BID = 13;
export const FORCED_BID = 4;
export const TOTAL_HANDS = 11;

export const MODIFIERS: ModifierId[] = [
  'double',
  'noTrump',
  'lastTrickBonus',
  'exactBonus',
  'heavyPenalty',
  'golden',
  'bomb',
  'quick',
];
export const CHARMS = Object.keys(CHARM_INFO) as CharmId[];
export const BOSSES: BossId[] = ['silent', 'heavyTrump', 'blind'];
export const SEALS: SealId[] = ['wideShop', 'savings', 'haggle', 'armory', 'treasure'];
export const ZODIACS: ZodiacId[] = ['cut', 'made', 'low'];
/** Kör Masa: cards face down during bidding */
export const BLIND_CARDS = 6;
/** Ağır Koz: tricks played without trump */
export const HEAVY_TRUMP_TRICKS = 3;
export const DICE_CHANCE = 0.25;
export const DICE_POINTS = 2;

/** Starting value of a charm's counter. */
export function charmStart(id: CharmId): number {
  switch (id) {
    case 'snowball':
    case 'warmUp':
    case 'longArm':
      return 1;
    case 'insurance':
      return INSURANCE_USES;
    case 'candle':
      return 3;
    default:
      return 0;
  }
}
export const POWERS: PowerId[] = ['shield', 'scope', 'multiplier', 'swap', 'thief', 'scepter', 'secondChance'];
export const POWER_SLOTS = 2;
export const STREAK_FOR_POWER = 3;
export const LAST_TRICK_BONUS = 3;
export const EXACT_BONUS = 3;
export const GOLDEN_POINTS = 2;
export const GOLDEN_GOLD = 2;
export const BOMB_POINTS = -3;
export const GOLD = { base: 2, made: 3, cut: 1, comebackLast: 2, comebackSecond: 1 };
const EVENT_LOG = 30;

interface Shop {
  charms: ({ charm: CharmId; price: number } | null)[];
  power: { power: PowerId; price: number } | null;
  zodiac: { zodiac: ZodiacId; price: number } | null;
  seals: SealId[] | null;
}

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
  gold = [0, 0, 0, 0];
  charms: CharmState[][] = [[], [], [], []];
  /** golden / bomb card of this hand */
  special: Card | null = null;
  /** match-long reroll count per seat (the price keeps climbing) */
  rerolls = [0, 0, 0, 0];
  shops: (Shop | null)[] = [null, null, null, null];
  shopReady = [false, false, false, false];
  /** per hand: charm points earned during play, and whom the golden / bomb card went to */
  private charmPoints = [0, 0, 0, 0];
  private specialTaker: Seat | null = null;
  /** cards marked with the Asa power this hand */
  scepters: { seat: Seat; card: Card }[] = [];
  /** effective rank: an Asa card is the top of its suit */
  readonly rankOf: RankOf = (c) => (this.scepters.some((x) => sameCard(x.card, c)) ? 15 : c.rank);
  /** boss hand (4th, 8th) replacing the modifier */
  boss: BossId | null = null;
  /** Kör Masa: each seat's face-down cards while bidding */
  hidden: Card[][] = [[], [], [], []];
  bags: BagId[] = ['none', 'none', 'none', 'none'];
  seals: SealId[][] = [[], [], [], []];
  zodiac: Record<ZodiacId, number>[] = [0, 1, 2, 3].map(() => ({ cut: 0, made: 0, low: 0 }));
  /** score each seat started the match with (Savaşçı bag) */
  startScores = [0, 0, 0, 0];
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
      /** force the first hand's boss (tests) */
      boss?: BossId | null;
      bags?: BagId[];
    } = {},
  ) {
    this.rng = opts.rng ?? Math.random;
    this.totalHands = opts.totalHands ?? TOTAL_HANDS;
    this.mode = opts.mode ?? 'classic';
    if (this.arcade) for (const s of [0, 1, 2, 3] as Seat[]) this.applyBag(s, opts.bags?.[s] ?? 'none');
    // startHand() rotates the dealer, so start one seat behind.
    this.dealer = (((opts.dealer ?? 0) + 3) % 4) as Seat;
    this.startHand(opts.hands, opts.modifier, opts.boss);
  }

  private applyBag(seat: Seat, bag: BagId): void {
    this.bags[seat] = bag;
    switch (bag) {
      case 'esnaf':
        this.gold[seat] = 6;
        this.givePower(seat, 'start');
        break;
      case 'kahin':
        this.powers[seat].push('scope');
        this.charms[seat].push({ id: 'sixthSense', value: 0 });
        break;
      case 'savasci':
        this.givePower(seat, 'start');
        this.charms[seat].push({ id: 'cutter', value: 0 });
        this.startScores[seat] = -3;
        this.scores[seat] = -3;
        break;
      case 'kumarbaz': {
        const rares = CHARMS.filter((c) => CHARM_INFO[c].rarity === 'rare');
        const id = rares[Math.floor(this.rng() * rares.length)];
        this.charms[seat].push({ id, value: charmStart(id) });
        break;
      }
      default:
        this.givePower(seat, 'start');
    }
  }

  get arcade(): boolean {
    return this.mode === 'arcade';
  }

  private log(e: GameEventData): void {
    this.events.push({ ...e, id: ++this.eventId });
    if (this.events.length > EVENT_LOG) this.events.shift();
  }

  /** Begin the next hand. Can also be given fixed hands / modifier (for tests). */
  startHand(fixedHands?: Card[][], modifier?: ModifierId | null, boss?: BossId | null): void {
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
    this.charmPoints = [0, 0, 0, 0];
    this.specialTaker = null;
    this.shops = [null, null, null, null];
    this.shopReady = [false, false, false, false];
    // the final hand already doubles everything, so it never rolls "double" on top
    const pool = this.finalHand ? MODIFIERS.filter((m) => m !== 'double') : MODIFIERS;
    this.boss =
      boss !== undefined
        ? boss
        : this.arcade && modifier === undefined && BOSS_HANDS.includes(this.handNo) && this.handNo < this.totalHands
          ? BOSSES[Math.floor(this.rng() * BOSSES.length)]
          : null;
    this.modifier =
      !this.arcade || this.boss
        ? null
        : modifier !== undefined
          ? modifier
          : pool[Math.floor(this.rng() * pool.length)];
    this.hidden = [[], [], [], []];
    if (this.boss === 'blind') {
      for (const s of [0, 1, 2, 3] as Seat[]) {
        const h = [...this.hands[s]];
        for (let i = 0; i < BLIND_CARDS && h.length > 0; i++)
          this.hidden[s].push(h.splice(Math.floor(this.rng() * h.length), 1)[0]);
      }
    }
    this.scepters = [];
    for (const s of [0, 1, 2, 3] as Seat[]) {
      const arm = this.charms[s].find((c) => c.id === 'longArm');
      if (arm) arm.value = 1;
      if (this.has(s, 'sixthSense') && this.arcade) {
        const theirs = this.hands[nextSeat(s)];
        if (theirs.length > 0) this.peeks[s].push({ seat: nextSeat(s), card: theirs[Math.floor(this.rng() * theirs.length)] });
      }
      this.checkHunter(s);
    }
    this.special = null;
    if (this.modifier === 'golden' || this.modifier === 'bomb') {
      const all = this.hands.flat();
      this.special = all[Math.floor(this.rng() * all.length)];
    }
    this.log({ kind: 'deal', handNo: this.handNo, modifier: this.modifier, boss: this.boss });
  }

  /** Trump as it counts right now (Ağır Koz: none for the first tricks). */
  get playTrump(): Suit | null {
    if (this.boss === 'heavyTrump' && this.tricksDone < HEAVY_TRUMP_TRICKS) return null;
    return this.trump;
  }

  get tricksDone(): number {
    return this.tricksWon.reduce((a, b) => a + b, 0);
  }

  /** The cards a seat can see in its own hand (Kör Masa hides some while bidding). */
  visibleHand(seat: Seat): Card[] {
    const hid = this.hidden[seat];
    if (hid.length === 0) return this.hands[seat];
    return this.hands[seat].filter((c) => !hid.some((h) => sameCard(h, c)));
  }

  private isHidden(seat: Seat, card: Card): boolean {
    return this.hidden[seat].some((h) => sameCard(h, card));
  }

  get finalHand(): boolean {
    return this.arcade && this.handNo === this.totalHands;
  }

  has(seat: Seat, charm: CharmId): boolean {
    return this.charms[seat].some((c) => c.id === charm);
  }

  powerSlots(seat: Seat): number {
    return Math.min(3, POWER_SLOTS + (this.has(seat, 'pocket') ? 1 : 0) + (this.seals[seat].includes('armory') ? 1 : 0));
  }

  private streakTarget(seat: Seat): number {
    return this.has(seat, 'streaker') ? 2 : STREAK_FOR_POWER;
  }

  /** Trump counter charm: trumps that are neither played yet nor in this seat's hand. */
  trumpsLeft(seat: Seat): number | null {
    if (!this.has(seat, 'trumpCounter') || !this.trump || this.phase !== 'playing') return null;
    const t = this.trump;
    return 13 - this.played.filter((c) => c.suit === t).length - this.hands[seat].filter((c) => c.suit === t).length;
  }

  private addCharmPoint(seat: Seat, charm: CharmId, n = 1): void {
    this.charmPoints[seat] += n;
    this.log({ kind: 'charm', seat, charm });
  }

  /** Charm points earned so far this hand (before the cap). */
  charmPointsOf(seat: Seat): number {
    return this.charmPoints[seat];
  }

  get firstSpeaker(): Seat {
    return nextSeat(this.dealer);
  }

  /** Smallest bid currently allowed. */
  get minBid(): number {
    return Math.max(MIN_BID, this.highBid + 1);
  }

  /** Pazarlıkçı may open the bidding at 4. */
  minBidFor(seat: Seat): number {
    return this.highBid === 0 && this.has(seat, 'haggler') ? FORCED_BID : this.minBid;
  }

  bid(seat: Seat, value: BidValue): string | null {
    if (this.phase !== 'bidding') return 'Şu an ihale zamanı değil.';
    if (seat !== this.turn) return 'Sıra sizde değil.';
    if (value !== 'pass') {
      const min = this.minBidFor(seat);
      if (!Number.isInteger(value) || value < min || value > MAX_BID) return `İhale ${min} ile ${MAX_BID} arasında olmalı.`;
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
        this.hidden = [[], [], [], []];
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
    this.hidden = [[], [], [], []];
    this.turn = seat; // bid winner leads the first trick
    this.log({ kind: 'trump', seat, suit });
    return null;
  }

  legalFor(seat: Seat, withLongArm = true): Card[] {
    if (this.phase !== 'playing' || seat !== this.turn) return [];
    const arcade = this.arcade;
    return legalCards(this.hands[seat], this.trick, this.playTrump, this.trumpBroken, {
      rankOf: this.rankOf,
      noBeat: arcade && this.has(seat, 'lightStep'),
      earlyTrump: arcade && this.has(seat, 'earlyTrump'),
      free: arcade && withLongArm && this.charms[seat].some((c) => c.id === 'longArm' && c.value > 0),
    });
  }

  private checkHunter(seat: Seat): void {
    const h = this.charms[seat].find((c) => c.id === 'hunter');
    if (h && h.value >= HUNTER_CUTS && this.powers[seat].length < this.powerSlots(seat)) {
      h.value = 0;
      this.givePower(seat, 'hunter');
    }
  }

  play(seat: Seat, card: Card): string | null {
    if (this.phase !== 'playing') return 'Şu an kart oynama zamanı değil.';
    if (seat !== this.turn) return 'Sıra sizde değil.';
    const hand = this.hands[seat];
    const idx = hand.findIndex((c) => sameCard(c, card));
    if (idx < 0) return 'Bu kart elinizde yok.';
    if (!this.legalFor(seat).some((c) => sameCard(c, card))) return this.explainIllegal(seat, card);
    if (this.arcade && !this.legalFor(seat, false).some((c) => sameCard(c, card))) {
      // only Uzun Kol made this card legal: spend it
      const arm = this.charms[seat].find((c) => c.id === 'longArm');
      if (arm) arm.value = 0;
      this.log({ kind: 'charm', seat, charm: 'longArm' });
    }
    const trump = this.playTrump;
    const victim = this.trick.length > 0 ? winningEntry(this.trick, trump, this.rankOf).seat : null;

    const cut = this.trick.length > 0 && card.suit === trump && this.trick[0].card.suit !== trump;
    hand.splice(idx, 1);
    this.trick.push({ seat, card });
    this.played.push(card);
    if (trump && card.suit === trump) this.trumpBroken = true;
    this.log({ kind: 'play', seat, cut });
    if (cut && this.arcade) {
      this.gold[seat] += GOLD.cut;
      if (this.has(seat, 'cutter')) this.addCharmPoint(seat, 'cutter');
      if (this.has(seat, 'raider') && victim !== null && victim !== seat && this.gold[victim] > 0) {
        this.gold[victim]--;
        this.gold[seat]++;
        this.log({ kind: 'charm', seat, charm: 'raider' });
      }
      const hunter = this.charms[seat].find((c) => c.id === 'hunter');
      if (hunter) {
        hunter.value = Math.min(HUNTER_CUTS, hunter.value + 1);
        this.checkHunter(seat);
      }
      if (card.suit === 'D' && this.has(seat, 'diamondMaster')) {
        this.gold[seat] += 2;
        this.log({ kind: 'charm', seat, charm: 'diamondMaster' });
      }
      if (this.zodiac[seat].cut > 0) this.charmPoints[seat] += this.zodiac[seat].cut;
    }

    if (this.trick.length < 4) {
      this.turn = nextSeat(seat);
      return null;
    }

    const winEntry = winningEntry(this.trick, trump, this.rankOf);
    const winner = winEntry.seat;
    this.tricksWon[winner]++;
    if (this.arcade) {
      this.onTrickWon(winner, winEntry.card, trump);
      const sp = this.special;
      if (sp && this.trick.some((t) => sameCard(t.card, sp))) {
        this.specialTaker = winner;
        this.log({ kind: 'special', seat: winner, special: this.modifier === 'bomb' ? 'bomb' : 'golden' });
      }
    }
    this.lastTrick = { cards: this.trick, winner };
    this.trick = [];
    this.turn = winner;
    this.streak = this.streak?.seat === winner ? { seat: winner, count: this.streak.count + 1 } : { seat: winner, count: 1 };
    this.log({ kind: 'trick', seat: winner, streak: this.streak.count });
    if (this.arcade && this.streak.count >= this.streakTarget(winner) && !this.streakRewarded.has(winner)) {
      this.streakRewarded.add(winner);
      this.givePower(winner, 'streak');
    }

    if (this.hands.every((h) => h.length === 0)) this.finishHand();
    return null;
  }

  /** Charms that look at a finished trick, left to right in slot order. */
  private onTrickWon(winner: Seat, card: Card, trump: Suit | null): void {
    const r = card.rank;
    const cards = this.trick.map((t) => t.card);
    const lastTrick = this.hands.every((h) => h.length === 0);
    for (const ch of this.charms[winner]) {
      switch (ch.id) {
        case 'royal':
          if (r >= 11 && r <= 13) this.addCharmPoint(winner, ch.id);
          break;
        case 'lowly':
          if (r <= 6) this.addCharmPoint(winner, ch.id);
          break;
        case 'smallFry':
          if (r <= 10) this.addCharmPoint(winner, ch.id);
          break;
        case 'heartLove':
          if (card.suit === 'H') this.addCharmPoint(winner, ch.id);
          break;
        case 'spadeOath':
          if (card.suit === 'S') this.addCharmPoint(winner, ch.id);
          break;
        case 'clubFox':
          if (card.suit === 'C') this.addCharmPoint(winner, ch.id);
          break;
        case 'family':
          if (cards.every((c) => c.suit === cards[0].suit)) this.addCharmPoint(winner, ch.id);
          break;
        case 'trumpRain':
          if (trump && cards.filter((c) => c.suit === trump).length >= 2) this.addCharmPoint(winner, ch.id);
          break;
        case 'lastAct':
          if (lastTrick) this.addCharmPoint(winner, ch.id, 2);
          break;
        case 'dice':
          if (this.rng() < DICE_CHANCE) this.addCharmPoint(winner, ch.id, DICE_POINTS);
          break;
      }
    }
    if (r <= 6 && this.zodiac[winner].low > 0) this.charmPoints[winner] += this.zodiac[winner].low;
  }

  private explainIllegal(seat: Seat, card: Card): string {
    const hand = this.hands[seat];
    const trump = this.playTrump;
    if (this.trick.length === 0) return 'Koz henüz kırılmadı, kozla el açamazsınız.';
    const lead = this.trick[0].card.suit;
    if (card.suit !== lead && hand.some((c) => c.suit === lead)) return 'Yerdeki renge uymak zorundasınız.';
    if (card.suit !== lead && card.suit !== trump && trump && hand.some((c) => c.suit === trump))
      return 'Elinizde o renk yok, koz atmak zorundasınız.';
    return 'Yerdeki kartı büyütmek zorundasınız.';
  }

  // ---------- powers ----------

  private givePower(seat: Seat, reason: 'start' | 'made' | 'streak' | 'hunter'): void {
    if (this.powers[seat].length >= this.powerSlots(seat)) return;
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
    if (this.boss === 'silent') return 'Sessiz Masa: bu elde kimse güç kullanamaz.';
    if (opts.card && this.isHidden(seat, opts.card)) return 'Kapalı bir kartı seçemezsin.';

    if (power === 'shield' || power === 'multiplier' || power === 'secondChance') {
      if (!this.beforeFirstCard) return 'Bu güç sadece ilk kart atılmadan önce açılabilir.';
      if (this.active[seat].includes(power)) return 'Bu güç bu elde zaten açık.';
      this.active[seat].push(power);
    } else if (power === 'scepter') {
      const card = opts.card;
      const gi = card ? this.hands[seat].findIndex((c) => sameCard(c, card)) : -1;
      if (gi < 0) return 'Asa için elinden bir kart seç.';
      if (card!.rank === 14) return 'As zaten en büyük, başka bir kart seç.';
      if (this.scepters.some((x) => x.seat === seat)) return 'Bu elde zaten bir Asa kullandın.';
      this.scepters.push({ seat, card: this.hands[seat][gi] });
    } else {
      const target = opts.target;
      if (target === undefined || target === seat || ![0, 1, 2, 3].includes(target)) return 'Bir rakip seç.';
      const theirs = this.hands[target];
      if (theirs.length === 0) return 'Bu oyuncunun elinde kart kalmadı.';

      if (power === 'thief') {
        const loot = this.powers[target];
        if (loot.length === 0) return 'Bu oyuncunun çalınacak gücü yok.';
        const stolen = loot.splice(Math.floor(this.rng() * loot.length), 1)[0];
        this.powers[seat].splice(idx, 1);
        this.powers[seat].push(stolen);
        this.log({ kind: 'power', seat, power, target });
        return null;
      }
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

  /**
   * Scoring order (arcade pieces are no-ops in classic):
   *  1. made? (raw tricks; the multiplier only scales points)
   *  2. base points with the multiplier applied to tricks
   *  3. bid modifiers: heavy penalty, exact bonus
   *  4. trick bonuses: last trick, golden, bomb
   *  5. global ×2: "double" modifier or the final hand (never both)
   *  6. charm points, capped, after the ×2 so they don't inflate
   *  7. protection: shield (negative → 0), then insurance (halves)
   *  8. economy: interest, income, comeback gold, snowball growth, power for making it
   */
  private finishHand(): void {
    const bidder = this.highBidder!;
    const bid = this.highBid;
    const notes: ScoreNote[] = [];
    const tricks = this.tricksWon;
    const made = tricks[bidder] >= bid;
    const mult = this.active.map((a) => a.includes('multiplier'));
    mult.forEach((m, i) => m && notes.push({ seat: i as Seat, text: `Çarpan: ${tricks[i]} el ×2` }));

    // İkinci Şans: missed by exactly one → no penalty, no bonuses
    const saved = !made && this.active[bidder].includes('secondChance') && tricks[bidder] === bid - 1;
    if (saved) notes.push({ seat: bidder, text: 'İkinci şans: batmadı' });
    const delta = tricks.map((t, i) => {
      const pts = mult[i] ? t * 2 : t;
      if (i === bidder) return made || saved ? pts : -bid;
      return t > 0 ? pts : -bid;
    });

    if (this.modifier === 'heavyPenalty' && !made && !saved) {
      delta[bidder] = -2 * bid;
      notes.push({ seat: bidder, text: `Ağır ceza: −${2 * bid}` });
    }
    if (this.modifier === 'exactBonus' && tricks[bidder] === bid) {
      delta[bidder] += EXACT_BONUS;
      notes.push({ seat: bidder, text: `Tam isabet +${EXACT_BONUS}` });
    }
    if (this.modifier === 'lastTrickBonus' && this.lastTrick) {
      const w = this.lastTrick.winner;
      delta[w] += LAST_TRICK_BONUS;
      notes.push({ seat: w, text: `Son el bonusu +${LAST_TRICK_BONUS}` });
    }
    const taker = this.specialTaker;
    if (taker !== null && this.modifier === 'golden') {
      delta[taker] += GOLDEN_POINTS;
      notes.push({ seat: taker, text: `Altın kart +${GOLDEN_POINTS}` });
    }
    if (taker !== null && this.modifier === 'bomb') {
      delta[taker] += BOMB_POINTS;
      notes.push({ seat: taker, text: `Bomba ${BOMB_POINTS}` });
    }
    if (this.modifier === 'double' || this.finalHand) {
      for (let i = 0; i < 4; i++) delta[i] *= 2;
      notes.push({ seat: bidder, text: this.finalHand ? 'Final eli: herkes ×2' : 'Çifte puan: herkes ×2' });
    }

    // Isınma looks at the hand before charms: shielded hands don't count as negative
    const nonNeg = delta.map((d, i) => d >= 0 || this.active[i].includes('shield'));
    if (this.arcade) {
      for (const s of [0, 1, 2, 3] as Seat[]) {
        let pts = this.charmPoints[s];
        const fire = (id: CharmId, n: number) => {
          if (n <= 0) return;
          pts += n;
          this.log({ kind: 'charm', seat: s, charm: id });
        };
        for (const ch of this.charms[s]) {
          if (ch.id === 'snowball' && s === bidder && made) fire(ch.id, ch.value);
          if (ch.id === 'candle') fire(ch.id, ch.value);
          if (ch.id === 'purse') fire(ch.id, Math.min(2, Math.floor(this.gold[s] / 5)));
          if (ch.id === 'warmUp' && nonNeg[s]) fire(ch.id, ch.value);
        }
        if (s === bidder && made) pts += this.zodiac[s].made;
        pts = Math.min(pts, CHARM_POINT_CAP);
        if (pts > 0) {
          delta[s] += pts;
          notes.push({ seat: s, text: `Tılsımlar +${pts}` });
        }
      }
    }

    for (const s of [0, 1, 2, 3] as Seat[]) {
      if (this.active[s].includes('shield') && delta[s] < 0) {
        notes.push({ seat: s, text: `Kalkan: ${delta[s]} silindi` });
        delta[s] = 0;
      }
      const ins = this.charms[s].find((c) => c.id === 'insurance');
      if (ins && delta[s] < 0) {
        const half = Math.ceil(delta[s] / 2);
        notes.push({ seat: s, text: `Sigorta: ${delta[s]} → ${half}` });
        delta[s] = half;
        ins.value--;
        if (ins.value <= 0) this.charms[s] = this.charms[s].filter((c) => c !== ins);
      }
    }

    delta.forEach((d, i) => (this.scores[i] += d));
    this.history.push({
      handNo: this.handNo,
      bidder,
      bid,
      trump: this.trump,
      tricks: [...tricks],
      delta,
      forced: this.forced,
      modifier: this.modifier,
      notes,
      made,
      final: this.finalHand || undefined,
      saved: saved || undefined,
    });
    this.log({ kind: 'handEnd', bidder, made });
    if (this.arcade) this.payout(bidder, made, nonNeg);
    this.phase = this.handNo >= this.totalHands ? 'gameOver' : 'handEnd';
    this.turn = bidder;
    if (this.arcade && this.phase === 'handEnd') {
      for (const s of [0, 1, 2, 3] as Seat[]) {
        this.shops[s] = this.rollShop(s);
        if (this.boss) this.shops[s]!.seals = this.rollSeals(s);
      }
    }
  }

  private payout(bidder: Seat, made: boolean, nonNeg: boolean[]): void {
    const income = [0, 0, 0, 0];
    for (const s of [0, 1, 2, 3] as Seat[]) {
      const piggy = this.has(s, 'piggy');
      const cap = (piggy ? 3 : 2) + (this.seals[s].includes('savings') ? 1 : 0);
      income[s] += Math.min(cap, Math.floor(this.gold[s] / (piggy ? 3 : 4)));
      income[s] += GOLD.base;
    }
    if (made) income[bidder] += GOLD.made;
    if (made && this.boss) income[bidder] += BOSS_GOLD;
    if (this.specialTaker !== null && this.modifier === 'golden') income[this.specialTaker] += GOLDEN_GOLD;
    // help whoever is behind
    const distinct = [...new Set(this.scores)].sort((a, b) => a - b);
    if (distinct.length > 1) {
      for (const s of [0, 1, 2, 3] as Seat[]) {
        if (this.scores[s] === distinct[0]) income[s] += GOLD.comebackLast;
        else if (distinct.length > 2 && this.scores[s] === distinct[1]) income[s] += GOLD.comebackSecond;
      }
    }
    for (const s of [0, 1, 2, 3] as Seat[]) {
      this.gold[s] += income[s];
      this.log({ kind: 'gold', seat: s, amount: income[s] });
    }
    const snow = this.charms[bidder].find((c) => c.id === 'snowball');
    if (snow && made) snow.value = Math.min(SNOWBALL_MAX, snow.value + 1);
    for (const s of [0, 1, 2, 3] as Seat[]) {
      for (const ch of this.charms[s]) {
        if (ch.id === 'candle') ch.value--;
        if (ch.id === 'warmUp') ch.value = nonNeg[s] ? Math.min(3, ch.value + 1) : 1;
      }
      this.charms[s] = this.charms[s].filter((c) => !(c.id === 'candle' && c.value <= 0));
    }
    if (made) this.givePower(bidder, 'made');
  }

  // ---------- shop ----------

  private price(seat: Seat, base: number): number {
    return Math.max(1, base - (this.has(seat, 'merchant') ? 1 : 0));
  }

  private rollShop(seat: Seat): Shop {
    const held = new Set(this.charms[seat].map((c) => c.id));
    const pool = CHARMS.filter((c) => !held.has(c));
    const charms: Shop['charms'] = [];
    const count = 3 + (this.seals[seat].includes('wideShop') ? 1 : 0);
    for (let i = 0; i < count && pool.length > 0; i++) {
      const wantRare = this.rng() < 0.25;
      const fit = pool.filter((c) => (CHARM_INFO[c].rarity === 'rare') === wantRare);
      const from = fit.length > 0 ? fit : pool;
      const charm = from[Math.floor(this.rng() * from.length)];
      pool.splice(pool.indexOf(charm), 1);
      charms.push({ charm, price: this.price(seat, CHARM_INFO[charm].price) });
    }
    const power = POWERS[Math.floor(this.rng() * POWERS.length)];
    const zs = ZODIACS.filter((z) => this.zodiac[seat][z] < ZODIAC_MAX);
    const z = zs.length > 0 ? zs[Math.floor(this.rng() * zs.length)] : null;
    return {
      charms,
      power: { power, price: this.price(seat, POWER_PRICE) },
      zodiac: z ? { zodiac: z, price: this.price(seat, zodiacPrice(this.zodiac[seat][z])) } : null,
      seals: null,
    };
  }

  private rollSeals(seat: Seat): SealId[] {
    const pool = SEALS.filter((x) => (x === 'treasure' || !this.seals[seat].includes(x)) && !(x === 'armory' && this.powerSlots(seat) >= 3));
    const out: SealId[] = [];
    while (out.length < 2 && pool.length > 0) out.push(pool.splice(Math.floor(this.rng() * pool.length), 1)[0]);
    return out;
  }

  rerollCost(seat: Seat): number {
    return Math.max(0, 1 + this.rerolls[seat] - (this.seals[seat].includes('haggle') ? 1 : 0));
  }

  shopView(seat: Seat): ShopView | null {
    const shop = this.shops[seat];
    if (!shop || this.phase !== 'handEnd') return null;
    return {
      charms: shop.charms.map((o) => (o ? { ...o } : null)),
      power: shop.power ? { ...shop.power } : null,
      zodiac: shop.zodiac ? { ...shop.zodiac } : null,
      seals: shop.seals ? [...shop.seals] : null,
      rerollCost: this.rerollCost(seat),
      ready: this.shopReady[seat],
    };
  }

  private shopGuard(seat: Seat): Shop | string {
    const shop = this.shops[seat];
    if (!this.arcade || this.phase !== 'handEnd' || !shop) return 'Market şu an kapalı.';
    if (this.shopReady[seat]) return 'Hazır dedin, market kapandı.';
    return shop;
  }

  buyCharm(seat: Seat, index: number): string | null {
    const shop = this.shopGuard(seat);
    if (typeof shop === 'string') return shop;
    const offer = shop.charms[index];
    if (!offer) return 'Bu tılsım artık yok.';
    if (this.charms[seat].length >= CHARM_SLOTS) return 'Tılsım yerin dolu, önce birini sat.';
    if (this.has(seat, offer.charm)) return 'Bu tılsım zaten sende.';
    if (this.gold[seat] < offer.price) return 'Altının yetmiyor.';
    this.gold[seat] -= offer.price;
    this.charms[seat].push({ id: offer.charm, value: charmStart(offer.charm) });
    shop.charms[index] = null;
    // Tüccar makes everything left in the shop cheaper right away
    if (offer.charm === 'merchant') {
      shop.charms.forEach((o) => o && (o.price = this.price(seat, CHARM_INFO[o.charm].price)));
      if (shop.power) shop.power.price = this.price(seat, POWER_PRICE);
      if (shop.zodiac) shop.zodiac.price = this.price(seat, zodiacPrice(this.zodiac[seat][shop.zodiac.zodiac]));
    }
    return null;
  }

  buyZodiac(seat: Seat): string | null {
    const shop = this.shopGuard(seat);
    if (typeof shop === 'string') return shop;
    const offer = shop.zodiac;
    if (!offer) return 'Bu burç artık yok.';
    if (this.zodiac[seat][offer.zodiac] >= ZODIAC_MAX) return 'Bu burç en üst seviyede.';
    if (this.gold[seat] < offer.price) return 'Altının yetmiyor.';
    this.gold[seat] -= offer.price;
    this.zodiac[seat][offer.zodiac]++;
    shop.zodiac = null;
    return null;
  }

  pickSeal(seat: Seat, seal: SealId): string | null {
    const shop = this.shopGuard(seat);
    if (typeof shop === 'string') return shop;
    if (!shop.seals || !shop.seals.includes(seal)) return 'Bu mühür seçilemez.';
    if (seal === 'treasure') this.gold[seat] += 6;
    else this.seals[seat].push(seal);
    shop.seals = null;
    return null;
  }

  buyPower(seat: Seat): string | null {
    const shop = this.shopGuard(seat);
    if (typeof shop === 'string') return shop;
    const offer = shop.power;
    if (!offer) return 'Bu güç artık yok.';
    if (this.powers[seat].length >= this.powerSlots(seat)) return 'Güç yerin dolu.';
    if (this.gold[seat] < offer.price) return 'Altının yetmiyor.';
    this.gold[seat] -= offer.price;
    this.powers[seat].push(offer.power);
    shop.power = null;
    return null;
  }

  sellCharm(seat: Seat, charm: CharmId): string | null {
    const shop = this.shopGuard(seat);
    if (typeof shop === 'string') return shop;
    if (!this.has(seat, charm)) return 'Bu tılsım sende yok.';
    if (charm === 'pocket' && this.powers[seat].length > Math.min(3, POWER_SLOTS + (this.seals[seat].includes('armory') ? 1 : 0))) return 'Önce bir gücünü kullan, sonra Geniş Cep\'i sat.';
    this.charms[seat] = this.charms[seat].filter((c) => c.id !== charm);
    this.gold[seat] += sellPrice(charm);
    if (charm === 'merchant') {
      shop.charms.forEach((o) => o && (o.price = this.price(seat, CHARM_INFO[o.charm].price)));
      if (shop.power) shop.power.price = this.price(seat, POWER_PRICE);
    }
    return null;
  }

  reroll(seat: Seat): string | null {
    const shop = this.shopGuard(seat);
    if (typeof shop === 'string') return shop;
    const cost = this.rerollCost(seat);
    if (this.gold[seat] < cost) return 'Altının yetmiyor.';
    this.gold[seat] -= cost;
    this.rerolls[seat]++;
    this.shops[seat] = this.rollShop(seat);
    return null;
  }

  setReady(seat: Seat): string | null {
    if (!this.arcade || this.phase !== 'handEnd') return 'Market şu an kapalı.';
    this.shopReady[seat] = true;
    return null;
  }

  get allReady(): boolean {
    return this.shopReady.every(Boolean);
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
