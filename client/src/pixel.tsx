import { memo } from 'react';
import type { Suit } from '../../shared/types';

/** 4-colour deck: every suit is easy to tell apart at a glance. */
export const SUIT_COLOR: Record<Suit, string> = {
  S: '#34454b',
  H: '#e4393b',
  C: '#1b8ee0',
  D: '#f0951c',
};

/** Darker shade of each suit colour, for outlines and shadows. */
export const SUIT_DARK: Record<Suit, string> = {
  S: '#1c272b',
  H: '#9b1d22',
  C: '#0e5a96',
  D: '#a85d08',
};

type Palette = Record<string, string>;

/**
 * Renders a pixel map ('.' = transparent, any other char = palette colour) as a crisp SVG.
 * Horizontal runs of the same colour are merged into one rect.
 */
export const PixelArt = memo(function PixelArt({
  rows,
  palette,
  className,
  title,
}: {
  rows: string[];
  palette: Palette;
  className?: string;
  title?: string;
}) {
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  const rects: React.ReactElement[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      if (ch !== '.' && ch !== ' ' && palette[ch]) {
        rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={end - x} height={1} fill={palette[ch]} />);
      }
      x = end;
    }
  });
  return (
    <svg
      className={className}
      viewBox={`0 0 ${w} ${h}`}
      shapeRendering="crispEdges"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {rects}
    </svg>
  );
});

// ---------- suits (11×10) ----------

const SUIT_ROWS: Record<Suit, string[]> = {
  S: [
    '.....#.....',
    '....###....',
    '...#####...',
    '..#######..',
    '.#########.',
    '###########',
    '###########',
    '.###.#.###.',
    '.....#.....',
    '...#####...',
  ],
  H: [
    '..##...##..',
    '.####.####.',
    '###########',
    '###########',
    '###########',
    '.#########.',
    '..#######..',
    '...#####...',
    '....###....',
    '.....#.....',
  ],
  C: [
    '....###....',
    '...#####...',
    '...#####...',
    '.##.###.##.',
    '###########',
    '###########',
    '.##..#..##.',
    '.....#.....',
    '....###....',
    '...#####...',
  ],
  D: [
    '.....#.....',
    '....###....',
    '...#####...',
    '..#######..',
    '.#########.',
    '.#########.',
    '..#######..',
    '...#####...',
    '....###....',
    '.....#.....',
  ],
};

const SUIT_LABEL: Record<Suit, string> = { S: 'Maça', H: 'Kupa', D: 'Karo', C: 'Sinek' };

export function PixelSuit({ suit, className, title }: { suit: Suit; className?: string; title?: boolean }) {
  return (
    <PixelArt
      rows={SUIT_ROWS[suit]}
      palette={{ '#': SUIT_COLOR[suit] }}
      className={`psuit ${className ?? ''}`}
      title={title ? SUIT_LABEL[suit] : undefined}
    />
  );
}

// ---------- face cards (13×18, original designs) ----------
// k outline · s skin · e eyes · r lips/cheeks · h hair · g gold · j gem · c suit colour · d suit dark · w white

const KING = [
  '..g..g.g..g..',
  '..gg.ggg.gg..',
  '..gjgggggjg..',
  '..ggggggggg..',
  '..hsssssssh..',
  '..hsesssesh..',
  '..hsssssssh..',
  '..hhsrrrshh..',
  '..hhhhhhhhh..',
  '...hhhhhhh...',
  '....hhhhh....',
  '.ccccwgwcccc.',
  'cdcccwgwcccdc',
  'cdcccwgwcccdc',
  'cdgccwjwccgdc',
  'cdcccwgwcccdc',
  'cdcccwgwcccdc',
  'cddccwgwccddc',
];

const QUEEN = [
  '.....g.g.....',
  '....gjgjg....',
  '...hgggggh...',
  '..hsssssssh..',
  '..hsesssesh..',
  '..hsssssssh..',
  '.hhssrrrsshh.',
  '.hh..sss..hh.',
  '.hh.ggggg.hh.',
  '.h..gjgjg..h.',
  '..ccccgcccc..',
  '.cdcwcgcwcdc.',
  'cdccwcgcwccdc',
  'cdccwcjcwccdc',
  'cdccwcgcwccdc',
  'cdcwccgccwcdc',
  'cddcccgcccddc',
  'cddcccgcccddc',
];

