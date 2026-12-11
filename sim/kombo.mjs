// Kombo oyunu kural simülatörü (prototip, oyundan bağımsız).
// Kullanım: node sim/kombo.mjs [deney adı]
// Çek-at (Konken) + Aç/Devam (Koi-Koi) + sıra dışı kapma (Mahjong), 4 oyuncu, 52 kart.

// ---------- rastgele ----------
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffle = (arr, r) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

// ---------- kartlar ----------
// kart = rank*4 + suit, rank 2..14
const rankOf = (c) => c >> 2;
const suitOf = (c) => c & 3;
const DECK = [];
for (let r = 2; r <= 14; r++) for (let s = 0; s < 4; s++) DECK.push(r * 4 + s);
const SUITS = ['♠', '♥', '♦', '♣'];
const RN = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const cardName = (c) => (RN[rankOf(c)] || rankOf(c)) + SUITS[suitOf(c)];
const pip = (r) => (r === 14 ? 11 : r >= 11 ? 10 : r);

// ---------- el tipleri ----------
export const TYPES = ['Yüksek', 'Çift', 'İkiÇift', 'Üçlü', 'Kent', 'Floş', 'Full', 'Kare', 'FloşKent'];
export const FLAT = {
  Yüksek: [5, 1],
  Çift: [10, 2],
  İkiÇift: [20, 2],
  Üçlü: [30, 2],
  Kent: [30, 3],
  Floş: [35, 3],
  Full: [40, 3],
  Kare: [50, 4],
  FloşKent: [60, 5],
};
let TABLE = null;
export const BASE = {
  Yüksek: [5, 1],
  Çift: [10, 2],
  İkiÇift: [20, 2],
  Üçlü: [30, 3],
  Kent: [30, 4],
  Floş: [35, 4],
  Full: [40, 4],
  Kare: [60, 7],
  FloşKent: [100, 8],
};

function straightHigh(ranks) {
  const set = new Set(ranks);
  if (set.has(14)) set.add(1);
  for (let h = 14; h >= 5; h--) {
    let ok = true;
    for (let k = 0; k < 5; k++) if (!set.has(h - k)) { ok = false; break; }
    if (ok) return h;
  }
  return 0;
}

/** Best poker hand out of any number of cards. Returns {type, idx, cards(scoring), value}. */
export function best(cards) {
  const byRank = new Map();
  const bySuit = [[], [], [], []];
  for (const c of cards) {
    const r = rankOf(c);
    if (!byRank.has(r)) byRank.set(r, []);
    byRank.get(r).push(c);
    bySuit[suitOf(c)].push(c);
  }
  const cands = [];
  // straight flush / flush
  for (const s of bySuit) {
    if (s.length >= 5) {
      const h = straightHigh(s.map(rankOf));
      if (h) {
        const need = [];
        for (let k = 0; k < 5; k++) {
          const rr = h - k === 1 ? 14 : h - k;
          need.push(s.find((c) => rankOf(c) === rr));
        }
        cands.push(['FloşKent', need]);
      }
      cands.push(['Floş', [...s].sort((a, b) => rankOf(b) - rankOf(a)).slice(0, 5)]);
    }
  }
  const groups = [...byRank.entries()].sort((a, b) => b[1].length - a[1].length || b[0] - a[0]);
  const quads = groups.filter((g) => g[1].length === 4);
  const trips = groups.filter((g) => g[1].length === 3);
  const pairs = groups.filter((g) => g[1].length === 2);
  if (quads.length) cands.push(['Kare', quads[0][1]]);
  if (trips.length && (pairs.length || trips.length > 1)) {
    const two = trips.length > 1 ? trips[1][1].slice(0, 2) : pairs[0][1];
    cands.push(['Full', [...trips[0][1], ...two]]);
  }
  const sh = straightHigh(cards.map(rankOf));
  if (sh) {
    const need = [];
    for (let k = 0; k < 5; k++) {
      const rr = sh - k === 1 ? 14 : sh - k;
      need.push(byRank.get(rr)[0]);
    }
    cands.push(['Kent', need]);
  }
  if (trips.length) cands.push(['Üçlü', trips[0][1]]);
  if (pairs.length >= 2) cands.push(['İkiÇift', [...pairs[0][1], ...pairs[1][1]]]);
  if (pairs.length) cands.push(['Çift', pairs[0][1]]);
  const hi = [...cards].sort((a, b) => rankOf(b) - rankOf(a))[0];
  cands.push(['Yüksek', [hi]]);
  let top = null;
  for (const [type, cs] of cands) {
    const [chips, mult] = (TABLE || BASE)[type];
    const value = (chips + cs.reduce((a, c) => a + pip(rankOf(c)), 0)) * mult;
    if (!top || value > top.value) top = { type, idx: TYPES.indexOf(type), cards: cs, value };
  }
  return top;
}

