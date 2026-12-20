// Pure Tic-Tac-Toe logic shared by the browser and the Node server.
// No DOM, no network. Randomness only through an injectable rng.

export const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
export const CORNERS = [0, 2, 6, 8];
export const EDGES = [1, 3, 5, 7];
export const CENTER = 4;
export const CELL_NAMES = ['top-left','top-middle','top-right','middle-left','centre','middle-right','bottom-left','bottom-middle','bottom-right'];

export const other = (mark) => (mark === 'X' ? 'O' : 'X');
export const isMark = (v) => v === 'X' || v === 'O';
// A board cell is null (empty), 'X', 'O', or 'H' (occupied but unknown - used for hidden moves).
export const emptyCells = (board) => board.reduce((a, v, i) => (v ? a : (a.push(i), a)), []);
export const isFull = (board) => board.every(Boolean);

export function winnerOf(board) {
  for (const line of LINES) {
    const [a, b, c] = line;
    if (isMark(board[a]) && board[a] === board[b] && board[a] === board[c]) return { mark: board[a], line };
  }
  return null;
}

export function findWin(board, mark, cells = emptyCells(board)) {
  for (const cell of cells) {
    if (board[cell]) continue;
    const b = board.slice();
    b[cell] = mark;
    const w = winnerOf(b);
    if (w && w.mark === mark) return cell;
  }
  return null;
}

// ---- Minimax (memoised). Scores are from the point of view of `me`. ----
const memo = new Map();
function solve(board, turn, me) {
  const w = winnerOf(board);
  const empties = emptyCells(board);
  if (w) return (w.mark === me ? 1 : -1) * (10 + empties.length); // faster wins score higher
  if (!empties.length) return 0;
  const key = board.map((v) => v || '-').join('') + turn + me;
  if (memo.has(key)) return memo.get(key);
  let best = turn === me ? -Infinity : Infinity;
  for (const i of empties) {
    board[i] = turn;
    const s = solve(board, other(turn), me);
    board[i] = null;
    best = turn === me ? Math.max(best, s) : Math.min(best, s);
  }
  memo.set(key, best);
  return best;
}

export function rankMoves(board, mark, cells = emptyCells(board)) {
  const b = board.slice();
  return cells
    .filter((c) => !b[c])
    .map((cell) => {
      b[cell] = mark;
      const score = solve(b, other(mark), mark);
      b[cell] = null;
      return { cell, score };
    })
    .sort((x, y) => y.score - x.score);
}

// level: 'easy' | 'medium' | 'hard'. `cells` limits the legal moves (e.g. locked cells removed).
export function chooseMove(board, mark, cells, level = 'medium', rng = Math.random) {
  if (!cells.length) return null;
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const win = findWin(board, mark, cells);
  if (level === 'easy') return win !== null && rng() < 0.35 ? win : pick(cells);
  if (level === 'medium') {
    if (win !== null) return win;
    const block = findWin(board, other(mark), cells);
    if (block !== null) return block;
    if (rng() < 0.2) return pick(cells);
    if (cells.includes(CENTER)) return CENTER;
    const corners = cells.filter((c) => CORNERS.includes(c));
    return corners.length ? pick(corners) : pick(cells);
  }
  const ranked = rankMoves(board, mark, cells);
  const top = ranked.filter((m) => m.score === ranked[0].score);
  return pick(top).cell;
}

// ---- Board symmetries used by the Board Shuffle event. Each maps a cell index to its new index. ----
export const TRANSFORMS = {
  rotate90: (i) => 3 * (i % 3) + 2 - Math.floor(i / 3),
  rotate180: (i) => 8 - i,
  mirror: (i) => 3 * Math.floor(i / 3) + 2 - (i % 3),
};
export function transformBoard(board, name) {
  const out = Array(9).fill(null);
  board.forEach((v, i) => { out[TRANSFORMS[name](i)] = v; });
  return out;
}

// What just happened on this move? Used for commentary and match reports.
export function situationOf(before, cell, mark, after) {
  const foe = other(mark);
  if (LINES.some((l) => l.includes(cell) && before[cell] === null && l.filter((i) => before[i] === foe).length === 2)) return 'block';
  const threats = LINES.filter((l) => l.includes(cell) && l.filter((i) => after[i] === mark).length === 2 && l.filter((i) => after[i] === null).length === 1).length;
  if (threats >= 2) return 'fork';
  if (threats === 1) return 'threat';
  if (cell === CENTER) return 'center';
  return CORNERS.includes(cell) ? 'corner' : 'edge';
}

export function hintReason(board, mark, cell) {
  if (findWin(board, mark, [cell]) === cell) return 'win';
  if (findWin(board, other(mark), [cell]) === cell) return 'block';
  return cell === CENTER ? 'centre' : CORNERS.includes(cell) ? 'corner' : 'edge';
}
