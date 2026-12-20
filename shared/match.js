// The match state machine for all game modes. Pure JS: the UI and the tests both drive it.
// Every Mystery rule is enforced HERE, never by the AI.
import { CORNERS, EDGES, CENTER, LINES, emptyCells, isFull, winnerOf, other, transformBoard, TRANSFORMS } from './engine.js';

export const EVENT_EVERY = 3;       // a mystery event is due after every 3rd move
export const LOCK_MOVES = 2;
export const HIDE_MOVES = 2;
export const CHALLENGE_SECONDS = 20;

export function createMatch({ mode = 'classic', mystery = false } = {}) {
  return {
    mode, mystery,
    board: Array(9).fill(null),
    turn: 'X',
    moves: [],                 // { n, mark, cell }
    status: 'playing',         // 'playing' | 'won' | 'draw'
    winner: null, line: null,
    lock: null,                // { cell, until }  (until = moves.length when it lifts)
    hidden: null,              // { pending:true } or { cell, mark, revealAt }
    extra: null,               // { player, left }  extra consecutive moves
    challenge: null,           // { kind, player, deadline }
    usedDouble: { X: false, O: false },
    events: [],                // applied events, in order
    lastEvent: null,
    nextEventAt: EVENT_EVERY,
  };
}

export const playable = (s) =>
  s.status !== 'playing' ? [] : emptyCells(s.board).filter((i) => !(s.lock && s.lock.cell === i));

export function challengeMet(kind, board, cell, mark) {
  switch (kind) {
    case 'CLAIM_CENTER': return cell === CENTER;
    case 'CLAIM_CORNER': return CORNERS.includes(cell);
    case 'CLAIM_EDGE': return EDGES.includes(cell);
    case 'BUILD_THREAT':
      return LINES.some((l) => l.includes(cell) && l.filter((i) => board[i] === mark).length === 2 && l.filter((i) => board[i] === null).length === 1);
    default: return false;
  }
}

// Cells that would complete the active challenge for the player whose turn it is.
export function challengeCells(s) {
  const c = s.challenge;
  if (!c || c.player !== s.turn) return [];
  return playable(s).filter((cell) => {
    const b = s.board.slice();
    b[cell] = s.turn;
    return challengeMet(c.kind, b, cell, s.turn);
  });
}

function finish(s, status, w) {
  s.status = status;
  s.winner = w ? w.mark : null;
  s.line = w ? w.line : null;
  s.lock = null; s.extra = null; s.challenge = null; s.hidden = null;
}

// Place a mark for the player whose turn it is. Returns an info object (info.ok === false if illegal).
export function play(s, cell, now = Date.now()) {
  if (s.status !== 'playing' || !Number.isInteger(cell) || !playable(s).includes(cell)) return { ok: false };
  const mark = s.turn;
  const info = { ok: true, mark, cell, before: s.board.slice(), hiddenNow: false, revealed: false, lockEnded: false, challenge: null, bonus: false, again: false, win: null, draw: false };
  s.board[cell] = mark;
  s.moves.push({ n: s.moves.length + 1, mark, cell });

  if (s.hidden && s.hidden.pending) {
    s.hidden = { cell, mark, revealAt: s.moves.length + HIDE_MOVES };
    info.hiddenNow = true;
  }
  if (s.challenge && s.challenge.player === mark) {
    const done = now <= s.challenge.deadline && challengeMet(s.challenge.kind, s.board, cell, mark);
    info.challenge = { kind: s.challenge.kind, done };
    s.challenge = null;
    if (done) {
      s.extra = { player: mark, left: (s.extra && s.extra.player === mark ? s.extra.left : 0) + 1 };
      info.bonus = true;
    }
  }

  const w = winnerOf(s.board);
  if (w) { info.revealed = Boolean(s.hidden); finish(s, 'won', w); info.win = w; return info; }
  if (isFull(s.board)) { info.revealed = Boolean(s.hidden); finish(s, 'draw'); info.draw = true; return info; }

  if (s.lock && s.moves.length >= s.lock.until) { s.lock = null; info.lockEnded = true; }
  if (s.hidden && !s.hidden.pending && s.moves.length >= s.hidden.revealAt) { s.hidden = null; info.revealed = true; }
  // Never leave the game stuck: if the only empty cell is locked, lift the lock early.
  if (s.lock && playable(s).length === 0) { s.lock = null; info.lockEnded = true; }

  if (s.extra && s.extra.player === mark && s.extra.left > 0) {
    s.extra.left -= 1;
    if (s.extra.left === 0) s.extra = null;
    info.again = true;               // same player moves again
  } else {
    s.extra = null;
    s.turn = other(mark);
  }
  return info;
}

