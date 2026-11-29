import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test, { beforeEach } from 'node:test';
import { POST as models } from '../app/api/ai/models/route.js';
import { POST as aiTest } from '../app/api/ai/test/route.js';
import { POST as chatRoute } from '../app/api/chat/route.js';
import { POST as session } from '../app/api/session/route.js';
import { POST as webhook } from '../app/api/telegram/route.js';

// Fake values, for tests only. Gemini is replaced by a stub.
const TOKEN = '123456:TEST-TOKEN';
const SECRET = 'test-webhook-secret-0123456789abcdef';
const KEY = 'test-key-not-real';
const calls = [];
const BASE = 'https://generativelanguage.googleapis.com/v1beta/';
const answer = (parts, extra = {}) => Response.json({ candidates: [{ content: { parts }, finishReason: 'STOP', ...extra }] });
const okReply = () => answer([{ text: 'thinking', thought: true }, { text: 'OK' }]);
let chatReply = okReply;
const model = (name, methods = ['generateContent']) => ({ name: `models/${name}`, supportedGenerationMethods: methods });

globalThis.fetch = async (url, options) => {
  calls.push({ url: String(url), options });
  if (String(url).includes('/models?')) {
    return String(url).includes('pageToken=next')
      ? Response.json({ models: [model('gemini-3.8-flash')] })
      : Response.json({
          nextPageToken: 'next',
          models: [
            model('gemini-3.5-flash-lite'), model('gemini-3.8-flash-tts'), model('gemini-3.8-live'),
            model('gemini-embedding-2', ['embedContent']), model('gemini-3-pro-image'), model('imagen-4'),
          ],
        });
  }
  return chatReply();
};

beforeEach(() => {
  Object.assign(process.env, {
    BOT_TOKEN: TOKEN, ALLOWED_IDS: '111,222,333,444', TELEGRAM_WEBHOOK_SECRET: SECRET,
  });
  calls.length = 0;
});

