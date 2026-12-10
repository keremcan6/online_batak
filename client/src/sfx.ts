/**
 * Tiny 8-bit sound effects, synthesised with WebAudio (no audio files).
 * Browsers only allow audio after a user gesture, so the context is created lazily
 * and resumed on the first tap.
 */

export type Sfx =
  | 'card'
  | 'trick'
  | 'cut'
  | 'myTurn'
  | 'bid'
  | 'select'
  | 'deal'
  | 'power'
  | 'gain'
  | 'made'
  | 'fail'
  | 'streak'
  | 'tick'
  | 'win'
  | 'chat';

let ctx: AudioContext | null = null;
let muted = localStorage.getItem('batak.mute') === '1';
const listeners = new Set<(m: boolean) => void>();

function audio(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

// unlock audio on the first interaction (iOS needs this)
const unlock = () => {
  audio();
  window.removeEventListener('pointerdown', unlock);
};
window.addEventListener('pointerdown', unlock);

export function isMuted(): boolean {
  return muted;
}

export function setMuted(m: boolean): void {
  muted = m;
  localStorage.setItem('batak.mute', m ? '1' : '0');
  if (m && ctx) void ctx.suspend();
  listeners.forEach((l) => l(m));
}

export function onMuteChange(l: (m: boolean) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** One square/triangle note with a pitch slide. */
function tone(
  a: AudioContext,
  at: number,
  freq: number,
  dur: number,
  opts: { to?: number; type?: OscillatorType; vol?: number } = {},
): void {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = opts.type ?? 'square';
  o.frequency.setValueAtTime(freq, at);
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, at + dur);
  const v = opts.vol ?? 0.08;
  g.gain.setValueAtTime(v, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(a.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

/** Short burst of noise (card slaps, thumps). */
function noise(a: AudioContext, at: number, dur: number, vol = 0.12, lowpass = 3000): void {
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = lowpass;
  const g = a.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination);
  src.start(at);
}

const notes = (a: AudioContext, t: number, freqs: number[], step: number, dur: number, vol?: number) =>
  freqs.forEach((f, i) => tone(a, t + i * step, f, dur, { vol }));

export function play(name: Sfx): void {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  switch (name) {
    case 'card':
      noise(a, t, 0.06, 0.18, 2500);
      tone(a, t, 320, 0.05, { to: 180, vol: 0.05 });
      break;
    case 'trick':
      notes(a, t, [523, 784], 0.07, 0.09);
      break;
    case 'cut':
      noise(a, t, 0.18, 0.3, 900);
      tone(a, t, 160, 0.22, { to: 50, vol: 0.14 });
      break;
    case 'myTurn':
      notes(a, t, [880, 1175], 0.09, 0.08, 0.06);
      break;
    case 'bid':
      tone(a, t, 660, 0.07, { vol: 0.06 });
      break;
    case 'select':
      notes(a, t, [392, 523, 659], 0.05, 0.08, 0.06);
      break;
    case 'deal':
      for (let i = 0; i < 6; i++) noise(a, t + i * 0.045, 0.035, 0.08, 3500);
      break;
    case 'power':
      tone(a, t, 300, 0.3, { to: 1400, vol: 0.07 });
      tone(a, t + 0.05, 450, 0.25, { to: 1800, type: 'triangle', vol: 0.06 });
      break;
    case 'gain':
      notes(a, t, [988, 1319], 0.08, 0.14, 0.07);
      break;
    case 'made':
      notes(a, t, [523, 659, 784, 1047], 0.09, 0.16, 0.08);
      break;
    case 'fail':
      tone(a, t, 392, 0.18, { to: 370, vol: 0.09 });
      tone(a, t + 0.2, 349, 0.18, { to: 330, vol: 0.09 });
      tone(a, t + 0.4, 330, 0.45, { to: 196, vol: 0.09 });
      break;
    case 'streak':
      notes(a, t, [659, 784, 988, 1319], 0.05, 0.08, 0.07);
      break;
    case 'tick':
      tone(a, t, 1500, 0.03, { vol: 0.04 });
      break;
    case 'win':
      notes(a, t, [523, 659, 784, 1047, 784, 1047, 1319], 0.11, 0.18, 0.08);
      break;
    case 'chat':
      tone(a, t, 1200, 0.05, { type: 'triangle', vol: 0.05 });
      break;
  }
}
