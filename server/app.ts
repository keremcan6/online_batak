import express from 'express';
import { BAG_INFO, CHARM_INFO, POWER_INFO, SEAL_INFO } from '../shared/arcade';
import { K_CHARMS } from '../shared/kombo';
import { createServer } from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import type { Ack, BidValue, ClientToServer, PowerId, Seat, ServerToClient, Suit } from '../shared/types';
import { parseCard } from '../shared/cards';
import { RoomManager, type Sock } from './rooms';

export function createBatakServer() {
  const app = express();
  const http = createServer(app);
  const io = new Server<ClientToServer, ServerToClient>(http, {
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });
  const rooms = new RoomManager(io);

  app.get('/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.rooms.size });
  });

  // Serve the built React app in production (dist/public next to dist/server.js).
  const here = path.dirname(fileURLToPath(import.meta.url));
  const publicDir = path.join(here, 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir, { index: false, maxAge: '1h' }));
    app.get(/.*/, (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));
  }

  // ---------- input validation ----------

  const cleanName = (v: unknown): string | null => {
    if (typeof v !== 'string') return null;
    const n = v.replace(/\s+/g, ' ').trim().slice(0, 16);
    return n.length > 0 ? n : null;
  };
  const cleanToken = (v: unknown): string | null =>
    typeof v === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(v) ? v : null;
  const isSeat = (v: unknown): v is Seat => v === 0 || v === 1 || v === 2 || v === 3;
  const isSuit = (v: unknown): v is Suit => v === 'S' || v === 'H' || v === 'D' || v === 'C';
  const safeAck = (ack: unknown): ((r: Ack) => void) =>
    typeof ack === 'function' ? (ack as (r: Ack) => void) : () => {};

  function roomOf(sock: Sock) {
    return typeof sock.data.code === 'string' ? rooms.get(sock.data.code) : undefined;
  }

  io.on('connection', (sock: Sock) => {
    const leaveCurrent = () => roomOf(sock)?.leave(sock);

    sock.on('createRoom', (p, ackRaw) => {
      const ack = safeAck(ackRaw);
      const name = cleanName(p?.name);
      const token = cleanToken(p?.token);
      if (!name || !token) return ack({ ok: false, error: 'Geçerli bir isim girin.' });
      leaveCurrent();
      const room = rooms.create();
      if (!room) return ack({ ok: false, error: 'Sunucu dolu, biraz sonra tekrar deneyin.' });
      ack(room.join(sock, name, token));
    });

    sock.on('joinRoom', (p, ackRaw) => {
      const ack = safeAck(ackRaw);
      const name = cleanName(p?.name);
      const token = cleanToken(p?.token);
      const code = typeof p?.code === 'string' ? p.code.trim().toUpperCase() : '';
      if (!name || !token) return ack({ ok: false, error: 'Geçerli bir isim girin.' });
      const room = rooms.get(code);
      if (!room) return ack({ ok: false, error: 'Bu kodla bir oda bulunamadı.' });
      if (roomOf(sock) !== room) leaveCurrent();
      ack(room.join(sock, name, token));
    });

    sock.on('leaveRoom', () => leaveCurrent());

    sock.on('addBot', (p) => {
      if (isSeat(p?.seat)) roomOf(sock)?.addBot(sock, p.seat);
    });
    sock.on('removeBot', (p) => {
      if (isSeat(p?.seat)) roomOf(sock)?.removeBot(sock, p.seat);
    });

    sock.on('startGame', (ackRaw) => {
      const ack = safeAck(ackRaw);
      const room = roomOf(sock);
      ack(room ? room.start(sock) : { ok: false, error: 'Odada değilsiniz.' });
    });

    sock.on('newMatch', () => roomOf(sock)?.newMatch(sock));

    sock.on('bid', (p, ackRaw) => {
      const ack = safeAck(ackRaw);
      const v = p?.value;
      const value: BidValue | null = v === 'pass' ? 'pass' : typeof v === 'number' && Number.isInteger(v) ? v : null;
      const room = roomOf(sock);
      if (!room || value === null) return ack({ ok: false, error: 'Geçersiz ihale.' });
      ack(room.act(sock, (g, seat) => g.bid(seat, value)));
    });

    sock.on('chooseTrump', (p, ackRaw) => {
      const ack = safeAck(ackRaw);
      const room = roomOf(sock);
      if (!room || !isSuit(p?.suit)) return ack({ ok: false, error: 'Geçersiz koz.' });
      ack(room.act(sock, (g, seat) => g.chooseTrump(seat, p.suit)));
    });

    sock.on('playCard', (p, ackRaw) => {
      const ack = safeAck(ackRaw);
      const room = roomOf(sock);
      const card = typeof p?.card === 'string' ? parseCard(p.card) : null;
      if (!room || !card) return ack({ ok: false, error: 'Geçersiz kart.' });
      ack(room.act(sock, (g, seat) => g.play(seat, card)));
    });

    sock.on('setMode', (p) => {
      if (p?.mode === 'classic' || p?.mode === 'arcade' || p?.mode === 'kombo') roomOf(sock)?.setMode(sock, p.mode);
    });

    sock.on('setBag', (p) => {
      if (typeof p?.bag === 'string' && Object.hasOwn(BAG_INFO, p.bag)) roomOf(sock)?.setBag(sock, p.bag);
    });

    sock.on('setAuto', (p) => {
      if (typeof p?.on === 'boolean') roomOf(sock)?.setAuto(sock, p.on);
    });

    sock.on('usePower', (p, ackRaw) => {
      const ack = safeAck(ackRaw);
      const room = roomOf(sock);
      const power = p?.power as PowerId;
      if (!room || !Object.hasOwn(POWER_INFO, power)) return ack({ ok: false, error: 'Geçersiz güç.' });
      const target = isSeat(p?.target) ? p.target : undefined;
      const card = typeof p?.card === 'string' ? (parseCard(p.card) ?? undefined) : undefined;
      ack(room.usePower(sock, power, target, card));
    });

    sock.on('shop', (p, ackRaw) => {
      const ack = safeAck(ackRaw);
      const room = roomOf(sock);
      if (!room || !p || typeof p !== 'object') return ack({ ok: false, error: 'Geçersiz istek.' });
      switch (p.action) {
        case 'buyCharm':
          if (!Number.isInteger(p.index) || p.index < 0 || p.index > 3) return ack({ ok: false, error: 'Geçersiz tılsım.' });
          return ack(room.shopAction(sock, { action: 'buyCharm', index: p.index }));
        case 'sell':
          if (typeof p.charm !== 'string' || !Object.hasOwn(CHARM_INFO, p.charm)) return ack({ ok: false, error: 'Geçersiz tılsım.' });
          return ack(room.shopAction(sock, { action: 'sell', charm: p.charm }));
        case 'seal':
          if (typeof p.seal !== 'string' || !Object.hasOwn(SEAL_INFO, p.seal)) return ack({ ok: false, error: 'Geçersiz mühür.' });
          return ack(room.shopAction(sock, { action: 'seal', seal: p.seal }));
        case 'buyPower':
        case 'buyZodiac':
        case 'reroll':
        case 'ready':
          return ack(room.shopAction(sock, { action: p.action }));
        default:
          return ack({ ok: false, error: 'Geçersiz istek.' });
      }
    });

    sock.on('kombo', (p, ackRaw) => {
      const ack = safeAck(ackRaw);
      const room = roomOf(sock);
      if (!room || !p || typeof p !== 'object') return ack({ ok: false, error: 'Geçersiz istek.' });
      switch (p.action) {
        case 'draw':
          if (p.from !== 'deck' && p.from !== 'pile') return ack({ ok: false, error: 'Geçersiz istek.' });
          return ack(room.komboAction(sock, { action: 'draw', from: p.from }, null));
        case 'discard': {
          const card = typeof p.card === 'string' ? parseCard(p.card) : null;
          if (!card) return ack({ ok: false, error: 'Geçersiz kart.' });
          return ack(room.komboAction(sock, { action: 'discard', card: p.card, knock: p.knock === true }, card));
        }
        case 'buyCharm':
          if (!Number.isInteger(p.index) || p.index < 0 || p.index > 2) return ack({ ok: false, error: 'Geçersiz tılsım.' });
          return ack(room.komboAction(sock, { action: 'buyCharm', index: p.index }, null));
        case 'sell':
          if (typeof p.charm !== 'string' || !Object.hasOwn(K_CHARMS, p.charm)) return ack({ ok: false, error: 'Geçersiz tılsım.' });
          return ack(room.komboAction(sock, { action: 'sell', charm: p.charm }, null));
        case 'buyLevel':
        case 'reroll':
        case 'ready':
          return ack(room.komboAction(sock, { action: p.action }, null));
        default:
          return ack({ ok: false, error: 'Geçersiz istek.' });
      }
    });

    sock.on('chat', (p, ackRaw) => {
      const ack = safeAck(ackRaw);
      const room = roomOf(sock);
      if (!room || typeof p?.text !== 'string') return ack({ ok: false, error: 'Geçersiz mesaj.' });
      ack(room.sendChat(sock, p.text));
    });

    sock.on('disconnect', () => roomOf(sock)?.disconnected(sock));
  });

  return { app, http, io, rooms };
}
