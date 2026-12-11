import { useEffect, useMemo, useState } from 'react';
import type { Ack, PlayerView, Seat, SeatView, Suit, TrickCard } from '../../../shared/types';
import type { ChatProps } from '../App';
import { ChatButton, useRecentBySeat, type LocalChat } from './Chat';
import { SUITS, SUIT_NAME, cardId, sortHand } from '../../../shared/cards';
import { PixelSuit } from '../pixel';
import { MyCharms, SeatCharms, Shop } from './Shop';
import { rankLabel } from '../../../shared/cards';
import { socket } from '../socket';
import { CardView } from './CardView';
import { ScoreSheet } from './ScoreSheet';
import {
  AutoButton,
  Confetti,
  EffectsLayer,
  MuteButton,
  PowerBar,
  SeatPowers,
  TurnTimer,
  useGameEffects,
  type CardPick,
} from './Arcade';
import { BAG_INFO, BOSS_INFO, MODIFIER_INFO, POWER_INFO } from '../../../shared/arcade';
import { play } from '../sfx';

interface Props {
  view: PlayerView;
  onLeave: () => void;
  onAck: (r: Ack) => void;
  chat: ChatProps;
}

/** 0 = me (bottom), 1 = right (plays after me), 2 = across, 3 = left. */
type Pos = 'bottom' | 'right' | 'top' | 'left';
const POS: Pos[] = ['bottom', 'right', 'top', 'left'];

function SuitIcon({ suit }: { suit: Suit }) {
  return <PixelSuit suit={suit} className="suit-icon" title />;
}