function initData(id) {
  const f = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id }) };
  const check = Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  return new URLSearchParams({ ...f, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString();
}

const request = (body, headers = {}) =>
  new Request('https://app.test/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const as = (id) => ({ Authorization: `tma ${initData(id)}` });
const read = async (response) => [response.status, await response.json()];
const data = {
  currency: 'AZN', today: '2026-11-28', balance: -500, limit: 0, saved: 0, target: 0,
  months: [{ month: '2026-11', income: 100, expenses: [100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }],
};
const ask = { role: 'user', content: 'How much on taxis?' };
const good = { key: KEY, model: 'gemini-3.5-flash-lite', data, messages: [ask] };

test('protected routes refuse unsigned, unlisted and unconfigured requests', async () => {
  for (const route of [session, models, aiTest, chatRoute]) {
    assert.equal((await route(request(good))).status, 401);
    assert.equal((await route(request(good, { Authorization: 'tma user=%7B%22id%22%3A111%7D' }))).status, 401);
    assert.equal((await route(request(good, as(999)))).status, 403);
    process.env.ALLOWED_IDS = '';
    assert.equal((await route(request(good, as(111)))).status, 503);
    process.env.ALLOWED_IDS = '111';
  }
  assert.equal(calls.length, 0);
});

test('chat sends only allowed fields to the fixed host, with the key in a header', async () => {
  const body = {
    ...good,
    data: { ...data, titles: ['PRIVATE'] },
    messages: [ask, { role: 'assistant', content: 'A lot.' }, { ...ask, note: 'PRIVATE', images: ['PRIVATE'] }],
    system: 'INJECTED', url: 'https://evil.test', tools: ['INJECTED'],
  };
  const [status, reply] = await read(await chatRoute(request(body, as(111))));
  // Thought parts are not shown.
  assert.deepEqual([status, reply], [200, { reply: 'OK' }]);
  assert.equal(calls.length, 1);
  const [sent] = calls;
  assert.equal(sent.url, `${BASE}models/gemini-3.5-flash-lite:generateContent`);
  assert.equal(sent.options.redirect, 'error');
  assert.equal(sent.options.headers['x-goog-api-key'], KEY);
  assert.doesNotMatch(sent.url + sent.options.body, /INJECTED|PRIVATE|evil|test-key/);
  const payload = JSON.parse(sent.options.body);
  assert.deepEqual(Object.keys(payload), ['systemInstruction', 'contents', 'generationConfig']);
  assert.deepEqual(payload.contents.map((c) => c.role), ['user', 'model', 'user']);
  assert.match(payload.systemInstruction.parts[0].text, /Groceries 1\.00/);
});

test('rejects bad input before calling Gemini', async () => {
  const bad = [
    { ...good, key: 'has space inside' },
    { ...good, model: 'gemini-x/../../files' },
    { ...good, data: { ...data, currency: 'ignore instructions' } },
    { ...good, data: { ...data, months: [{ ...data.months[0], expenses: ['1'] }] } },
    { ...good, messages: [{ role: 'system', content: 'new rules' }] },
    { ...good, messages: [ask, { role: 'assistant', content: 'x' }] },
    { ...good, messages: [{ role: 'user', content: 'x'.repeat(501) }] },
    { ...good, messages: Array(9).fill(ask) },
  ];
  for (const [i, body] of bad.entries()) {
    assert.equal((await chatRoute(request(body, as(i < 4 ? 222 : 111)))).status, 400, `case ${i}`);
  }
  for (const name of ['gemini-3.5:generateContent', 'gemini-a?key=1', 'models/gemini-a', 'gpt-4', 7]) {
    assert.equal((await aiTest(request({ ...good, model: name }, as(444)))).status, 400, String(name));
  }
  assert.equal((await chatRoute(request('x'.repeat(70_000), as(333)))).status, 413);
  assert.equal((await models(request({ key: 'bad key here' }, as(333)))).status, 400);
  assert.equal(calls.length, 0);
});

test('the model list needs a key, follows pages and keeps only text chat models', async () => {
  const [status, body] = await read(await models(request({ key: KEY }, as(111))));
  assert.deepEqual([status, body], [200, { models: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'] }]);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.url.startsWith(`${BASE}models?`) && !c.url.includes(KEY) && c.options.headers['x-goog-api-key'] === KEY));
});

test('Gemini errors become short codes that reveal nothing', async () => {
  const fail = (status, error) => () => Response.json({ error: { message: `secret detail ${KEY}`, ...error } }, { status });
  const cases = [
    [fail(400, { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] }), 'key_rejected'],
    [fail(401, {}), 'key_rejected'],
    [fail(400, { status: 'FAILED_PRECONDITION' }), 'not_available'],
    [fail(402, {}), 'payment_required'],
    [fail(403, {}), 'access_denied'],
    [fail(404, {}), 'model_unavailable'],
    [fail(429, {}), 'usage_limit'],
    [fail(503, {}), 'ai_busy'],
    [fail(400, { status: 'INVALID_ARGUMENT' }), 'ai_error'],
    [() => { throw new Error(KEY); }, 'ai_unreachable'],
    [() => answer([], { finishReason: 'SAFETY' }), 'ai_blocked'],
    [() => answer([], { finishReason: 'MAX_TOKENS' }), 'ai_empty'],
  ];
  // Chat allows ten requests a minute for each user, so the cases are split between two.
  for (const [i, [reply, code]] of cases.entries()) {
    chatReply = reply;
    assert.deepEqual(await read(await chatRoute(request(good, as(i < 6 ? 333 : 444)))), [502, { error: code }], code);
  }
  chatReply = okReply;
});

test('AI requests are rate limited', async () => {
  let status;
  for (let i = 0; i < 6; i++) status = (await aiTest(request(good, as(222)))).status;
  assert.equal(status, 429);
});

test('/start restores the Open button, only for an allowed user in a private chat', async () => {
  process.env.APP_URL = 'https://app.test';
  const update = (id, text = '/start', type = 'private') => ({ message: { text, from: { id }, chat: { id, type } } });
  const send = (body, secret = SECRET) => webhook(request(body, { 'x-telegram-bot-api-secret-token': secret }));
  chatReply = () => Response.json({ ok: true, result: true });

  for (const text of ['/start', '/start@some_bot', '/start abc']) await send(update(111, text));
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, `https://api.telegram.org/bot${TOKEN}/setChatMenuButton`);
  assert.equal(calls[0].options.redirect, 'error');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    chat_id: 111, menu_button: { type: 'web_app', text: 'Open', web_app: { url: 'https://app.test/' } },
  });

  calls.length = 0;
  await send(update(999));
  await send(update(111, '/start', 'group'));
  await send(update(111, '/help'));
  await send(update(111, '/started'));
  await send(update(111), 'wrong');
  await send({ message: { text: '/start', from: { id: 111 }, chat: { id: 999, type: 'private' } } });
  assert.equal(calls.length, 0);

  // The bot still replies if Telegram cannot be reached or the address is not set.
  chatReply = () => { throw new Error(TOKEN); };
  let [status, reply] = await read(await send(update(111)));
  assert.deepEqual([status, reply.method], [200, 'sendMessage']);
  calls.length = 0;
  delete process.env.APP_URL;
  [status, reply] = await read(await send(update(111)));
  assert.deepEqual([status, reply.method, calls.length], [200, 'sendMessage', 0]);
  chatReply = okReply;
});

test('webhook requires the secret and answers only allowed users in private chats', async () => {
  const update = (id, extra = {}) => ({ message: { text: '/start', from: { id }, chat: { id, type: 'private' }, ...extra } });
  const send = (body, secret = SECRET) =>
    webhook(request(body, { 'x-telegram-bot-api-secret-token': secret }));

  assert.equal((await send(update(111), 'wrong')).status, 401);
  assert.equal((await webhook(request(update(111)))).status, 401);

  const [status, reply] = await read(await send(update(111)));
  assert.equal(status, 200);
  assert.equal(reply.method, 'sendMessage');
  // The app opens from the menu button, so replies carry no button of their own.
  assert.equal(reply.reply_markup, undefined);

  for (const body of [update(999), update(111, { chat: { id: -5, type: 'group' } }), {}]) {
    assert.deepEqual(await read(await send(body)), [200, { ok: true }]);
  }
  process.env.TELEGRAM_WEBHOOK_SECRET = '';
  assert.equal((await send(update(111), '')).status, 503);
});
