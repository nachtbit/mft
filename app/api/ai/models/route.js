// Gemini lists models only for a key, so this needs a signed-in user.
import { handle, json, rateLimit, readJson, requireUser } from '../../../../lib/server/http.js';
import { listModels, parseKey } from '../../../../lib/server/gemini.js';

export const POST = handle(async (request) => {
  const userId = requireUser(request);
  rateLimit(`models:${userId}`, 10);
  const body = await readJson(request, 2048);
  return json({ models: await listModels(parseKey(body?.key)) });
});