export function Table({ view, onLeave, onAck, chat }: Props) {
  const [showScores, setShowScores] = useState(false);
  const [pick, setPick] = useState<CardPick | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const bubbles = useRecentBySeat(chat.messages);
  const fx = useGameEffects(view);
  const arcade = view.mode === 'arcade';
  const me = view.mySeat;
  const pos = (seat: Seat): Pos => POS[(seat - me + 4) % 4];
  const myTurn = view.turn === me;
  const hand = useMemo(() => sortHand(view.hand), [view.hand]);
  const legal = new Set(view.legal);
  const nameOf = (s: Seat | null) => (s === null ? '' : (view.seats[s].name ?? ''));

  const showingLast = view.trick.length === 0 && view.lastTrick !== null;
  const centerCards: TrickCard[] = showingLast ? view.lastTrick!.cards : view.trick;

  // leave swap-pick mode if the moment has passed
  useEffect(() => {
    if (pick !== null && !['bidding', 'trump', 'playing'].includes(view.phase)) setPick(null);
  }, [view.phase, pick]);

  const pickCard = (id: string) => {
    if (!pick) return;
    socket.emit('usePower', { power: pick.power, target: pick.power === 'swap' ? pick.target : undefined, card: id }, onAck);
    setPick(null);
  };
  const swapTarget = pick !== null ? pick : null;
  const isScepter = (card: { suit: string; rank: number }) =>
    (view.scepter && view.scepter.suit === card.suit && view.scepter.rank === card.rank) ||
    view.sceptersPlayed.includes(cardId(card as never));

  // hover explanations for special cards
  const cardTip = (card: { suit: string; rank: number }): string | undefined => {
    const parts: string[] = [];
    const sp = view.special;
    if (sp && sp.suit === card.suit && sp.rank === card.rank && (view.modifier === 'golden' || view.modifier === 'bomb')) {
      const m = MODIFIER_INFO[view.modifier];
      parts.push(`${view.modifier === 'bomb' ? '💣' : '★'} ${m.name}: ${m.desc}`);
    }
    if (isScepter(card)) parts.push(`♛ ${POWER_INFO.scepter.name}: ${POWER_INFO.scepter.desc}`);
    return parts.length ? parts.join(' · ') : undefined;
  };
  useEffect(() => setHint(null), [view.phase, view.trick.length, view.hand.length]);

  const leave = () => {
    if (confirm('Oyundan çıkmak istiyor musun? Yerine bot oynayacak.')) onLeave();
  };

  let status = '';
  if (view.phase === 'bidding') status = myTurn ? 'İhale sırası sende' : `${nameOf(view.turn)} ihale düşünüyor…`;
  else if (view.phase === 'trump')
    status = myTurn ? 'Kozu seç' : `${nameOf(view.highBidder)} kozu seçiyor…`;
  else if (view.phase === 'playing') status = myTurn ? 'Sıra sende' : `${nameOf(view.turn)} oynuyor…`;

  return (
    <div className={`table ${fx.shake % 2 ? 'shake-a' : fx.shake ? 'shake-b' : ''}`}>
      <header className="topbar">
        <button className="btn ghost small" onClick={leave}>
          ← Çık
        </button>
        <div className="info">
          <span>
            El <b>{view.handNo}</b>/{view.totalHands}
          </span>
          {view.highBidder !== null && view.phase !== 'bidding' && (
            <span>
              İhale <b>{view.highBid}</b> · {nameOf(view.highBidder)}
            </span>
          )}
          {view.trump && (
            <span className="trump-badge">
              Koz <SuitIcon suit={view.trump} />
            </span>
          )}
          {view.modifier === 'noTrump' && view.phase !== 'bidding' && <span className="trump-badge">Kozsuz</span>}
          {view.finalHand && <span className="mod-badge final">FİNAL ×2</span>}
          {view.boss && (
            <span className="mod-badge boss" title={BOSS_INFO[view.boss].desc}>
              Patron: {BOSS_INFO[view.boss].name}
            </span>
          )}
          {view.noTrumpTricksLeft > 0 && <span className="trump-badge">Koz {view.noTrumpTricksLeft} el sonra</span>}
          {view.modifier && (
            <span className="mod-badge" title={MODIFIER_INFO[view.modifier].desc}>
              {MODIFIER_INFO[view.modifier].name}
            </span>
          )}
          {view.special && (
            <span className={`special-badge ${view.modifier === 'bomb' ? 'bomb' : 'golden'}`} title={MODIFIER_INFO[view.modifier!].desc}>
              {view.modifier === 'bomb' ? '💣' : '★'} {rankLabel(view.special.rank)}
              <SuitIcon suit={view.special.suit} />
            </span>
          )}
        </div>
        <div className="topbar-right">
          <AutoButton view={view} />
          <MuteButton />
          <ChatButton unread={chat.unread} onClick={chat.open} />
          <button className="btn ghost small" onClick={() => setShowScores(true)}>
            Puanlar
          </button>
        </div>
      </header>

      <main className="board">
        {view.seats.map((s, i) =>
          i === me ? null : (
            <SeatBadge key={i} seat={i as Seat} s={s} view={view} position={pos(i as Seat)} bubble={bubbles.get(i as Seat)} />
          ),
        )}

        <EffectsLayer fx={fx} posOf={pos} />

        <div className={`trick ${showingLast ? 'collected' : ''}`}>
          {centerCards.map((tc) => (
            <CardView
              key={cardId(tc.card)}
              card={tc.card}
              className={`in-trick at-${pos(tc.seat)} ${
                view.special && view.special.suit === tc.card.suit && view.special.rank === tc.card.rank
                  ? `special-${view.modifier === 'bomb' ? 'bomb' : 'golden'}`
                  : ''
              } ${view.sceptersPlayed.includes(cardId(tc.card)) ? 'scepter' : ''}`}
              tip={cardTip(tc.card)}
              onHint={setHint}
            />
          ))}
          {showingLast && view.phase === 'playing' && (
            <div className="trick-winner">{nameOf(view.lastTrick!.winner)} aldı</div>
          )}
        </div>
      </main>

      <section className="me-area">
        <div className="me-row">
          <SeatBadge seat={me} s={view.seats[me]} view={view} position="bottom" bubble={bubbles.get(me)} />
          <div className="status-col">
            <div className={`status ${myTurn ? 'mine' : ''}`}>{status}</div>
            {arcade && <TurnTimer view={view} />}
          </div>
        </div>

        {arcade && swapTarget === null && <PowerBar view={view} onAck={onAck} onPick={setPick} />}
        {arcade && swapTarget === null && <MyCharms view={view} />}
        {swapTarget !== null && (
          <div className="panel swap-panel">
            <span>
              {pick?.power === 'swap' ? (
                <>
                  Takas: <b>{nameOf(pick.target)}</b> oyuncusuna vereceğin kartı seç
                </>
              ) : (
                <>
                  Asa: en büyük sayılacak kartını seç (as olmasın)
                </>
              )}
            </span>
            <button className="btn small" onClick={() => setPick(null)}>
              Vazgeç
            </button>
          </div>
        )}

        {view.phase === 'bidding' && myTurn && <BidPanel view={view} onAck={onAck} />}
        {view.phase === 'trump' && myTurn && <TrumpPanel view={view} onAck={onAck} />}

        {hint && <div className="card-hint">{hint}</div>}
        <div className="hand" style={{ ['--n' as string]: hand.length + view.hiddenCards }}>
          {hand.map((c, i) => {
            const id = cardId(c);
            const ok = swapTarget === null && view.phase === 'playing' && myTurn && legal.has(id);
            // fan the hand out in a gentle arc
            const off = i - (hand.length - 1) / 2;
            const sp = view.special;
            const special = sp && sp.suit === c.suit && sp.rank === c.rank ? (view.modifier === 'bomb' ? 'bomb' : 'golden') : '';
            return (
              <CardView
                key={id}
                card={c}
                style={{
                  ['--i' as string]: i,
                  ['--fan' as string]: `${off * 1.6}deg`,
                  ['--arc' as string]: `${off * off * 0.22}px`,
                }}
                className={[special ? `special-${special}` : '', isScepter(c) ? 'scepter' : ''].join(' ')}
                tip={cardTip(c)}
                onHint={setHint}
                playable={ok || swapTarget !== null}
                dimmed={swapTarget === null && view.phase === 'playing' && myTurn && !ok}
                onClick={
                  swapTarget !== null
                    ? () => pickCard(id)
                    : ok
                      ? () => socket.emit('playCard', { card: id }, onAck)
                      : undefined
                }
              />
            );
          })}
          {Array.from({ length: view.hiddenCards }, (_, i) => (
            <div
              key={'hid' + i}
              className="card back"
              title="Kör Masa: ilk kart atılınca açılır"
              onMouseEnter={() => setHint('🙈 Kör Masa: bu kartı ihale ve koz seçimi bitip ilk kart atılınca göreceksin.')}
              onMouseLeave={() => setHint(null)}
              style={{ ['--i' as string]: hand.length + i }}
            />
          ))}
        </div>
      </section>

      {view.phase === 'handEnd' && <HandSummary view={view} onAck={onAck} />}
      {view.phase === 'gameOver' && <GameOver view={view} onLeave={onLeave} onScores={() => setShowScores(true)} />}
      {showScores && <ScoreSheet view={view} onClose={() => setShowScores(false)} />}
    </div>
  );
}

