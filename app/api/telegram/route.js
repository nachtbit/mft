// Telegram webhook.
import { botReply, commandOf } from '../../../lib/server/bot.js';
import { HttpError, handle, json, readJson } from '../../../lib/server/http.js';
import { setOpenButton } from '../../../lib/server/menuButton.js';
import { parseAllowedIds, safeEqual } from '../../../lib/server/telegramAuth.js';

export const POST = handle(async (request) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? '';
  const allowed = parseAllowedIds(process.env.ALLOWED_IDS);
  if (secret.length < 32 || allowed.size === 0) {
    throw new HttpError(503, 'not_configured');
  }
  const given = request.headers.get('x-telegram-bot-api-secret-token') ?? '';
  if (!safeEqual(given, secret)) throw new HttpError(401, 'unauthorized');

  const update = await readJson(request, 64 * 1024);
  const reply = botReply(update, allowed);
  // A reply exists only for an allowed user in a private chat. /start restores their button.
  if (reply && commandOf(update) === '/start') {
    await setOpenButton(reply.chat_id, { botToken: process.env.BOT_TOKEN, appUrl: process.env.APP_URL });
  }
  return json(reply ?? { ok: true });
});