const JACK = [
  '....ccccc..w.',
  '...ccccccc.w.',
  '..dddddddddw.',
  '..hhhhhhhhh..',
  '..hsssssssh..',
  '..hsesssesh..',
  '..hsssssssh..',
  '...ssrrrss...',
  '....sssss....',
  '...wwwwwww...',
  '..wwgwgwgww..',
  '.cccccgccccc.',
  'cdccccgccccdc',
  'cdcgccgccgcdc',
  'cdccccjccccdc',
  'cdccccgccccdc',
  'cdcgccgccgcdc',
  'cddcccgcccddc',
];

const FACE_ROWS: Record<number, string[]> = { 11: JACK, 12: QUEEN, 13: KING };

export function FacePortrait({ suit, rank, className }: { suit: Suit; rank: number; className?: string }) {
  const rows = FACE_ROWS[rank];
  if (!rows) return null;
  return (
    <PixelArt
      rows={rows}
      className={className}
      palette={{
        s: '#f3d2b0',
        e: '#1c272b',
        r: '#d2564f',
        h: rank === 12 ? '#c9822c' : '#5d3a24',
        g: '#f6c140',
        j: suit === 'H' || suit === 'D' ? '#1b8ee0' : '#e4393b',
        c: SUIT_COLOR[suit],
        d: SUIT_DARK[suit],
        w: '#f7f3ea',
        k: '#1c272b',
      }}
    />
  );
}

// ---------- power icons (original pixel art) ----------

const POWER_ROWS: Record<string, string[]> = {
  thief: ['..kkkkk..', '.kkkkkkk.', 'kkwkkkwkk', 'kkkkkkkkk', '.kkkkkkk.', '..rrrrr..', '.rrrrrrr.', 'rrrrrrrrr'],
  scepter: ['...o.o...', '..ooooo..', '...ooo...', '....o....', '....o....', '....o....', '....o....', '...ooo...'],
  secondChance: ['...ggg...', '.gg...gg.', 'g.......g', 'g.....ggg', 'g......g.', '.g.......', '..gg..g..', '....gg...'],
  shield: [
    '.kkkkkkk.',
    'kwwwkbbbk',
    'kwwwkbbbk',
    'kwwwkbbbk',
    'kkkkkkkkk',
    'kbbbkwwwk',
    '.kbbkwwk.',
    '..kbkwk..',
    '...kkk...',
  ],
  scope: [
    '.........',
    '..kkkkk..',
    '.kwwwwwk.',
    'kwwbbbwwk',
    'kwwbkbwwk',
    'kwwbbbwwk',
    '.kwwwwwk.',
    '..kkkkk..',
    '.........',
  ],
  multiplier: [
    '...........',
    'o...o..ooo.',
    '.o.o..o...o',
    '..o......o.',
    '.o.o....o..',
    'o...o..o...',
    '......ooooo',
    '...........',
  ],
  swap: [
    '..g......',
    '.gg......',
    'ggggggg..',
    '.gg......',
    '..g...r..',
    '......rr.',
    '..rrrrrrr',
    '......rr.',
    '......r..',
  ],
};

export function PowerIcon({ power, className }: { power: string; className?: string }) {
  return (
    <PixelArt
      rows={POWER_ROWS[power] ?? POWER_ROWS.scope}
      className={`picon ${className ?? ''}`}
      palette={{ k: '#1c272b', w: '#f7f3ea', b: '#1b8ee0', o: '#f6c140', g: '#45b35a', r: '#e4393b' }}
    />
  );
}

// ---------- charm icons (original pixel art) ----------

