// App shell: navigation, home screen, dialogs and settings.
import { $, $$, icon, esc, toast, ago, hydrateIcons } from './ui.js';
import { store } from './store.js';
import { sfx } from './sound.js';
import { api } from './api.js';
import { startGame, stopGame, restartGame, askHint } from './game.js';
import { EVENT_INFO, CHALLENGE_INFO } from '/shared/events.js';

const MODE_NAMES = { mystery: 'Mystery', classic: 'Classic', ai: 'AI Challenge' };

// ---------- settings ----------
function applySettings() {
  const s = store.settings();
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.dataset.anim = s.anim ? 'on' : 'off';
  $('meta[name=theme-color]').content = s.theme === 'light' ? '#eef2fb' : '#05070f';
  $('#btn-sound').innerHTML = icon(s.sound ? 'volume' : 'mute');
  $('#btn-sound').setAttribute('aria-pressed', String(s.sound));
  $('#set-sound').checked = s.sound;
  $('#set-theme').checked = s.theme === 'light';
  $('#set-anim').checked = s.anim;
  $('#set-comm').checked = s.commentary;
}
function bindSettings() {
  const on = (id, fn) => $(id).addEventListener('change', (e) => { fn(e.target.checked); applySettings(); sfx.tap(); });
  on('#set-sound', (v) => store.setSetting('sound', v));
  on('#set-theme', (v) => store.setSetting('theme', v ? 'light' : 'dark'));
  on('#set-anim', (v) => store.setSetting('anim', v));
  on('#set-comm', (v) => store.setSetting('commentary', v));
}

// ---------- views ----------
function show(name) {
  for (const v of $$('.view')) v.hidden = v.dataset.view !== name;
  window.scrollTo(0, 0);
}
function goHome() { stopGame(); renderHome(); show('home'); }

function renderHome() {
  const d = store.data();
  const rate = d.played ? Math.round((d.wins / d.played) * 100) : 0;
  $('#tiles').innerHTML = [['', d.played, 'Matches played'], ['w', d.wins, 'Wins'], ['l', d.losses, 'Losses'], ['d', d.draws, 'Draws']]
    .map(([c, n, l]) => `<div class="tile ${c}"><b>${n}</b><span>${l}</span></div>`).join('');
  const seen = Object.values(d.events).reduce((a, b) => a + b, 0);
  $('#stats-note').textContent = d.played
    ? `Win rate ${rate}% · best streak ${d.bestStreak} · ${seen} mystery event${seen === 1 ? '' : 's'} met · ${d.challengesDone} challenge${d.challengesDone === 1 ? '' : 's'} won. In 2-player games, Player X counts as you.`
    : 'In 2-player games, Player X counts as you.';
  $('#history').innerHTML = d.history.length
    ? d.history.slice(0, 6).map((h) => {
      const what = h.result === 'win' ? 'Win' : h.result === 'loss' ? 'Loss' : 'Draw';
      const opp = h.opponent === 'ai' ? (h.level ? `vs Computer (${h.level})` : 'vs Computer') : '2 players';
      const icons = (h.events || []).slice(0, 4).map((t) => icon(EVENT_INFO[t]?.icon || 'spark', 15)).join('');
      return `<li><span class="res ${h.result}">${what}</span><span class="meta">${MODE_NAMES[h.mode] || esc(h.mode)} · ${esc(opp)} · ${Number(h.moves) || 0} moves · ${ago(Number(h.ts) || Date.now())}</span><span class="ev" title="Mystery events">${icons}</span></li>`;
    }).join('')
    : '<li class="empty">No matches yet. Start with Mystery Mode!</li>';
}

