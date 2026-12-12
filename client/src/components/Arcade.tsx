import { useEffect, useRef, useState } from 'react';
import type { Ack, BagId, GameEvent, GameMode, PlayerView, PowerId, Seat } from '../../../shared/types';
import { BAG_INFO, BOSS_INFO, CHARM_INFO, MODIFIER_INFO, POWER_INFO } from '../../../shared/arcade';
import { rankLabel } from '../../../shared/cards';
import { PixelSuit, PowerIcon } from '../pixel';
import { isMuted, onMuteChange, play, setMuted } from '../sfx';
import { socket } from '../socket';

export interface FloatText {
  id: number;
  seat: Seat;
  text: string;
  kind: 'plus' | 'cut' | 'gain' | 'power';
}
export interface Line {
  id: number;
  text: string;
  tone: 'info' | 'warn' | 'good';
}
export interface Big {
  id: number;
  title: string;
  sub?: string;
  tone: 'mod' | 'streak';
}

let uid = 0;

/**
 * Turns the server's public event log into sounds and on-screen effects.
 * Events already present when the table first renders (e.g. after a reload) are not replayed.
 */
export function useGameEffects(view: PlayerView) {
  const seen = useRef<number | null>(null);
  const [shake, setShake] = useState(0);
  const [floats, setFloats] = useState<FloatText[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [big, setBig] = useState<Big | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    const evs = view.events;
    const maxId = evs.length ? evs[evs.length - 1].id : 0;
    if (seen.current === null || maxId < seen.current) {
      seen.current = maxId; // first render, or a new match restarted the ids
      // Still bidding: show this hand's modifier card, which the lobby → table switch would otherwise skip.
      if (view.phase === 'bidding') {
        const deal = [...evs].reverse().find((e) => e.kind === 'deal');
        if (deal) handle(deal);
      }
      return;
    }
    const fresh = evs.filter((e) => e.id > seen.current!);
    seen.current = maxId;
    fresh.forEach(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.events]);

  // "your turn" chime
  const turnKey = `${view.phase}|${view.turn}|${view.handNo}`;
  const lastTurnKey = useRef(turnKey);
  useEffect(() => {
    if (turnKey !== lastTurnKey.current && view.turn === view.mySeat) play('myTurn');
    lastTurnKey.current = turnKey;
  }, [turnKey, view.turn, view.mySeat]);

  function name(s: Seat) {
    return viewRef.current.seats[s]?.name ?? '';
  }
  function addFloat(seat: Seat, text: string, kind: FloatText['kind']) {
    const f = { id: ++uid, seat, text, kind };
    setFloats((l) => [...l, f]);
    setTimeout(() => setFloats((l) => l.filter((x) => x.id !== f.id)), 1300);
  }
  function addLine(text: string, tone: Line['tone'] = 'info') {
    const l = { id: ++uid, text, tone };
    setLines((all) => [...all.slice(-2), l]);
    setTimeout(() => setLines((all) => all.filter((x) => x.id !== l.id)), 3000);
  }
  function showBig(b: Omit<Big, 'id'>) {
    const v = { ...b, id: ++uid };
    setBig(v);
    setTimeout(() => setBig((cur) => (cur?.id === v.id ? null : cur)), 2300);
  }

  function handle(e: GameEvent) {
    const me = viewRef.current.mySeat;
    switch (e.kind) {
      case 'deal':
        play('deal');
        if (e.boss) {
          showBig({ title: `PATRON: ${BOSS_INFO[e.boss].name}`, sub: BOSS_INFO[e.boss].desc, tone: 'streak' });
        } else if (viewRef.current.finalHand) {
          showBig({
            title: 'FİNAL ELİ',
            sub: `Bütün puanlar ×2${e.modifier ? ' · ' + MODIFIER_INFO[e.modifier].name : ''}`,
            tone: 'streak',
          });
        } else if (e.modifier) {
          const m = MODIFIER_INFO[e.modifier];
          showBig({ title: m.name, sub: m.desc, tone: 'mod' });
        }
        break;
      case 'bid':
        play('bid');
        break;
      case 'trump':
        play('select');
        break;
      case 'play':
        play('card');
        if (e.cut) {
          setTimeout(() => play('cut'), 60);
          setShake((n) => n + 1);
          addFloat(e.seat, 'KESTİ!', 'cut');
        }
        break;
      case 'trick':
        play('trick');
        addFloat(e.seat, '+1', 'plus');
        if (e.streak >= 3) {
          play('streak');
          showBig({ title: `${e.streak} EL SERİ!`, sub: name(e.seat), tone: 'streak' });
        }
        break;
      case 'handEnd':
        play(e.made ? 'made' : 'fail');
        break;
      case 'power': {
        play('power');
        const p = POWER_INFO[e.power].name;
        addFloat(e.seat, p.toUpperCase(), 'power');
        if (e.target !== undefined && e.target === me && e.seat !== me) {
          addLine(
            e.power === 'swap'
              ? `${name(e.seat)} seninle kart takas etti!`
              : e.power === 'thief'
                ? `${name(e.seat)} gücünü çaldı!`
                : `${name(e.seat)} sana Dürbün tuttu!`,
            'warn',
          );
        } else {
          addLine(`${name(e.seat)} ${p} kullandı${e.target !== undefined ? ` → ${name(e.target)}` : ''}`);
        }
        break;
      }
      case 'powerGained':
        if (e.reason === 'start') break;
        if (e.seat === me) play('gain');
        addFloat(e.seat, `+${POWER_INFO[e.power].name}`, 'gain');
        addLine(
          `${name(e.seat)} ${POWER_INFO[e.power].name} kazandı (${
            e.reason === 'made' ? 'ihaleyi tutturdu' : e.reason === 'hunter' ? 'Avcı' : 'seri'
          })`,
          'good',
        );
        break;
      case 'timeout':
        addLine(`${name(e.seat)} süresi doldu, bot oynadı`, 'warn');
        break;
      case 'charm': {
        const label =
          e.charm === 'raider'
            ? ' +1 altın'
            : e.charm === 'diamondMaster'
              ? ' +2 altın'
              : e.charm === 'dice' || e.charm === 'lastAct'
                ? ' +2'
                : ['royal', 'lowly', 'cutter', 'heartLove', 'spadeOath', 'clubFox', 'smallFry', 'family', 'trumpRain'].includes(e.charm)
                  ? ' +1'
                  : '!';
        addFloat(e.seat, `${CHARM_INFO[e.charm].name.toUpperCase()}${label}`, 'gain');
        if (e.charm === 'longArm') addLine(`${name(e.seat)} Uzun Kol kullandı (renge uymadı)`, 'warn');
        break;
      }
      case 'special':
        if (e.special === 'bomb') {
          play('fail');
          setShake((n) => n + 1);
          addFloat(e.seat, 'BOMBA! −3', 'cut');
          addLine(`${name(e.seat)} bombayı aldı!`, 'warn');
        } else {
          play('made');
          addFloat(e.seat, 'ALTIN! +2', 'plus');
          addLine(`${name(e.seat)} altın kartı aldı!`, 'good');
        }
        break;
      case 'gold':
        if (e.seat === me && e.amount > 0) addFloat(e.seat, `+${e.amount} altın`, 'plus');
        break;
    }
  }

  return { shake, floats, lines, big };
}

