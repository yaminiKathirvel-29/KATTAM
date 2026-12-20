// Game controller: connects the pure match logic (/shared/match.js) to the DOM, the computer opponent and the AI features.
import { $, $$, icon, esc, toast, hydrateIcons } from './ui.js';
import { other, chooseMove, rankMoves, findWin, situationOf, hintReason, CELL_NAMES } from '/shared/engine.js';
import { createMatch, play, playable, eligibility, acceptPick, pickLocal, applyEvent, dueEvent, postponeEvent, aiBoard, maskedBoard, challengeCells, CHALLENGE_SECONDS } from '/shared/match.js';
import { EVENT_INFO, CHALLENGE_INFO, describeEvent, durationOf } from '/shared/events.js';
import { fallbackMysteryText, fallbackCommentary, fallbackHint, fallbackAnalysis } from '/shared/fallbacks.js';
import { api } from './api.js';
import { store } from './store.js';
import { sfx } from './sound.js';

const TITLES = { mystery: 'Mystery Mode', classic: 'Classic Mode', ai: 'AI Challenge' };
const KEY_MOMENTS = ['center', 'block', 'threat', 'fork'];
let G = null;     // current game session (null when on the home screen)
let el = null;    // cached DOM nodes

function cache() {
  if (el) return;
  el = Object.fromEntries(['board', 'winline', 'announce', 'score', 'effects', 'status', 'commentary', 'hintbox', 'result', 'level-bar', 'btn-hint'].map((id) => [id, $('#' + id)]));
  for (let i = 0; i < 9; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cell';
    b.dataset.i = i;
    el.board.append(b);
  }
  el.board.addEventListener('click', (e) => { const c = e.target.closest('.cell'); if (c) onCell(Number(c.dataset.i)); });
  el.result.addEventListener('click', onResultClick);
  el['level-bar'].addEventListener('click', (e) => { const b = e.target.closest('[data-level]'); if (b && G) { G.cfg.level = b.dataset.level; updateTitle(); newRound(); } });
  hydrateIcons($('#game'));
}

// ---------- helpers ----------
const later = (fn, ms) => { const id = setTimeout(() => { G?.timers.delete(id); fn(); }, ms); G.timers.add(id); return id; };
function clearTimers() {
  if (!G) return;
  G.timers.forEach(clearTimeout); G.timers.clear();
  clearInterval(G.chal); G.chal = null;
}
const who = (mark) => (G.cfg.comp ? (mark === G.cfg.comp ? 'Computer' : 'You') : `Player ${mark}`);
const plays = (mark) => `${who(mark)} ${who(mark) === 'You' ? 'play' : 'plays'}`;
const isComputerTurn = () => Boolean(G.cfg.comp) && G.m.turn === G.cfg.comp && G.m.status === 'playing';

// ---------- lifecycle ----------
export function startGame(cfg) {
  stopGame();
  cache();
  G = { cfg: { level: 'medium', youMark: 'X', opponent: 'friend', ...cfg }, rid: 0, rounds: 0, score: { X: 0, O: 0, D: 0 }, timers: new Set(), chal: null, comment: 0 };
  G.cfg.comp = G.cfg.opponent === 'ai' ? other(G.cfg.youMark) : null;
  el['level-bar'].hidden = G.cfg.mode !== 'ai';
  updateTitle();
  newRound(true);
}
export function stopGame() {
  if (!G) return;
  clearTimers();
  G = null;
  if (el) { el.announce.hidden = true; el.announce.innerHTML = ''; }
}
export const restartGame = () => { if (G) newRound(); };

function updateTitle() {
  const c = G.cfg;
  $('#g-mode').textContent = TITLES[c.mode];
  const opp = c.comp ? `You (${c.youMark}) vs Computer` : 'Player X vs Player O';
  $('#g-sub').textContent = c.mode === 'ai' ? `${opp} · ${c.level}` : c.mode === 'mystery' ? `${opp} · event after every 3rd move` : opp;
  $$('[data-level]', el['level-bar']).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === c.level)));
}

