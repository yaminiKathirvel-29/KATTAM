// Tiny Web Audio synth: no audio files to download. Every call respects the sound setting.
import { store } from './store.js';

let ctx = null;
function audio() {
  if (!store.settings().sound) return null;
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx ||= new C();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch { return null; }
}
function tone(freq, dur = 0.12, { type = 'sine', vol = 0.07, at = 0, to = 0 } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export const sfx = {
  tap: () => tone(640, 0.05, { type: 'triangle' }),
  place: (mark) => tone(mark === 'X' ? 540 : 400, 0.12, { type: 'square', vol: 0.05 }),
  error: () => tone(160, 0.14, { type: 'sawtooth', vol: 0.05 }),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, { type: 'triangle', at: i * 0.1 })),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.25, { type: 'sawtooth', vol: 0.05, at: i * 0.16 })),
  draw: () => { tone(330, 0.15); tone(330, 0.15, { at: 0.2 }); },
  event: () => { tone(180, 0.5, { type: 'sawtooth', vol: 0.05, to: 900 }); tone(1200, 0.25, { at: 0.45 }); },
};