// ---------- potansiyel (botların kart tutma sezgisi) ----------
function potential(hand) {
  const b = best(hand);
  let p = b.value;
  // flush draw / straight draw / pairs bonus
  const suits = [0, 0, 0, 0];
  for (const c of hand) suits[suitOf(c)]++;
  const maxS = Math.max(...suits);
  if (maxS === 4) p += 45;
  else if (maxS === 3) p += 10;
  const rs = new Set(hand.map(rankOf));
  if (rs.has(14)) rs.add(1);
  let bestRun = 0;
  for (let h = 14; h >= 5; h--) {
    let n = 0;
    for (let k = 0; k < 5; k++) if (rs.has(h - k)) n++;
    bestRun = Math.max(bestRun, n);
  }
  if (bestRun === 4) p += 35;
  const cnt = new Map();
  for (const c of hand) cnt.set(rankOf(c), (cnt.get(rankOf(c)) || 0) + 1);
  for (const v of cnt.values()) if (v >= 2) p += 8 * v;
  return p;
}
function bestDiscard(hand8) {
  let bi = 0, bv = -1;
  for (let i = 0; i < hand8.length; i++) {
    const rest = hand8.filter((_, j) => j !== i);
    const v = potential(rest);
    if (v > bv) { bv = v; bi = i; }
  }
  return { card: hand8[bi], value: bv };
}

// ---------- stratejiler ----------
// shouldOpen(ctx) -> true = Aç, false = Devam
export const STRATS = {
  // eşiği geçer geçmez aç
  acele: () => true,
  // Full ve üstünü bekle; deste azalınca vazgeç
  cesur: (ctx) => ctx.hand.idx >= TYPES.indexOf('Full') || ctx.deckLeft < 12,
  // beklenen değer: şimdi açmanın puanı vs devamın tahmini getirisi
  akilli: (ctx) => {
    const now = ctx.openValue;
    const risk = ctx.oppDanger; // rakiplerin açmaya yakınlığı 0..1
    const grow = ctx.hand.idx <= TYPES.indexOf('Üçlü') ? 1.8 : ctx.hand.idx <= TYPES.indexOf('Floş') ? 1.35 : 1.1;
    const nm = ctx.nextMult ?? 2;
    const keep = ctx.lockShare ?? 0;
    const devamEV = now * grow * nm * (1 - risk) * 0.55 + now * keep * risk;
    return now >= devamEV || ctx.deckLeft < 10;
  },
  // ölçülü: ucuz eli bir kez büyütmeyi dener
  olculu: (ctx) => ctx.cesaret >= 1 || ctx.hand.idx >= TYPES.indexOf('Kent') || ctx.deckLeft < 20,
  // rastgele: kart atma da rastgele (beceri ölçümü için taban)
  rastgele: (ctx) => ctx.r() < 0.5,
};

// ---------- kurallar ----------
export const DEFAULT_RULES = {
  handSize: 7,
  minOpen: 'İkiÇift', // açmak için en az bu el tipi
  devamMax: 3, // en fazla kaç kez devam
  devamBonus: 1, // açan, devam sayısı başına +1 çarpan çarpanı: ×(1+devam)
  stealBonus: 2, // devam etmiş biri varken başkası açarsa açan ×2
  claim: true, // sıra dışı kapma
  claimPenalty: 1, // kapan açarsa puan çarpanı (1 = normal)
  devamMode: 'linear', // linear: ×(1+devam) · double: ×2^devam
  lockShare: 0, // başkası açarsa devamcı, kilitlediği elin bu oranını yine alır
  othersShare: 0, // açamayanlar elindeki en iyi elin bu oranını alır
  othersPenalty: 0, // açamayanın eli min altındaysa bu kadar eksi
  claimMin: null, // kapmak için gereken en az el tipi (null = minOpen)
  rounds: 8,
  deadDeck: 'none', // deste biterse: none = kimse puan almaz
};

