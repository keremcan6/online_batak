import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import type { Ack, ClientToServer, PlayerView, ServerToClient } from '../shared/types';
import { createBatakServer } from '../server/app';
import { TIMINGS } from '../server/rooms';

type Client = Socket<ServerToClient, ClientToServer> & { last?: PlayerView };

Object.assign(TIMINGS, { botThink: 1, afterTrick: 1, handEnd: 5, reconnectGrace: 150 });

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
  c.on('state', (v) => (c.last = v));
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
});
