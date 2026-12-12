import type { Server, Socket } from 'socket.io';
import {
  CHAT_MAX_LENGTH,
  type Ack,
  type BagId,
  type Card,
  type ShopAction,
  type ChatMessage,
  type ClientToServer,
  type GameMode,
  type PlayerView,
  type PowerId,
  type Seat,
  type ServerToClient,
} from '../shared/types';
import { cardId, sameCard } from '../shared/cards';
import { Game, MAX_BID } from './game/game';
import { botBid, botPlay, botPower, botShop, chooseTrumpSuit } from './game/bot';
import { KomboGame } from './kombo/game';
import { botMove as komboBotMove, botShop as komboBotShop } from './kombo/bot';
import type { KomboAction, KomboView } from '../shared/kombo';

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
  /** arcade: time a human has for each move before a bot moves for them */
  turn: 15_000,
  /** arcade "Hızlı El" hand */
  quickTurn: 7_000,
  /** arcade: hand summary + shop between hands; ends early when everyone is ready */
  shop: 45_000,
  /** arcade: short pause after everyone said ready */
  shopReadyPause: 800,
  /** kombo: time for one move (draw + discard) */
  komboTurn: 20_000,
  /** kombo: round summary + shop */
  komboShop: 35_000,
};
// Speed everything up for local testing: BATAK_FAST=1 npm start
if (process.env.BATAK_FAST) Object.assign(TIMINGS, { botThink: 60, afterTrick: 100, handEnd: 600, reconnectGrace: 3000, shop: 1500, shopReadyPause: 100, komboShop: 1500 });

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
  /** the player asked a bot to play for them while they watch */
  auto?: boolean;
  /** arcade starting bag picked in the lobby */
  bag?: BagId;
  dropTimer?: NodeJS.Timeout;
}

const SEATS: Seat[] = [0, 1, 2, 3];

export class Room {
  seats: (SeatInfo | null)[] = [null, null, null, null];
  hostToken: string | null = null;
  game: Game | null = null;
  kombo: KomboGame | null = null;
  mode: GameMode = 'classic';
  chat: ChatMessage[] = [];
  private chatId = 0;
  private chatTimes = new Map<Seat, number[]>();
  private actionTimer?: NodeJS.Timeout;
  private emptyTimer?: NodeJS.Timeout;
  /** identifies the current human turn so the deadline survives unrelated updates */
  private turnKey = '';
  private turnDeadline = 0;
  /** the hand whose shop is open, and when it closes */
  private shopHand = 0;
  private shopDeadline = 0;

  /** a match (of any mode) is running or finished but not yet back in the lobby */
  get started(): boolean {
    return this.game !== null || this.kombo !== null;
  }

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
      if (!this.started) {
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
    if (!this.started) this.seats[seat] = null;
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
    if (!this.started) this.seats[seat] = null;
    else Object.assign(info, { isBot: true, token: null, socketId: null, standIn: false, name: info.name + ' (bot)' });
    if (wasHost) this.pickNewHost();
    this.update();
  }

  isHost(sock: Sock): boolean {
    const seat = sock.data.seat as Seat | undefined;
    return seat !== undefined && this.seats[seat]?.token === this.hostToken;
  }

