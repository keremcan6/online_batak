import type { Server, Socket } from 'socket.io';
import { CHAT_MAX_LENGTH, type Ack, type ChatMessage, type ClientToServer, type PlayerView, type Seat, type ServerToClient } from '../shared/types';
import { cardId } from '../shared/cards';
import { Game, MAX_BID } from './game/game';
import { botBid, botPlay, chooseTrumpSuit } from './game/bot';

export type IO = Server<ClientToServer, ServerToClient>;
export type Sock = Socket<ClientToServer, ServerToClient>;

export const TIMINGS = {
  /** how long a disconnected player's seat waits before a bot takes over */
  reconnectGrace: 60_000,
  botThink: 700,
  /** extra pause after a trick completes so people can see it */
  afterTrick: 1_400,
  /** pause on the hand summary before the next deal */
  handEnd: 7_000,
  /** delete a room after it has had no connected humans for this long */
  emptyRoom: 15 * 60_000,
};
// Speed everything up for local testing: BATAK_FAST=1 npm start
if (process.env.BATAK_FAST) Object.assign(TIMINGS, { botThink: 60, afterTrick: 100, handEnd: 600, reconnectGrace: 3000 });

const BOT_NAMES = ['Bot Ayşe', 'Bot Mehmet', 'Bot Zeynep', 'Bot Ali'];
const CODE_CHARS = 'ABCDEFGHJKLMNPRSTUVYZ23456789';
const MAX_ROOMS = 1000;
const CHAT_HISTORY = 50;
/** at most CHAT_BURST messages per CHAT_WINDOW ms per seat */
const CHAT_BURST = 5;
const CHAT_WINDOW = 10_000;

interface SeatInfo {
  name: string;
  token: string | null; // null for pure bots
  isBot: boolean;
  socketId: string | null;
  /** human seat temporarily played by a bot */
  standIn: boolean;
  dropTimer?: NodeJS.Timeout;
}

const SEATS: Seat[] = [0, 1, 2, 3];

export class Room {
  seats: (SeatInfo | null)[] = [null, null, null, null];
  hostToken: string | null = null;
  game: Game | null = null;
  chat: ChatMessage[] = [];
  private chatId = 0;
  private chatTimes = new Map<Seat, number[]>();
  private actionTimer?: NodeJS.Timeout;
  private emptyTimer?: NodeJS.Timeout;

  constructor(
    readonly code: string,
    private io: IO,
    private onEmpty: (room: Room) => void,
  ) {}

  // ---------- seats ----------

  seatOfToken(token: string): Seat | null {
    const s = SEATS.find((i) => this.seats[i]?.token === token);
    return s ?? null;
  }

  join(sock: Sock, name: string, token: string): Ack {
    let seat = this.seatOfToken(token);

    if (seat === null) {
      if (!this.game) {
        seat = SEATS.find((i) => this.seats[i] === null) ?? null;
        if (seat === null) return { ok: false, error: 'Oda dolu.' };
      } else {
        // A newcomer may take over a seat that a bot is playing.
        seat =
          SEATS.find((i) => this.seats[i]?.isBot) ??
          SEATS.find((i) => this.seats[i]?.standIn && this.seats[i]?.socketId === null) ??
          null;
        if (seat === null) return { ok: false, error: 'Oyun başladı ve boş yer yok.' };
      }
      this.seats[seat] = { name, token, isBot: false, socketId: null, standIn: false };
    }

    const info = this.seats[seat]!;
    // Same player opened another tab / reconnected: drop the old socket.
    if (info.socketId && info.socketId !== sock.id) {
      const old = this.io.sockets.sockets.get(info.socketId);
      old?.emit('kicked', 'Bu oyuna başka bir sekmeden bağlandınız.');
      old?.disconnect(true);
    }
    clearTimeout(info.dropTimer);
    info.name = name;
    info.token = token;
    info.isBot = false;
    info.standIn = false;
    info.socketId = sock.id;
    sock.data.code = this.code;
    sock.data.seat = seat;
    sock.join(this.code);

    if (!this.hostToken || !this.isHostPresent()) this.hostToken = token;
    clearTimeout(this.emptyTimer);
    sock.emit('chatHistory', this.chat);
    this.update();
    return { ok: true, code: this.code };
  }

  private isHostPresent(): boolean {
    const s = this.hostToken ? this.seatOfToken(this.hostToken) : null;
    return s !== null && !this.seats[s]!.isBot;
  }

