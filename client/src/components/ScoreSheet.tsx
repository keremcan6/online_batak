import type { PlayerView } from '../../../shared/types';
import { SUIT_SYMBOL } from '../../../shared/cards';

export function ScoreSheet({ view, onClose }: { view: PlayerView; onClose: () => void }) {
  const names = view.seats.map((s) => s.name ?? '-');
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Puan tablosu</h2>
          <button className="btn ghost small" onClick={onClose}>
            Kapat ✕
          </button>
        </div>
        <div className="score-scroll">
          <table className="scores">
            <thead>
              <tr>
                <th>El</th>
                {names.map((n, i) => (
                  <th key={i} className={i === view.mySeat ? 'me' : ''}>
                    {n}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.history.map((h) => (
                <tr key={h.handNo}>
                  <td className="hand-cell">
                    {h.handNo}
                    <small className={h.trump === 'H' || h.trump === 'D' ? 'red' : ''}>
                      {h.bid}
                      {SUIT_SYMBOL[h.trump]}
                    </small>
                  </td>
                  {h.delta.map((d, i) => (
                    <td key={i} className={[d < 0 ? 'neg' : '', i === h.bidder ? 'bidder' : ''].join(' ')}>
                      {d > 0 ? `+${d}` : d}
                      <small>{h.tricks[i]} el</small>
                    </td>
                  ))}
                </tr>
              ))}
              {view.history.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty-row">
                    Henüz biten el yok.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td>Toplam</td>
                {view.seats.map((s, i) => (
                  <td key={i} className={s.score < 0 ? 'neg' : ''}>
                    {s.score}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="hint">Çerçeveli hücre: o elin ihalecisi.</p>
      </div>
    </div>
  );
}
