import type { KomboAction, KomboView } from './kombo';
export type Suit = 'S' | 'H' | 'D' | 'C';
/** 2..14 (11=J, 12=Q, 13=K, 14=A) */
export type Rank = number;
export interface Card {
  suit: Suit;
  rank: Rank;
}
export type Seat = 0 | 1 | 2 | 3;
export type BidValue = number | 'pass';

export type Phase = 'lobby' | 'bidding' | 'trump' | 'playing' | 'handEnd' | 'gameOver';

export interface TrickCard {
  seat: Seat;
  card: Card;
}

export type GameMode = 'classic' | 'arcade' | 'kombo';

/** Arcade: one random rule per hand. */
export type ModifierId =
  | 'double'
  | 'noTrump'
  | 'lastTrickBonus'
  | 'exactBonus'
  | 'heavyPenalty'
  | 'golden'
  | 'bomb'
  | 'quick';

/** Arcade: match-long passive charms bought in the shop between hands. */
export type CharmId =
  | 'royal'
  | 'lowly'
  | 'cutter'
  | 'merchant'
  | 'piggy'
  | 'snowball'
  | 'insurance'
  | 'pocket'
  | 'streaker'
  | 'trumpCounter'
  | 'lightStep'
  | 'earlyTrump'
  | 'longArm'
  | 'haggler'
  | 'sixthSense'
  | 'hunter'
  | 'raider'
  | 'heartLove'
  | 'spadeOath'
  | 'clubFox'
  | 'diamondMaster'
  | 'smallFry'
  | 'family'
  | 'trumpRain'
  | 'lastAct'
  | 'candle'
  | 'purse'
  | 'warmUp'
  | 'dice';

/** Arcade boss hands (4th and 8th hand) replace the modifier. */
export type BossId = 'silent' | 'heavyTrump' | 'blind';

/** Arcade: permanent upgrades, one picked for free after each boss hand. */
export type SealId = 'wideShop' | 'savings' | 'haggle' | 'armory' | 'treasure';

/** Arcade: permanent per-player levels bought as zodiac cards. */
export type ZodiacId = 'cut' | 'made' | 'low';

/** Arcade: chosen in the lobby. */
export type BagId = 'none' | 'esnaf' | 'kahin' | 'savasci' | 'kumarbaz';

export interface CharmState {
  id: CharmId;
  /** snowball: current payout, insurance: uses left, longArm: 1 = unused this hand, hunter: cuts counted */
  value: number;
}

export interface ShopOffer {
  charm: CharmId;
  price: number;
}

/** Private: my own shop between two hands. */
export interface ShopView {
  /** null once bought */
  charms: (ShopOffer | null)[];
  power: { power: PowerId; price: number } | null;
  zodiac: { zodiac: ZodiacId; price: number } | null;
  /** after a boss hand: pick one of these for free */
  seals: SealId[] | null;
  rerollCost: number;
  ready: boolean;
}

/** Arcade: single-use power cards, 2 slots per player. */
export type PowerId = 'shield' | 'scope' | 'multiplier' | 'swap' | 'thief' | 'scepter' | 'secondChance';

/** Public things that happened, used by clients for sounds and effects. */
export type GameEventData =
  | { kind: 'deal'; handNo: number; modifier: ModifierId | null; boss?: BossId | null }
  | { kind: 'bid'; seat: Seat; value: BidValue }
  | { kind: 'trump'; seat: Seat; suit: Suit | null }
  | { kind: 'play'; seat: Seat; cut: boolean }
  | { kind: 'trick'; seat: Seat; streak: number }
  | { kind: 'handEnd'; bidder: Seat; made: boolean }
  | { kind: 'power'; seat: Seat; power: PowerId; target?: Seat }
  | { kind: 'powerGained'; seat: Seat; power: PowerId; reason: 'start' | 'made' | 'streak' | 'hunter' }
  | { kind: 'timeout'; seat: Seat }
  | { kind: 'charm'; seat: Seat; charm: CharmId }
  | { kind: 'special'; seat: Seat; special: 'golden' | 'bomb' }
  | { kind: 'gold'; seat: Seat; amount: number };
export type GameEvent = GameEventData & { id: number };

export interface ScoreNote {
  seat: Seat;
  /** Turkish label, e.g. "Tam isabet +3" */
  text: string;
}

export interface HandResult {
  handNo: number;
  bidder: Seat;
  bid: number;
  /** null in a no-trump hand */
  trump: Suit | null;
  tricks: number[];
  delta: number[];
  /** true when everyone passed and the first speaker was forced to 4 */
  forced: boolean;
  modifier?: ModifierId | null;
  notes?: ScoreNote[];
  /** arcade: hand 11, points ×2 */
  final?: boolean;
  /** arcade: missed by one, rescued by İkinci Şans */
  saved?: boolean;
  /** did the bidder make it (raw tricks, the multiplier only scales points) */
  made?: boolean;
}