function playKnockRound(players, rules, r, dealer) {
  const deck = shuffle([...DECK], r);
  const hands = players.map(() => deck.splice(0, rules.handSize));
  const discard = [deck.pop()];
  let turn = (dealer + 1) % 4;
  let turns = 0;
  let knocker = -1;
  let finalLeft = -1;
  const minIdx = TYPES.indexOf(rules.minOpen);
  const maxTurns = rules.knockTurns * 4;
  while (true) {
    if (finalLeft === 0 || turns >= maxTurns || deck.length === 0) break;
    const p = players[turn];
    const hand = hands[turn];
    const top = discard[discard.length - 1];
    let drew;
    if (p.strat === 'rastgele') drew = r() < 0.3 && top !== undefined ? discard.pop() : deck.pop();
    else {
      const withTop = top === undefined ? -1 : bestDiscard([...hand, top]).value;
      drew = withTop > potential(hand) + 12 ? discard.pop() : deck.pop();
    }
    const fromPile = discard.length && drew !== undefined && !deck.includes(drew) && top === drew;
    hand.push(drew);
    turns++;
    if (rules.trace) rules.trace(`P${turn + 1} ${fromPile ? 'YERDEN' : 'desteden'} ${cardName(drew)} çekti`);
    let out = p.strat === 'rastgele' ? hand[Math.floor(r() * hand.length)] : bestDiscard(hand).card;
    hand.splice(hand.indexOf(out), 1);
    discard.push(out);
    if (rules.trace) rules.trace(`   ${cardName(out)} attı → el: ${hand.map(cardName).join(' ')} (${best(hand).type} ${best(hand).value})`);
    if (finalLeft > 0) finalLeft--;
    else if (knocker < 0) {
      const b = best(hand);
      if (b.idx >= minIdx) {
        const left = maxTurns - turns;
        const k = {
          acele: true,
          cesur: b.idx >= TYPES.indexOf('Full') || left < 4,
          akilli: b.value >= rules.knockSmart || left < 4,
          olculu: b.idx >= TYPES.indexOf('Kent') || left < 6,
          rastgele: r() < 0.4,
        }[p.strat];
        if (k) { knocker = turn; finalLeft = 3; if (rules.trace) rules.trace(`   >>> P${turn + 1} KAPATTI (${b.type} ${b.value}). Diğerlerine son birer hamle.`); }
      }
    }
    turn = (turn + 1) % 4;
  }
  const vals = hands.map((h) => best(h).value);
  if (rules.trace) rules.trace('   AÇILIŞ: ' + hands.map((h, i) => `P${i + 1} ${best(h).type} ${vals[i]}`).join(' | '));
  const top = Math.max(...vals);
  const res = vals.map((v) => v * rules.knockAll);
  if (knocker >= 0) {
    if (vals[knocker] === top) res[knocker] = vals[knocker] * 2;
    else {
      res[knocker] = 0;
      const w = vals.indexOf(top);
      res[w] = top * 1.5;
    }
  }
  return { turns, perSeat: res.map(Math.round), knocked: knocker >= 0, undercut: knocker >= 0 && vals[knocker] !== top, top };
}

