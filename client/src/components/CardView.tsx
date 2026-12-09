import type { Card } from '../../../shared/types';
import { SUIT_SYMBOL, rankLabel } from '../../../shared/cards';

interface Props {
  card: Card;
  playable?: boolean;
  dimmed?: boolean;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

export function CardView({ card, playable, dimmed, onClick, className = '', style }: Props) {
  const red = card.suit === 'H' || card.suit === 'D';
  const cls = ['card', red ? 'red' : 'black', playable ? 'playable' : '', dimmed ? 'dimmed' : '', className]
    .filter(Boolean)
    .join(' ');
  const label = rankLabel(card.rank);
  const sym = SUIT_SYMBOL[card.suit];
  return (
    <button
      type="button"
      className={cls}
      style={style}
      onClick={onClick}
      disabled={!onClick}
      aria-label={`${label} ${sym}`}
    >
      <span className="corner">
        <span className="rank">{label}</span>
        <span className="suit">{sym}</span>
      </span>
      <span className="pip">{sym}</span>
    </button>
  );
}
