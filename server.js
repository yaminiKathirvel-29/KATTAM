import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './src/config.js';
import { gemini } from './src/services/gemini.js';
import { rateLimit } from './src/middleware/rateLimit.js';
import { createApiRouter } from './src/routes/api.js';

const root = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ ai = gemini } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    next();
  });

  app.use('/api', rateLimit({ max: config.rateLimit }), express.json({ limit: '16kb' }), createApiRouter({ ai }));
  app.use('/shared', express.static(path.join(root, 'shared')));   // game logic shared with the browser
  app.use(express.static(path.join(root, 'public')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'Invalid JSON body' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createApp().listen(config.port, () => {
    console.log(`KATTAM running at http://localhost:${config.port}`);
    console.log(gemini.enabled() ? `Gemini enabled (model: ${config.model})` : 'Gemini key not set: using built-in offline events, hints and commentary');
  });
}