  private pickNewHost(): void {
    const human = SEATS.map((i) => this.seats[i]).find((s) => s && !s.isBot && s.socketId);
    this.hostToken = human?.token ?? null;
  }

  disconnected(sock: Sock): void {
    const seat = sock.data.seat as Seat | undefined;
    if (seat === undefined) return;
    const info = this.seats[seat];
    if (!info || info.socketId !== sock.id) return;
    info.socketId = null;
    info.dropTimer = setTimeout(() => this.dropSeat(seat), TIMINGS.reconnectGrace);
    this.update();
  }

  /** Grace period expired: free the seat (lobby) or let a bot stand in (game). */
  private dropSeat(seat: Seat): void {
    const info = this.seats[seat];
    if (!info || info.socketId) return;
    if (!this.game) this.seats[seat] = null;
    else info.standIn = true;
    if (info.token === this.hostToken) this.pickNewHost();
    this.update();
  }

  leave(sock: Sock): void {
    const seat = sock.data.seat as Seat | undefined;
    sock.leave(this.code);
    sock.data.code = undefined;
    sock.data.seat = undefined;
    if (seat === undefined) return;
    const info = this.seats[seat];
    if (!info || info.socketId !== sock.id) return;
    clearTimeout(info.dropTimer);
    const wasHost = info.token === this.hostToken;
    if (!this.game) this.seats[seat] = null;
    else Object.assign(info, { isBot: true, token: null, socketId: null, standIn: false, name: info.name + ' (bot)' });
    if (wasHost) this.pickNewHost();
    this.update();
  }

  isHost(sock: Sock): boolean {
    const seat = sock.data.seat as Seat | undefined;
    return seat !== undefined && this.seats[seat]?.token === this.hostToken;
  }