export interface SeatView {
  name: string | null;
  isBot: boolean;
  /** human seat currently played by a bot because the player disconnected */
  botStandIn: boolean;
  connected: boolean;
  cardCount: number;
  bid: BidValue | null;
  tricks: number;
  score: number;
  /** arcade: power cards in hand (public) */
  powers: PowerId[];
  /** arcade: powers already active this hand (shield, multiplier) */
  active: PowerId[];
  /** arcade: gold and charms are public */
  gold: number;
  charms: CharmState[];
  /** arcade: done shopping */
  ready: boolean;
  /** player asked a bot to play for them while they watch */
  auto: boolean;
  /** arcade: public progression */
  bag: BagId;
  seals: SealId[];
  zodiac: Record<ZodiacId, number>;
  /** charm points earned so far this hand (capped at the end) */
  charmPts: number;
}

export interface PlayerView {
  code: string;
  mySeat: Seat;
  hostSeat: Seat | null;
  phase: Phase;
  seats: SeatView[];
  hand: Card[];
  /** ids of cards I may legally play right now (empty if not my turn) */
  legal: string[];
  dealer: Seat;
  turn: Seat | null;
  highBid: number;
  highBidder: Seat | null;
  minBid: number;
  trump: Suit | null;
  trumpBroken: boolean;
  trick: TrickCard[];
  lastTrick: { cards: TrickCard[]; winner: Seat } | null;
  handNo: number;
  totalHands: number;
  history: HandResult[];
  mode: GameMode;
  modifier: ModifierId | null;
  /** consecutive tricks won in this hand by the last trick's winner */
  streak: { seat: Seat; count: number } | null;
  /** last few public events (ids only grow) */
  events: GameEvent[];
  /** private: cards I spotted with the scope power, still in that player's hand */
  peeks: { seat: Seat; card: Card }[];
  /** arcade: ms left for the current turn when this view was sent, null when no timer */
  turnMsLeft: number | null;
  turnMsTotal: number;
  /** arcade: the golden / bomb card of this hand (who holds it stays secret) */
  special: Card | null;
  /** arcade: last hand, all points ×2 */
  finalHand: boolean;
  /** arcade: my shop between hands, null when closed */
  shop: ShopView | null;
  shopMsLeft: number | null;
  shopMsTotal: number;
  /** trump counter charm: trumps neither played nor in my hand */
  trumpsLeft: number | null;
  /** my card marked with Asa this hand (private until played) */
  scepter: Card | null;
  /** ids of Asa cards already played this hand (public) */
  sceptersPlayed: string[];
  /** arcade boss hand (replaces the modifier) */
  boss: BossId | null;
  /** Kör Masa: how many of my own cards are face down right now */
  hiddenCards: number;
  /** Ağır Koz: tricks left before trump counts (0 = normal) */
  noTrumpTricksLeft: number;
  /** Kombo mode state (null in Batak modes) */
  kombo: KomboView | null;
}

export interface ChatMessage {
  id: number;
  seat: Seat;
  name: string;
  text: string;
  /** server time, ms */
  ts: number;
}

export const CHAT_MAX_LENGTH = 200;

export interface Ack {
  ok: boolean;
  error?: string;
  code?: string;
}

export interface ClientToServer {
  createRoom: (p: { name: string; token: string }, ack: (r: Ack) => void) => void;
  joinRoom: (p: { code: string; name: string; token: string }, ack: (r: Ack) => void) => void;
  leaveRoom: () => void;
  addBot: (p: { seat: Seat }) => void;
  removeBot: (p: { seat: Seat }) => void;
  startGame: (ack: (r: Ack) => void) => void;
  bid: (p: { value: BidValue }, ack: (r: Ack) => void) => void;
  chooseTrump: (p: { suit: Suit }, ack: (r: Ack) => void) => void;
  playCard: (p: { card: string }, ack: (r: Ack) => void) => void;
  newMatch: () => void;
  setMode: (p: { mode: GameMode }) => void;
  setAuto: (p: { on: boolean }) => void;
  setBag: (p: { bag: BagId }) => void;
  usePower: (p: { power: PowerId; target?: Seat; card?: string }, ack: (r: Ack) => void) => void;
  chat: (p: { text: string }, ack: (r: Ack) => void) => void;
  kombo: (p: KomboAction, ack: (r: Ack) => void) => void;
  shop: (
    p: ShopAction,
    ack: (r: Ack) => void,
  ) => void;
}

export type ShopAction =
  | { action: 'buyCharm'; index: number }
  | { action: 'buyPower' }
  | { action: 'buyZodiac' }
  | { action: 'seal'; seal: SealId }
  | { action: 'sell'; charm: CharmId }
  | { action: 'reroll' }
  | { action: 'ready' };

export interface ServerToClient {
  state: (v: PlayerView) => void;
  kicked: (reason: string) => void;
  chat: (m: ChatMessage) => void;
  /** sent on every (re)join so a reloaded page sees recent messages */
  chatHistory: (m: ChatMessage[]) => void;
}