/** Effects layer drawn on top of the board. */
export function EffectsLayer({
  fx,
  posOf,
}: {
  fx: ReturnType<typeof useGameEffects>;
  posOf: (s: Seat) => string;
}) {
  return (
    <>
      <div className="announcer" aria-live="polite">
        {fx.lines.map((l) => (
          <div key={l.id} className={`announce ${l.tone}`}>
            {l.text}
          </div>
        ))}
      </div>
      {fx.floats.map((f) => (
        <div key={f.id} className={`float-text ${f.kind} float-${posOf(f.seat)}`}>
          {f.text}
        </div>
      ))}
      {fx.big && (
        <div key={fx.big.id} className={`big-banner ${fx.big.tone}`}>
          <div className="big-title">{fx.big.title}</div>
          {fx.big.sub && <div className="big-sub">{fx.big.sub}</div>}
        </div>
      )}
    </>
  );
}

/** Draining bar for the arcade move timer. */
export function TurnTimer({ view }: { view: PlayerView }) {
  const [deadline, setDeadline] = useState<number | null>(null);
  const mine = view.turn === view.mySeat;

  useEffect(() => {
    if (view.turnMsLeft === null) {
      setDeadline(null);
      return;
    }
    const d = Date.now() + view.turnMsLeft;
    // ignore small differences caused by unrelated updates
    setDeadline((old) => (old !== null && Math.abs(old - d) < 400 ? old : d));
  }, [view]);

  // tick in the last 5 seconds of my own turn
  useEffect(() => {
    if (!deadline || !mine) return;
    const t = setInterval(() => {
      const left = deadline - Date.now();
      if (left > 0 && left <= 5000) play('tick');
    }, 1000);
    return () => clearInterval(t);
  }, [deadline, mine]);

  if (!deadline) return null;
  const left = Math.max(0, deadline - Date.now());
  const from = Math.min(1, left / view.turnMsTotal);
  return (
    <div className={`turn-timer ${mine ? 'mine' : ''}`}>
      <div
        key={deadline}
        className="turn-timer-fill"
        style={{ ['--from' as string]: from, animationDuration: `${left}ms` }}
      />
    </div>
  );
}

