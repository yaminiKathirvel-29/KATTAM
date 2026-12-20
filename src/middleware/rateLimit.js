// Tiny in-memory rate limiter (per IP, sliding window). Enough for a single-server project.
export function rateLimit({ windowMs = 60_000, max = 40 } = {}) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, times] of hits) if (!times.some((t) => t > cutoff)) hits.delete(ip);
  }, windowMs);
  sweep.unref();

  return (req, res, next) => {
    const now = Date.now();
    const times = (hits.get(req.ip) || []).filter((t) => t > now - windowMs);
    if (times.length >= max) {
      res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please slow down for a moment.' });
    }
    times.push(now);
    hits.set(req.ip, times);
    next();
  };
}
