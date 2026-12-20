import { EVENT_TYPES, CHALLENGE_KINDS } from '../../shared/events.js';
import { emptyCells } from '../../shared/engine.js';

export class BadRequest extends Error {}
const bad = (msg) => { throw new BadRequest(msg); };

const MARKS = ['X', 'O'];
export const SITUATIONS = ['center', 'block', 'threat', 'fork', 'win', 'draw'];
export const MOMENT_KINDS = ['center', 'block', 'threat', 'fork', 'challenge_done', 'challenge_missed'];
const MODES = ['classic', 'mystery', 'ai'];

const int = (v, lo, hi, name) => (Number.isInteger(v) && v >= lo && v <= hi ? v : bad(`${name} must be a whole number from ${lo} to ${hi}`));
const oneOf = (v, list, name) => (list.includes(v) ? v : bad(`${name} is not valid`));
const list = (v, max, name) => (Array.isArray(v) && v.length <= max ? v : bad(`${name} must be a list of at most ${max} items`));
const board = (b) => (Array.isArray(b) && b.length === 9 && b.every((c) => c === null || c === 'X' || c === 'O' || c === 'H') ? b : bad('board must be 9 cells of null, "X", "O" or "H"'));

// Clean text that came back from the AI: strip control chars and angle brackets, collapse spaces, cap length.
export function clean(text, max) {
  if (typeof text !== 'string') return '';
  const t = text.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

export function parseMystery(b = {}) {
  const eligible = [...new Set(list(b.eligible, 5, 'eligible').map((t) => oneOf(t, EVENT_TYPES, 'event type')))];
  if (!eligible.length) bad('eligible must not be empty');
  const kinds = [...new Set(list(b.kinds ?? [], 4, 'kinds').map((k) => oneOf(k, CHALLENGE_KINDS, 'challenge kind')))];
  if (eligible.includes('AI_CHALLENGE') && !kinds.length) bad('kinds is required when AI_CHALLENGE is eligible');
  return {
    board: board(b.board), turn: oneOf(b.turn, MARKS, 'turn'), moveCount: int(b.moveCount, 0, 30, 'moveCount'),
    eligible, kinds, recent: list(b.recent ?? [], 5, 'recent').map((t) => oneOf(t, EVENT_TYPES, 'recent event')),
  };
}

export function parseCommentary(b = {}) {
  return {
    situation: oneOf(b.situation, SITUATIONS, 'situation'), mark: oneOf(b.mark, MARKS, 'mark'),
    board: board(b.board), moveCount: int(b.moveCount, 0, 30, 'moveCount'), mode: oneOf(b.mode, MODES, 'mode'),
  };
}

export function parseHint(b = {}) {
  const bd = board(b.board);
  const cells = [...new Set(list(b.playable, 9, 'playable').map((c) => int(c, 0, 8, 'playable cell')))];
  if (!cells.length) bad('playable must not be empty');
  const empty = emptyCells(bd);
  if (!cells.every((c) => empty.includes(c))) bad('playable cells must be empty on the board');
  return { board: bd, turn: oneOf(b.turn, MARKS, 'turn'), playable: cells };
}

export function parseAnalysis(b = {}) {
  const moments = list(b.moments ?? [], 16, 'moments').map((m) => ({
    n: int(m?.n, 1, 30, 'moment number'), mark: oneOf(m?.mark, MARKS, 'moment mark'), kind: oneOf(m?.kind, MOMENT_KINDS, 'moment kind'),
  }));
  return {
    mode: oneOf(b.mode, MODES, 'mode'), winner: oneOf(b.winner, ['X', 'O', 'draw'], 'winner'),
    humanMark: b.humanMark == null ? null : oneOf(b.humanMark, MARKS, 'humanMark'),
    totalMoves: int(b.totalMoves, 1, 30, 'totalMoves'), moments,
    events: list(b.events ?? [], 10, 'events').map((t) => oneOf(t, EVENT_TYPES, 'event type')),
  };
}
