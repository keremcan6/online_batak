import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ack, PlayerView } from '../../shared/types';
import { getToken, socket, storage } from './socket';
import { Home } from './components/Home';
import { Lobby } from './components/Lobby';
import { Table } from './components/Table';

function codeFromUrl(): string {
  const m = /^\/oda\/([A-Za-z0-9]{4,8})\/?$/.exec(location.pathname);
  return m ? m[1].toUpperCase() : '';
}

function setUrl(code: string | null) {
  const path = code ? `/oda/${code}` : '/';
  if (location.pathname !== path) history.pushState(null, '', path + location.search);
}

export function App() {
  const [view, setView] = useState<PlayerView | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [toast, setToast] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  /** room we want to be in; re-joined automatically after a reconnect */
  const wanted = useRef<{ code: string; name: string } | null>(
    codeFromUrl() && storage.name ? { code: codeFromUrl(), name: storage.name } : null,
  );
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const showError = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const handleAck = useCallback(
    (r: Ack) => {
      if (!r.ok && r.error) showError(r.error);
    },
    [showError],
  );

  const join = useCallback(
    (code: string, name: string) => {
      setJoining(true);
      socket.emit('joinRoom', { code, name, token: getToken() }, (r) => {
        setJoining(false);
        if (r.ok) {
          wanted.current = { code: r.code!, name };
          setUrl(r.code!);
        } else {
          wanted.current = null;
          setView(null);
          showError(r.error ?? 'Odaya girilemedi.');
        }
      });
    },
    [showError],
  );

  const create = useCallback(
    (name: string) => {
      setJoining(true);
      socket.emit('createRoom', { name, token: getToken() }, (r) => {
        setJoining(false);
        if (r.ok) {
          wanted.current = { code: r.code!, name };
          setUrl(r.code!);
        } else showError(r.error ?? 'Oda kurulamadı.');
      });
    },
    [showError],
  );

  const leave = useCallback(() => {
    socket.emit('leaveRoom');
    wanted.current = null;
    setView(null);
    setUrl(null);
  }, []);

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      if (wanted.current) join(wanted.current.code, wanted.current.name);
    };
    const onDisconnect = () => setConnected(false);
    const onState = (v: PlayerView) => setView(v);
    const onKicked = (reason: string) => {
      wanted.current = null;
      setView(null);
      showError(reason);
    };
    const onPop = () => {
      if (!codeFromUrl() && wanted.current) leave();
    };
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('state', onState);
    socket.on('kicked', onKicked);
    window.addEventListener('popstate', onPop);
    if (socket.connected) onConnect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('state', onState);
      socket.off('kicked', onKicked);
      window.removeEventListener('popstate', onPop);
    };
  }, [join, leave, showError]);

  let screen;
  if (!view) {
    screen = (
      <Home
        initialCode={codeFromUrl()}
        busy={joining || (!!wanted.current && connected)}
        onCreate={(name) => {
          storage.name = name;
          create(name);
        }}
        onJoin={(code, name) => {
          storage.name = name;
          join(code, name);
        }}
      />
    );
  } else if (view.phase === 'lobby') {
    screen = <Lobby view={view} onLeave={leave} onAck={handleAck} />;
  } else {
    screen = <Table view={view} onLeave={leave} onAck={handleAck} />;
  }

  return (
    <>
      {screen}
      {!connected && <div className="banner">Bağlantı koptu, yeniden bağlanılıyor…</div>}
      {toast && (
        <div className="toast" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}
    </>
  );
}
