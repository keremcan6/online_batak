import type { Card } from '../../../shared/types';
import { SUIT_NAME, rankLabel } from '../../../shared/cards';
import { FacePortrait, PixelSuit, SUIT_COLOR } from '../pixel';

interface Props {
  card: Card;
  playable?: boolean;
  dimmed?: boolean;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

export function CardView({ card, playable, dimmed, onClick, className = '', style }: Props) {
  const face = card.rank >= 11 && card.rank <= 13;
  const ace = card.rank === 14;
  const cls = ['card', `suit-${card.suit}`, playable ? 'playable' : '', dimmed ? 'dimmed' : '', className]
    .filter(Boolean)
    .join(' ');
  const label = rankLabel(card.rank);
  return (
    <button
      type="button"
      className={cls}
      style={{ ...style, ['--suit' as string]: SUIT_COLOR[card.suit] }}
      onClick={onClick}
      disabled={!onClick}
      aria-label={`${SUIT_NAME[card.suit]} ${label}`}
    >
      <span className="corner">
        <span className="rank">{label}</span>
        <PixelSuit suit={card.suit} className="corner-suit" />
      </span>
      {face ? (
        <span className="face">
          <FacePortrait suit={card.suit} rank={card.rank} className="portrait" />
        </span>
      ) : (
        <PixelSuit suit={card.suit} className={ace ? 'pip ace' : 'pip'} />
      )}
    </button>
  );
}
