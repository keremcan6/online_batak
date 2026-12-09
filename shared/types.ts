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

export interface HandResult {
  handNo: number;
  bidder: Seat;
  bid: number;
  trump: Suit;
  tricks: number[];
  delta: number[];
  /** true when everyone passed and the first speaker was forced to 4 */
  forced: boolean;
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
  chat: (p: { text: string }, ack: (r: Ack) => void) => void;
}

export interface ServerToClient {
  state: (v: PlayerView) => void;
  kicked: (reason: string) => void;
  chat: (m: ChatMessage) => void;
  /** sent on every (re)join so a reloaded page sees recent messages */
  chatHistory: (m: ChatMessage[]) => void;
}