function newRound(first = false) {
  clearTimers();
  G.rid += 1; G.rounds += 1;
  G.m = createMatch({ mode: G.cfg.mode, mystery: G.cfg.mode === 'mystery' });
  Object.assign(G, { moments: [], popCell: -1, hintCell: -1, again: false, busy: false, thinking: false, comment: 0 });
  el.result.hidden = true; el.result.innerHTML = '';
  el.hintbox.hidden = true; el.commentary.textContent = '';
  el.winline.classList.remove('on', 'draw');
  el.announce.hidden = true;
  el.board.className = 'board';
  render();
  if (G.cfg.mode === 'mystery' && first) showIntro(); else beginTurn();
}

function showIntro() {
  G.busy = true;
  showAnnounce({ ico: 'spark', title: 'Mystery Mode', text: 'After every 3rd move, a surprise event hits the board. Cells lock, the board spins, marks hide and Gemini sets dares.', rule: 'Every event follows fixed rules, so it is always fair. Tap the ? button any time to read them.', chip: 'Tap to begin', button: 'Start match', onDone: beginTurn });
}

function beginTurn() {
  if (!G) return;
  G.busy = false; G.thinking = false;
  render();
  syncChallengeTimer();
  if (isComputerTurn()) computerMove();
}

// ---------- input ----------
function onCell(i) {
  const m = G?.m;
  if (!m || G.busy || m.status !== 'playing' || isComputerTurn()) return;
  if (m.board[i]) { shake(i); sfx.error(); return; }
  if (m.lock && m.lock.cell === i) { shake(i); sfx.error(); toast(`That cell is locked for ${m.lock.until - m.moves.length} more moves`); return; }
  doMove(i);
}
function shake(i) {
  const c = el.board.children[i];
  c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake');
}

function doMove(cell) {
  const m = G.m;
  const info = play(m, cell, Date.now());
  if (!info.ok) return;
  G.popCell = cell; G.hintCell = -1; G.again = info.again;
  el.hintbox.hidden = true;
  sfx.place(info.mark);

  info.sit = situationOf(info.before, cell, info.mark, m.board);
  if (KEY_MOMENTS.includes(info.sit)) G.moments.push({ n: m.moves.length, mark: info.mark, kind: info.sit });
  if (info.challenge) {
    G.moments.push({ n: m.moves.length, mark: info.mark, kind: info.challenge.done ? 'challenge_done' : 'challenge_missed' });
    toast(info.challenge.done ? 'Challenge complete! Bonus move earned.' : 'Challenge missed. No bonus this time.');
  }
  render();
  if (m.status !== 'playing') return endRound();

  if (info.lockEnded) toast('The lock has lifted');
  if (info.revealed) { toast('Hidden mark revealed'); sfx.tap(); }
  comment(info);
  if (dueEvent(m)) return runEvent();
  beginTurn();
}

// ---------- computer opponent ----------
function computerMove() {
  G.busy = true; G.thinking = true; renderStatus();
  const rid = G.rid;
  later(() => {
    if (!G || rid !== G.rid) return;
    const m = G.m;
    G.busy = false; G.thinking = false;
    const view = aiBoard(m);                       // hidden marks are 'H': the computer cannot peek
    const cells = playable(m);
    const goal = challengeCells(m);
    const urgent = findWin(view, m.turn, cells) !== null || findWin(view, other(m.turn), cells) !== null;
    const pool = goal.length && !urgent ? goal : cells;   // chase an AI challenge unless a win/block is on
    doMove(chooseMove(view, m.turn, pool, G.cfg.mode === 'ai' ? G.cfg.level : 'medium'));
  }, 600 + Math.random() * 350);
}

// ---------- Mystery events ----------
async function runEvent() {
  const m = G.m, rid = G.rid;
  const el0 = eligibility(m);
  if (!el0.types.length) { postponeEvent(m); return beginTurn(); }
  G.busy = true; render();
  showAnnounce({ loading: true });
  sfx.event();

  let pick = null, text = null;
  try {
    const r = await api.mystery({ board: aiBoard(m), turn: m.turn, moveCount: m.moves.length, eligible: el0.types, kinds: el0.kinds, recent: m.events.slice(-3).reverse().map((e) => e.type) });
    if (!G || rid !== G.rid) return;
    pick = acceptPick(m, { type: r.type, kind: r.challengeKind });      // re-validate: never trust the AI blindly
    if (pick) text = { title: String(r.title), announcement: String(r.announcement) };
  } catch { if (!G || rid !== G.rid) return; }
  if (!pick) { pick = pickLocal(m); text = fallbackMysteryText(pick.type); }

  const ev = applyEvent(m, pick);
  if (!ev) { postponeEvent(m); el.announce.hidden = true; return beginTurn(); }
  const info = EVENT_INFO[ev.type];
  showAnnounce({
    ico: info.icon, title: text.title, text: text.announcement,
    rule: `${info.name}: ${describeEvent(ev)}`, chip: durationOf(ev),
    button: ev.type === 'AI_CHALLENGE' ? 'Accept challenge' : 'Continue',
    onDone: () => finishEvent(ev),
  });
}

