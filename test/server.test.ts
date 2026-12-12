import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import type { Ack, ChatMessage, ClientToServer, PlayerView, ServerToClient } from '../shared/types';
import { createBatakServer } from '../server/app';
import { TIMINGS } from '../server/rooms';

type Client = Socket<ServerToClient, ClientToServer> & { last?: PlayerView; msgs: ChatMessage[]; history?: ChatMessage[] };

Object.assign(TIMINGS, { botThink: 1, afterTrick: 1, handEnd: 5, reconnectGrace: 150, turn: 400, quickTurn: 400, shop: 5000, shopReadyPause: 5, komboTurn: 400, komboShop: 30 });

let server: ReturnType<typeof createBatakServer>;
let url = '';
const clients: Client[] = [];

beforeAll(async () => {
  server = createBatakServer();
  await new Promise<void>((r) => server.http.listen(0, r));
  url = `http://localhost:${(server.http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  clients.forEach((c) => c.disconnect());
  for (const room of server.rooms.rooms.values()) room.destroy();
  server.io.close();
});

async function client(): Promise<Client> {
  const c = connect(url, { transports: ['websocket'], forceNew: true }) as Client;
  c.msgs = [];
  c.on('state', (v) => (c.last = v));
  c.on('chat', (m) => c.msgs.push(m));
  c.on('chatHistory', (h) => (c.history = h));
  clients.push(c);
  await new Promise<void>((r) => c.once('connect', () => r()));
  return c;
}

function call<A>(fn: (ack: (r: Ack) => void) => void): Promise<Ack> {
  return new Promise((r) => fn(r));
}

async function waitFor<T>(fn: () => T | undefined | false, ms = 4000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const TOKENS = ['token-aaaaaaaa', 'token-bbbbbbbb', 'token-cccccccc', 'token-dddddddd'];

describe('oda sunucusu', () => {
  it('oda kurma, linkle katılma, geçersiz kod', async () => {
    const a = await client();
    const r = await call((ack) => a.emit('createRoom', { name: 'Ayşe', token: TOKENS[0] }, ack));
    expect(r.ok).toBe(true);
    expect(r.code).toMatch(/^[A-Z0-9]{5}$/);

    const b = await client();
    const bad = await call((ack) => b.emit('joinRoom', { code: 'XXXXX', name: 'Bora', token: TOKENS[1] }, ack));
    expect(bad).toEqual({ ok: false, error: 'Bu kodla bir oda bulunamadı.' });

    const ok = await call((ack) => b.emit('joinRoom', { code: r.code!.toLowerCase(), name: 'Bora', token: TOKENS[1] }, ack));
    expect(ok.ok).toBe(true);
    const v = await waitFor(() => b.last?.seats[1].name === 'Bora' && b.last);
    expect(v.seats.map((s) => s.name)).toEqual(['Ayşe', 'Bora', null, null]);
    expect(v.hostSeat).toBe(0);

    // non-host can't start or add bots
    b.emit('addBot', { seat: 2 });
    const start = await call((ack) => b.emit('startGame', ack));
    expect(start.ok).toBe(false);
  });

  it('botlarla oyun: sadece kendi kartlarını görür, kural dışı hamle reddedilir, oyun biter', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Ali', token: 'token-solo-player' }, ack));
    for (const seat of [1, 2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name));
    expect((await call((ack) => a.emit('startGame', ack))).ok).toBe(true);

    const v = await waitFor(() => a.last?.phase === 'bidding' && a.last);
    expect(v.code).toBe(code);
    expect(v.hand).toHaveLength(13);
    // the view must not contain anyone else's cards
    const json = JSON.stringify(v);
    expect(json).not.toContain('hands');
    expect(json).not.toContain('token');
    expect(v.seats.map((s) => s.cardCount)).toEqual([13, 13, 13, 13]);

    // play as a human with the first legal card until the game ends
    let illegalTried = false;
    for (let guard = 0; guard < 2000; guard++) {
      const s = await waitFor(() => a.last, 8000);
      if (s.phase === 'gameOver') break;
      if (s.turn !== 0) {
        await new Promise((r) => setTimeout(r, 5));
        continue;
      }
      const before = s;
      if (s.phase === 'bidding') await call((ack) => a.emit('bid', { value: 'pass' }, ack));
      else if (s.phase === 'trump') await call((ack) => a.emit('chooseTrump', { suit: 'S' }, ack));
      else if (s.phase === 'playing') {
        if (!illegalTried) {
          const illegal = s.hand.map((c) => c.suit + c.rank).find((id) => !s.legal.includes(id));
          if (illegal) {
            const r = await call((ack) => a.emit('playCard', { card: illegal }, ack));
            expect(r.ok).toBe(false);
            expect(r.error).toBeTruthy();
            illegalTried = true;
          }
        }
        const r = await call((ack) => a.emit('playCard', { card: s.legal[0] }, ack));
        expect(r).toEqual({ ok: true });
      }
      await waitFor(() => a.last !== before);
    }
    const end = await waitFor(() => a.last?.phase === 'gameOver' && a.last, 20000);
    expect(end.history).toHaveLength(11);
  }, 60000);

  it('bağlantısı kopan aynı yere döner; süre dolarsa bot oynar; dönünce geri alır', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Can', token: 'token-reconnect1' }, ack));
    for (const seat of [1, 2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name));
    await call((ack) => a.emit('startGame', ack));
    const before = await waitFor(() => a.last?.phase === 'bidding' && a.last);

    a.disconnect();
    // grace period (150ms in tests) passes → a bot stands in; the game goes on
    await new Promise((r) => setTimeout(r, 400));

    const back = await client();
    const r = await call((ack) => back.emit('joinRoom', { code: code!, name: 'Can', token: 'token-reconnect1' }, ack));
    expect(r.ok).toBe(true);
    const v = await waitFor(() => back.last);
    expect(v.mySeat).toBe(0);
    expect(v.seats[0].botStandIn).toBe(false);
    expect(v.handNo).toBeGreaterThanOrEqual(before.handNo);
  });

  it('başka sekmeden bağlanınca eski sekme atılır', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Deniz', token: 'token-twotabs01' }, ack));
    const kicked = new Promise<string>((r) => a.once('kicked', r));
    const b = await client();
    await call((ack) => b.emit('joinRoom', { code: code!, name: 'Deniz', token: 'token-twotabs01' }, ack));
    expect(await kicked).toMatch(/başka bir sekme/);
    const v = await waitFor(() => b.last);
    expect(v.seats.filter((s) => s.name).length).toBe(1);
  });

  it('oyun sırasında gelen yeni oyuncu botun yerine geçer', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Ece', token: 'token-takeover1' }, ack));
    for (const seat of [1, 2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name));
    await call((ack) => a.emit('startGame', ack));
    const b = await client();
    const r = await call((ack) => b.emit('joinRoom', { code: code!, name: 'Fırat', token: 'token-takeover2' }, ack));
    expect(r.ok).toBe(true);
    const v = await waitFor(() => b.last);
    expect(v.mySeat).toBe(1);
    expect(v.seats[1]).toMatchObject({ name: 'Fırat', isBot: false });
  });

  it('bozuk girdiler sunucuyu düşürmez', async () => {
    const a = await client();
    // @ts-expect-error deliberately wrong payloads
    a.emit('createRoom', null, () => {});
    // @ts-expect-error
    a.emit('playCard', { card: { evil: true } }, () => {});
    // @ts-expect-error
    a.emit('bid', 'x');
    const r = await call((ack) => a.emit('createRoom', { name: '   ', token: 'token-emptyname' }, ack));
    expect(r.ok).toBe(false);
    const res = await fetch(url + '/health');
    expect((await res.json()).ok).toBe(true);
  });

  it('sohbet: odadakilere gider, başka odaya gitmez, geçmiş yeniden bağlanınca gelir', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Gül', token: 'token-chat-a001' }, ack));
    const b = await client();
    await call((ack) => b.emit('joinRoom', { code: code!, name: 'Hakan', token: 'token-chat-b001' }, ack));
    const outsider = await client();
    await call((ack) => outsider.emit('createRoom', { name: 'Yabancı', token: 'token-chat-x001' }, ack));

    expect(await call((ack) => a.emit('chat', { text: '  selam   millet  ' }, ack))).toEqual({ ok: true });
    const m = await waitFor(() => b.msgs[0]);
    expect(m).toMatchObject({ seat: 0, name: 'Gül', text: 'selam millet' });
    await waitFor(() => a.msgs[0]);
    expect(outsider.msgs).toHaveLength(0);

    // reconnecting player gets recent messages
    b.disconnect();
    const b2 = await client();
    await call((ack) => b2.emit('joinRoom', { code: code!, name: 'Hakan', token: 'token-chat-b001' }, ack));
    const h = await waitFor(() => b2.history);
    expect(h.map((x) => x.text)).toEqual(['selam millet']);
  });

  it('sohbet: boş, çok uzun ve spam mesajlar', async () => {
    const a = await client();
    await call((ack) => a.emit('createRoom', { name: 'İpek', token: 'token-chat-spam1' }, ack));
    expect((await call((ack) => a.emit('chat', { text: '   ' }, ack))).ok).toBe(false);
    // @ts-expect-error wrong payload
    expect((await call((ack) => a.emit('chat', { text: 42 }, ack))).ok).toBe(false);

    await call((ack) => a.emit('chat', { text: 'x'.repeat(500) }, ack));
    const long = await waitFor(() => a.msgs[0]);
    expect(long.text).toHaveLength(200);

    const results: Ack[] = [];
    for (let i = 0; i < 6; i++) results.push(await call((ack) => a.emit('chat', { text: 'spam ' + i }, ack)));
    // 1 long + 4 ok, then the burst limit (5 per 10 s) kicks in
    expect(results.filter((r) => r.ok)).toHaveLength(4);
    expect(results[5].error).toMatch(/Çok hızlı/);
  });

  it('odada olmayan sohbet edemez', async () => {
    const a = await client();
    const r = await call((ack) => a.emit('chat', { text: 'merhaba' }, ack));
    expect(r.ok).toBe(false);
  });

  it('arcade: sadece oda sahibi modu seçer, oyun arcade başlar', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Oya', token: 'token-arcade-a1' }, ack));
    const b = await client();
    await call((ack) => b.emit('joinRoom', { code: code!, name: 'Pelin', token: 'token-arcade-b1' }, ack));
    b.emit('setMode', { mode: 'arcade' });
    await new Promise((r) => setTimeout(r, 50));
    expect(a.last?.mode).toBe('classic');
    a.emit('setMode', { mode: 'arcade' });
    await waitFor(() => b.last?.mode === 'arcade');
    for (const seat of [2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name));
    await call((ack) => a.emit('startGame', ack));
    const v = await waitFor(() => a.last?.phase === 'bidding' && a.last);
    expect(v.mode).toBe('arcade');
    expect(v.modifier).not.toBeNull();
    expect(v.seats.every((s) => s.powers.length >= 1 || s.isBot)).toBe(true);
  });

  it('arcade: süre dolunca bot oynar ve herkese duyurulur; güç kullanmak süreyi uzatmaz', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Rıza', token: 'token-timer-01' }, ack));
    a.emit('setMode', { mode: 'arcade' });
    for (const seat of [1, 2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name) && a.last.mode === 'arcade');
    await call((ack) => a.emit('startGame', ack));
    expect(code).toBeTruthy();

    // wait until it is our turn and the timer is running
    const mine = await waitFor(() => a.last?.turn === 0 && a.last.turnMsLeft !== null && a.last, 8000);
    expect(mine.turnMsLeft!).toBeLessThanOrEqual(400);

    // using a power must not restart the clock
    const power = mine.seats[0].powers[0];
    if (power === 'shield' || power === 'multiplier') {
      const before = Date.now();
      await call((ack) => a.emit('usePower', { power }, ack));
      const after = await waitFor(() => a.last?.seats[0].powers.length === 0 && a.last);
      if (after.turn === 0 && after.turnMsLeft !== null)
        expect(after.turnMsLeft).toBeLessThanOrEqual(400 - (Date.now() - before) + 50);
    }

    const timedOut = await waitFor(() => a.last?.events.find((e) => e.kind === 'timeout' && e.seat === 0), 4000);
    expect(timedOut).toBeTruthy();
  });

  it('arcade: dürbün bilgisi sadece kullanana gider', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Sevgi', token: 'token-scope-a1' }, ack));
    const b = await client();
    await call((ack) => b.emit('joinRoom', { code: code!, name: 'Tuna', token: 'token-scope-b1' }, ack));
    a.emit('setMode', { mode: 'arcade' });
    for (const seat of [2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name) && a.last.mode === 'arcade');
    await call((ack) => a.emit('startGame', ack));
    await waitFor(() => a.last?.phase === 'bidding');

    // give seat 0 a scope power directly on the server-side game
    const room = server.rooms.get(code!)!;
    room.game!.powers[0] = ['scope'];
    const r = await call((ack) => a.emit('usePower', { power: 'scope', target: 1 }, ack));
    expect(r).toEqual({ ok: true });
    const va = await waitFor(() => a.last?.peeks.length === 1 && a.last);
    expect(va.peeks[0].seat).toBe(1);
    const peeked = va.peeks[0].card;
    expect(room.game!.hands[1].some((c) => c.suit === peeked.suit && c.rank === peeked.rank)).toBe(true);
    const vb = await waitFor(() => b.last?.events.some((e) => e.kind === 'power' && e.power === 'scope') && b.last);
    expect(vb.peeks).toEqual([]);
  });

  it('arcade market: kişiye özel, hazır deyince erken kapanır, botlar alışveriş yapar', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Umut', token: 'token-shop-a01' }, ack));
    const b = await client();
    await call((ack) => b.emit('joinRoom', { code: code!, name: 'Vural', token: 'token-shop-b01' }, ack));
    a.emit('setMode', { mode: 'arcade' });
    for (const seat of [2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name) && a.last.mode === 'arcade');
    await call((ack) => a.emit('startGame', ack));
    await waitFor(() => a.last?.phase === 'bidding');

    // jump to the end of the hand on the server
    const room = server.rooms.get(code!)!;
    const g = room.game!;
    g.highBidder = 0;
    g.highBid = 5;
    g.gold = [30, 30, 30, 30];
    g.tricksWon = [6, 3, 2, 2];
    g.hands = [[], [], [], []];
    (g as unknown as { finishHand(): void }).finishHand();
    room.update();

    const va = await waitFor(() => a.last?.phase === 'handEnd' && a.last);
    expect(va.shop?.charms).toHaveLength(3);
    expect(va.shopMsLeft).toBeGreaterThan(0);
    const vb = await waitFor(() => b.last?.phase === 'handEnd' && b.last);
    // bots already shopped and are ready
    expect(vb.seats[2].ready && vb.seats[3].ready).toBe(true);
    expect(vb.seats[2].gold).toBeLessThan(30 + 10);

    // bad input
    expect((await call((ack) => a.emit('shop', { action: 'buyCharm', index: 9 } as never, ack))).ok).toBe(false);
    expect((await call((ack) => a.emit('shop', { action: 'sell', charm: 'nope' } as never, ack))).ok).toBe(false);

    const offer = va.shop!.charms[0]!;
    expect(await call((ack) => a.emit('shop', { action: 'buyCharm', index: 0 }, ack))).toEqual({ ok: true });
    const after = await waitFor(() => a.last?.seats[0].charms.length === 1 && a.last);
    expect(after.seats[0].charms[0].id).toBe(offer.charm);
    // b sees a's charm (public) but never a's shop
    await waitFor(() => b.last?.seats[0].charms.length === 1);
    expect(b.last!.shop!.charms).not.toBe(after.shop!.charms);

    await call((ack) => a.emit('shop', { action: 'ready' }, ack));
    await new Promise((r) => setTimeout(r, 100));
    expect(a.last?.phase).toBe('handEnd'); // b is still shopping
    expect((await call((ack) => a.emit('shop', { action: 'buyPower' }, ack))).ok).toBe(false);
    await call((ack) => b.emit('shop', { action: 'ready' }, ack));
    const next = await waitFor(() => a.last?.phase === 'bidding' && a.last.handNo === 2 && a.last);
    expect(next.shop).toBeNull();
  });

  it('otomatik oyna: bot benim yerime oynar, süre dolmaz, herkes görür, kapatınca sıra bana döner', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Yasin', token: 'token-auto-a01' }, ack));
    a.emit('setMode', { mode: 'arcade' });
    for (const seat of [1, 2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name) && a.last.mode === 'arcade');
    await call((ack) => a.emit('startGame', ack));
    a.emit('setAuto', { on: true });
    await waitFor(() => a.last?.seats[0].auto);
    // a whole hand passes without any timeout for me
    await waitFor(() => a.last?.phase === 'handEnd', 8000);
    expect(a.last!.events.some((e) => e.kind === 'timeout')).toBe(false);
    await waitFor(() => a.last?.seats[0].ready);
    a.emit('setAuto', { on: false });
    await waitFor(() => a.last?.seats[0].auto === false);
    expect(server.rooms.get(code!)).toBeTruthy();
  });

  it('çanta lobide seçilir; kör masada kapalı kartlar istemciye hiç gitmez', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Zehra', token: 'token-bag-a001' }, ack));
    a.emit('setMode', { mode: 'arcade' });
    a.emit('setBag', { bag: 'esnaf' });
    a.emit('setBag', { bag: 'constructor' } as never);
    for (const seat of [1, 2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name) && a.last.seats[0].bag === 'esnaf');
    await call((ack) => a.emit('startGame', ack));
    const v = await waitFor(() => a.last?.phase === 'bidding' && a.last);
    expect(v.seats[0].gold).toBe(6);

    const g = server.rooms.get(code!)!.game!;
    g.setReady(0);
    g.boss = 'blind';
    g.phase = 'bidding';
    g.hidden[0] = g.hands[0].slice(0, 6);
    server.rooms.get(code!)!.update();
    const blind = await waitFor(() => a.last?.hiddenCards === 6 && a.last);
    expect(blind.hand).toHaveLength(g.hands[0].length - 6);
    const ids = new Set([...blind.hand.map((c) => c.suit + c.rank), ...blind.legal]);
    for (const h of g.hidden[0]) expect(ids.has(h.suit + h.rank)).toBe(false);
  });

  it('kombo: çek-at socket üzerinden, başkasının kartı görünmez, maç biter', async () => {
    const a = await client();
    const { code } = await call((ack) => a.emit('createRoom', { name: 'Kaan', token: 'token-kombo-a01' }, ack));
    a.emit('setMode', { mode: 'kombo' });
    for (const seat of [1, 2, 3] as const) a.emit('addBot', { seat });
    await waitFor(() => a.last?.seats.every((s) => s.name) && a.last.mode === 'kombo');
    expect((await call((ack) => a.emit('startGame', ack))).ok).toBe(true);
    const v = await waitFor(() => (a.last?.kombo ? a.last : undefined));
    expect(v.kombo!.hand).toHaveLength(5);
    const k = server.rooms.get(code!)!.kombo!;
    const others = [1, 2, 3].flatMap((s) => k.hands[s].map((c) => c.suit + c.rank));
    const json = JSON.stringify(v);
    // the only full hand in the view is mine
    const mine = new Set(v.kombo!.hand.map((c) => c.suit + c.rank));
    const top = v.kombo!.pileTop!;
    for (const id of others) expect(mine.has(id) || id === top.suit + top.rank).toBe(false);
    expect(json).not.toContain('"hands"');
    expect(json).not.toContain('"deck":');

    // invalid inputs are refused
    expect((await call((ack) => a.emit('kombo', { action: 'discard', card: 'ZZ', knock: false }, ack))).ok).toBe(false);
    expect((await call((ack) => a.emit('kombo', { action: 'draw', from: 'nowhere' } as never, ack))).ok).toBe(false);
    expect((await call((ack) => a.emit('kombo', { action: 'sell', charm: 'constructor' } as never, ack))).ok).toBe(false);

    // play my first turn by hand: draw from the pile, throw what I drew
    const mineTurn = await waitFor(() => a.last?.kombo?.turn === 0 && a.last.kombo.step === 'draw' && a.last, 8000);
    const pile = mineTurn.kombo!.pileTop!;
    expect((await call((ack) => a.emit('kombo', { action: 'draw', from: 'pile' }, ack))).ok).toBe(true);
    const six = await waitFor(() => a.last?.kombo?.hand.length === 6 && a.last);
    expect(six.kombo!.hand.some((c) => c.suit === pile.suit && c.rank === pile.rank)).toBe(true);
    // knocking on the first move is refused
    const r1 = await call((ack) => a.emit('kombo', { action: 'discard', card: pile.suit + pile.rank, knock: true }, ack));
    expect(r1.ok).toBe(false);
    expect((await call((ack) => a.emit('kombo', { action: 'discard', card: pile.suit + pile.rank, knock: false }, ack))).ok).toBe(true);
    expect(a.last!.kombo!.hand).toHaveLength(5);

    // let a bot play for me to the end
    a.emit('setAuto', { on: true });
    const end = await waitFor(() => a.last?.kombo?.phase === 'gameOver' && a.last, 30000);
    expect(end.kombo!.history).toHaveLength(12);
    expect(end.seats.map((s) => s.score)).toEqual(end.kombo!.seats.map((s) => s.score));
    // back to the lobby
    a.emit('newMatch');
    await waitFor(() => a.last?.phase === 'lobby' && a.last.mode === 'kombo');
  }, 40000);
});
