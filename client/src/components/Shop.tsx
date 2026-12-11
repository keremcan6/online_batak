import { useEffect, useState } from 'react';
import type { Ack, CharmId, CharmState, ClientToServer, PlayerView, Seat } from '../../../shared/types';
import {
  CHARM_INFO,
  CHARM_POINT_CAP,
  CHARM_SLOTS,
  POWER_INFO,
  SEAL_INFO,
  ZODIAC_INFO,
  charmValueLabel,
  sellPrice,
} from '../../../shared/arcade';
import { CharmIcon, PowerIcon } from '../pixel';
import { socket } from '../socket';
import { Tip } from './Arcade';
import { play } from '../sfx';

type ShopReq = Parameters<ClientToServer['shop']>[0];

function send(p: ShopReq, onAck: (r: Ack) => void, sound: Parameters<typeof play>[0] = 'select') {
  socket.emit('shop', p, (r) => {
    if (r.ok) play(sound);
    onAck(r);
  });
}

export function GoldChip({ gold, className }: { gold: number; className?: string }) {
  return (
    <span className={`gold-chip ${className ?? ''}`} title="Altın">
      <i className="coin" aria-hidden />
      {gold}
    </span>
  );
}

function charmValue(c: CharmState): string | null {
  return charmValueLabel(c.id, c.value);
}

/** Tiny charm icons for a seat badge. */
export function SeatCharms({ view, seat }: { view: PlayerView; seat: Seat }) {
  if (view.mode !== 'arcade') return null;
  const s = view.seats[seat];
  return (
    <div className="seat-charms">
      <GoldChip gold={s.gold} className="tiny" />
      {s.charms.map((c) => (
        <Tip key={c.id} text={`${CHARM_INFO[c.id].name}: ${CHARM_INFO[c.id].desc}`}>
          <span className="mini-charm">
            <CharmIcon charm={c.id} />
          </span>
        </Tip>
      ))}
    </div>
  );
}