function finishEvent(ev) {
  if (!G) return;
  const m = G.m;
  if (m.challenge) m.challenge.deadline = Date.now() + CHALLENGE_SECONDS * 1000;   // countdown starts when the player accepts
  if (ev.type === 'BOARD_SHUFFLE') { el.board.className = `board spin-${ev.transform}`; later(() => { if (G) el.board.className = 'board'; }, 900); }
  beginTurn();
}

function syncChallengeTimer() {
  clearInterval(G.chal); G.chal = null;
  if (!G.m.challenge) return;
  const tick = () => {
    const c = G?.m.challenge;
    if (!c) { clearInterval(G?.chal); return; }
    const left = Math.max(0, Math.ceil((c.deadline - Date.now()) / 1000));
    const n = $('#chal-left'); if (n) n.textContent = `${left}s`;
    if (left <= 0) {
      G.m.challenge = null;
      G.moments.push({ n: G.m.moves.length, mark: c.player, kind: 'challenge_missed' });
      clearInterval(G.chal); G.chal = null;
      toast('Challenge expired');
      renderEffects();
    }
  };
  G.chal = setInterval(tick, 250);
  tick();
}

function showAnnounce({ ico, title, text, rule, chip, button, loading, onDone }) {
  const a = el.announce;
  a.hidden = false;
  if (loading) {
    a.innerHTML = '<div class="ann-card"><div class="spinner" aria-hidden="true"></div><h3 class="ann-title">Mystery event incoming</h3><p class="muted">The game master is choosing...</p></div>';
    return;
  }
  a.innerHTML = `<div class="ann-card" role="alertdialog" aria-label="${esc(title)}"><div class="ann-ico">${icon(ico, 30)}</div><h3 class="ann-title">${esc(title)}</h3><p class="ann-text">${esc(text)}</p>${rule ? `<p class="ann-rule">${esc(rule)}</p>` : ''}${chip ? `<span class="ann-chip">${esc(chip)}</span>` : ''}<button class="btn" id="ann-btn">${esc(button || 'Continue')}</button></div>`;
  const b = $('#ann-btn', a);
  b.addEventListener('click', () => { a.hidden = true; a.innerHTML = ''; if (onDone) onDone(); }, { once: true });
  b.focus();
}

// ---------- AI: commentary, hint, report ----------
async function comment(info) {
  if (!store.settings().commentary || info.hiddenNow || !['center', 'block', 'threat', 'fork'].includes(info.sit)) return;
  const now = Date.now();
  if (now - G.comment < 4500) return;
  G.comment = now;
  const rid = G.rid;
  let text;
  try { text = (await api.commentary({ situation: info.sit, mark: info.mark, board: aiBoard(G.m), moveCount: G.m.moves.length, mode: G.cfg.mode })).text; }
  catch { text = fallbackCommentary(info.sit, info.mark); }
  if (G && rid === G.rid && G.m.status === 'playing') showComment(String(text));
}
function showComment(text) {
  el.commentary.textContent = text;
  el.commentary.classList.remove('show'); void el.commentary.offsetWidth; el.commentary.classList.add('show');
}

export async function askHint() {
  if (!G || G.busy || G.m.status !== 'playing' || isComputerTurn()) return;
  const m = G.m, rid = G.rid, seen = m.moves.length, cells = playable(m);
  el['btn-hint'].disabled = true;
  let h = null;
  try { h = await api.hint({ board: aiBoard(m), turn: m.turn, playable: cells }); } catch { /* use the built-in hint */ }
  el['btn-hint'].disabled = false;
  if (!G || rid !== G.rid || m.moves.length !== seen) return;        // the board changed while we waited
  if (!h || !cells.includes(h.cell)) {
    const cell = rankMoves(aiBoard(m), m.turn, cells)[0].cell;
    const reason = hintReason(aiBoard(m), m.turn, cell);
    h = { cell, explanation: fallbackHint({ cell, reason }), source: 'fallback' };
  }
  G.hintCell = h.cell;
  el.hintbox.hidden = false;
  el.hintbox.innerHTML = `<b>Hint: ${esc(CELL_NAMES[h.cell])} cell</b><br>${esc(h.explanation)} <small>(${h.source === 'gemini' ? 'Gemini' : 'built-in coach'})</small>`;
  renderBoard();
}