function playRound(players, rules, r, dealer) {
  TABLE = rules.flat ? FLAT : null;
  if (rules.mode === 'knock') return playKnockRound(players, rules, r, dealer);
  const deck = shuffle([...DECK], r);
  const hands = players.map(() => deck.splice(0, rules.handSize));
  const discard = [deck.pop()];
  const ces = players.map(() => 0);
  const locked = players.map(() => 0);
  const devMult = (c) => (rules.devamMode === 'double' ? 2 ** c : 1 + rules.devamBonus * c);
  let turn = (dealer + 1) % 4;
  let turns = 0;
  const minIdx = TYPES.indexOf(rules.minOpen);
  const danger = (me) => {
    // rakiplerin en iyi el tipinin kaba ölçüsü (botlar ellerini göremez; devam ilanı ve atılan kartlar kamu bilgisi)
    let d = 0;
    for (let i = 0; i < 4; i++) if (i !== me) d = Math.max(d, ces[i] > 0 ? 0.5 : 0);
    return Math.min(0.9, d + turns / 120);
  };
  const scoreOpen = (seat, hand, claimed) => {
    const b = best(hand);
    let v = b.value * devMult(ces[seat]);
    const someoneDevam = ces.some((c, i) => i !== seat && c > 0);
    if (someoneDevam) v *= rules.stealBonus;
    if (claimed) v *= rules.claimPenalty;
    const side = [];
    for (let i = 0; i < 4; i++) {
      if (i === seat) continue;
      const bh = best(hands[i]);
      let v = Math.max(ces[i] > 0 ? locked[i] * rules.lockShare : 0, bh.value * rules.othersShare);
      if (bh.idx < minIdx) v -= rules.othersPenalty;
      if (v) side.push([i, Math.round(v)]);
    }
    return { seat, value: Math.round(v), type: b.type, claimed, devam: ces[seat], stole: someoneDevam, turns, side };
  };
  while (true) {
    if (deck.length === 0) return { seat: -1, value: 0, type: null, dead: true, turns };
    const p = players[turn];
    const hand = hands[turn];
    // çek: yerdekini almak eli belirgin şekilde güçlendiriyorsa al
    const top = discard[discard.length - 1];
    let drew;
    if (p.strat === 'rastgele') {
      drew = r() < 0.3 ? discard.pop() : deck.pop();
    } else {
      const withTop = bestDiscard([...hand, top]).value;
      const base = potential(hand) + 12; // desteden çekmenin kabaca beklenen getirisi
      drew = withTop > base ? discard.pop() : deck.pop();
    }
    hand.push(drew);
    turns++;
    const b = best(hand);
    if (b.idx >= minIdx) {
      const ctx = {
        hand: b,
        openValue: b.value * devMult(ces[turn]),
        nextMult: devMult(ces[turn] + 1) / devMult(ces[turn]),
        lockShare: rules.lockShare,
        deckLeft: deck.length,
        cesaret: ces[turn],
        oppDanger: danger(turn),
        r,
      };
      const open = ces[turn] >= rules.devamMax || STRATS[p.strat](ctx);
      if (open) return scoreOpen(turn, hand, false);
      locked[turn] = Math.max(locked[turn], b.value * devMult(ces[turn]));
      ces[turn]++;
    }
    // at
    let out;
    if (p.strat === 'rastgele') out = hand[Math.floor(r() * hand.length)];
    else out = bestDiscard(hand).card;
    hand.splice(hand.indexOf(out), 1);
    // kapma: sıradaki oyunculardan başlayarak
    if (rules.claim) {
      for (let k = 1; k < 4; k++) {
        const s = (turn + k) % 4;
        const test = [...hands[s], out];
        const tb = best(test);
        if (tb.idx < Math.max(minIdx, TYPES.indexOf(rules.claimMin ?? rules.minOpen))) continue;
        const q = players[s];
        // kapma kararı: kapan hemen açmak zorunda
        const ctx = { hand: tb, openValue: tb.value, deckLeft: deck.length, cesaret: ces[s], oppDanger: danger(s), r };
        const wants = q.strat === 'rastgele' ? r() < 0.5 : q.strat === 'cesur' ? STRATS.cesur(ctx) : true;
        if (wants) {
          hands[s].push(out);
          return scoreOpen(s, hands[s], true);
        }
      }
    }
    discard.push(out);
    turn = (turn + 1) % 4;
  }
}

export function playMatch(players, rules, seed) {
  const r = rng(seed);
  const scores = [0, 0, 0, 0];
  const log = [];
  let dealer = Math.floor(r() * 4);
  for (let i = 0; i < rules.rounds; i++) {
    const res = playRound(players, rules, r, dealer);
    if (res.perSeat) { res.perSeat.forEach((v, i) => (scores[i] += v)); res.seat = res.perSeat.indexOf(Math.max(...res.perSeat)); res.value = Math.max(...res.perSeat); res.type = 'kapat'; }
    else if (res.seat >= 0) scores[res.seat] += res.value;
    for (const [i, v] of res.side || []) scores[i] += v;
    log.push(res);
    dealer = (dealer + 1) % 4;
  }
  return { scores, log };
}

