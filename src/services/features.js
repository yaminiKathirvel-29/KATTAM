// The four Gemini features. Each one: build prompt -> ask Gemini -> VALIDATE the answer -> else use a built-in fallback.
// Gemini only writes words and picks from approved lists. The game rules live in shared/match.js.
import { rankMoves, hintReason, CELL_NAMES } from '../../shared/engine.js';
import { EVENT_INFO, CHALLENGE_INFO } from '../../shared/events.js';
import { fallbackMysteryText, fallbackCommentary, fallbackHint, fallbackAnalysis, pickType } from '../../shared/fallbacks.js';
import { clean } from './validate.js';

const S = (extra = {}) => ({ type: 'STRING', ...extra });
const boardText = (b) => [0, 1, 2].map((r) => b.slice(r * 3, r * 3 + 3).map((v) => v || '.').join(' ')).join(' / ');
const rnd = (a) => a[Math.floor(Math.random() * a.length)];

async function tryAI(ai, args) {
  if (!ai || !ai.enabled()) return null;
  try { return await ai.askJSON(args); } catch (err) { console.warn(`[gemini] ${err.message}`); return null; }
}

// ---- A. Mystery generator ------------------------------------------------------------------
const MASTER = 'You are the game master of KATTAM, a futuristic Tic-Tac-Toe game. You choose ONE mystery event from an approved list and write a short, exciting announcement. Never invent new event types or change their rules. Reply with JSON only.';

export async function mysteryEvent(ai, req) {
  const { board, turn, moveCount, eligible, kinds, recent } = req;
  const prompt = [
    `Board (X, O, "." empty, H hidden): ${boardText(board)}`,
    `Player to move: ${turn}. Moves played so far: ${moveCount}.`,
    `Approved events you may choose from:`,
    ...eligible.map((t) => `- ${t}: ${EVENT_INFO[t].rule}`),
    kinds.length ? `If you choose AI_CHALLENGE also set challengeKind to one of: ${kinds.map((k) => `${k} (${CHALLENGE_INFO[k].goal})`).join(', ')}.` : '',
    recent.length ? `Recent events (avoid repeating the first one): ${recent.join(', ')}.` : '',
    'Return JSON: {"type": approved event, "title": max 4 words, "announcement": one exciting sentence of max 18 words that matches the rules, "challengeKind": only for AI_CHALLENGE}.',
  ].filter(Boolean).join('\n');
  const schema = { type: 'OBJECT', properties: { type: S({ enum: eligible }), title: S(), announcement: S(), challengeKind: S() }, required: ['type', 'title', 'announcement'] };

  const raw = await tryAI(ai, { system: MASTER, prompt, schema });
  const out = checkMystery(raw, eligible, kinds, recent);
  if (out) return { ...out, source: 'gemini' };

  const type = pickType(eligible, recent);
  return { type, ...(type === 'AI_CHALLENGE' ? { challengeKind: rnd(kinds) } : {}), ...fallbackMysteryText(type), source: 'fallback' };
}

export function checkMystery(raw, eligible, kinds, recent) {
  if (!raw || typeof raw !== 'object') return null;
  if (!eligible.includes(raw.type)) return null;
  if (raw.type === recent[0] && eligible.length > 1) return null;
  const title = clean(raw.title, 32), announcement = clean(raw.announcement, 140);
  if (!title || !announcement) return null;
  const out = { type: raw.type, title, announcement };
  if (raw.type === 'AI_CHALLENGE') {
    if (!kinds.includes(raw.challengeKind)) return null;
    out.challengeKind = raw.challengeKind;
  }
  return out;
}

// ---- B. Commentator ------------------------------------------------------------------------
const CASTER = 'You are a witty, friendly esports commentator for a Tic-Tac-Toe game. Reply with JSON only. Write ONE short sentence (max 14 words), no emojis, no hashtags.';

