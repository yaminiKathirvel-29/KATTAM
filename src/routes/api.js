import { Router } from 'express';
import { config } from '../config.js';
import { BadRequest, parseMystery, parseCommentary, parseHint, parseAnalysis } from '../services/validate.js';
import { mysteryEvent, commentary, hint, analysis } from '../services/features.js';

export function createApiRouter({ ai }) {
  const r = Router();
  const handle = (parse, run) => async (req, res, next) => {
    try {
      const input = parse(req.body ?? {});
      res.json(await run(ai, input));
    } catch (err) {
      if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
      next(err);
    }
  };

  r.get('/health', (req, res) => res.json({ ok: true, ai: ai.enabled(), model: ai.enabled() ? config.model : null }));
  r.post('/mystery/generate', handle(parseMystery, mysteryEvent));
  r.post('/commentary', handle(parseCommentary, commentary));
  r.post('/hint', handle(parseHint, hint));
  r.post('/analysis', handle(parseAnalysis, analysis));
  r.use((req, res) => res.status(404).json({ error: 'Not found' }));
  return r;
}
