import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';

const empty = Array(9).fill(null);
const fakeAI = (answer) => ({ enabled: () => true, askJSON: async () => (typeof answer === 'function' ? answer() : answer) });

async function withServer(ai, fn) {
  const server = createApp({ ai }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body) => { const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json(), headers: r.headers }; };
  try { await fn({ base, post }); } finally { server.close(); }
}
const offline = { enabled: () => false, askJSON: async () => { throw new Error('no key'); } };
const mysteryReq = { board: ['X','O','X',null,null,null,null,null,null], turn: 'O', moveCount: 3, eligible: ['LOCKED_CELL', 'AI_CHALLENGE'], kinds: ['CLAIM_CENTER'], recent: ['HIDDEN_MOVE'] };

test('serves the site, health endpoint and security headers', async () => {
  await withServer(offline, async ({ base }) => {
    const home = await fetch(base + '/'); assert.equal(home.status, 200); assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
    const h = await (await fetch(base + '/api/health')).json(); assert.deepEqual([h.ok, h.ai], [true, false]);
    assert.equal((await fetch(base + '/shared/engine.js')).status, 200);
    assert.equal((await fetch(base + '/api/nope')).status, 404);
  });
});

test('offline fallbacks work for all four endpoints', async () => {
  await withServer(offline, async ({ post }) => {
    const m = await post('/api/mystery/generate', mysteryReq); assert.equal(m.status, 200); assert.equal(m.body.source, 'fallback'); assert.ok(mysteryReq.eligible.includes(m.body.type));
    if (m.body.type === 'AI_CHALLENGE') assert.equal(m.body.challengeKind, 'CLAIM_CENTER');
    const c = await post('/api/commentary', { situation: 'center', mark: 'X', board: empty, moveCount: 1, mode: 'ai' }); assert.ok(c.body.text);
    const h = await post('/api/hint', { board: ['X','X',null,'O','O',null,null,null,null], turn: 'X', playable: [2, 5, 6, 7, 8] }); assert.equal(h.body.cell, 2); assert.equal(h.body.reason, 'win'); assert.ok(h.body.explanation);
    const a = await post('/api/analysis', { mode: 'ai', winner: 'X', humanMark: 'X', totalMoves: 7, moments: [{ n: 1, mark: 'X', kind: 'center' }], events: ['LOCKED_CELL'] }); assert.ok(a.body.title && a.body.tips.length);
  });
});

test('valid Gemini answers are used, invalid ones are rejected', async () => {
  await withServer(fakeAI({ type: 'AI_CHALLENGE', title: 'Centre <b>Dare</b>', announcement: 'Take the middle before the clock runs out!', challengeKind: 'CLAIM_CENTER' }), async ({ post }) => {
    const r = await post('/api/mystery/generate', mysteryReq); assert.equal(r.body.source, 'gemini'); assert.equal(r.body.title, 'Centre b Dare /b'.replace(/ b | \/b/g, (m) => m)); 
    assert.ok(!/[<>]/.test(r.body.title));
  });
  for (const bad of [{ type: 'EXPLODE', title: 'x', announcement: 'y' }, { type: 'HIDDEN_MOVE', title: 'x', announcement: 'y' }, { type: 'LOCKED_CELL', title: 'x', announcement: 'y' }, { type: 'AI_CHALLENGE', title: 'x', announcement: 'y', challengeKind: 'CLAIM_CORNER' }, 'garbage']) {
    await withServer(fakeAI(bad), async ({ post }) => { const r = await post('/api/mystery/generate', mysteryReq); assert.equal(r.status, 200); assert.equal(r.body.source, bad.type === 'LOCKED_CELL' ? 'gemini' : 'fallback', JSON.stringify(bad)); });
  }
});

test('hint: Gemini only explains, the move always comes from minimax', async () => {
  await withServer(fakeAI({ explanation: 'Play the top-left, trust me.', cell: 0 }), async ({ post }) => {
    const h = await post('/api/hint', { board: ['X','X',null,'O','O',null,null,null,null], turn: 'X', playable: [2, 5, 6, 7, 8] });
    assert.equal(h.body.cell, 2); assert.equal(h.body.source, 'gemini');
  });
});

test('Gemini errors fall back gracefully', async () => {
  await withServer({ enabled: () => true, askJSON: async () => { throw new Error('boom'); } }, async ({ post }) => {
    const r = await post('/api/commentary', { situation: 'block', mark: 'O', board: empty, moveCount: 4, mode: 'mystery' }); assert.equal(r.status, 200); assert.equal(r.body.source, 'fallback');
  });
});

test('bad requests get 400, bad JSON gets 400, rate limit gets 429', async () => {
  await withServer(offline, async ({ base, post }) => {
    assert.equal((await post('/api/mystery/generate', { board: [1], eligible: [] })).status, 400);
    assert.equal((await post('/api/hint', { board: ['X',null,null,null,null,null,null,null,null], turn: 'O', playable: [0] })).status, 400);
    assert.equal((await post('/api/commentary', { situation: 'hack', mark: 'X', board: empty, moveCount: 1, mode: 'ai' })).status, 400);
    const r = await fetch(base + '/api/hint', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' }); assert.equal(r.status, 400);
    let last; for (let i = 0; i < 60; i++) last = await fetch(base + '/api/health'); assert.equal(last.status, 429);
  });
});
