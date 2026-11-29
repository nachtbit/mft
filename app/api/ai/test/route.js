import { handle, json, rateLimit, readJson, requireUser } from '../../../../lib/server/http.js';
import { chat, parseCredentials } from '../../../../lib/server/gemini.js';

export const maxDuration = 90;

export const POST = handle(async (request) => {
  const userId = requireUser(request);
  rateLimit(`test:${userId}`, 5);
  const { key, model } = parseCredentials(await readJson(request, 2048));
  // Success means Gemini accepted the request; the reply itself is not needed.
  await chat({ key, model, messages: [{ role: 'user', content: 'Reply with OK.' }], maxTokens: 16 });
  return json({ ok: true });
});
