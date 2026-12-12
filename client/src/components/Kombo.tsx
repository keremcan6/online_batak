import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ack, Card, PlayerView, Seat } from '../../../shared/types';
import { cardId, sameCard, sortHand } from '../../../shared/cards';
import {
  K_CHARMS,
  K_HAND_INFO,
  K_HANDS,
  K_LEVEL_CHIPS,
  K_LEVEL_MULT,
  K_RULES,
  canKnockWith,
  kSellPrice,
  scoreHand,
  type KCharmId,
  type KLine,
  type KomboAction,
  type KomboView,
  type KSeat,
} from '../../../shared/kombo';
import type { ChatProps } from '../App';
import { socket } from '../socket';
import { play } from '../sfx';
import { CardView } from './CardView';
import { ChatButton } from './Chat';
import { AutoButton, Confetti, MuteButton, Tip, TurnTimer } from './Arcade';
import { GoldChip } from './Shop';

interface Props {
  view: PlayerView;
  onLeave: () => void;
  onAck: (r: Ack) => void;
  chat: ChatProps;
}

function send(p: KomboAction, onAck: (r: Ack) => void, sound?: Parameters<typeof play>[0], done?: () => void) {
  socket.emit('kombo', p, (r) => {
    if (r.ok) {
      if (sound) play(sound);
      done?.();
    }
    onAck(r);
  });
}

const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1).replace('.', ','));

