import 'dotenv/config';

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

export const config = {
  port: num(process.env.PORT, 3000),
  apiKey: (process.env.GEMINI_API_KEY || '').trim(),
  model: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
  timeoutMs: num(process.env.GEMINI_TIMEOUT_MS, 6000),
  rateLimit: num(process.env.RATE_LIMIT_PER_MIN, 40),
};