/** My charms under my power bar; tap one to read what it does. */
export function MyCharms({ view }: { view: PlayerView }) {
  const [open, setOpen] = useState<CharmId | null>(null);
  const mine = view.seats[view.mySeat];
  if (view.mode !== 'arcade') return null;
  return (
    <>
      <div className="my-charms">
        <GoldChip gold={mine.gold} />
        {mine.charms.length === 0 && <span className="hint small">Tılsımların burada görünür</span>}
        {mine.charms.map((c) => (
          <Tip key={c.id} text={CHARM_INFO[c.id].desc}>
            <button className="charm-chip" onClick={() => setOpen(c.id)}>
              <CharmIcon charm={c.id} />
              <span>{CHARM_INFO[c.id].name}</span>
              {charmValue(c) && <em>{charmValue(c)}</em>}
            </button>
          </Tip>
        ))}
        {(Object.keys(mine.zodiac) as (keyof typeof mine.zodiac)[])
          .filter((z) => mine.zodiac[z] > 0)
          .map((z) => (
            <Tip key={z} text={`${ZODIAC_INFO[z].name} (seviye ${mine.zodiac[z]}): ${ZODIAC_INFO[z].desc}`}>
              <span className="zodiac-chip">
                ✦ {ZODIAC_INFO[z].name} {mine.zodiac[z]}
              </span>
            </Tip>
          ))}
        {mine.seals.map((x, i) => (
          <Tip key={x + i} text={`${SEAL_INFO[x].name}: ${SEAL_INFO[x].desc}`}>
            <span className="seal-chip">◆ {SEAL_INFO[x].name}</span>
          </Tip>
        ))}
        {view.trumpsLeft !== null && <span className="trump-count">Kalan koz: {view.trumpsLeft}</span>}
        {(mine.charms.length > 0 || mine.charmPts > 0) && ['playing', 'handEnd'].includes(view.phase) && (
          <Tip text="Bu elde tılsımlardan gelen puan. El başına en fazla 4.">
            <span className={`cap-chip ${mine.charmPts >= CHARM_POINT_CAP ? 'full' : ''}`}>
              Tılsım {Math.min(mine.charmPts, CHARM_POINT_CAP)}/{CHARM_POINT_CAP}
            </span>
          </Tip>
        )}
      </div>
      {open && (
        <div className="overlay" onClick={() => setOpen(null)}>
          <div className="modal power-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="power-dialog-icon">
              <CharmIcon charm={open} />
            </div>
            <h2>{CHARM_INFO[open].name}</h2>
            <p>{CHARM_INFO[open].desc}</p>
            <p className="hint">Tılsımlar maç boyu sende kalır, kendiliğinden çalışır.</p>
            <button className="btn" onClick={() => setOpen(null)}>
              Tamam
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function ShopTimer({ view }: { view: PlayerView }) {
  const [deadline, setDeadline] = useState<number | null>(null);
  useEffect(() => {
    if (view.shopMsLeft === null) return setDeadline(null);
    const d = Date.now() + view.shopMsLeft;
    setDeadline((old) => (old !== null && Math.abs(old - d) < 400 ? old : d));
  }, [view]);
  if (!deadline) return null;
  const left = Math.max(0, deadline - Date.now());
  return (
    <div className="turn-timer mine">
      <div
        key={deadline}
        className="turn-timer-fill"
        style={{ ['--from' as string]: Math.min(1, left / view.shopMsTotal), animationDuration: `${left}ms` }}
      />
    </div>
  );
}

/** Between hands: buy charms / a power, sell, reroll, then say ready. */
export function Shop({ view, onAck }: { view: PlayerView; onAck: (r: Ack) => void }) {
  const shop = view.shop;
  const me = view.seats[view.mySeat];
  const [selling, setSelling] = useState(false);
  if (!shop) return null;
  const full = me.charms.length >= CHARM_SLOTS;
  const waiting = view.seats.filter((s) => !s.ready).map((s) => s.name);

  return (
    <div className="shop">
      <div className="shop-head">
        <h3>Market</h3>
        <GoldChip gold={me.gold} />
      </div>
      <ShopTimer view={view} />

      {!shop.ready && shop.seals && (
        <div className="seal-pick">
          <p>
            <b>Patron eli geçildi!</b> Bir mühür seç (bedava, maç boyu):
          </p>
          <div className="row">
            {shop.seals.map((x) => (
              <button key={x} className="btn seal-btn" onClick={() => send({ action: 'seal', seal: x }, onAck, 'gain')}>
                <b>◆ {SEAL_INFO[x].name}</b>
                <small>{SEAL_INFO[x].desc}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      {shop.ready ? (
        <p className="hint">Hazırsın. Bekleniyor: {waiting.join(', ') || '—'}</p>
      ) : (
        <>
          <div className="shop-offers">
            {shop.charms.map((o, i) =>
              o ? (
                <button
                  key={i}
                  className={`offer ${CHARM_INFO[o.charm].rarity}`}
                  disabled={o.price > me.gold || full}
                  onClick={() => send({ action: 'buyCharm', index: i }, onAck, 'gain')}
                >
                  <CharmIcon charm={o.charm} />
                  <b>{CHARM_INFO[o.charm].name}</b>
                  <small>{CHARM_INFO[o.charm].desc}</small>
                  {CHARM_INFO[o.charm].rarity === 'rare' && <span className="rarity">nadir</span>}
                  <span className="price">
                    <i className="coin" aria-hidden />
                    {o.price}
                  </span>
                </button>
              ) : (
                <div key={i} className="offer sold">
                  Satıldı
                </div>
              ),
            )}
            {shop.power ? (
              <button
                className="offer power"
                disabled={
                  shop.power.price > me.gold ||
                  me.powers.length >=
                    Math.min(3, 2 + (me.charms.some((c) => c.id === 'pocket') ? 1 : 0) + (me.seals.includes('armory') ? 1 : 0))
                }
                onClick={() => send({ action: 'buyPower' }, onAck, 'gain')}
              >
                <PowerIcon power={shop.power.power} />
                <b>{POWER_INFO[shop.power.power].name}</b>
                <small>{POWER_INFO[shop.power.power].desc}</small>
                <span className="rarity power">güç</span>
                <span className="price">
                  <i className="coin" aria-hidden />
                  {shop.power.price}
                </span>
              </button>
            ) : (
              <div className="offer sold">Satıldı</div>
            )}
            {shop.zodiac && (
              <button
                className="offer zodiac"
                disabled={shop.zodiac.price > me.gold}
                onClick={() => send({ action: 'buyZodiac' }, onAck, 'gain')}
              >
                <span className="zodiac-star">✦</span>
                <b>Burç: {ZODIAC_INFO[shop.zodiac.zodiac].name}</b>
                <small>
                  {ZODIAC_INFO[shop.zodiac.zodiac].desc} (seviye {me.zodiac[shop.zodiac.zodiac] + 1})
                </small>
                <span className="rarity zodiac">kalıcı</span>
                <span className="price">
                  <i className="coin" aria-hidden />
                  {shop.zodiac.price}
                </span>
              </button>
            )}
          </div>
          {full && <p className="hint">Tılsım yerin dolu (4). Yeni almak için birini sat.</p>}

          {me.charms.length > 0 && (
            <div className="shop-mine">
              <button className={`btn small ${selling ? 'on' : ''}`} onClick={() => setSelling((x) => !x)}>
                {selling ? 'Satışı kapat' : 'Tılsım sat'}
              </button>
              {selling &&
                me.charms.map((c) => (
                  <button
                    key={c.id}
                    title={CHARM_INFO[c.id].desc}
                    className="charm-chip sell"
                    onClick={() => {
                      if (confirm(`${CHARM_INFO[c.id].name} ${sellPrice(c.id)} altına satılsın mı?`))
                        send({ action: 'sell', charm: c.id }, onAck);
                    }}
                  >
                    <CharmIcon charm={c.id} />
                    <span>{CHARM_INFO[c.id].name}</span>
                    <em>+{sellPrice(c.id)}</em>
                  </button>
                ))}
            </div>
          )}

          <div className="row shop-actions">
            <button className="btn" disabled={shop.rerollCost > me.gold} onClick={() => send({ action: 'reroll' }, onAck, 'deal')}>
              Yenile <i className="coin" aria-hidden />
              {shop.rerollCost}
            </button>
            <button className="btn primary" onClick={() => send({ action: 'ready' }, onAck)}>
              Hazırım
            </button>
          </div>
        </>
      )}
    </div>
  );
}