export function KomboTable({ view, onLeave, onAck, chat }: Props) {
  const k = view.kombo!;
  const me = view.mySeat;
  const mine = k.seats[me];
  const myTurn = k.phase === 'playing' && k.turn === me;
  const [selected, setSelected] = useState<string | null>(null);
  const [showScores, setShowScores] = useState(false);
  const banner = useKomboBanners(view);
  const nameOf = (s: Seat | null) => (s === null ? '' : (view.seats[s].name ?? ''));

  // forget the selection once the turn moves on
  useEffect(() => {
    if (!myTurn || k.step !== 'discard') setSelected(null);
  }, [myTurn, k.step]);
  // my turn starts
  useEffect(() => {
    if (myTurn && k.step === 'draw') play('myTurn');
  }, [myTurn, k.step]);

  const hand = useMemo(() => sortHand(k.hand), [k.hand]);
  const keep = selected ? k.hand.filter((c) => cardId(c) !== selected) : k.hand.length === K_RULES.handSize ? k.hand : null;
  const preview = keep && keep.length === K_RULES.handSize ? previewScore(keep, mine, k, me) : null;
  const knockOk =
    !!selected &&
    myTurn &&
    k.step === 'discard' &&
    k.knocker === null &&
    mine.moves + 1 >= K_RULES.minKnockMoves &&
    !!keep &&
    canKnockWith(keep);
  const knockWhy = !selected
    ? ''
    : k.knocker !== null
      ? 'Bu elde kapatıldı'
      : mine.moves + 1 < K_RULES.minKnockMoves
        ? `En az ${K_RULES.minKnockMoves}. hamlende kapatabilirsin`
        : !keep || !canKnockWith(keep)
          ? 'Kapatmak için en az Üçlü'
          : '';

  const draw = (from: 'deck' | 'pile') => {
    if (!myTurn || k.step !== 'draw') return;
    send({ action: 'draw', from }, onAck, 'card');
  };
  const discard = (knock: boolean) => {
    if (!selected) return;
    send({ action: 'discard', card: selected, knock }, onAck, knock ? 'power' : 'card', () => setSelected(null));
  };

  let status = '';
  if (k.phase === 'playing') {
    if (myTurn) status = k.step === 'draw' ? 'Desteden ya da yerden bir kart çek' : 'Atacağın kartı seç';
    else status = `${nameOf(k.turn)} oynuyor…`;
    if (k.knocker !== null) status = `${nameOf(k.knocker)} kapattı! ${myTurn ? 'Son hamlen' : `Son hamleler: ${k.finalLeft}`}`;
  }

  const opps = [1, 2, 3].map((d) => ((me + d) % 4) as Seat);
  const leave = () => {
    if (confirm('Oyundan çıkmak istiyor musun? Yerine bot oynayacak.')) onLeave();
  };

  return (
    <div className="table kombo">
      <header className="topbar">
        <button className="btn ghost small" onClick={leave}>
          ← Çık
        </button>
        <div className="info">
          <span>
            El <b>{k.round}</b>/{k.totalRounds}
          </span>
          <span className="trump-badge">Kombo</span>
          {k.knocker !== null && k.phase === 'playing' && <span className="mod-badge final">KAPATILDI</span>}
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

      <section className="k-opps">
        {opps.map((s) => (
          <KSeatBadge key={s} view={view} seat={s} />
        ))}
      </section>

      <main className="k-center">
        <div className="k-piles">
          <button
            className={`k-deck ${myTurn && k.step === 'draw' ? 'can' : ''}`}
            onClick={() => draw('deck')}
            disabled={!myTurn || k.step !== 'draw'}
            title="Desteden çek"
          >
            <span className="card back" />
            <span className="k-count">{k.deckCount}</span>
            <small>Deste</small>
          </button>
          <div className={`k-pile ${myTurn && k.step === 'draw' && k.pileTop ? 'can' : ''}`}>
            {k.pileTop ? (
              <CardView
                card={k.pileTop}
                playable={myTurn && k.step === 'draw'}
                onClick={myTurn && k.step === 'draw' ? () => draw('pile') : undefined}
                tip={myTurn && k.step === 'draw' ? 'Yerdeki kartı al' : undefined}
              />
            ) : (
              <span className="k-empty">boş</span>
            )}
            <small>Yer</small>
          </div>
        </div>
        {banner && <div className={`k-banner ${banner.kind}`}>{banner.text}</div>}
        <KDiscards view={view} />
      </main>

      <section className="me-area">
        <div className="me-row">
          <KSeatBadge view={view} seat={me} />
          <div className="status-col">
            <div className={`status ${myTurn ? 'mine' : ''}`}>{status}</div>
            {k.phase === 'playing' && <TurnTimer view={view} />}
          </div>
        </div>

        <KMyBuild view={view} />
        {k.peek && (
          <div className="k-peek">
            🔭 Gözcü: <b>{nameOf(k.peek.seat)}</b> elinde <MiniCard card={k.peek.card} />
          </div>
        )}

        {preview && k.phase === 'playing' && (
          <div className={`k-eval ${selected ? 'after' : ''}`}>
            <span>{selected ? 'Atarsan elin:' : 'Elin:'}</span>
            <b>{K_HAND_INFO[preview.type].name}</b>
            <span className="k-formula">
              {preview.chips} çip × {preview.mult}
              {preview.xmult !== 1 ? ` × ${fmt(preview.xmult)}` : ''} = <b>{preview.base}</b>
            </span>
          </div>
        )}

        <div className="hand" style={{ ['--n' as string]: hand.length }}>
          {hand.map((c, i) => {
            const id = cardId(c);
            const off = i - (hand.length - 1) / 2;
            const can = myTurn && k.step === 'discard';
            const drawn = myTurn && k.step === 'discard' && isNew(c, k);
            return (
              <CardView
                key={id}
                card={c}
                className={`${selected === id ? 'k-selected' : ''} ${drawn ? 'k-new' : ''}`}
                style={{
                  ['--i' as string]: i,
                  ['--fan' as string]: `${off * 1.6}deg`,
                  ['--arc' as string]: `${off * off * 0.22}px`,
                }}
                playable={can}
                onClick={can ? () => setSelected((x) => (x === id ? null : id)) : undefined}
              />
            );
          })}
        </div>

        {myTurn && k.step === 'discard' && (
          <div className="row k-actions">
            <button className="btn" disabled={!selected} onClick={() => discard(false)}>
              {selected ? 'At' : 'Bir kart seç'}
            </button>
            <button
              className="btn primary"
              disabled={!knockOk}
              title={knockWhy}
              onClick={() => {
                if (confirm('Kapatırsan diğerlerine son birer hamle kalır. Senden iyi el çıkarsa 0 alırsın. Kapatılsın mı?'))
                  discard(true);
              }}
            >
              At ve Kapat ✋
            </button>
            {selected && knockWhy && <small className="hint">{knockWhy}</small>}
          </div>
        )}
      </section>

      {k.phase === 'roundEnd' && k.last && <KRoundSummary view={view} onAck={onAck} />}
      {k.phase === 'gameOver' && <KGameOver view={view} onLeave={onLeave} onScores={() => setShowScores(true)} />}
      {showScores && <KScores view={view} onClose={() => setShowScores(false)} />}
    </div>
  );
}

