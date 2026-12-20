// Built-in text used when Gemini is unavailable (or the server cannot be reached). Shared by server and browser.
import { EVENT_INFO } from './events.js';
import { CELL_NAMES } from './engine.js';

const rnd = (a, rng = Math.random) => a[Math.floor(rng() * a.length)];

const MYSTERY_LINES = {
  LOCKED_CELL: ['A cell just went dark. Plan around it.', 'Something is sealed off. Choose your path carefully.'],
  BOARD_SHUFFLE: ['The grid is spinning. Nothing stays where you left it.', 'Reality twists and the whole board turns.'],
  HIDDEN_MOVE: ["Someone's next move is about to vanish into the fog.", 'A mark is slipping out of sight.'],
  DOUBLE_CHANCE: ['Lightning strikes. Two moves, one turn.', 'Time bends in your favour.'],
  AI_CHALLENGE: ['The game master has a dare for you.', 'A new challenge has appeared. Can you beat the clock?'],
};
export const fallbackMysteryText = (type, rng) => ({ title: EVENT_INFO[type].name, announcement: rnd(MYSTERY_LINES[type], rng) });

// Pick an event type avoiding a repeat of the most recent one when possible.
export function pickType(eligible, recent = [], rng = Math.random) {
  const pool = eligible.filter((t) => t !== recent[0]);
  return rnd(pool.length ? pool : eligible, rng);
}

const COMMENTARY = {
  center: ['Interesting move! You are controlling the centre.', 'The centre is the strongest square on the board.'],
  corner: ['A corner grab. That opens up two winning lines.'],
  block: ['Great block! That could have been the end.', 'Smart defence, the threat is gone.'],
  threat: ['Two in a row! A winning combination is brewing.', 'Watch out, that is a serious threat.'],
  fork: ['A double threat! That is very hard to stop.', 'Brilliant, two ways to win at once.'],
  win: ['What a finish! That is how you close a match.', 'Three in a row. Clean and clinical.'],
  draw: ['Dead level. Nobody could break through.', 'A draw. Evenly matched.'],
};
export const fallbackCommentary = (situation, mark = '', rng) => (rnd(COMMENTARY[situation] || ['Interesting move!'], rng)).replace('{m}', mark);

export function fallbackHint({ cell, reason }) {
  const n = CELL_NAMES[cell];
  if (reason === 'win') return `Play the ${n} cell. It completes three in a row and wins the game.`;
  if (reason === 'block') return `Play the ${n} cell. Your opponent is about to win there, so you need to block it.`;
  if (reason === 'centre') return `Play the ${n} cell. The centre touches the most winning lines, so it gives you the most chances.`;
  if (reason === 'corner') return `Play the ${n} cell. Corners start two winning lines at once, which makes them strong.`;
  return `Play the ${n} cell. It keeps you safe and stops your opponent from building a strong position.`;
}

export function fallbackAnalysis({ winner, humanMark, totalMoves, moments = [], events = [] }) {
  const mine = (m) => !humanMark || m.mark === humanMark;
  const count = (k) => moments.filter((m) => m.kind === k && mine(m)).length;
  const title = winner === 'draw' ? 'A hard-fought draw'
    : humanMark ? (winner === humanMark ? 'Victory. Nicely played!' : 'So close. Next one is yours.')
    : `Player ${winner} takes the match`;
  const evText = events.length ? ` and ${events.length} mystery event${events.length > 1 ? 's' : ''}` : '';
  const summary = `The match lasted ${totalMoves} moves${evText}. ${winner === 'draw' ? 'Both sides defended well.' : 'It was decided by a single winning line.'}`;
  const highlights = [];
  if (count('center')) highlights.push('You grabbed the centre, the strongest square.');
  if (count('block')) highlights.push(`You blocked ${count('block')} winning threat${count('block') > 1 ? 's' : ''}.`);
  if (count('threat') + count('fork')) highlights.push('You created real winning threats.');
  if (count('challenge_done')) highlights.push('You completed an AI challenge for a bonus move.');
  if (!highlights.length) highlights.push('A steady game with no big swings.');
  const tips = ['Take the centre or a corner on your first move.', 'Always check if your opponent has two in a row before you move.', 'Try to create two threats at once. That is how you win.'];
  return { title, summary, highlights: highlights.slice(0, 3), tips: tips.slice(0, 3) };
}