function SeatBadge({
  seat,
  s,
  view,
  position,
  bubble,
}: {
  seat: Seat;
  s: SeatView;
  view: PlayerView;
  position: Pos;
  bubble?: LocalChat;
}) {
  const active = view.turn === seat;
  const isBidder = view.highBidder === seat && view.phase !== 'bidding';
  let bidText: string | null = null;
  if (view.phase === 'bidding') bidText = s.bid === null ? null : s.bid === 'pass' ? 'Pas' : `${s.bid}`;

  return (
    <div className={`seat seat-${position} ${active ? 'active' : ''} ${isBidder ? 'bidder' : ''}`}>
      <div className="seat-name">
        {view.dealer === seat && <span className="dealer" title="Dağıtan">D</span>}
        {s.name}
      </div>
      <div className="seat-meta">
        {bidText !== null && <span className={`bid-chip ${bidText === 'Pas' ? 'pass' : ''}`}>{bidText}</span>}
        {view.phase !== 'bidding' && (
          <span className="tricks">
            {s.tricks}
            {isBidder ? `/${view.highBid}` : ''} el
          </span>
        )}
        <span className="score">{s.score} p</span>
      </div>
      {(s.botStandIn || !s.connected) && !s.isBot && (
        <div className="seat-warn">{s.botStandIn ? 'bot oynuyor' : 'bağlantı yok'}</div>
      )}
      {s.isBot && position !== 'bottom' && <div className="seat-bot">bot</div>}
      {s.auto && !s.isBot && <div className="seat-bot">🤖 otomatik</div>}
      {view.mode === 'arcade' && s.bag !== 'none' && position !== 'bottom' && (
        <div className="seat-bot" title={BAG_INFO[s.bag].desc}>
          {BAG_INFO[s.bag].name}
        </div>
      )}
      {position !== 'bottom' && <SeatCharms view={view} seat={seat} />}
      <SeatPowers view={view} seat={seat} />
      {bubble && (
        <div key={bubble.id} className={`bubble bubble-${position}`}>
          {bubble.text}
        </div>
      )}
    </div>
  );
}

function BidPanel({ view, onAck }: { view: PlayerView; onAck: (r: Ack) => void }) {
  const options = [];
  for (let b = view.minBid; b <= 13; b++) options.push(b);
  return (
    <div className="panel">
      <div className="panel-title">
        {view.highBid > 0 ? `En yüksek: ${view.highBid}` : `İhale ${view.minBid}’ten başlar`} — kaç el alırsın?
      </div>
      <div className="bid-buttons">
        {options.map((b) => (
          <button key={b} className="btn bid" onClick={() => socket.emit('bid', { value: b }, onAck)}>
            {b}
          </button>
        ))}
        <button className="btn pass" onClick={() => socket.emit('bid', { value: 'pass' }, onAck)}>
          Pas
        </button>
      </div>
    </div>
  );
}