/** the server appends the drawn card, so during my discard step the last card is the new one */
function isNew(c: Card, k: KomboView): boolean {
  const last = k.hand[k.hand.length - 1];
  return k.hand.length === K_RULES.handSize + 1 && !!last && sameCard(last, c);
}

function previewScore(cards: Card[], mine: KSeat, k: KomboView, me: Seat) {
  return scoreHand(cards, {
    charms: mine.charms,
    levels: mine.levels,
    knocked: false,
    undercut: false,
    knockWon: false,
    knockLost: false,
    moves: mine.moves + (k.step === 'discard' && k.turn === me ? 1 : 0),
    fromPile: mine.fromPile,
  });
}

function MiniCard({ card }: { card: Card }) {
  return <CardView card={card} className="mini" style={{ ['--cw' as string]: '30px' }} />;
}

function CharmChip({ id, onClick, extra }: { id: KCharmId; onClick?: () => void; extra?: string }) {
  const c = K_CHARMS[id];
  return (
    <Tip text={`${c.name}: ${c.desc}`}>
      <button type="button" className={`k-charm ${c.rare ? 'rare' : ''} fam-${c.family}`} onClick={onClick}>
        <span className="k-icon">{c.icon}</span>
        <span>{c.name}</span>
        {extra && <em>{extra}</em>}
      </button>
    </Tip>
  );
}

function KSeatBadge({ view, seat }: { view: PlayerView; seat: Seat }) {
  const k = view.kombo!;
  const ks = k.seats[seat];
  const s = view.seats[seat];
  const active = k.phase === 'playing' && k.turn === seat;
  return (
    <div className={`k-seat ${active ? 'active' : ''} ${k.knocker === seat ? 'knocker' : ''} ${seat === view.mySeat ? 'me' : ''}`}>
      <div className="seat-name">
        {k.dealer === seat && <span className="dealer" title="Dağıtan">D</span>}
        {s.name}
        {k.knocker === seat && <span className="k-knock">✋</span>}
        {seat !== view.mySeat && (s.isBot || s.botStandIn) && <span className="k-tag">bot</span>}
        {s.auto && <span className="k-tag">oto</span>}
        {!s.connected && <span className="k-tag off">yok</span>}
      </div>
      <div className="k-seat-row">
        <span className="pill score">{ks.score} p</span>
        <GoldChip gold={ks.gold} className="tiny" />
        <span className="pill moves" title="Bu eldeki hamle">
          {ks.moves}/{K_RULES.maxMoves}
        </span>
      </div>
      {seat !== view.mySeat && (
        <div className="k-seat-charms">
          {ks.charms.map((c) => (
            <Tip key={c} text={`${K_CHARMS[c].name}: ${K_CHARMS[c].desc}`}>
              <span className="k-mini">{K_CHARMS[c].icon}</span>
            </Tip>
          ))}
        </div>
      )}
    </div>
  );
}