// ---------- deneyler ----------
function experiment(name, rules, lineup, n = 4000, quiet = false) {
  const agg = { wins: [0, 0, 0, 0], rounds: 0, turns: 0, dead: 0, claimed: 0, stole: 0, types: {}, openers: [0, 0, 0, 0], comebackChance: 0, comebackWins: 0, scoreSum: [0, 0, 0, 0], devamOpen: 0, roundValues: [] };
  for (let m = 0; m < n; m++) {
    // koltukları döndür ki oturma sırası sonucu bozmasın
    const rot = m % 4;
    const players = lineup.map((_, i) => ({ strat: lineup[(i + rot) % 4] }));
    const { scores, log } = playMatch(players, rules, 1000 + m * 7919);
    // yarı yolda sonuncu olan, maçı ilk 2'de bitirdi mi
    const half = [0, 0, 0, 0];
    log.slice(0, Math.floor(rules.rounds / 2)).forEach((x) => { if (x.seat >= 0) half[x.seat] += x.value; });
    const last = half.indexOf(Math.min(...half));
    const order = [0, 1, 2, 3].sort((a, b) => scores[b] - scores[a]);
    if (half.filter((h) => h === half[last]).length === 1) {
      agg.comebackChance++;
      if (order.indexOf(last) <= 1) agg.comebackWins++;
    }
    const w = order[0];
    // tek el belirleyicilik: kazananın en iyi eli silinince kazanan değişiyor mu
    let bestRound = 0;
    for (const x of log) if (x.seat === w) bestRound = Math.max(bestRound, x.value);
    const alt = [...scores];
    alt[w] -= bestRound;
    if (alt.indexOf(Math.max(...alt)) !== w) agg.oneHand = (agg.oneHand || 0) + 1;
    agg.wins[(w - rot + 4) % 4]++;
    scores.forEach((s, i) => (agg.scoreSum[(i - rot + 4) % 4] += s));
    for (const x of log) {
      agg.rounds++;
      agg.turns += x.turns;
      if (x.dead) { agg.dead++; continue; }
      agg.roundValues.push(x.value);
      if (x.claimed) agg.claimed++;
      if (x.stole) agg.stole++;
      if (x.devam > 0) agg.devamOpen++;
      agg.types[x.type] = (agg.types[x.type] || 0) + 1;
    }
  }
  const pct = (a, b) => ((100 * a) / b).toFixed(1) + '%';
  const scored = agg.rounds - agg.dead;
  agg.roundValues.sort((a, b) => a - b);
  const q = (p) => agg.roundValues[Math.floor(p * (agg.roundValues.length - 1))];
  const stats = { oneHand: (100 * (agg.oneHand || 0)) / n, p99: q(0.99), devamOpen: (100 * agg.devamOpen) / scored, win: agg.wins.map((w) => (100 * w) / n), turns: agg.turns / agg.rounds, dead: (100 * agg.dead) / agg.rounds, claimed: (100 * agg.claimed) / scored, comeback: (100 * agg.comebackWins) / agg.comebackChance, types: agg.types, scored, median: q(0.5), p90: q(0.9), max: q(1), stole: (100 * agg.stole) / scored };
  if (quiet) return stats;
  console.log(`\n=== ${name} ===`);
  console.log('kadro:', lineup.join(', '));
  console.log('kazanma:', lineup.map((s, i) => `${s} ${pct(agg.wins[i], n)}`).join(' | '));
  console.log('ort. maç puanı:', lineup.map((s, i) => `${s} ${Math.round(agg.scoreSum[i] / n)}`).join(' | '));
  console.log(`el başına ort. hamle: ${(agg.turns / agg.rounds).toFixed(1)} | ölü el (deste bitti): ${pct(agg.dead, agg.rounds)} | kapma ile biten: ${pct(agg.claimed, scored)} | devamcıdan çalınan (×2): ${pct(agg.stole, scored)} | devam edip açan: ${pct(agg.devamOpen, scored)}`);
  console.log('açılan el tipleri:', TYPES.filter((t) => agg.types[t]).map((t) => `${t} ${pct(agg.types[t], scored)}`).join(', '));
  console.log(`el puanı dağılımı: medyan ${q(0.5)}, %90 ${q(0.9)}, %99 ${q(0.99)}, en yüksek ${q(1)}`);
  console.log(`yarıda sonuncu olanın ilk 2'de bitirmesi: ${pct(agg.comebackWins, agg.comebackChance)}`);
  return stats;
}

