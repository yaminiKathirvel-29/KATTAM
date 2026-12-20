import { GoogleGenAI } from '@google/genai';
import { config } from '../config.js';

let client = null;
const hasKey = () => Boolean(config.apiKey) && config.apiKey !== 'your_gemini_api_key_here';

function withTimeout(promise, ms) {
  let t;
  const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error('Gemini request timed out')), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

function parseJSON(text) {
  const cleaned = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  return JSON.parse(cleaned);
}

// The small interface the routes depend on. Tests can pass a fake with the same shape.
export const gemini = {
  enabled: hasKey,
  async askJSON({ system, prompt, schema, timeoutMs = config.timeoutMs }) {
    if (!hasKey()) throw new Error('GEMINI_API_KEY is not set');
    client ||= new GoogleGenAI({ apiKey: config.apiKey });
    const res = await withTimeout(
      client.models.generateContent({
        model: config.model,
        contents: prompt,
        config: { systemInstruction: system, responseMimeType: 'application/json', responseSchema: schema, temperature: 0.9 },
      }),
      timeoutMs,
    );
    return parseJSON(res.text);
  },
};