// ---- Mystery events -------------------------------------------------------------------------
function shuffleChoices(s) {
  return Object.keys(TRANSFORMS).filter((n) => transformBoard(s.board, n).some((v, i) => v !== s.board[i]));
}
function challengeKindsFor(s) {
  if (s.challenge) return [];
  const cells = playable(s);
  if (emptyCells(s.board).length < 3) return [];
  const kinds = [];
  for (const kind of ['CLAIM_CENTER', 'CLAIM_CORNER', 'CLAIM_EDGE', 'BUILD_THREAT']) {
    const ok = cells.some((cell) => { const b = s.board.slice(); b[cell] = s.turn; return challengeMet(kind, b, cell, s.turn); });
    if (ok) kinds.push(kind);
  }
  return kinds;
}

// Which events may fire right now without breaking the game? (balanced + valid by construction)
export function eligibility(s) {
  const empties = emptyCells(s.board).length;
  const kinds = challengeKindsFor(s);
  const types = [];
  if (!s.lock && empties >= 3) types.push('LOCKED_CELL');
  if (s.moves.length >= 3 && shuffleChoices(s).length) types.push('BOARD_SHUFFLE');
  if (!s.hidden && empties >= 3) types.push('HIDDEN_MOVE');
  if (!s.extra && !s.usedDouble[s.turn] && empties >= 4) types.push('DOUBLE_CHANCE');
  if (kinds.length) types.push('AI_CHALLENGE');
  return { types, kinds };
}

export const dueEvent = (s) => s.mystery && s.status === 'playing' && s.moves.length >= s.nextEventAt;
export const postponeEvent = (s) => { s.nextEventAt = s.moves.length + 1; };

// Offline / fallback choice: weighted so rarely-seen events come up more, and never the same event twice in a row.
export function pickLocal(s, rng = Math.random) {
  const { types, kinds } = eligibility(s);
  if (!types.length) return null;
  let pool = types.filter((t) => t !== s.lastEvent);
  if (!pool.length) pool = types;
  const w = pool.map((t) => 1 / (1 + s.events.filter((e) => e.type === t).length));
  let r = rng() * w.reduce((a, b) => a + b, 0);
  let type = pool[pool.length - 1];
  for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r < 0) { type = pool[i]; break; } }
  return { type, kind: kinds.length ? kinds[Math.floor(rng() * kinds.length)] : undefined };
}

// Validate an event suggested by Gemini (or anyone). Returns a clean pick or null.
export function acceptPick(s, pick) {
  if (!pick) return null;
  const { types, kinds } = eligibility(s);
  if (!types.includes(pick.type)) return null;
  if (pick.type === s.lastEvent && types.length > 1) return null;
  if (pick.type === 'AI_CHALLENGE' && !kinds.includes(pick.kind)) return null;
  return { type: pick.type, kind: kinds.includes(pick.kind) ? pick.kind : undefined };
}

// Apply an already-validated event. Returns a description of what happened, or null if it could not be applied.
export function applyEvent(s, pick, rng = Math.random, now = Date.now()) {
  const el = eligibility(s);
  if (!pick || !el.types.includes(pick.type)) return null;
  const choose = (a) => a[Math.floor(rng() * a.length)];
  const out = { type: pick.type, at: s.moves.length };
  switch (pick.type) {
    case 'LOCKED_CELL': {
      const cell = choose(playable(s));
      s.lock = { cell, until: s.moves.length + LOCK_MOVES };
      out.cell = cell; out.moves = LOCK_MOVES;
      break;
    }
    case 'BOARD_SHUFFLE': {
      const name = choose(shuffleChoices(s));
      const after = transformBoard(s.board, name);
      if (winnerOf(after)) return null;                       // cannot happen (symmetry), but never risk it
      const f = TRANSFORMS[name];
      s.board = after;
      if (s.lock) s.lock.cell = f(s.lock.cell);
      if (s.hidden && !s.hidden.pending) s.hidden.cell = f(s.hidden.cell);
      out.transform = name;
      break;
    }
    case 'HIDDEN_MOVE':
      s.hidden = { pending: true };
      out.moves = HIDE_MOVES;
      break;
    case 'DOUBLE_CHANCE':
      s.extra = { player: s.turn, left: 1 };
      s.usedDouble[s.turn] = true;
      out.player = s.turn;
      break;
    case 'AI_CHALLENGE': {
      const kind = el.kinds.includes(pick.kind) ? pick.kind : choose(el.kinds);
      s.challenge = { kind, player: s.turn, deadline: now + CHALLENGE_SECONDS * 1000 };
      out.kind = kind; out.player = s.turn; out.seconds = CHALLENGE_SECONDS;
      break;
    }
    default: return null;
  }
  s.events.push(out);
  s.lastEvent = pick.type;
  s.nextEventAt = s.moves.length + EVENT_EVERY;
  return out;
}

// Views of the board for the UI ('?') and for the computer opponent / server ('H' = taken but unknown).
const view = (s, ch) => s.board.map((v, i) => (s.hidden && !s.hidden.pending && s.hidden.cell === i ? ch : v));
export const maskedBoard = (s) => view(s, '?');
export const aiBoard = (s) => view(s, 'H');