function tuneRow(label, rules, n = 1500) {
  const skill = experiment('', rules, ['akilli', 'rastgele', 'rastgele', 'rastgele'], n, true);
  const bal = experiment('', rules, ['acele', 'cesur', 'akilli', 'olculu'], n, true);
  const base = experiment('', rules, ['akilli', 'akilli', 'akilli', 'akilli'], n, true);
  const f = (x) => x.toFixed(0).padStart(3);
  console.log(`${label.padEnd(44)} hamle ${base.turns.toFixed(1).padStart(5)} | kapma ${f(base.claimed)}% | devamla açan ${f(base.devamOpen)}% | beceri ${f(skill.win[0])}% | denge ${bal.win.map(f).join('/')} | dönüş ${f(base.comeback)}% | tek el ${f(base.oneHand)}% | medyan ${base.median} p99 ${base.p99}`);
}

function sweepRow(label, rules, n = 1500) {
  const skill = experiment('', rules, ['akilli', 'rastgele', 'rastgele', 'rastgele'], n, true);
  const bal = experiment('', rules, ['acele', 'cesur', 'akilli', 'acele'], n, true);
  const base = experiment('', rules, ['akilli', 'akilli', 'akilli', 'akilli'], n, true);
  const f = (x) => x.toFixed(0).padStart(3);
  const top = Object.entries(base.types).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t, c]) => `${t} ${((100 * c) / base.scored).toFixed(0)}%`).join(', ');
  console.log(`${label.padEnd(34)} hamle ${base.turns.toFixed(1).padStart(5)} | ölü ${f(base.dead)}% | kapma ${f(base.claimed)}% | beceri ${f(skill.win[0])}% | acele/cesur/akıllı ${f((bal.win[0] + bal.win[3]) / 2)}/${f(bal.win[1])}/${f(bal.win[2])} | dönüş ${f(base.comeback)}% | ${top}`);
}