  addBot(sock: Sock, seat: Seat): void {
    if (this.game || !this.isHost(sock) || this.seats[seat]) return;
    const used = new Set(this.seats.map((s) => s?.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${seat + 1}`;
    this.seats[seat] = { name, token: null, isBot: true, socketId: null, standIn: false };
    this.update();
  }

  removeBot(sock: Sock, seat: Seat): void {
    if (this.game || !this.isHost(sock) || !this.seats[seat]?.isBot) return;
    this.seats[seat] = null;
    this.update();
  }

  start(sock: Sock): Ack {
    if (!this.isHost(sock)) return { ok: false, error: 'Oyunu sadece oda sahibi başlatabilir.' };
    if (this.game && this.game.phase !== 'gameOver') return { ok: false, error: 'Oyun zaten sürüyor.' };
    if (this.seats.some((s) => s === null)) return { ok: false, error: 'Dört koltuk dolmadan oyun başlamaz. Bot ekleyebilirsiniz.' };
    this.game = new Game({ dealer: Math.floor(Math.random() * 4) as Seat });
    this.update();
    return { ok: true };
  }

  newMatch(sock: Sock): void {
    if (!this.isHost(sock) || this.game?.phase !== 'gameOver') return;
    // Back to lobby with the same people; bots replacing departed players stay.
    this.game = null;
    SEATS.forEach((i) => {
      const s = this.seats[i];
      if (s && s.standIn) this.seats[i] = null;
    });
    this.update();
  }

  // ---------- chat ----------

  sendChat(sock: Sock, raw: string): Ack {
    const seat = this.seatFor(sock);
    if (seat === null) return { ok: false, error: 'Odada değilsiniz.' };
    const text = raw.replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX_LENGTH);
    if (!text) return { ok: false, error: 'Boş mesaj gönderilemez.' };

    const now = Date.now();
    const recent = (this.chatTimes.get(seat) ?? []).filter((t) => now - t < CHAT_WINDOW);
    if (recent.length >= CHAT_BURST) return { ok: false, error: 'Çok hızlı yazıyorsun, biraz bekle.' };
    recent.push(now);
    this.chatTimes.set(seat, recent);

    const msg: ChatMessage = { id: ++this.chatId, seat, name: this.seats[seat]!.name, text, ts: now };
    this.chat.push(msg);
    if (this.chat.length > CHAT_HISTORY) this.chat.shift();
    this.io.to(this.code).emit('chat', msg);
    return { ok: true };
  }

  // ---------- game actions ----------

  private seatFor(sock: Sock): Seat | null {
    const seat = sock.data.seat as Seat | undefined;
    if (seat === undefined || this.seats[seat]?.socketId !== sock.id) return null;
    return seat;
  }

  act(sock: Sock, fn: (g: Game, seat: Seat) => string | null): Ack {
    const seat = this.seatFor(sock);
    if (!this.game || seat === null) return { ok: false, error: 'Oyunda değilsiniz.' };
    const err = fn(this.game, seat);
    if (err) return { ok: false, error: err };
    this.update();
    return { ok: true };
  }

  private isBotControlled(seat: Seat): boolean {
    const s = this.seats[seat];
    return !!s && (s.isBot || s.standIn);
  }

  /** Schedule whatever the server must do on its own: bot moves, next deal. */
  private schedule(): void {
    clearTimeout(this.actionTimer);
    const g = this.game;
    if (!g) return;

    if (g.phase === 'handEnd') {
      this.actionTimer = setTimeout(() => {
        g.nextHand();
        this.update();
      }, TIMINGS.handEnd);
      return;
    }
    if (g.phase === 'gameOver' || !this.isBotControlled(g.turn)) return;

    const justFinishedTrick = g.phase === 'playing' && g.trick.length === 0 && g.lastTrick !== null;
    const delay = TIMINGS.botThink + (justFinishedTrick ? TIMINGS.afterTrick : 0);
    this.actionTimer = setTimeout(() => {
      const seat = g.turn;
      if (this.game !== g || !this.isBotControlled(seat)) return;
      if (g.phase === 'bidding') g.bid(seat, botBid(g, seat));
      else if (g.phase === 'trump') g.chooseTrump(seat, chooseTrumpSuit(g.hands[seat]));
      else if (g.phase === 'playing') g.play(seat, botPlay(g, seat));
      this.update();
    }, delay);
  }

  // ---------- broadcasting ----------

  update(): void {
    for (const seat of SEATS) {
      const info = this.seats[seat];
      if (!info?.socketId) continue;
      this.io.to(info.socketId).emit('state', this.viewFor(seat));
    }
    this.schedule();
    this.checkEmpty();
  }

  private checkEmpty(): void {
    const anyone = this.seats.some((s) => s?.socketId);
    clearTimeout(this.emptyTimer);
    if (!anyone) this.emptyTimer = setTimeout(() => this.destroy(), TIMINGS.emptyRoom);
  }

  destroy(): void {
    clearTimeout(this.actionTimer);
    clearTimeout(this.emptyTimer);
    this.seats.forEach((s) => clearTimeout(s?.dropTimer));
    this.onEmpty(this);
  }

  viewFor(seat: Seat): PlayerView {
    const g = this.game;
    const hostSeat = this.hostToken !== null ? this.seatOfToken(this.hostToken) : null;
    return {
      code: this.code,
      mySeat: seat,
      hostSeat,
      phase: g ? g.phase : 'lobby',
      seats: SEATS.map((i) => {
        const s = this.seats[i];
        return {
          name: s?.name ?? null,
          isBot: !!s?.isBot,
          botStandIn: !!s?.standIn,
          connected: !!s && (s.isBot || s.socketId !== null),
          cardCount: g ? g.hands[i].length : 0,
          bid: g ? g.bids[i] : null,
          tricks: g ? g.tricksWon[i] : 0,
          score: g ? g.scores[i] : 0,
        };
      }),
      hand: g ? g.hands[seat] : [],
      legal: g ? g.legalFor(seat).map(cardId) : [],
      dealer: g ? g.dealer : 0,
      turn: g && g.phase !== 'gameOver' && g.phase !== 'handEnd' ? g.turn : null,
      highBid: g?.highBid ?? 0,
      highBidder: g?.highBidder ?? null,
      minBid: g ? Math.min(g.minBid, MAX_BID + 1) : 5,
      trump: g?.trump ?? null,
      trumpBroken: g?.trumpBroken ?? false,
      trick: g?.trick ?? [],
      lastTrick: g?.lastTrick ?? null,
      handNo: g?.handNo ?? 0,
      totalHands: g?.totalHands ?? 11,
      history: g?.history ?? [],
    };
  }
}

export class RoomManager {
  rooms = new Map<string, Room>();
  constructor(private io: IO) {}

  create(): Room | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    let code: string;
    do {
      code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, this.io, (r) => this.rooms.delete(r.code));
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }
}
