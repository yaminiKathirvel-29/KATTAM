// Local Storage persistence. All access is wrapped so private-mode / blocked storage never breaks the game.
// Kept behind one small object so a real database can replace it later (see README).
const DATA_KEY = 'kattam.data.v1';
const SET_KEY = 'kattam.settings.v1';
const MODES = ['mystery', 'classic', 'ai'];

const blankMode = () => ({ p: 0, w: 0, l: 0, d: 0 });
const blank = () => ({ played: 0, wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0, events: {}, challengesDone: 0, byMode: Object.fromEntries(MODES.map((m) => [m, blankMode()])), history: [] });
const defaults = () => ({ sound: true, theme: 'dark', anim: !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches), commentary: true });

function read(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v && typeof v === 'object' && !Array.isArray(v) ? { ...fallback, ...v } : fallback;
  } catch { return fallback; }
}
function normaliseData(value) {
  const base = blank();
  const n = (v) => Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0;
  const d = { ...base, ...value };
  for (const key of ['played', 'wins', 'losses', 'draws', 'streak', 'bestStreak', 'challengesDone']) d[key] = n(d[key]);
  d.bestStreak = Math.max(d.bestStreak, d.streak);
  d.events = d.events && typeof d.events === 'object' && !Array.isArray(d.events) ? d.events : {};
  for (const [key, count] of Object.entries(d.events)) d.events[key] = n(count);
  d.byMode = d.byMode && typeof d.byMode === 'object' && !Array.isArray(d.byMode) ? d.byMode : {};
  for (const mode of MODES) {
    const bucket = d.byMode[mode] || {};
    d.byMode[mode] = Object.fromEntries(['p', 'w', 'l', 'd'].map((key) => [key, n(bucket[key])]));
  }
  d.history = Array.isArray(d.history) ? d.history.filter((h) => h && typeof h === 'object').slice(0, 30) : [];
  return d;
}
function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } }

let settings = read(SET_KEY, defaults());
let data = normaliseData(read(DATA_KEY, blank()));
write(DATA_KEY, data);

export const store = {
  settings: () => settings,
  setSetting(key, value) { settings = { ...settings, [key]: value }; write(SET_KEY, settings); },
  data: () => data,

  // result is judged from "your" side: Player X in 2-player games, the human in AI games.
  recordMatch({ mode, opponent, level, winner, youMark, moves, events, challengesDone }) {
    const result = winner === 'draw' ? 'draw' : winner === youMark ? 'win' : 'loss';
    data.played += 1;
    const bucket = data.byMode[mode] || (data.byMode[mode] = blankMode());
    bucket.p += 1;
    if (result === 'win') { data.wins += 1; bucket.w += 1; data.streak += 1; data.bestStreak = Math.max(data.bestStreak, data.streak); }
    if (result === 'loss') { data.losses += 1; bucket.l += 1; data.streak = 0; }
    if (result === 'draw') { data.draws += 1; bucket.d += 1; }
    for (const t of (Array.isArray(events) ? events : [])) data.events[t] = (data.events[t] || 0) + 1;
    data.challengesDone += Number.isFinite(challengesDone) ? Math.max(0, challengesDone) : 0;
    data.history.unshift({ id: Date.now(), ts: Date.now(), mode, opponent, level, winner, result, moves, events });
    data.history.length = Math.min(data.history.length, 30);
    write(DATA_KEY, data);
  },
  reset() { data = blank(); write(DATA_KEY, data); },
};
