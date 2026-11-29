import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Runs the real script against a fake Telegram. All values are fake.
const SCRIPT = fileURLToPath(new URL('../scripts/set-webhook.mjs', import.meta.url));

function fakeTelegram(options) {
  return `data:text/javascript,${encodeURIComponent(`
    const options = ${JSON.stringify(options)};
    const buttons = new Map([['', options.defaultButton ?? { type: 'web_app', text: 'Open' }]]);
    globalThis.fetch = async (url, request) => {
      const method = String(url).split('/').pop();
      const body = JSON.parse(request.body);
      console.log('CALL ' + method + ' ' + JSON.stringify({ chat: body.chat_id, type: body.menu_button?.type }));
      const chat = String(body.chat_id ?? '');
      if (method === 'setChatMenuButton' && !(options.stuck && chat === '')) buttons.set(chat, body.menu_button);
      let result = true;
      if (method === 'getChatMenuButton') result = buttons.get(chat) ?? { type: 'default' };
      if (method === 'getMe') result = { has_main_web_app: Boolean(options.mainApp) };
      if (method === 'getMyCommands') result = options.keepsCommands ? [{ command: 'start' }] : [];
      return Response.json({ ok: true, result });
    };
  `)}`;
}

function run({ args = [], env = {}, ...options } = {}) {
  const variables = {
    BOT_TOKEN: '1:fake', TELEGRAM_WEBHOOK_SECRET: 'x'.repeat(32), APP_URL: 'https://app.test',
    ALLOWED_IDS: '111,222', ...env,
  };
  return new Promise((resolve) => {
    execFile(process.execPath, ['--import', fakeTelegram(options), SCRIPT, ...args], { env: variables },
      (error, stdout, stderr) => {
        const lines = stdout.split('\n');
        resolve({
          code: error?.code ?? 0,
          output: stdout + stderr,
          // [chat, type] for every button the script set.
          set: lines.filter((l) => l.startsWith('CALL setChatMenuButton')).map((l) => JSON.parse(l.slice(l.indexOf('{')))),
          calls: lines.filter((l) => l.startsWith('CALL')).length,
        });
      });
  });
}

test('only allowed users get the Open button', async () => {
  const result = await run();
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(result.set, [{ type: 'commands' }, { chat: 111, type: 'web_app' }, { chat: 222, type: 'web_app' }]);
});

test('the command menu is removed, and it says if that did not work', async () => {
  const removed = await run();
  assert.match(removed.output, /CALL deleteMyCommands/);
  assert.match(removed.output, /Command menu: OK, removed/);
  const kept = await run({ keepsCommands: true });
  assert.equal(kept.code, 1);
  assert.match(kept.output, /Command menu: NOT removed/);
});

test('it warns when others could still see an Open button', async () => {
  const stuck = await run({ stuck: true });
  assert.equal(stuck.code, 1);
  assert.match(stuck.output, /default still opens the app/);
  const mainApp = await run({ mainApp: true });
  assert.equal(mainApp.code, 1);
  assert.match(mainApp.output, /everyone sees Open/);
});

test('a removed user loses the button, but an allowed one cannot be removed', async () => {
  const removed = await run({ args: ['--remove=333'] });
  assert.equal(removed.code, 0, removed.output);
  assert.deepEqual(removed.set.at(-1), { chat: 333, type: 'default' });
  const allowed = await run({ args: ['--remove=111'] });
  assert.equal(allowed.code, 1);
  assert.equal(allowed.set.length, 3);
});

test('a bad allowlist changes nothing', async () => {
  for (const value of ['', '111,abc']) {
    const result = await run({ env: { ALLOWED_IDS: value } });
    assert.deepEqual([result.code, result.calls], [1, 0], result.output);
  }
});