// ---------- setup dialog ----------
const SETUP = {
  mystery: { title: 'Mystery Mode', blurb: 'An event strikes after every 3rd move. Who are you playing?', groups: [{ name: 'opponent', label: 'Opponent', def: 'friend', options: [['friend', 'Friend on this device'], ['ai', 'Computer']] }] },
  ai: { title: 'AI Challenge', blurb: 'Choose your difficulty and which mark you play.', groups: [
    { name: 'level', label: 'Difficulty', def: 'medium', options: [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']] },
    { name: 'mark', label: 'You play', def: 'X', options: [['X', 'X (moves first)'], ['O', 'O (moves second)']] }] },
};
function openSetup(mode) {
  const cfg = SETUP[mode];
  $('#setup-title').textContent = cfg.title;
  $('#setup-blurb').textContent = cfg.blurb;
  $('#setup-groups').innerHTML = cfg.groups.map((g) => `<div class="group"><b>${g.label}</b><div class="pills">${g.options.map(([v, l]) => `<label class="pill"><input type="radio" name="${g.name}" value="${v}"${v === g.def ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div></div>`).join('');
  $('#dlg-setup').dataset.mode = mode;
  $('#dlg-setup').showModal();
}
function onSetupClose(e) {
  const dlg = e.target;
  if (dlg.returnValue !== 'go') return;
  const f = new FormData($('#setup-form'));
  const mode = dlg.dataset.mode;
  begin(mode === 'mystery'
    ? { mode, opponent: f.get('opponent') }
    : { mode, opponent: 'ai', level: f.get('level'), youMark: f.get('mark') });
  dlg.returnValue = '';
}
function begin(cfg) { show('game'); startGame(cfg); sfx.tap(); }

// ---------- rules dialog ----------
function renderRules() {
  const events = Object.values(EVENT_INFO).map((e) => `<div class="ev">${icon(e.icon, 20)}<div><b>${e.name}.</b> ${esc(e.rule)}</div></div>`).join('');
  const goals = Object.values(CHALLENGE_INFO).map((c) => `<li>${esc(c.goal)}</li>`).join('');
  $('#rules-body').innerHTML = `
    <h3>Classic</h3><p>Take turns placing X and O. Three in a row (across, down or diagonal) wins. If all nine cells fill up with no line, it is a draw.</p>
    <h3>Mystery Mode</h3><p>Play normally, but after every 3rd move a mystery event strikes. The game picks events that are always valid and fair, and the rules below are enforced by the game itself. Gemini only chooses which event appears and writes the announcement.</p>
    ${events}
    <h3>AI challenge goals</h3><ul>${goals}</ul>
    <h3>AI Challenge Mode</h3><p>Easy makes mostly random moves. Medium blocks and takes wins but can be tricked. Hard plays perfectly, so the best you can get is a draw.</p>
    <h3>Hints and reports</h3><p>The bulb button asks the coach for a hint. After a match, tap Match report for a friendly breakdown.</p>`;
}

// ---------- AI status ----------
async function checkAI() {
  let on = false, model = '';
  try { const h = await api.health(); on = h.ai; model = h.model; } catch { /* server unreachable */ }
  $('#ai-status').innerHTML = `<i class="${on ? 'on' : ''}"></i>${on ? 'Gemini connected' : 'Gemini offline: using built-in events, hints and commentary'}`;
  $('#ai-line').textContent = on ? `Gemini is connected (${model}).` : 'Gemini is not connected. Add GEMINI_API_KEY to the .env file to turn on AI features. The game works fully without it.';
}

// ---------- events ----------
let resetTimer;
const ACTIONS = {
  'play-now': () => openSetup('mystery'),
  'play-mystery': () => openSetup('mystery'),
  'play-classic': () => begin({ mode: 'classic', opponent: 'friend' }),
  'play-ai': () => openSetup('ai'),
  'open-settings': () => { closeDialogs(); $('#dlg-settings').showModal(); },
  'open-rules': () => { closeDialogs(); renderRules(); $('#dlg-rules').showModal(); },
  'close-dialog': (t) => t.closest('dialog').close(),
  'toggle-sound': () => { store.setSetting('sound', !store.settings().sound); applySettings(); sfx.tap(); },
  'go-home': () => goHome(),
  restart: () => restartGame(),
  hint: () => askHint(),
  'reset-stats': (btn) => {
    if (btn.dataset.armed) {
      store.reset(); btn.dataset.armed = ''; btn.textContent = 'Reset statistics';
      clearTimeout(resetTimer); renderHome(); toast('Statistics reset');
    } else {
      btn.dataset.armed = '1'; btn.textContent = 'Tap again to confirm';
      resetTimer = setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Reset statistics'; }, 4000);
    }
  },
};
const closeDialogs = () => $$('dialog[open]').forEach((d) => d.close());

function init() {
  hydrateIcons();
  $('#ico-gear').innerHTML = icon('gear');
  $('#mystery-chips').innerHTML = Object.values(EVENT_INFO).map((e) => `<li>${icon(e.icon, 16)}${e.name}</li>`).join('');
  applySettings(); bindSettings(); renderHome(); checkAI();
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.tagName === 'BUTTON' && t.id !== 'btn-hint') sfx.tap();
    ACTIONS[t.dataset.action]?.(t);
  });
  $('#dlg-setup').addEventListener('close', onSetupClose);
  // Clicking the dark backdrop closes a dialog.
  for (const d of $$('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}
init();