function KMyBuild({ view }: { view: PlayerView }) {
  const k = view.kombo!;
  const mine = k.seats[view.mySeat];
  const levels = K_HANDS.filter((h) => mine.levels[h] > 0);
  if (!mine.charms.length && !levels.length)
    return <p className="hint k-build-empty">Tılsımın yok · el sonunda dükkân açılır</p>;
  return (
    <div className="k-build">
      {mine.charms.map((c) => (
        <CharmChip key={c} id={c} />
      ))}
      {levels.map((h) => (
        <Tip key={h} text={`${K_HAND_INFO[h].name} seviye ${mine.levels[h]}: +${mine.levels[h] * K_LEVEL_CHIPS} çip, +${mine.levels[h] * K_LEVEL_MULT} çarpan`}>
          <span className="k-level">
            {K_HAND_INFO[h].name} <b>sv.{mine.levels[h]}</b>
          </span>
        </Tip>
      ))}
      <span className="k-slots">
        Tılsım {mine.charms.length}/{K_RULES.charmSlots}
      </span>
    </div>
  );
}

function KDiscards({ view }: { view: PlayerView }) {
  const k = view.kombo!;
  const list = k.discards.slice(-8);
  if (!list.length) return null;
  return (
    <div className="k-discards">
      <small>Atılanlar</small>
      <div className="k-discard-row">
        {list.map((d, i) => (
          <span key={i} className={`k-discard ${d.fromPile ? 'taken' : ''}`} title={d.fromPile ? 'Yerden alındı' : ''}>
            <MiniCard card={d.card} />
            <em>{(view.seats[d.seat].name ?? '').slice(0, 7)}</em>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Short banners: someone knocked, the round result. */
function useKomboBanners(view: PlayerView) {
  const k = view.kombo!;
  const [b, setB] = useState<{ kind: string; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const prevKnock = useRef<Seat | null>(null);
  const prevRound = useRef(k.round);
  const show = (kind: string, text: string, ms = 2600) => {
    setB({ kind, text });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setB(null), ms);
  };
  useEffect(() => {
    if (k.knocker !== null && prevKnock.current === null && k.phase === 'playing') {
      show('knock', `✋ ${view.seats[k.knocker].name} KAPATTI! Herkese son bir hamle.`);
      if (k.knocker !== view.mySeat) play('power');
    }
    prevKnock.current = k.knocker;
  }, [k.knocker, k.phase]);
  useEffect(() => {
    if (k.round !== prevRound.current) {
      prevRound.current = k.round;
      play('deal');
      show('deal', `${k.round}. el`, 1400);
    }
  }, [k.round]);
  return b;
}

function KLineRow({ view, l, last }: { view: PlayerView; l: KLine; last: KomboView['last'] }) {
  const s = view.seats[l.seat];
  const knocker = last?.knocker === l.seat;
  return (
    <li className={`k-line ${l.factor === 0 ? 'lost' : l.factor > 1 ? 'won' : ''}`}>
      <div className="k-line-head">
        <b>{s.name}</b>
        {knocker && <span className="k-knock">✋</span>}
        <span className="k-type">{K_HAND_INFO[l.type].name}</span>
        <span className="k-formula">
          {l.chips}×{l.mult}
          {l.xmult !== 1 ? `×${fmt(l.xmult)}` : ''}
          {l.factor !== 1 ? ` ×${fmt(l.factor)}` : ''}
        </span>
        <b className={l.points < 0 ? 'neg' : 'pos'}>{l.points > 0 ? `+${l.points}` : l.points}</b>
        <span className="k-gold">+{l.gold}🪙</span>
      </div>
      <div className="k-line-cards">
        {sortHand(l.cards).map((c) => (
          <MiniCard key={cardId(c)} card={c} />
        ))}
      </div>
      {l.notes.length > 0 && <div className="k-notes">{l.notes.join(' · ')}</div>}
    </li>
  );
}

function resultTitle(view: PlayerView): { text: string; good: boolean } {
  const r = view.kombo!.last!;
  const name = (s: Seat) => view.seats[s].name ?? '';
  if (r.knocker === null) return { text: r.end === 'deck' ? 'Deste bitti, eller açıldı.' : 'Kimse kapatmadı, eller açıldı.', good: true };
  if (r.undercut) {
    const u = r.lines.filter((l) => l.factor > 1).map((l) => name(l.seat));
    return { text: `${name(r.knocker)} kapattı ama ${u.join(', ')} alttan geçti!`, good: false };
  }
  return { text: `${name(r.knocker)} kapattı ve en iyi el onundu: ×2`, good: true };
}

function KRoundSummary({ view, onAck }: { view: PlayerView; onAck: (r: Ack) => void }) {
  const k = view.kombo!;
  const r = k.last!;
  const t = resultTitle(view);
  const iWon = r.lines.some((l) => l.seat === view.mySeat && l.factor > 1);
  useEffect(() => {
    play(r.undercut ? 'cut' : iWon ? 'made' : 'trick');
  }, [r.round]);
  return (
    <div className="overlay soft">
      {iWon && <Confetti />}
      <div className={`modal summary k-summary ${k.shop ? 'with-shop' : ''}`}>
        {r.undercut && <div className="stamp">ALTTAN!</div>}
        <h2>{r.round}. el bitti</h2>
        <p className={t.good ? 'good' : 'bad'}>{t.text}</p>
        <ul className="k-lines">
          {r.lines.map((l) => (
            <KLineRow key={l.seat} view={view} l={l} last={r} />
          ))}
        </ul>
        <KShop view={view} onAck={onAck} />
      </div>
    </div>
  );
}

function KShopTimer({ k }: { k: KomboView }) {
  const [deadline, setDeadline] = useState<number | null>(null);
  useEffect(() => {
    if (k.shopMsLeft === null) return setDeadline(null);
    const d = Date.now() + k.shopMsLeft;
    setDeadline((old) => (old !== null && Math.abs(old - d) < 400 ? old : d));
  }, [k]);
  if (!deadline) return null;
  const left = Math.max(0, deadline - Date.now());
  return (
    <div className="turn-timer mine">
      <div
        key={deadline}
        className="turn-timer-fill"
        style={{ ['--from' as string]: Math.min(1, left / k.shopMsTotal), animationDuration: `${left}ms` }}
      />
    </div>
  );
}

function KShop({ view, onAck }: { view: PlayerView; onAck: (r: Ack) => void }) {
  const k = view.kombo!;
  const shop = k.shop;
  const mine = k.seats[view.mySeat];
  const [selling, setSelling] = useState(false);
  if (!shop) return null;
  const full = mine.charms.length >= K_RULES.charmSlots;
  const hasRare = mine.charms.some((c) => K_CHARMS[c].rare);
  const waiting = k.seats.map((s, i) => (!s.ready ? view.seats[i].name : null)).filter(Boolean);
  return (
    <div className="shop">
      <div className="shop-head">
        <h3>Dükkân</h3>
        <GoldChip gold={mine.gold} />
      </div>
      <KShopTimer k={k} />
      {shop.ready ? (
        <p className="hint">Hazırsın. Bekleniyor: {waiting.join(', ') || '—'}</p>
      ) : (
        <>
          <div className="shop-offers">
            {shop.charms.map((o, i) => {
              if (!o) return <div key={i} className="offer sold">Satıldı</div>;
              const c = K_CHARMS[o.charm];
              const blocked = full || (c.rare && hasRare);
              return (
                <button
                  key={i}
                  className={`offer ${c.rare ? 'rare' : 'common'}`}
                  disabled={o.price > mine.gold || blocked}
                  title={c.rare && hasRare ? 'Nadir tılsımdan sadece bir tane taşıyabilirsin' : ''}
                  onClick={() => send({ action: 'buyCharm', index: i }, onAck, 'gain')}
                >
                  <span className="k-offer-icon">{c.icon}</span>
                  <b>{c.name}</b>
                  <small>{c.desc}</small>
                  {c.rare && <span className="rarity">nadir</span>}
                  <span className="price">
                    <i className="coin" aria-hidden />
                    {o.price}
                  </span>
                </button>
              );
            })}
            {shop.level && (
              <button
                className="offer zodiac"
                disabled={shop.level.price > mine.gold}
                onClick={() => send({ action: 'buyLevel' }, onAck, 'gain')}
              >
                <span className="zodiac-star">▲</span>
                <b>{K_HAND_INFO[shop.level.hand].name} sv.{mine.levels[shop.level.hand] + 1}</b>
                <small>
                  Bu el tipine kalıcı +{K_LEVEL_CHIPS} çip, +{K_LEVEL_MULT} çarpan
                </small>
                <span className="rarity zodiac">seviye</span>
                <span className="price">
                  <i className="coin" aria-hidden />
                  {shop.level.price}
                </span>
              </button>
            )}
          </div>
          {full && <p className="hint">Tılsım yerin dolu ({K_RULES.charmSlots}). Yeni almak için birini sat.</p>}
          {mine.charms.length > 0 && (
            <div className="shop-mine">
              <button className={`btn small ${selling ? 'on' : ''}`} onClick={() => setSelling((x) => !x)}>
                {selling ? 'Satışı kapat' : 'Tılsım sat'}
              </button>
              {selling &&
                mine.charms.map((c) => (
                  <CharmChip
                    key={c}
                    id={c}
                    extra={`+${kSellPrice(c)}`}
                    onClick={() => {
                      if (confirm(`${K_CHARMS[c].name} ${kSellPrice(c)} altına satılsın mı?`)) send({ action: 'sell', charm: c }, onAck);
                    }}
                  />
                ))}
            </div>
          )}
          <div className="row shop-actions">
            <button className="btn" disabled={shop.rerollCost > mine.gold} onClick={() => send({ action: 'reroll' }, onAck, 'deal')}>
              Yenile <i className="coin" aria-hidden />
              {shop.rerollCost}
            </button>
            <button className="btn primary" onClick={() => send({ action: 'ready' }, onAck, 'select')}>
              Hazırım
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function KGameOver({ view, onLeave, onScores }: { view: PlayerView; onLeave: () => void; onScores: () => void }) {
  const k = view.kombo!;
  const ranked = k.seats.map((s, i) => ({ ...s, seat: i as Seat, name: view.seats[i].name })).sort((a, b) => b.score - a.score);
  const top = ranked[0].score;
  const iWon = ranked.some((r) => r.score === top && r.seat === view.mySeat);
  const isHost = view.hostSeat === view.mySeat;
  useEffect(() => {
    play(iWon ? 'win' : 'fail');
  }, [iWon]);
  return (
    <div className="overlay">
      {iWon && <Confetti />}
      <div className="modal summary k-summary">
        <h2>Oyun bitti 🏆</h2>
        {k.last && <p className={resultTitle(view).good ? 'good' : 'bad'}>Son el: {resultTitle(view).text}</p>}
        <ol className="k-rank">
          {ranked.map((r, i) => (
            <li key={r.seat} className={r.score === top ? 'top' : ''}>
              <span>{i + 1}.</span>
              <b>{r.name}</b>
              <span className="k-rank-charms">{r.charms.map((c) => K_CHARMS[c].icon).join(' ')}</span>
              <b>{r.score}</b>
            </li>
          ))}
        </ol>
        <div className="row">
          <button className="btn" onClick={onScores}>
            Puan tablosu
          </button>
          {isHost && (
            <button className="btn primary" onClick={() => socket.emit('newMatch')}>
              Yeni maç
            </button>
          )}
          <button className="btn ghost" onClick={onLeave}>
            Çık
          </button>
        </div>
      </div>
    </div>
  );
}

function KScores({ view, onClose }: { view: PlayerView; onClose: () => void }) {
  const k = view.kombo!;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Puanlar</h2>
          <button className="btn ghost small" onClick={onClose}>
            Kapat
          </button>
        </div>
        <table className="k-score-table">
          <thead>
            <tr>
              <th>El</th>
              {view.seats.map((s, i) => (
                <th key={i}>{s.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {k.history.map((r) => (
              <tr key={r.round}>
                <td>{r.round}</td>
                {r.lines.map((l) => (
                  <td key={l.seat} className={l.factor === 0 ? 'neg' : l.factor > 1 ? 'pos' : ''}>
                    {l.points}
                    {r.knocker === l.seat ? ' ✋' : ''}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="total">
              <td>Toplam</td>
              {k.seats.map((s, i) => (
                <td key={i}>
                  <b>{s.score}</b>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
