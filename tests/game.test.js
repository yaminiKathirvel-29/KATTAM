import test from 'node:test';
import assert from 'node:assert/strict';
import { winnerOf, rankMoves, chooseMove, transformBoard, emptyCells, other, isFull } from '../shared/engine.js';
import { createMatch, play, playable, eligibility, pickLocal, acceptPick, applyEvent, dueEvent, postponeEvent, challengeCells, aiBoard } from '../shared/match.js';

test('win and draw detection', () => {
  assert.equal(winnerOf(['X','X','X',null,'O','O',null,null,null]).mark, 'X');
  assert.equal(winnerOf(['X','O','X','X','O','O','O','X','X']), null);
  assert.equal(winnerOf(['H','H','H',null,null,null,null,null,null]), null);
});

test('hard AI never loses against random play', () => {
  for (let g = 0; g < 300; g++) {
    const b = Array(9).fill(null); let turn = 'X';
    const aiMark = g % 2 ? 'X' : 'O';
    while (!winnerOf(b) && !isFull(b)) {
      const cells = emptyCells(b);
      const c = turn === aiMark ? chooseMove(b, turn, cells, 'hard') : cells[Math.floor(Math.random() * cells.length)];
      b[c] = turn; turn = other(turn);
    }
    const w = winnerOf(b);
    assert.ok(!w || w.mark === aiMark, 'hard AI lost');
  }
});

test('AI always plays legal moves at every level', () => {
  for (const level of ['easy', 'medium', 'hard']) for (let g = 0; g < 100; g++) {
    const b = Array(9).fill(null); let turn = 'X';
    while (!winnerOf(b) && !isFull(b)) {
      const cells = emptyCells(b).filter(() => Math.random() > 0.15 || true);
      const c = chooseMove(b, turn, cells, level);
      assert.ok(cells.includes(c)); b[c] = turn; turn = other(turn);
    }
  }
});

test('minimax finds the immediate win and the block', () => {
  assert.equal(rankMoves(['X','X',null,'O','O',null,null,null,null], 'X')[0].cell, 2);
  assert.equal(rankMoves(['O','O',null,'X',null,null,null,null,null], 'X')[0].cell, 2);
});

test('board transforms keep marks and never create a win', () => {
  for (const name of ['rotate90', 'rotate180', 'mirror']) for (let g = 0; g < 500; g++) {
    const b = Array(9).fill(null).map(() => [null, 'X', 'O'][Math.floor(Math.random() * 3)]);
    if (winnerOf(b)) continue;
    const t = transformBoard(b, name);
    assert.equal(winnerOf(t), null);
    assert.equal(t.filter((v) => v === 'X').length, b.filter((v) => v === 'X').length);
    assert.deepEqual(transformBoard(transformBoard(transformBoard(transformBoard(b, 'rotate90'), 'rotate90'), 'rotate90'), 'rotate90'), b);
  }
});

test('occupied and locked cells cannot be played', () => {
  const s = createMatch({ mystery: true });
  assert.ok(play(s, 4).ok);
  assert.equal(play(s, 4).ok, false);
  s.lock = { cell: 0, until: 99 };
  assert.equal(play(s, 0).ok, false);
});

test('events: lock expires, double chance gives two moves, hidden reveals', () => {
  const s = createMatch({ mystery: true });
  play(s, 0); play(s, 4); play(s, 8);
  assert.ok(dueEvent(s));
  const ev = applyEvent(s, { type: 'LOCKED_CELL' });
  assert.equal(s.lock.cell, ev.cell);
  assert.equal(s.board[ev.cell], null);
  play(s, playable(s)[0]); assert.ok(s.lock);
  play(s, playable(s)[0]); assert.equal(s.lock, null);

  const d = createMatch({ mystery: true });
  play(d, 0); play(d, 4); play(d, 8);
  applyEvent(d, { type: 'DOUBLE_CHANCE' });
  const who = d.turn; play(d, 1); assert.equal(d.turn, who); play(d, 2); assert.notEqual(d.turn, who);
  assert.equal(eligibility(d).types.includes('DOUBLE_CHANCE') && d.usedDouble[d.turn], false);

  const h = createMatch({ mystery: true });
  play(h, 0); play(h, 4); play(h, 8);
  applyEvent(h, { type: 'HIDDEN_MOVE' });
  play(h, 1);
  assert.equal(aiBoard(h)[1], 'H');
  play(h, 3); assert.equal(aiBoard(h)[1], 'H');
  play(h, 5); assert.notEqual(aiBoard(h)[1], 'H');
});

test('AI challenge grants a bonus move only when completed in time', () => {
  const s = createMatch({ mystery: true });
  play(s, 0); play(s, 1); play(s, 8);
  applyEvent(s, { type: 'AI_CHALLENGE', kind: 'CLAIM_CENTER' });
  assert.deepEqual(challengeCells(s), [4]);
  const who = s.turn; const info = play(s, 4); assert.ok(info.bonus); assert.equal(s.turn, who);

  const t = createMatch({ mystery: true });
  play(t, 0); play(t, 1); play(t, 8);
  applyEvent(t, { type: 'AI_CHALLENGE', kind: 'CLAIM_CENTER' }, Math.random, 0);   // deadline long gone
  const late = play(t, 4); assert.equal(late.challenge.done, false); assert.notEqual(t.turn, 'O');
});

test('acceptPick rejects invalid or repeated AI suggestions', () => {
  const s = createMatch({ mystery: true });
  play(s, 0); play(s, 4); play(s, 8);
  assert.equal(acceptPick(s, { type: 'NUKE_BOARD' }), null);
  assert.equal(acceptPick(s, { type: 'AI_CHALLENGE', kind: 'CLAIM_CENTER' }), null); // centre is taken
  applyEvent(s, { type: 'HIDDEN_MOVE' });
  s.lastEvent = 'LOCKED_CELL';
  assert.equal(acceptPick(s, { type: 'LOCKED_CELL' }), null);
});

test('fuzz: 5000 Mystery matches never reach an invalid state', () => {
  for (let g = 0; g < 5000; g++) {
    const s = createMatch({ mystery: true }); let guard = 0;
    while (s.status === 'playing') {
      assert.ok(++guard < 40, 'infinite match');
      const cells = playable(s);
      assert.ok(cells.length > 0, 'stuck: no playable cell');
      play(s, cells[Math.floor(Math.random() * cells.length)], Date.now() + (Math.random() < 0.3 ? 99999 : 0));
      if (s.status !== 'playing') break;
      if (dueEvent(s)) {
        const pick = pickLocal(s);
        if (!pick) { postponeEvent(s); } else {
          const xs = s.board.filter((v) => v === 'X').length, os = s.board.filter((v) => v === 'O').length;
          const ev = applyEvent(s, pick);
          assert.ok(ev);
          assert.equal(winnerOf(s.board), null, 'event created a win');
          assert.equal(s.board.filter((v) => v === 'X').length, xs); assert.equal(s.board.filter((v) => v === 'O').length, os);
        }
      }
      assert.ok(s.board.every((v) => v === null || v === 'X' || v === 'O'));
      if (s.lock) assert.equal(s.board[s.lock.cell], null);
      if (s.hidden && !s.hidden.pending) assert.ok(s.board[s.hidden.cell]);
      assert.ok(playable(s).length > 0, 'no legal move after event');
      assert.equal(winnerOf(s.board), null);
    }
    assert.ok(s.status === 'won' ? winnerOf(s.board) : isFull(s.board));
    assert.ok(s.moves.length <= 9);
  }
});