export async function commentary(ai, { situation, mark, board, moveCount, mode }) {
  const what = { center: 'took the centre', block: 'blocked a winning line', threat: 'made two in a row with the third cell open', fork: 'created two winning threats at once', win: 'won the match', draw: 'drew the match' }[situation];
  const prompt = `Mode: ${mode}. Move ${moveCount}. Player ${mark} just ${what}.\nBoard: ${boardText(board)}\nReturn JSON: {"text": "..."}`;
  const raw = await tryAI(ai, { system: CASTER, prompt, schema: { type: 'OBJECT', properties: { text: S() }, required: ['text'] } });
  const text = clean(raw?.text, 110);
  return text ? { text, source: 'gemini' } : { text: fallbackCommentary(situation, mark), source: 'fallback' };
}

// ---- C. Hint (move chosen by minimax, Gemini only explains it) --------------------------------
const COACH = 'You are a friendly Tic-Tac-Toe coach talking to a beginner. Use simple words. Reply with JSON only.';

export async function hint(ai, { board, turn, playable }) {
  const cell = rankMoves(board, turn, playable)[0].cell;        // reliable: never trust the AI to pick the move
  const reason = hintReason(board, turn, cell);
  const prompt = [
    `Board (X, O, "." empty, H hidden): ${boardText(board)}`,
    `Player ${turn} should play the ${CELL_NAMES[cell]} cell. Reason code: ${reason}.`,
    'Explain in at most 2 short, simple sentences why this is a good move. Do not suggest any other cell.',
    'Return JSON: {"explanation": "..."}',
  ].join('\n');
  const raw = await tryAI(ai, { system: COACH, prompt, schema: { type: 'OBJECT', properties: { explanation: S() }, required: ['explanation'] } });
  const explanation = clean(raw?.explanation, 240);
  return { cell, position: CELL_NAMES[cell], reason, explanation: explanation || fallbackHint({ cell, reason }), source: explanation ? 'gemini' : 'fallback' };
}

// ---- D. Match analysis ---------------------------------------------------------------------
const ANALYST = 'You write fun, friendly, encouraging Tic-Tac-Toe match reports. Be specific but brief. Reply with JSON only.';
const MOMENT_TEXT = { center: 'took the centre', block: 'blocked a threat', threat: 'built a threat', fork: 'made a double threat', challenge_done: 'completed an AI challenge', challenge_missed: 'missed an AI challenge' };

export async function analysis(ai, d) {
  const who = d.humanMark ? `The human player was ${d.humanMark}.` : 'Two humans played on one device.';
  const result = d.winner === 'draw' ? 'The match was a draw.' : `Player ${d.winner} won.`;
  const prompt = [
    `Mode: ${d.mode}. ${who} ${result} Total moves: ${d.totalMoves}.`,
    d.events.length ? `Mystery events: ${d.events.map((t) => EVENT_INFO[t].name).join(', ')}.` : 'No mystery events.',
    d.moments.length ? `Key moments: ${d.moments.map((m) => `move ${m.n}: ${m.mark} ${MOMENT_TEXT[m.kind]}`).join('; ')}.` : '',
    'Return JSON: {"title": max 6 words, "summary": 1-2 sentences, "highlights": 1-3 short strings about strategic moments, "tips": 1-3 short, encouraging improvement tips}.',
  ].filter(Boolean).join('\n');
  const schema = { type: 'OBJECT', properties: { title: S(), summary: S(), highlights: { type: 'ARRAY', items: S() }, tips: { type: 'ARRAY', items: S() } }, required: ['title', 'summary', 'highlights', 'tips'] };
  const raw = await tryAI(ai, { system: ANALYST, prompt, schema, timeoutMs: 10_000 });
  const strings = (a, n, max) => (Array.isArray(a) ? a.map((x) => clean(x, max)).filter(Boolean).slice(0, n) : []);
  const out = raw && { title: clean(raw.title, 60), summary: clean(raw.summary, 300), highlights: strings(raw.highlights, 3, 140), tips: strings(raw.tips, 3, 140) };
  if (out && out.title && out.summary && out.highlights.length && out.tips.length) return { ...out, source: 'gemini' };
  return { ...fallbackAnalysis(d), source: 'fallback' };
}
