import { useState } from 'react';
import type { Ack, PlayerView, Seat } from '../../../shared/types';
import { socket } from '../socket';
import type { ChatProps } from '../App';
import { ChatButton } from './Chat';
import { BagPicker, ModePicker, MuteButton } from './Arcade';

interface Props {
  view: PlayerView;
  onLeave: () => void;
  onAck: (r: Ack) => void;
  chat: ChatProps;
}

export function Lobby({ view, onLeave, onAck, chat }: Props) {
  const [copied, setCopied] = useState(false);
  const isHost = view.hostSeat === view.mySeat;
  const link = `${location.origin}/oda/${view.code}`;
  const full = view.seats.every((s) => s.name);

  const share = async () => {
    try {
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) {
        await navigator.share({ title: 'Batak', text: 'Batak oynayalım!', url: link });
      } else {
        await navigator.clipboard.writeText(link);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* user cancelled */
    }
  };

  return (
    <div className="lobby">
      <div className="lobby-head">
        <button className="btn ghost" onClick={onLeave}>
          ← Çık
        </button>
        <div className="room-code">
          Oda <b>{view.code}</b>
        </div>
        <MuteButton />
        <ChatButton unread={chat.unread} onClick={chat.open} />
      </div>

      <div className="share-box">
        <div className="link">{link}</div>
        <button className="btn primary" onClick={share}>
          {copied ? 'Kopyalandı ✓' : 'Linki paylaş'}
        </button>
      </div>

      <ModePicker view={view} />
      <BagPicker view={view} />

      <ul className="seat-list">
        {view.seats.map((s, i) => (
          <li key={i} className={s.name ? 'taken' : 'empty'}>
            <span className="seat-no">{i + 1}</span>
            <span className="seat-name">
              {s.name ?? 'Boş koltuk'}
              {i === view.mySeat && <em> (sen)</em>}
              {i === view.hostSeat && <span className="tag">oda sahibi</span>}
              {s.isBot && <span className="tag bot">bot</span>}
              {s.name && !s.connected && <span className="tag off">bağlantı yok</span>}
            </span>
            {isHost && !s.name && (
              <button className="btn small" onClick={() => socket.emit('addBot', { seat: i as Seat })}>
                + Bot
              </button>
            )}
            {isHost && s.isBot && (
              <button className="btn small ghost" onClick={() => socket.emit('removeBot', { seat: i as Seat })}>
                Çıkar
              </button>
            )}
          </li>
        ))}
      </ul>

      {isHost ? (
        <button className="btn primary big" disabled={!full} onClick={() => socket.emit('startGame', onAck)}>
          {full ? 'Oyunu başlat' : 'Oyuncular bekleniyor…'}
        </button>
      ) : (
        <p className="hint">Oda sahibinin oyunu başlatması bekleniyor…</p>
      )}
      {isHost && !full && <p className="hint">Eksik koltuklara bot ekleyebilirsin.</p>}
    </div>
  );
}