const which = process.argv[2] || 'all';
const R = (o) => ({ ...DEFAULT_RULES, ...o });
const runs = {
  trace: () => {
    const seed = Number(process.argv[3] || 7);
    const rules = R({ handSize: 5, minOpen: 'Üçlü', mode: 'knock', knockTurns: 6, knockAll: 1, knockSmart: 150, flat: true, rounds: 3, trace: (t) => console.log(t) });
    const players = ['akilli', 'olculu', 'cesur', 'acele'].map((strat) => ({ strat }));
    const r = rng(seed);
    const tot = [0, 0, 0, 0];
    for (let i = 0; i < 3; i++) {
      console.log(`\n--- El ${i + 1} ---`);
      const res = playKnockRound(players, rules, r, i);
      res.perSeat.forEach((v, j) => (tot[j] += v));
      console.log(`   PUAN: ${res.perSeat.join(' / ')}${res.undercut ? '  (ALTTAN GEÇİLDİ)' : ''} → toplam ${tot.join(' / ')}`);
    }
  },
  tune: () => {
    console.log('taban: el 5, min Üçlü. beceri = akıllı vs 3 rastgele; denge = acele/cesur/akıllı/ölçülü');
    const rows = [
      ['taban (kapma yok, linear)', {}],
      ['kapma ≥Full', { claim: true, claimMin: 'Full' }],
      ['kapma ≥Kare', { claim: true, claimMin: 'Kare' }],
      ['devam ×2^c', { devamMode: 'double' }],
      ['devam ×2^c + kilit %50', { devamMode: 'double', lockShare: 0.5 }],
      ['devam ×2^c + kilit %50 + kapma ≥Full', { devamMode: 'double', lockShare: 0.5, claim: true, claimMin: 'Full' }],
      ['devam ×2^c + kilit %50, çalma ×1.5', { devamMode: 'double', lockShare: 0.5, stealBonus: 1.5 }],
      ['devam ×2^c + kilit %100, çalma ×1', { devamMode: 'double', lockShare: 1, stealBonus: 1 }],
    ];
    const K = { mode: 'knock', knockTurns: 6, knockAll: 1, knockSmart: 260 };
    if (process.argv[3] === 'k') rows.splice(0, rows.length,
      ['Kapat: 6 tur, herkes tam puan', K],
      ['Kapat: 6 tur, açmayanlar %50', { ...K, knockAll: 0.5 }],
      ['Kapat: 8 tur', { ...K, knockTurns: 8 }],
      ['Kapat: 6 tur, min İkiÇift', { ...K, minOpen: 'İkiÇift' }],
      ['Kapat: 6 tur, 12 el', { ...K, rounds: 12 }],
    );
    if (process.argv[3] === 'f') rows.splice(0, rows.length,
      ['Kapat 6 tur · DÜZ tablo', { ...K, flat: true }],
      ['Kapat 6 tur · DÜZ · 12 el', { ...K, flat: true, rounds: 12, knockSmart: 150 }],
      ['Yarış C · DÜZ tablo', { devamMode: 'double', lockShare: 0.5, stealBonus: 1.5, devamMax: 2, flat: true }],
      ['Yarış A(lineer) · DÜZ · 12 el', { lockShare: 0.5, stealBonus: 1.5, devamMax: 2, flat: true, rounds: 12 }],
    );
    const C = { devamMode: 'double', lockShare: 0.5, stealBonus: 1.5, devamMax: 2 };
    const A = { lockShare: 0.5, stealBonus: 1.5, devamMax: 2 };
    if (process.argv[3] === '3') rows.splice(0, rows.length,
      ['C (referans)', C],
      ['C + diğerleri %25', { ...C, othersShare: 0.25 }],
      ['C + diğerleri %50', { ...C, othersShare: 0.5 }],
      ['C + diğerleri %50, min altı −40', { ...C, othersShare: 0.5, othersPenalty: 40 }],
      ['A(lineer) + diğerleri %50', { ...A, othersShare: 0.5 }],
      ['A(lineer) + diğerleri %50, min altı −40', { ...A, othersShare: 0.5, othersPenalty: 40 }],
      ['A + diğ. %50, −40, kapma ≥Kare', { ...A, othersShare: 0.5, othersPenalty: 40, claim: true, claimMin: 'Kare' }],
      ['A + diğ. %50, −40, 12 el', { ...A, othersShare: 0.5, othersPenalty: 40, rounds: 12 }],
    );
    if (process.argv[3] === '2') rows.splice(0, rows.length,
      ['A: ×(1+c), kilit 50%, çalma ×1.5', { lockShare: 0.5, stealBonus: 1.5 }],
      ['B: ×2^c, kilit 50%, çalma ×1.5', { devamMode: 'double', lockShare: 0.5, stealBonus: 1.5 }],
      ['C: B + devam en fazla 2', { devamMode: 'double', lockShare: 0.5, stealBonus: 1.5, devamMax: 2 }],
      ['D: C + kapma ≥Full ×0.5', { devamMode: 'double', lockShare: 0.5, stealBonus: 1.5, devamMax: 2, claim: true, claimMin: 'Full', claimPenalty: 0.5 }],
      ['E: C + kapma ≥Kent ×0.5', { devamMode: 'double', lockShare: 0.5, stealBonus: 1.5, devamMax: 2, claim: true, claimMin: 'Kent', claimPenalty: 0.5 }],
      ['F: C + kapma ≥Kare ×1', { devamMode: 'double', lockShare: 0.5, stealBonus: 1.5, devamMax: 2, claim: true, claimMin: 'Kare' }],
      ['G: C + 12 el', { devamMode: 'double', lockShare: 0.5, stealBonus: 1.5, devamMax: 2, rounds: 12 }],
    );
    for (const [label, o] of rows) tuneRow(label, R({ handSize: 5, minOpen: 'Üçlü', claim: false, ...o }));
  },
  sweep: () => {
    console.log('beceri = akıllı bot 3 rastgeleye karşı kazanma (taban 25%); dönüş = yarıda sonuncunun ilk 2 bitirmesi');
    for (const handSize of [5, 6, 7])
      for (const minOpen of ['İkiÇift', 'Üçlü', 'Kent'])
        for (const claim of [false, true])
          sweepRow(`el ${handSize} · min ${minOpen} · kapma ${claim ? 'açık' : 'kapalı'}`, R({ handSize, minOpen, claim }));
  },
  v0: () => {
    experiment('v0 · beceri tabanı: aynı bot ×4 (şans payı)', R({}), ['akilli', 'akilli', 'akilli', 'akilli']);
    experiment('v0 · beceri: akıllı vs 3 rastgele', R({}), ['akilli', 'rastgele', 'rastgele', 'rastgele']);
    experiment('v0 · strateji dengesi', R({}), ['acele', 'cesur', 'akilli', 'acele']);
  },
};
for (const [k, f] of Object.entries(runs)) if (which === 'all' || which === k) f();
