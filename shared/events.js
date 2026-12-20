// Single source of truth for the Mystery Mode events (names, rules, text). Shared by browser and server.
import { CELL_NAMES } from './engine.js';

export const EVENT_INFO = {
  LOCKED_CELL: { name: 'Locked cell', icon: 'lock', rule: 'One random empty cell is sealed for the next 2 moves. Nobody can play there until the lock lifts.' },
  BOARD_SHUFFLE: { name: 'Board shuffle', icon: 'rotate', rule: 'The whole board is rotated or mirrored. Every mark moves together, so nobody gains or loses a win.' },
  HIDDEN_MOVE: { name: 'Hidden move', icon: 'eye', rule: 'The next mark placed shows as "?" until 2 more moves are played. The cell stays taken and still counts for wins.' },
  DOUBLE_CHANCE: { name: 'Double chance', icon: 'bolt', rule: 'The player about to move plays two moves in a row. Each player gets this at most once per match.' },
  AI_CHALLENGE: { name: 'AI challenge', icon: 'spark', rule: 'Gemini sets a goal for the player about to move. Reach it with that move, within 20 seconds, to win a bonus move.' },
};
export const CHALLENGE_INFO = {
  CLAIM_CENTER: { goal: 'Claim the centre cell.' },
  CLAIM_CORNER: { goal: 'Claim any corner cell.' },
  CLAIM_EDGE: { goal: 'Claim any edge cell.' },
  BUILD_THREAT: { goal: 'Make two in a row with the third cell still open.' },
};
export const EVENT_TYPES = Object.keys(EVENT_INFO);
export const CHALLENGE_KINDS = Object.keys(CHALLENGE_INFO);
export const TRANSFORM_TEXT = { rotate90: 'rotated 90° clockwise', rotate180: 'rotated 180°', mirror: 'mirrored left to right' };

export function describeEvent(ev) {
  switch (ev.type) {
    case 'LOCKED_CELL': return `The ${CELL_NAMES[ev.cell]} cell is sealed for the next ${ev.moves} moves.`;
    case 'BOARD_SHUFFLE': return `The board was ${TRANSFORM_TEXT[ev.transform]}. Every mark moved together.`;
    case 'HIDDEN_MOVE': return `The next mark placed stays hidden for ${ev.moves} moves.`;
    case 'DOUBLE_CHANCE': return `Player ${ev.player} plays two moves in a row.`;
    case 'AI_CHALLENGE': return `Player ${ev.player}: ${CHALLENGE_INFO[ev.kind].goal} You have ${ev.seconds} seconds.`;
    default: return '';
  }
}
export function durationOf(ev) {
  switch (ev.type) {
    case 'LOCKED_CELL': return `Lasts ${ev.moves} moves`;
    case 'BOARD_SHUFFLE': return 'Happens once, right now';
    case 'HIDDEN_MOVE': return `Hidden for ${ev.moves} moves`;
    case 'DOUBLE_CHANCE': return 'One extra move';
    case 'AI_CHALLENGE': return `${ev.seconds} second countdown`;
    default: return '';
  }
}
