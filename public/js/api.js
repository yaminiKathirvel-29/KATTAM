// Calls to our own backend. The browser never sees the Gemini key; it only talks to /api.
async function call(path, body, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch('/api' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    if (!res.ok) throw new Error(`API ${res.status}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

export const api = {
  health: async () => (await fetch('/api/health')).json(),
  mystery: (b) => call('/mystery/generate', b, 7500),
  commentary: (b) => call('/commentary', b, 6000),
  hint: (b) => call('/hint', b, 7500),
  analysis: (b) => call('/analysis', b, 12000),
};
