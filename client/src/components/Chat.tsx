import { useEffect, useRef, useState } from 'react';
import { CHAT_MAX_LENGTH, type Ack, type ChatMessage, type Seat } from '../../../shared/types';
import { socket } from '../socket';

/** a message plus the local time it arrived (0 for history loaded on join) */
export type LocalChat = ChatMessage & { at: number };

const QUICK = ['👍', '😂', '😮', '😡', 'Hadi!', 'Helal!', 'Of be…'];

interface Props {
  messages: LocalChat[];
  mySeat: Seat;
  onClose: () => void;
  onAck: (r: Ack) => void;
}

/** Bottom sheet with the room's messages and an input. */
export function ChatPanel({ messages, mySeat, onClose, onAck }: Props) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const send = (t: string) => {
    const v = t.trim();
    if (!v) return;
    socket.emit('chat', { text: v }, onAck);
  };

  return (
    <div className="overlay chat-overlay" onClick={onClose}>
      <div className="chat-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Sohbet</h2>
          <button className="btn ghost small" onClick={onClose}>
            Kapat ✕
          </button>
        </div>
        <div className="chat-list" ref={listRef}>
          {messages.length === 0 && <p className="hint">Henüz mesaj yok. İlk sen yaz!</p>}
          {messages.map((m) => (
            <div key={m.id} className={`chat-msg ${m.seat === mySeat ? 'mine' : ''}`}>
              {m.seat !== mySeat && <span className="chat-name">{m.name}</span>}
              <span className="chat-text">{m.text}</span>
              <span className="chat-time">
                {new Date(m.ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))}
        </div>
        <div className="chat-quick">
          {QUICK.map((q) => (
            <button key={q} className="btn small" onClick={() => send(q)}>
              {q}
            </button>
          ))}
        </div>
        <form
          className="chat-form"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
            setText('');
          }}
        >
          <input
            value={text}
            maxLength={CHAT_MAX_LENGTH}
            placeholder="Mesaj yaz…"
            enterKeyHint="send"
            autoFocus={!/Mobi|Android/i.test(navigator.userAgent)}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="btn primary" type="submit" disabled={!text.trim()}>
            Gönder
          </button>
        </form>
      </div>
    </div>
  );
}

/** Topbar button with unread badge. */
export function ChatButton({ unread, onClick }: { unread: number; onClick: () => void }) {
  return (
    <button className="btn ghost small chat-btn" onClick={onClick} aria-label="Sohbet">
      💬
      {unread > 0 && <span className="badge">{unread > 9 ? '9+' : unread}</span>}
    </button>
  );
}

/** Latest message per seat that is younger than `ms`, re-rendered as it expires. */
export function useRecentBySeat(messages: LocalChat[], ms = 5000): Map<Seat, LocalChat> {
  const [, tick] = useState(0);
  const now = Date.now();
  const map = new Map<Seat, LocalChat>();
  for (const m of messages) if (now - m.at < ms) map.set(m.seat, m);
  const soonest = Math.min(...[...map.values()].map((m) => m.at + ms - now));

  useEffect(() => {
    if (!Number.isFinite(soonest)) return;
    const t = setTimeout(() => tick((n) => n + 1), Math.max(50, soonest));
    return () => clearTimeout(t);
  }, [soonest, messages]);

  return map;
}
