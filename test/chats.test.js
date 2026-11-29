import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_CHATS, chatTitle, createChatStore, hasRoom, isChat } from '../lib/chats.js';
import { createLedger, MAX_VALUE } from '../lib/ledger.js';
import { parseTurns } from '../lib/server/assistant.js';

function memory() {
  const data = new Map();
  const store = {
    data,
    writesLeft: Infinity,
    getKeys: async () => [...data.keys()],
    getItems: async (keys) => {
      assert.ok(keys.length <= 100, 'too many keys in one read');
      return Object.fromEntries(keys.map((k) => [k, data.get(k) ?? '']));
    },
    setItem: async (k, v) => {
      if (store.writesLeft-- <= 0) throw new Error('offline');
      assert.ok(v.length <= MAX_VALUE, 'value exceeds the CloudStorage limit');
      assert.match(k, /^[A-Za-z0-9_-]{1,128}$/);
      data.set(k, v);
    },
    removeItem: async (k) => void data.delete(k),
  };
  return store;
}
const chat = (id, updated = 1, text = 'hello', turns = 1) => ({
  id, title: 'Taxi costs', updated,
  messages: Array.from({ length: turns }, () => [{ role: 'user', content: 'q' }, { role: 'assistant', content: text }]).flat(),
});

test('chats are saved in parts, listed newest first and deleted completely', async () => {
  const store = memory();
  const chats = createChatStore(store);
  const long = chat('chat0001', 5, '"\n\\'.repeat(1300), 3);
  await chats.save(long);
  await chats.save(chat('chat0002', 9));
  assert.ok([...store.data.keys()].filter((k) => k.startsWith('c_chat0001_')).length > 3);
  assert.deepEqual(await chats.list(), [chat('chat0002', 9), long]);

  // Saving again replaces the old version.
  await chats.save(chat('chat0001', 10));
  assert.deepEqual([...store.data.keys()].filter((k) => k.startsWith('c_chat0001_')), ['c_chat0001_2_0']);
  await chats.remove('chat0001');
  assert.deepEqual((await chats.list()).map((c) => c.id), ['chat0002']);
});

test('a save that stops halfway keeps the previous version', async () => {
  const store = memory();
  const chats = createChatStore(store);
  const first = chat('chat0001', 1, 'x'.repeat(3000), 3);
  await chats.save(first);
  store.writesLeft = 1;
  await assert.rejects(chats.save(chat('chat0001', 2, 'y'.repeat(3000), 4)), /offline/);
  assert.deepEqual(await chats.list(), [first]);
  store.writesLeft = Infinity;
  await chats.save(chat('chat0001', 3));
  assert.deepEqual(await chats.list(), [chat('chat0001', 3)]);
  assert.equal(store.data.size, 1);
});

test('damaged chats are skipped and never affect the ledger', async () => {
  const store = memory();
  const chats = createChatStore(store);
  await chats.save(chat('chat0001'));
  store.data.set('c_broken01_1_0', '1|{not json');
  store.data.set('c_broken02_1_0', `1|${JSON.stringify({ ...chat('broken02'), messages: [{ role: 'system', content: 'x' }] })}`);
  assert.deepEqual((await chats.list()).map((c) => c.id), ['chat0001']);

  const ledger = createLedger(store);
  assert.deepEqual((await ledger.loadAll()).items, []);
  assert.deepEqual((await ledger.exportData()).months, {});
});

test('the number and size of chats are limited', async () => {
  const store = memory();
  const chats = createChatStore(store);
  for (let i = 0; i < MAX_CHATS; i++) await chats.save(chat(`chat${1000 + i}`, i));
  await assert.rejects(chats.save(chat('onemore1')), /up to 20 chats/);
  await chats.save(chat('chat1000', 99));
  await assert.rejects(chats.save(chat('chat1001', 1, 'x'.repeat(4000), 8)), /full/);
  assert.equal((await chats.list()).length, MAX_CHATS);
});

test('a chat with room always has space for the longest reply', async () => {
  const chats = createChatStore(memory());
  let messages = [];
  while (hasRoom(messages, 'q'.repeat(500))) {
    // Quotes are the worst common case: each takes two characters as JSON.
    messages = [...messages, { role: 'user', content: 'q'.repeat(500) }, { role: 'assistant', content: '"'.repeat(4000) }];
    await chats.save({ id: 'chat0001', title: 't', updated: 1, messages });
  }
  assert.ok(messages.length >= 2);
});

test('titles are short, and saved chats give the server valid turns', () => {
  assert.equal(chatTitle('  How much\n did I   spend on taxis this month and last?  '), 'How much did I spend on taxis this month');
  assert.equal(chatTitle('😀'.repeat(60)), '😀'.repeat(20));
  assert.ok(isChat({ ...chat('chat0001'), title: chatTitle('😀'.repeat(60)) }));
  const history = [...chat('chat0001', 1, 'a', 6).messages, { role: 'user', content: 'next' }];
  assert.equal(parseTurns(history.slice(-7))[0].role, 'user');
});