export type CardPick = { power: 'swap'; target: Seat } | { power: 'scepter' };

/** Hover (or keyboard focus) tooltip; on touch screens the tap dialogs explain things instead. */
export function Tip({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <span className="tip" data-tip={text} tabIndex={-1}>
      {children}
    </span>
  );
}

/** "Let a bot play for me" toggle. */
export function AutoButton({ view }: { view: PlayerView }) {
  const on = view.seats[view.mySeat].auto;
  return (
    <button
      className={`btn ghost small auto-btn ${on ? 'on' : ''}`}
      onClick={() => socket.emit('setAuto', { on: !on })}
      title={on ? 'Kontrolü geri al' : 'Botu benim yerime oynat'}
    >
      {on ? '🤖 Oto: açık' : '🤖 Oto'}
    </button>
  );
}

/** My power slots and the dialog to use one. */
export function PowerBar({
  view,
  onAck,
  onPick,
}: {
  view: PlayerView;
  onAck: (r: Ack) => void;
  /** swap / scepter need a card from my hand: the table switches the hand into pick mode */
  onPick: (pick: CardPick) => void;
}) {
  const [open, setOpen] = useState<PowerId | null>(null);
  const me = view.mySeat;
  const mine = view.seats[me].powers;
  const usable = ['bidding', 'trump', 'playing'].includes(view.phase);
  // shield / multiplier only before the first card of the hand
  const early = view.phase !== 'playing' || (view.trick.length === 0 && !view.lastTrick);
  const opponents = ([0, 1, 2, 3] as Seat[]).filter((s) => s !== me && view.seats[s].cardCount > 0);
  const slots = 2 + (view.seats[me].charms.some((c) => c.id === 'pocket') ? 1 : 0);
  const targets = open === 'thief' ? ([0, 1, 2, 3] as Seat[]).filter((s) => s !== me && view.seats[s].powers.length > 0) : opponents;

  const use = (power: PowerId, target?: Seat) => {
    socket.emit('usePower', { power, target }, (r) => {
      onAck(r);
      if (r.ok) setOpen(null);
    });
  };

  return (
    <>
      <div className="power-bar">
        {Array.from({ length: Math.max(slots, mine.length) }, (_, i) => {
          const p = mine[i];
          return p ? (
            <Tip key={i} text={`${POWER_INFO[p].name}: ${POWER_INFO[p].desc}`}>
              <button className="power-slot" disabled={!usable} onClick={() => setOpen(p)}>
                <PowerIcon power={p} />
                <span>{POWER_INFO[p].name}</span>
              </button>
            </Tip>
          ) : (
            <div key={i} className="power-slot empty">
              <span>boş</span>
            </div>
          );
        })}
        {view.seats[me].active.map((p) => (
          <span key={p} className="active-chip" title={POWER_INFO[p].desc}>
            <PowerIcon power={p} /> açık
          </span>
        ))}
      </div>

      {open && (
        <div className="overlay" onClick={() => setOpen(null)}>
          <div className="modal power-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="power-dialog-icon">
              <PowerIcon power={open} />
            </div>
            <h2>{POWER_INFO[open].name}</h2>
            <p>{POWER_INFO[open].desc}</p>
            <p className="hint">Ne zaman: {POWER_INFO[open].when}</p>
            {open === 'scepter' ? (
              <div className="row">
                <button className="btn" onClick={() => setOpen(null)}>
                  Vazgeç
                </button>
                <button
                  className="btn primary"
                  disabled={view.scepter !== null}
                  onClick={() => {
                    setOpen(null);
                    onPick({ power: 'scepter' });
                  }}
                >
                  {view.scepter ? 'Bu elde kullandın' : 'Kart seç'}
                </button>
              </div>
            ) : open === 'shield' || open === 'multiplier' || open === 'secondChance' ? (
              <div className="row">
                <button className="btn" onClick={() => setOpen(null)}>
                  Vazgeç
                </button>
                <button className="btn primary" disabled={!early} onClick={() => use(open)}>
                  {early ? 'Kullan' : 'Süresi geçti'}
                </button>
              </div>
            ) : (
              <>
                <p>Kime?</p>
                <div className="target-row">
                  {targets.length === 0 && <p className="hint">Uygun rakip yok.</p>}
                  {targets.map((s) => (
                    <button
                      key={s}
                      className="btn blue"
                      onClick={() => {
                        if (open === 'swap') {
                          setOpen(null);
                          onPick({ power: 'swap', target: s });
                        } else use(open, s);
                      }}
                    >
                      {view.seats[s].name}
                    </button>
                  ))}
                </div>
                <div className="row">
                  <button className="btn" onClick={() => setOpen(null)}>
                    Vazgeç
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Small public power info + private peeks for a seat badge. */
export function SeatPowers({ view, seat }: { view: PlayerView; seat: Seat }) {
  if (view.mode !== 'arcade') return null;
  const s = view.seats[seat];
  const peeks = view.peeks.filter((p) => p.seat === seat);
  if (s.powers.length === 0 && s.active.length === 0 && peeks.length === 0) return null;
  return (
    <div className="seat-powers">
      {s.active.map((p) => (
        <span key={'a' + p} className="mini-power active" title={POWER_INFO[p].name + ' açık'}>
          <PowerIcon power={p} />
        </span>
      ))}
      {seat !== view.mySeat &&
        s.powers.map((p, i) => (
          <Tip key={i} text={`${POWER_INFO[p].name}: ${POWER_INFO[p].desc}`}>
            <span className="mini-power">
              <PowerIcon power={p} />
            </span>
          </Tip>
        ))}
      {peeks.map((p) => (
        <span key={p.card.suit + p.card.rank} className="peek-chip" title="Dürbünle gördüğün kart">
          👁 {rankLabel(p.card.rank)}
          <PixelSuit suit={p.card.suit} className="suit-icon tiny" />
        </span>
      ))}
    </div>
  );
}

export function MuteButton() {
  const [m, setM] = useState(isMuted());
  useEffect(() => onMuteChange(setM), []);
  return (
    <button className="btn ghost small mute-btn" onClick={() => setMuted(!m)} aria-label={m ? 'Sesi aç' : 'Sesi kapat'}>
      {m ? '🔇' : '🔊'}
    </button>
  );
}

/** Pixel confetti burst. */
export function Confetti() {
  const colors = ['#e4393b', '#1b8ee0', '#f0951c', '#45b35a', '#f6c140', '#f7f3ea'];
  const bits = Array.from({ length: 36 }, (_, i) => ({
    left: Math.random() * 100,
    delay: Math.random() * 0.4,
    dur: 1.4 + Math.random() * 1.2,
    color: colors[i % colors.length],
    drift: (Math.random() - 0.5) * 80,
    size: 6 + Math.floor(Math.random() * 3) * 3,
  }));
  return (
    <div className="confetti" aria-hidden>
      {bits.map((b, i) => (
        <i
          key={i}
          style={{
            left: `${b.left}%`,
            background: b.color,
            width: b.size,
            height: b.size,
            animationDelay: `${b.delay}s`,
            animationDuration: `${b.dur}s`,
            ['--drift' as string]: `${b.drift}px`,
          }}
        />
      ))}
    </div>
  );
}

/** Lobby (arcade): every player picks a starting bag. */
export function BagPicker({ view }: { view: PlayerView }) {
  if (view.mode !== 'arcade') return null;
  const mine = view.seats[view.mySeat].bag;
  return (
    <div className="bag-picker">
      <p className="rules-sub">Başlangıç çantan</p>
      <div className="bag-opts">
        {(Object.keys(BAG_INFO) as BagId[]).map((b) => (
          <button
            key={b}
            className={`bag-opt ${mine === b ? 'on' : ''}`}
            aria-pressed={mine === b}
            onClick={() => socket.emit('setBag', { bag: b })}
          >
            <b>{BAG_INFO[b].name}</b>
            <small>{BAG_INFO[b].desc}</small>
          </button>
        ))}
      </div>
      <p className="hint">Botlar rastgele seçer.</p>
    </div>
  );
}

/** Lobby: classic / arcade picker (host) or read-only label (others). */
export function ModePicker({ view }: { view: PlayerView }) {
  const isHost = view.hostSeat === view.mySeat;
  const set = (mode: GameMode) => socket.emit('setMode', { mode });
  const opt = (mode: GameMode, title: string, desc: string) => (
    <button
      className={`mode-opt ${view.mode === mode ? 'on' : ''}`}
      disabled={!isHost}
      onClick={() => set(mode)}
      aria-pressed={view.mode === mode}
    >
      <b>{title}</b>
      <small>{desc}</small>
    </button>
  );
  return (
    <div className="mode-picker">
      {opt('classic', 'Klasik', 'Bildiğin ihaleli batak')}
      {opt('arcade', 'Arcade', 'El kartları, güçler, 15 sn hamle süresi')}
      {opt('kombo', 'Kombo (yeni)', 'Çek-at, poker elleri, Kapat! Tılsımlarla puanını katla')}
      {!isHost && <p className="hint">Modu oda sahibi seçer.</p>}
    </div>
  );
}