function TrumpPanel({ view, onAck }: { view: PlayerView; onAck: (r: Ack) => void }) {
  const forced = view.highBid === 4;
  return (
    <div className="panel">
      <div className="panel-title">
        {forced ? 'Herkes pas geçti, ihale sana 4’ten kaldı. ' : `İhale ${view.highBid} ile sende. `}
        Koz ne olsun?
      </div>
      <div className="suit-buttons">
        {SUITS.map((s) => (
          <button key={s} className="btn suit" onClick={() => socket.emit('chooseTrump', { suit: s }, onAck)}>
            <SuitIcon suit={s} />
            <small>{SUIT_NAME[s]}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function HandSummary({ view, onAck }: { view: PlayerView; onAck: (r: Ack) => void }) {
  const h = view.history[view.history.length - 1];
  if (!h) return null;
  const made = h.made ?? h.tricks[h.bidder] >= h.bid;
  return (
    <div className="overlay soft">
      {made && <Confetti />}
      <div className={`modal summary ${view.shop ? 'with-shop' : ''}`}>
        {!made && <div className="stamp">BATTI!</div>}
        <h2>
          {view.handNo}. el bitti{h.final ? ' · Final ×2' : ''}
        </h2>
        {h.modifier && <p className="hint mod-hint">El kartı: {MODIFIER_INFO[h.modifier].name}</p>}
        <p className={made ? 'good' : 'bad'}>
          {view.seats[h.bidder].name} {h.bid} ihaleyi{' '}
          {made ? `tutturdu (${h.tricks[h.bidder]} el)` : `tutturamadı, battı (${h.tricks[h.bidder]} el)`}
        </p>
        <ul className="delta-list">
          {view.seats.map((s, i) => (
            <li key={i}>
              <span>{s.name}</span>
              <span>{h.tricks[i]} el</span>
              <b className={h.delta[i] < 0 ? 'neg' : 'pos'}>{h.delta[i] > 0 ? `+${h.delta[i]}` : h.delta[i]}</b>
              <span className="total">{s.score}</span>
            </li>
          ))}
        </ul>
        {h.notes && h.notes.length > 0 && (
          <ul className="notes">
            {h.notes.map((n, i) => (
              <li key={i}>
                <b>{view.seats[n.seat].name}</b> · {n.text}
              </li>
            ))}
          </ul>
        )}
        {view.mode === 'arcade' ? (
          <Shop view={view} onAck={onAck} />
        ) : (
          <p className="hint">Sonraki el birazdan dağıtılıyor…</p>
        )}
      </div>
    </div>
  );
}

function GameOver({ view, onLeave, onScores }: { view: PlayerView; onLeave: () => void; onScores: () => void }) {
  const ranked = view.seats.map((s, i) => ({ ...s, seat: i })).sort((a, b) => b.score - a.score);
  const top = ranked[0].score;
  const winners = ranked.filter((r) => r.score === top);
  const isHost = view.hostSeat === view.mySeat;
  const iWon = winners.some((w) => w.seat === view.mySeat);
  useEffect(() => {
    play(iWon ? 'win' : 'fail');
  }, [iWon]);
  return (
    <div className="overlay">
      {iWon && <Confetti />}
      <div className="modal summary">
        <h2>Oyun bitti 🏆</h2>
        <p className="good">
          {winners.length > 1
            ? `Berabere: ${winners.map((w) => w.name).join(', ')}`
            : `Kazanan: ${winners[0].name}`}
        </p>
        <ol className="final-list">
          {ranked.map((r) => (
            <li key={r.seat} className={r.score === top ? 'winner' : ''}>
              <span>{r.name}</span>
              <b className={r.score < 0 ? 'neg' : ''}>{r.score}</b>
            </li>
          ))}
        </ol>
        <div className="row">
          <button className="btn" onClick={onScores}>
            Puan tablosu
          </button>
          {isHost ? (
            <button className="btn primary" onClick={() => socket.emit('newMatch')}>
              Yeni oyun
            </button>
          ) : (
            <button className="btn" onClick={onLeave}>
              Çık
            </button>
          )}
        </div>
        {!isHost && <p className="hint">Yeni oyunu oda sahibi başlatabilir.</p>}
      </div>
    </div>
  );
}