function onResultClick(e) {
  const b = e.target.closest('[data-g]');
  if (!b || !G) return;
  if (b.dataset.g === 'again') newRound();
  if (b.dataset.g === 'report') loadReport(b);
}

async function loadReport(btn) {
  btn.disabled = true; btn.textContent = 'Analysing...';
  const m = G.m, rid = G.rid;
  const payload = {
    mode: G.cfg.mode, winner: m.status === 'draw' ? 'draw' : m.winner, humanMark: G.cfg.comp ? G.cfg.youMark : null,
    totalMoves: m.moves.length, moments: G.moments.slice(0, 16), events: m.events.map((e) => e.type),
  };
  let r;
  try { r = await api.analysis(payload); } catch { r = { ...fallbackAnalysis(payload), source: 'fallback' }; }
  if (!G || rid !== G.rid) return;
  const list = (a) => `<ul>${(a || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
  const box = $('#report', el.result);
  box.hidden = false;
  box.innerHTML = `<h4>${esc(r.title)}</h4><p>${esc(r.summary)}</p><b>Key moments</b>${list(r.highlights)}<b>Tips to improve</b>${list(r.tips)}<p class="src">${r.source === 'gemini' ? 'Written by Gemini' : 'Built-in report (Gemini offline)'}</p>`;
  btn.hidden = true;
}

// ---------- end of match ----------
function endRound() {
  const m = G.m;
  clearInterval(G.chal); G.chal = null;
  G.busy = true;
  render();
  if (m.status === 'won') {
    G.score[m.winner] += 1; renderScore();
    const [a, , c] = m.line;
    const ln = $('line', el.winline);
    ln.setAttribute('x1', (a % 3) + 0.5); ln.setAttribute('y1', Math.floor(a / 3) + 0.5);
    ln.setAttribute('x2', (c % 3) + 0.5); ln.setAttribute('y2', Math.floor(c / 3) + 0.5);
    el.winline.classList.remove('on', 'draw'); void el.winline.getBoundingClientRect();
    el.winline.classList.add('on', 'draw');
  } else { G.score.D += 1; renderScore(); }

  const youMark = G.cfg.comp ? G.cfg.youMark : 'X';
  const winner = m.status === 'draw' ? 'draw' : m.winner;
  const outcome = winner === 'draw' ? 'draw' : winner === youMark ? 'win' : 'loss';
  if (outcome === 'draw') sfx.draw(); else if (outcome === 'loss' && G.cfg.comp) sfx.lose(); else sfx.win();
  store.recordMatch({
    mode: G.cfg.mode, opponent: G.cfg.opponent, level: G.cfg.comp && G.cfg.mode === 'ai' ? G.cfg.level : null, winner, youMark,
    moves: m.moves.length, events: m.events.map((e) => e.type), challengesDone: G.moments.filter((x) => x.kind === 'challenge_done').length,
  });

  const head = winner === 'draw' ? "It's a draw" : G.cfg.comp ? (outcome === 'win' ? 'You win!' : 'Computer wins') : `Player ${winner} wins`;
  const evs = m.events.length ? ` · ${m.events.length} mystery event${m.events.length > 1 ? 's' : ''}` : '';
  el.result.className = `result ${outcome === 'win' ? '' : outcome}`;
  el.result.hidden = false;
  el.result.innerHTML = `<h3>${head}</h3><p class="res-sub">${m.moves.length} moves${evs}</p><p class="res-comment" id="res-comment"></p><div class="res-actions"><button class="btn" data-g="again">Play again</button><button class="btn ghost" data-g="report">Match report</button><button class="btn ghost" data-action="go-home">Home</button></div><div class="report" id="report" hidden></div>`;
  closingComment(winner);
}

async function closingComment(winner) {
  const rid = G.rid, mode = G.cfg.mode, moveCount = G.m.moves.length, board = G.m.board.slice();
  const situation = winner === 'draw' ? 'draw' : 'win';
  let text;
  if (!store.settings().commentary) return;
  try { text = (await api.commentary({ situation, mark: winner === 'draw' ? 'X' : winner, board, moveCount, mode })).text; }
  catch { text = fallbackCommentary(situation, winner); }
  const n = $('#res-comment');
  if (G && rid === G.rid && n) n.textContent = String(text);
}

// ---------- rendering ----------
function render() { renderBoard(); renderScore(); renderEffects(); renderStatus(); }

function renderBoard() {
  const m = G.m, mask = maskedBoard(m);
  $$('.cell', el.board).forEach((c, i) => {
    const v = mask[i];
    const locked = Boolean(m.lock && m.lock.cell === i);
    const winCell = m.status === 'won' && m.line.includes(i);
    c.className = `cell${locked ? ' locked' : ''}${winCell ? ' win' : ''}${G.hintCell === i ? ' hint' : ''}`;
    c.disabled = Boolean(v) || locked || m.status !== 'playing' || G.busy || isComputerTurn();
    c.setAttribute('aria-disabled', String(c.disabled));
    const pop = G.popCell === i ? ' pop' : '';
    c.innerHTML = v === 'X' ? `<span class="mk x${pop}"></span>` : v === 'O' ? `<span class="mk o${pop}"></span>` : v === '?' ? `<span class="mk q${pop}">?</span>`
      : locked ? `<span class="lk">${icon('lock', 26)}<b>${m.lock.until - m.moves.length}</b></span>` : '';
    const state = v === '?' ? 'hidden mark' : v ? `${v} mark` : locked ? 'locked' : 'empty';
    c.setAttribute('aria-label', `${CELL_NAMES[i]}, ${state}`);
  });
  G.popCell = -1;
}

function renderScore() {
  const m = G.m, on = (mark) => (m.status === 'playing' && m.turn === mark ? ' on' : '');
  const label = (mark) => (G.cfg.comp ? (mark === G.cfg.comp ? `Computer (${mark})` : `You (${mark})`) : `Player ${mark}`);
  el.score.innerHTML = `<div class="sc x${on('X')}"><small>${label('X')}</small><b>${G.score.X}</b></div><div class="sc dr"><small>Draws</small><b>${G.score.D}</b></div><div class="sc o${on('O')}"><small>${label('O')}</small><b>${G.score.O}</b></div>`;
}

function renderEffects() {
  const m = G.m;
  if (!m.mystery) { el.effects.innerHTML = ''; return; }
  const chips = [];
  const chip = (ico, html, quiet) => chips.push(`<span class="fx${quiet ? ' quiet' : ''}">${icon(ico, 16)}${html}</span>`);
  if (m.lock) { const n = m.lock.until - m.moves.length; chip('lock', `${esc(CELL_NAMES[m.lock.cell])} locked · <b>${n}</b> move${n > 1 ? 's' : ''} left`); }
  if (m.hidden && m.hidden.pending) chip('eye', 'Next mark will be hidden');
  else if (m.hidden) { const n = m.hidden.revealAt - m.moves.length; chip('eye', `Hidden mark reveals in <b>${n}</b> move${n > 1 ? 's' : ''}`); }
  if (m.extra) chip('bolt', `${esc(plays(m.extra.player))} twice in a row`);
  else if (G.again && m.status === 'playing') chip('bolt', `${esc(plays(m.turn))} again`);
  if (m.challenge) {
    const left = Math.max(0, Math.ceil((m.challenge.deadline - Date.now()) / 1000));
    chip('spark', `${esc(who(m.challenge.player))}: ${esc(CHALLENGE_INFO[m.challenge.kind].goal)} <b id="chal-left">${left}s</b>`);
  }
  if (!chips.length && m.status === 'playing') chip('spark', `Next mystery event after move ${Math.max(m.nextEventAt, m.moves.length + 1)}`, true);
  el.effects.innerHTML = chips.join('');
}

function renderStatus() {
  const m = G.m;
  let t;
  if (m.status === 'won') t = G.cfg.comp ? (m.winner === G.cfg.comp ? 'Computer wins' : 'You win!') : `Player ${m.winner} wins!`;
  else if (m.status === 'draw') t = "It's a draw";
  else if (G.thinking) t = 'Computer is thinking...';
  else t = `${G.cfg.comp ? 'Your move' : `Player ${m.turn} to move`} (${m.turn})${G.again ? ' · extra move' : ''}`;
  el.status.textContent = t;
}
