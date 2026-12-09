import { io, type Socket } from 'socket.io-client';
import type { Ack, ClientToServer, ServerToClient } from '../../shared/types';

export const socket: Socket<ServerToClient, ClientToServer> = io({
  transports: ['websocket', 'polling'],
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
});

function randomToken(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Anonymous identity kept in this browser so a player can rejoin their seat. */
export function getToken(): string {
  // ?test in the URL gives each tab its own identity (handy for trying 4 tabs on one computer)
  const store = new URLSearchParams(location.search).has('test') ? sessionStorage : localStorage;
  let t = store.getItem('batak.token');
  if (!t) {
    t = randomToken();
    store.setItem('batak.token', t);
  }
  return t;
}

export const storage = {
  get name() {
    return localStorage.getItem('batak.name') ?? '';
  },
  set name(v: string) {
    localStorage.setItem('batak.name', v);
  },
};

export type { Ack };