const CHARM_ROWS: Record<string, string[]> = {
  heartLove: ['.........', '.rr...rr.', 'rrrr.rrrr', 'rrrrrrrrr', '.rrrrrrr.', '..rrrrr..', '...rrr...', '....r....'],
  spadeOath: ['....k....', '...kkk...', '..kkkkk..', '.kkkkkkk.', 'kkkkkkkkk', '.kk.k.kk.', '....k....', '...kkk...'],
  clubFox: ['...bbb...', '...bbb...', '.bb.b.bb.', 'bbbbbbbbb', '.bb.b.bb.', '....b....', '...bbb...'],
  diamondMaster: ['....o....', '...ooo...', '..ooooo..', '.ooooooo.', '..ooooo..', '...ooo...', '....o....'],
  smallFry: ['.........', '.....b...', '..bbbbb.b', '.bwbbbbbb', '..bbbbb.b', '.....b...', '.........'],
  family: ['.........', '.kk...kk.', '.kk...kk.', '..k.k.k..', '.kkkkkkk.', '.kkkkkkk.', '.k.....k.'],
  trumpRain: ['.b..b..b.', '..b..b..b', '.........', '....k....', '...kkk...', '..kkkkk..', '.kkkkkkk.', '....k....'],
  lastAct: ['rrrrrrrrr', 'r.rrrrr.r', 'r..rrr..r', 'r...r...r', 'r...r...r', 'r..rrr..r', 'rrrrrrrrr'],
  candle: ['....o....', '...oyo...', '....o....', '...www...', '...www...', '...www...', '...www...', '..kkkkk..'],
  purse: ['...kkk...', '..k...k..', '.ooooooo.', 'ooooooooo', 'ooookoooo', 'ooooooooo', '.ooooooo.'],
  warmUp: ['....r....', '...rr....', '...rro...', '..rrooo..', '..roooor.', '.rooyyor.', '.royyyor.', '..rrrrr..'],
  dice: ['kkkkkkkkk', 'kwwwwwwwk', 'kwkwwwkwk', 'kwwwkwwwk', 'kwkwwwkwk', 'kwwwwwwwk', 'kkkkkkkkk'],
  lightStep: ['.........', '......ww.', '.....www.', '....www..', '..wwww...', '.wwww....', 'ww.......', '.........'],
  earlyTrump: ['....r....', '...rrr...', '..rrrrr..', '.rrrrrrr.', '..rrrrr..', '...rrr...', '....r....', '..ooooo..'],
  longArm: ['.........', 'pppppp...', '.....pp..', '......pp.', '.......pk', '......pkk', '.......k.', '.........'],
  haggler: ['.........', '.ooo..ww.', 'ooooowwww', 'ooooowwww', '.ooo..ww.', '...o..w..', '.........'],
  sixthSense: ['.........', '..bbbbb..', '.bwwwwwb.', 'bwwbkbwwb', '.bwwwwwb.', '..bbbbb..', '....b....', '...bbb...'],
  hunter: ['....k....', '...kwk...', '..kwwwk..', '.kwwkwwk.', 'kwwkkkwwk', '.kwwkwwk.', '..kwwwk..', '...kwk...', '....k....'],
  raider: ['.........', '..kkkkk..', '.kwkwkwk.', '.kkkkkkk.', '.koooook.', '.kooooook', '..kkkkk..'],
  royal: ['.........', 'o...o...o', 'oo.ooo.oo', 'ooooooooo', 'oroobooro', 'ooooooooo', '.........'],
  lowly: ['.........', '..kkk....', '..kwk....', '..kwk....', '..kwkkkk.', '.kwwwwwwk', '.kkkkkkkk', '.........'],
  cutter: ['........w', '.......wk', '......wk.', '.....wk..', '....wk...', '.r.wk....', '.rrk.....', 'rr.......', 'r........'],
  merchant: ['...kkk...', '....k....', '..koooo..', '.kooooook', '.koookook', '.kooooook', '..kkkkk..'],
  piggy: ['.........', '.p.ppppp.', 'pppppppp.', 'pkppppppp', 'ppppppppp', '.ppppppp.', '.p.p.p.p.'],
  snowball: ['...www...', '.wwwwwww.', 'wwwwwwwwb', 'wwwwwwwbb', 'wwwwwwbbb', '.wwwbbbb.', '...bbb...'],
  insurance: ['....k....', '..bbbbb..', '.bbbbbbb.', 'bbbbbbbbb', 'b.b.k.b.b', '....k....', '....k....', '..k.k....', '...k.....'],
  pocket: ['.kkkkkkk.', 'kwwwwwwwk', 'kwwwgwwwk', 'kwwgggwwk', 'kwwwgwwwk', 'kwwwwwwwk', '.kkkkkkk.'],
  streaker: ['....r....', '...rr....', '..rro.r..', '.rroo.rr.', '.rooooor.', '.roooyor.', '..royyr..', '...rrr...'],
  trumpCounter: ['kkkkkkkkk', 'k.......k', 'k.oo.bb.k', 'k.......k', 'k.bb.oo.k', 'k.......k', 'kkkkkkkkk'],
};

export function CharmIcon({ charm, className }: { charm: string; className?: string }) {
  return (
    <PixelArt
      rows={CHARM_ROWS[charm] ?? CHARM_ROWS.royal}
      className={`picon ${className ?? ''}`}
      palette={{
        k: '#1c272b',
        w: '#f7f3ea',
        b: '#1b8ee0',
        o: '#f6c140',
        g: '#45b35a',
        r: '#e4393b',
        p: '#f29bb0',
        y: '#ffe27a',
      }}
    />
  );
}
