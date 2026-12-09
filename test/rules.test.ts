import { describe, expect, it } from 'vitest';
import type { Card, Seat, Suit, TrickCard } from '../shared/types';
import { cardId, parseCard } from '../shared/cards';
import { mulberry32 } from './helpers';
import { beats, deal, legalCards, newDeck, scoreHand, winningEntry } from '../server/game/rules';

const c = (id: string): Card => parseCard(id)!;
const cards = (s: string): Card[] => s.split(' ').filter(Boolean).map(c);
const ids = (cs: Card[]) => cs.map(cardId).sort();
const trick = (...entries: [Seat, string][]): TrickCard[] => entries.map(([seat, id]) => ({ seat, card: c(id) }));

describe('deste ve dağıtım', () => {
  it('52 farklı kart', () => {
    expect(new Set(newDeck().map(cardId)).size).toBe(52);
  });

  it('herkese 13 kart, tekrar yok', () => {
    const hands = deal(0, mulberry32(1));
    expect(hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(hands.flat().map(cardId)).size).toBe(52);
  });
});

describe('el kazananı', () => {
  const T: Suit = 'S';
  it('aynı renkte büyük kart kazanır', () => {
    expect(winningEntry(trick([0, 'H5'], [1, 'H12'], [2, 'H9'], [3, 'H2']), T).seat).toBe(1);
  });
  it('başka renk (koz değil) kazanamaz', () => {
    expect(winningEntry(trick([0, 'H5'], [1, 'D14'], [2, 'C14'], [3, 'H3']), T).seat).toBe(0);
  });
  it('koz her şeyi keser', () => {
    expect(winningEntry(trick([0, 'H14'], [1, 'S2'], [2, 'H13'], [3, 'H12']), T).seat).toBe(1);
  });
  it('büyük koz küçük kozu keser', () => {
    expect(winningEntry(trick([0, 'H14'], [1, 'S2'], [2, 'S10'], [3, 'S3']), T).seat).toBe(2);
  });
  it('beats() simetrik değil', () => {
    expect(beats(c('S2'), c('H14'), 'H', 'S')).toBe(true);
    expect(beats(c('H14'), c('S2'), 'H', 'S')).toBe(false);
  });
});

describe('ilk kart (el açma)', () => {
  it('koz kırılmadan koz açılamaz', () => {
    const hand = cards('S14 S2 H5 D9');
    expect(ids(legalCards(hand, [], 'S', false))).toEqual(ids(cards('H5 D9')));
  });
  it('koz kırıldıktan sonra her kart açılabilir', () => {
    const hand = cards('S14 S2 H5 D9');
    expect(ids(legalCards(hand, [], 'S', true))).toEqual(ids(hand));
  });
  it('elde sadece koz varsa koz açılabilir', () => {
    const hand = cards('S14 S2 S7');
    expect(ids(legalCards(hand, [], 'S', false))).toEqual(ids(hand));
  });
});

describe('renge uyma ve büyütme', () => {
  const T: Suit = 'S';

  it('renge uymak zorunlu', () => {
    const hand = cards('H3 D14 S14 C2');
    expect(ids(legalCards(hand, trick([0, 'H10']), T, false))).toEqual(['H3']);
  });

  it('mümkünse yerdekini büyütmek zorunlu', () => {
    const hand = cards('H3 H12 H14 D5');
    expect(ids(legalCards(hand, trick([0, 'H10']), T, false))).toEqual(ids(cards('H12 H14')));
  });

  it('büyütemiyorsa aynı renkten herhangi bir kart', () => {
    const hand = cards('H3 H7 D5');
    expect(ids(legalCards(hand, trick([0, 'H10']), T, false))).toEqual(ids(cards('H3 H7')));
  });

  it('en yüksek yerdeki kartı geçmek gerekir, ilk kartı değil', () => {
    const hand = cards('H11 H13');
    expect(ids(legalCards(hand, trick([0, 'H10'], [1, 'H12']), T, false))).toEqual(['H13']);
  });

  it('yer kozla alınmışsa, renge uyan küçük kart da atabilir', () => {
    const hand = cards('H3 H14 S5');
    // yerde kupa açılmış, biri kozla kesmiş: kupa ası artık büyütemez
    expect(ids(legalCards(hand, trick([0, 'H10'], [1, 'S2']), T, true))).toEqual(ids(cards('H3 H14')));
  });

  it('renk yoksa koz atmak zorunlu', () => {
    const hand = cards('D14 S3 S9 C2');
    expect(ids(legalCards(hand, trick([0, 'H10']), T, false))).toEqual(ids(cards('S3 S9')));
  });

  it('yer kozla kesilmişse daha büyük kozla kesmek zorunlu', () => {
    const hand = cards('D14 S3 S9 S12');
    expect(ids(legalCards(hand, trick([0, 'H10'], [1, 'S7']), T, true))).toEqual(ids(cards('S9 S12')));
  });

  it('büyük koz yoksa küçük koz yine de zorunlu', () => {
    const hand = cards('D14 S3 S5');
    expect(ids(legalCards(hand, trick([0, 'H10'], [1, 'S7']), T, true))).toEqual(ids(cards('S3 S5')));
  });

  it('renk de koz da yoksa her kart atılabilir', () => {
    const hand = cards('D14 C3 D2');
    expect(ids(legalCards(hand, trick([0, 'H10']), T, false))).toEqual(ids(hand));
  });

  it('koz açılmışsa koza uymak ve büyütmek zorunlu', () => {
    const hand = cards('S3 S13 H14');
    expect(ids(legalCards(hand, trick([0, 'S10']), T, true))).toEqual(['S13']);
  });
});

describe('puanlama', () => {
  it('ihaleyi tutturan aldığı el kadar yazar', () => {
    expect(scoreHand([7, 2, 3, 1], 0, 6)[0]).toBe(7);
  });
  it('tam tutturan ihalesini yazar', () => {
    expect(scoreHand([6, 3, 3, 1], 0, 6)[0]).toBe(6);
  });
  it('batan ihalesi kadar eksi yazar', () => {
    expect(scoreHand([5, 4, 3, 1], 0, 6)[0]).toBe(-6);
  });
  it('diğerleri aldığı el kadar yazar', () => {
    expect(scoreHand([7, 2, 3, 1], 0, 6)).toEqual([7, 2, 3, 1]);
  });
  it('hiç el alamayan ihale kadar eksi yazar', () => {
    expect(scoreHand([8, 5, 0, 0], 0, 7)).toEqual([8, 5, -7, -7]);
  });
  it('ihaleci hiç alamazsa sadece ihalesi kadar eksi yazar', () => {
    expect(scoreHand([0, 5, 4, 4], 0, 5)[0]).toBe(-5);
  });
});
