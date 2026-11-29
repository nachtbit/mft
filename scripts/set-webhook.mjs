// Sets up the bot: the webhook, and an "Open" menu button for allowed users only.
// Run on your own computer:
//   node --env-file=.env.local scripts/set-webhook.mjs
import { parseAllowedIds } from '../lib/server/telegramAuth.js';

const { BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, APP_URL, ALLOWED_IDS } = process.env;

if (!BOT_TOKEN || !/^[A-Za-z0-9_-]{32,256}$/.test(TELEGRAM_WEBHOOK_SECRET ?? '') || !APP_URL?.startsWith('https://')) {
  console.error('Set BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET (32-256 of A-Z a-z 0-9 _ -) and APP_URL (https://).');
  process.exit(1);
}

// Checked before anything changes, so a mistake here cannot leave the bot half set up.
const users = [...parseAllowedIds(ALLOWED_IDS)];
if (!users.length) {
  console.error('ALLOWED_IDS is missing or invalid. Nothing was changed.');
  process.exit(1);
}

async function telegram(method, body) {
  let result;
  try {
    const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    result = await response.json();
  } catch {
    // The error is not printed: the request URL contains the token.
    console.error('Could not reach Telegram.');
    process.exit(1);
  }
  if (!result.ok) {
    console.error(`Telegram refused ${method}: ${result.description}`);
    process.exit(1);
  }
  return result.result;
}

const url = new URL('/api/telegram', APP_URL).href;
await telegram('setWebhook', {
  url,
  secret_token: TELEGRAM_WEBHOOK_SECRET,
  allowed_updates: ['message'],
  drop_pending_updates: true,
});
console.log(`Webhook set to ${url}`);

const openButton = { type: 'web_app', text: 'Open', web_app: { url: new URL(APP_URL).href } };

// Sets a button, then reads it back: an accepted request alone does not show what Telegram stored.
async function setMenuButton(chat, menuButton) {
  await telegram('setChatMenuButton', { ...chat, menu_button: menuButton });
  return telegram('getChatMenuButton', chat);
}

let failed = false;
function report(label, ok, good, bad) {
  console.log(`${label}: ${ok ? good : bad}`);
  if (!ok) failed = true;
}

// Everyone else gets the ordinary commands button. ("default" would not clear this setting.)
const fallback = await setMenuButton({}, { type: 'commands' });
report('Everyone else', fallback?.type !== 'web_app', 'OK, no Open button',
  'WARNING, the default still opens the app. In @BotFather use /setmenubutton to remove it.');

// With no command list, the ordinary commands button has nothing to show, so others get no
// menu button. Typing /start still works for allowed users.
await telegram('deleteMyCommands', {});
const commands = await telegram('getMyCommands', {});
report('Command menu', Array.isArray(commands) && commands.length === 0, 'OK, removed',
  'NOT removed. In @BotFather use /deletecommands.');

// "Open" only in each allowed user's own chat. That user must have sent the bot a message before.
for (const [index, id] of users.entries()) {
  const stored = await setMenuButton({ chat_id: Number(id) }, openButton);
  report(`Allowed user ${index + 1}`, stored?.type === 'web_app', 'OK, "Open" opens the app',
    `NOT set, Telegram reports "${stored?.type}"`);
}

// A user removed from ALLOWED_IDS keeps the button until it is cleared: --remove=<id>
for (const argument of process.argv.slice(2)) {
  const id = /^--remove=([1-9]\d{0,19})$/.exec(argument)?.[1];
  if (!id || users.includes(id)) {
    report('Remove', false, '', 'skipped: use --remove=<id> with an ID that is no longer in ALLOWED_IDS.');
    continue;
  }
  const stored = await setMenuButton({ chat_id: Number(id) }, { type: 'default' });
  report('Removed user', stored?.type !== 'web_app', 'OK, no Open button', 'NOT cleared');
}

// The Main Mini App adds Open buttons that Telegram shows to everyone. The API cannot turn it off.
const bot = await telegram('getMe', {});
report('Main Mini App', !bot?.has_main_web_app, 'OK, disabled',
  'WARNING, enabled, so everyone sees Open on the bot profile. Disable it in @BotFather: ' +
  '/mybots, your bot, Bot Settings, Configure Mini App, Disable Mini App.');

process.exitCode = failed ? 1 : 0;