  addBot(sock: Sock, seat: Seat): void {
    if (this.started || !this.isHost(sock) || this.seats[seat]) return;
    const used = new Set(this.seats.map((s) => s?.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${seat + 1}`;
    this.seats[seat] = { name, token: null, isBot: true, socketId: null, standIn: false };
    this.update();
  }

  removeBot(sock: Sock, seat: Seat): void {
    if (this.started || !this.isHost(sock) || !this.seats[seat]?.isBot) return;
    this.seats[seat] = null;
    this.update();
  }

  start(sock: Sock): Ack {
    if (!this.isHost(sock)) return { ok: false, error: 'Oyunu sadece oda sahibi başlatabilir.' };
    if ((this.game && this.game.phase !== 'gameOver') || (this.kombo && this.kombo.phase !== 'gameOver'))
      return { ok: false, error: 'Oyun zaten sürüyor.' };
    if (this.seats.some((s) => s === null)) return { ok: false, error: 'Dört koltuk dolmadan oyun başlamaz. Bot ekleyebilirsiniz.' };
    const bagIds: BagId[] = ['esnaf', 'kahin', 'savasci', 'kumarbaz', 'none'];
    const bags = SEATS.map((i) => {
      const s = this.seats[i]!;
      // bots pick a random bag
      return s.isBot ? bagIds[Math.floor(Math.random() * bagIds.length)] : (s.bag ?? 'none');
    });
    if (this.mode === 'kombo') {
      this.game = null;
      this.kombo = new KomboGame();
      this.update();
      return { ok: true };
    }
    this.kombo = null;
    this.game = new Game({ dealer: Math.floor(Math.random() * 4) as Seat, mode: this.mode, bags });
    this.update();
    return { ok: true };
  }

  setMode(sock: Sock, mode: GameMode): void {
    if (!this.isHost(sock) || this.started) return;
    this.mode = mode;
    this.update();
  }

  setBag(sock: Sock, bag: BagId): void {
    const seat = this.seatFor(sock);
    if (seat === null || this.started) return;
    this.seats[seat]!.bag = bag;
    this.update();
  }

  setAuto(sock: Sock, on: boolean): void {
    const seat = this.seatFor(sock);
    if (seat === null) return;
    this.seats[seat]!.auto = on;
    this.update();
  }

  usePower(sock: Sock, power: PowerId, target?: Seat, card?: Card): Ack {
    return this.act(sock, (g, seat) => g.usePower(seat, power, { target, card }));
  }

  shopAction(
    sock: Sock,
    a: ShopAction,
  ): Ack {
    return this.act(sock, (g, seat) => {
      switch (a.action) {
        case 'buyCharm':
          return g.buyCharm(seat, a.index);
        case 'buyPower':
          return g.buyPower(seat);
        case 'buyZodiac':
          return g.buyZodiac(seat);
        case 'seal':
          return g.pickSeal(seat, a.seal);
        case 'sell':
          return g.sellCharm(seat, a.charm);
        case 'reroll':
          return g.reroll(seat);
        case 'ready':
          return g.setReady(seat);
      }
    });
  }

  komboAction(sock: Sock, a: KomboAction, card: Card | null): Ack {
    const seat = this.seatFor(sock);
    const k = this.kombo;
    if (!k || seat === null) return { ok: false, error: 'Oyunda değilsiniz.' };
    let err: string | null;
    switch (a.action) {
      case 'draw':
        err = k.draw(seat, a.from);
        break;
      case 'discard':
        err = card ? k.discard(seat, card, a.knock) : 'Geçersiz kart.';
        break;
      case 'buyCharm':
        err = k.buyCharm(seat, a.index);
        break;
      case 'buyLevel':
        err = k.buyLevel(seat);
        break;
      case 'sell':
        err = k.sell(seat, a.charm);
        break;
      case 'reroll':
        err = k.reroll(seat);
        break;
      case 'ready':
        err = k.setReady(seat);
        break;
    }
    if (err) return { ok: false, error: err };
    this.update();
    return { ok: true };
  }

  newMatch(sock: Sock): void {
    const over = this.game?.phase === 'gameOver' || this.kombo?.phase === 'gameOver';
    if (!this.isHost(sock) || !over) return;
    // Back to lobby with the same people; bots replacing departed players stay.
    this.game = null;
    this.kombo = null;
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
    return !!s && (s.isBot || s.standIn || !!s.auto);
  }

  /** Let a bot make the move for `seat` (a bot seat, a stand-in, or a human who timed out). */
  private botMove(g: Game, seat: Seat, withPowers: boolean): void {
    if (withPowers) {
      const pm = botPower(g, seat);
      if (pm) g.usePower(seat, pm.power, { target: pm.target, card: pm.card });
    }
    if (g.phase === 'bidding') g.bid(seat, botBid(g, seat));
    else if (g.phase === 'trump') g.chooseTrump(seat, chooseTrumpSuit(g.visibleHand(seat)));
    else if (g.phase === 'playing') g.play(seat, botPlay(g, seat));
  }

  private turnTotal(g: Game | null): number {
    return g?.modifier === 'quick' ? TIMINGS.quickTurn : TIMINGS.turn;
  }

  private currentTurnKey(g: Game): string {
    const spoken = g.bids.filter((b) => b !== null).length;
    return `${g.handNo}|${g.phase}|${g.turn}|${spoken}|${g.played.length}`;
  }

  /** Schedule whatever the server must do on its own: bot moves, turn timeouts, next deal. */
  private scheduleKombo(k: KomboGame): void {
    if (k.phase === 'gameOver') {
      this.turnKey = '';
      return;
    }
    if (k.phase === 'roundEnd') {
      this.turnKey = '';
      if (this.shopHand !== k.round) {
        this.shopHand = k.round;
        this.shopDeadline = Date.now() + TIMINGS.komboShop;
      }
      for (const s of SEATS) {
        if (k.ready[s]) continue;
        if (this.isBotControlled(s)) komboBotShop(k, s);
        else if (!this.seats[s]?.socketId) k.setReady(s);
      }
      const wait = k.allReady ? TIMINGS.shopReadyPause : Math.max(0, this.shopDeadline - Date.now());
      this.actionTimer = setTimeout(() => {
        if (this.kombo !== k || k.phase !== 'roundEnd') return;
        k.nextRound();
        this.update();
      }, wait);
      return;
    }
    const seat = k.turn;
    if (this.isBotControlled(seat)) {
      this.turnKey = '';
      this.actionTimer = setTimeout(() => {
        if (this.kombo !== k || k.turn !== seat || !this.isBotControlled(seat)) return;
        komboBotMove(k, seat);
        this.update();
      }, TIMINGS.botThink + (k.step === 'draw' && k.discards.length === 0 ? 400 : 0));
      return;
    }
    // one timer covers draw + discard of a human turn
    const key = `${k.round}|${k.turn}|${k.discards.length}`;
    if (key !== this.turnKey) {
      this.turnKey = key;
      this.turnDeadline = Date.now() + TIMINGS.komboTurn;
    }
    this.actionTimer = setTimeout(
      () => {
        if (this.kombo !== k || k.turn !== seat || `${k.round}|${k.turn}|${k.discards.length}` !== key) return;
        komboBotMove(k, seat);
        this.update();
      },
      Math.max(0, this.turnDeadline - Date.now()),
    );
  }

  private schedule(): void {
    clearTimeout(this.actionTimer);
    if (this.kombo) return this.scheduleKombo(this.kombo);
    const g = this.game;
    const humanTurn = !!g && ['bidding', 'trump', 'playing'].includes(g.phase) && !this.isBotControlled(g.turn);
    if (!g || !humanTurn || !g.arcade) this.turnKey = '';
    if (!g) return;

    if (g.phase === 'handEnd' && g.arcade) {
      if (this.shopHand !== g.handNo) {
        this.shopHand = g.handNo;
        this.shopDeadline = Date.now() + TIMINGS.shop;
      }
      // bots and absent players shop instantly / skip
      for (const s of SEATS) {
        if (g.shopReady[s]) continue;
        if (this.isBotControlled(s)) botShop(g, s);
        else if (!this.seats[s]?.socketId) g.setReady(s);
      }
      const wait = g.allReady ? TIMINGS.shopReadyPause : Math.max(0, this.shopDeadline - Date.now());
      this.actionTimer = setTimeout(() => {
        if (this.game !== g || g.phase !== 'handEnd') return;
        g.nextHand();
        this.update();
      }, wait);
      return;
    }
    if (g.phase === 'handEnd') {
      this.actionTimer = setTimeout(() => {
        g.nextHand();
        this.update();
      }, TIMINGS.handEnd);
      return;
    }
    if (g.phase === 'gameOver') return;

    if (this.isBotControlled(g.turn)) {
      const justFinishedTrick = g.phase === 'playing' && g.trick.length === 0 && g.lastTrick !== null;
      const delay = TIMINGS.botThink + (justFinishedTrick ? TIMINGS.afterTrick : 0);
      this.actionTimer = setTimeout(() => {
        const seat = g.turn;
        if (this.game !== g || !this.isBotControlled(seat)) return;
        this.botMove(g, seat, true);
        this.update();
      }, delay);
      return;
    }

    if (g.arcade) {
      const key = this.currentTurnKey(g);
      if (key !== this.turnKey) {
        this.turnKey = key;
        this.turnDeadline = Date.now() + this.turnTotal(g);
      }
      this.actionTimer = setTimeout(
        () => {
          if (this.game !== g || this.currentTurnKey(g) !== key) return;
          const seat = g.turn;
          g.logTimeout(seat);
          this.botMove(g, seat, false);
          this.update();
        },
        Math.max(0, this.turnDeadline - Date.now()),
      );
    }
  }

  // ---------- broadcasting ----------

  update(): void {
    // schedule first so the views carry the current turn deadline
    this.schedule();
    for (const seat of SEATS) {
      const info = this.seats[seat];
      if (!info?.socketId) continue;
      this.io.to(info.socketId).emit('state', this.viewFor(seat));
    }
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

  private komboView(k: KomboGame, seat: Seat): KomboView {
    return {
      phase: k.phase,
      round: k.round,
      totalRounds: k.totalRounds,
      dealer: k.dealer,
      turn: k.phase === 'playing' ? k.turn : null,
      step: k.step,
      deckCount: k.deck.length,
      pileTop: k.pile[k.pile.length - 1] ?? null,
      knocker: k.knocker,
      finalLeft: k.finalLeft,
      hand: [...k.hands[seat]],
      seats: SEATS.map((s) => k.seatView(s)),
      discards: k.discards.map((d) => ({ ...d })),
      peek: k.peekFor(seat),
      last: k.last,
      history: k.history,
      shop: k.shopView(seat),
      shopMsLeft: k.phase === 'roundEnd' ? Math.max(0, this.shopDeadline - Date.now()) : null,
      shopMsTotal: TIMINGS.komboShop,
    };
  }

  viewFor(seat: Seat): PlayerView {
    const g = this.game;
    const k = this.kombo;
    const hostSeat = this.hostToken !== null ? this.seatOfToken(this.hostToken) : null;
    const kPhase = k ? ({ playing: 'playing', roundEnd: 'handEnd', gameOver: 'gameOver' } as const)[k.phase] : null;
    return {
      code: this.code,
      mySeat: seat,
      hostSeat,
      phase: g ? g.phase : (kPhase ?? 'lobby'),
      seats: SEATS.map((i) => {
        const s = this.seats[i];
        return {
          name: s?.name ?? null,
          isBot: !!s?.isBot,
          botStandIn: !!s?.standIn,
          connected: !!s && (s.isBot || s.socketId !== null),
          cardCount: g ? g.hands[i].length : k ? k.hands[i].length : 0,
          bid: g ? g.bids[i] : null,
          tricks: g ? g.tricksWon[i] : 0,
          score: g ? g.scores[i] : k ? k.scores[i] : 0,
          powers: g ? [...g.powers[i]] : [],
          active: g ? [...g.active[i]] : [],
          gold: g ? g.gold[i] : k ? k.gold[i] : 0,
          charms: g ? g.charms[i].map((c) => ({ ...c })) : [],
          ready: g ? g.shopReady[i] : false,
          auto: !!s?.auto,
          bag: g ? g.bags[i] : (s?.bag ?? 'none'),
          seals: g ? [...g.seals[i]] : [],
          zodiac: g ? { ...g.zodiac[i] } : { cut: 0, made: 0, low: 0 },
          charmPts: g ? g.charmPointsOf(i) : 0,
        };
      }),
      hand: g ? g.visibleHand(seat) : [],
      legal: g ? g.legalFor(seat).map(cardId) : [],
      dealer: g ? g.dealer : 0,
      turn: g && g.phase !== 'gameOver' && g.phase !== 'handEnd' ? g.turn : k && k.phase === 'playing' ? k.turn : null,
      highBid: g?.highBid ?? 0,
      highBidder: g?.highBidder ?? null,
      minBid: g ? Math.min(g.minBidFor(seat), MAX_BID + 1) : 5,
      trump: g?.trump ?? null,
      boss: g?.boss ?? null,
      hiddenCards: g ? g.hidden[seat].length : 0,
      noTrumpTricksLeft: g && g.boss === 'heavyTrump' && g.phase === 'playing' ? Math.max(0, 3 - g.tricksDone) : 0,
      trumpBroken: g?.trumpBroken ?? false,
      trick: g?.trick ?? [],
      lastTrick: g?.lastTrick ?? null,
      handNo: g?.handNo ?? k?.round ?? 0,
      totalHands: g?.totalHands ?? k?.totalRounds ?? 11,
      history: g?.history ?? [],
      mode: g?.mode ?? (k ? 'kombo' : this.mode),
      modifier: g?.modifier ?? null,
      streak: g?.streak ?? null,
      events: g?.events ?? [],
      // only cards that are still in that player's hand
      peeks: g ? g.peeks[seat].filter((p) => g.hands[p.seat].some((c) => sameCard(c, p.card))) : [],
      turnMsLeft: this.turnKey ? Math.max(0, this.turnDeadline - Date.now()) : null,
      turnMsTotal: k ? TIMINGS.komboTurn : this.turnTotal(g),
      special: g?.special ?? null,
      finalHand: g?.finalHand ?? false,
      shop: g ? g.shopView(seat) : null,
      shopMsLeft: g?.arcade && g.phase === 'handEnd' ? Math.max(0, this.shopDeadline - Date.now()) : null,
      shopMsTotal: TIMINGS.shop,
      trumpsLeft: g ? g.trumpsLeft(seat) : null,
      scepter: g?.scepters.find((x) => x.seat === seat)?.card ?? null,
      kombo: k ? this.komboView(k, seat) : null,
      sceptersPlayed: g ? g.scepters.filter((x) => g.played.some((c) => sameCard(c, x.card))).map((x) => cardId(x.card)) : [],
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
