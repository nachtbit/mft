import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { loadAiSettings, removeAiKey, saveAiSettings } from '../lib/client/aiSettings.js';
import { createLedger } from '../lib/ledger.js';

// Fake values only.
function memory() {
  const data = new Map();
  return {
    data,
    fail: false,
    getKeys: async () => [...data.keys()],
    getItems: async (keys) => Object.fromEntries(keys.map((k) => [k, data.get(k) ?? ''])),
    async setItem(k, v) {
      if (this.fail) throw new Error('offline');
      data.set(k, v);
    },
    removeItem: async (k) => void data.delete(k),
  };
}

// One device's Telegram SecureStorage.
function device(items = {}) {
  const stored = new Map(Object.entries(items));
  const app = {
    initData: 'x',
    isVersionAtLeast: () => true,
    SecureStorage: {
      getItem: (k, cb) => cb(null, stored.get(k) ?? null, false),
      removeItem: (k, cb) => { stored.delete(k); cb(null, true); },
    },
  };
  globalThis.window = { Telegram: { WebApp: app } };
  return stored;
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => device());

test('settings saved on one device are read on another', async () => {
  const cloud = memory();
  await saveAiSettings(cloud, { key: 'fake-key-1', model: 'gemini-3.5-flash-lite' });
  device();
  assert.deepEqual(await loadAiSettings(cloud), { key: 'fake-key-1', model: 'gemini-3.5-flash-lite' });
});

test('a key saved on one device moves to shared storage, and only then leaves the device', async () => {
  const cloud = memory();
  const phone = device({ gemini_key: 'fake-device-key', ollama_key: 'fake-old-key' });
  cloud.fail = true;
  assert.equal((await loadAiSettings(cloud)).key, 'fake-device-key');
  await settle();
  assert.deepEqual([...phone.keys()], ['gemini_key']);

  cloud.fail = false;
  await loadAiSettings(cloud);
  await settle();
  assert.equal(cloud.data.get('ai_key'), 'fake-device-key');
  assert.equal(phone.size, 0);
});

test('a shared key wins over an older device key', async () => {
  const cloud = memory();
  cloud.data.set('ai_key', 'fake-shared-key');
  const phone = device({ gemini_key: 'fake-old-device-key' });
  assert.equal((await loadAiSettings(cloud)).key, 'fake-shared-key');
  await settle();
  assert.equal(phone.size, 0);
});

test('removing the key removes every copy, so it cannot come back', async () => {
  const cloud = memory();
  cloud.data.set('ai_key', 'fake-shared-key');
  const phone = device({ gemini_key: 'fake-device-key' });
  await removeAiKey(cloud);
  assert.equal(phone.size, 0);
  assert.equal((await loadAiSettings(cloud)).key, '');
});

test('the key is never part of a backup', async () => {
  const cloud = memory();
  await saveAiSettings(cloud, { key: 'fake-secret-key', model: 'gemini-3.5-flash-lite' });
  const ledger = createLedger(cloud);
  await ledger.updateMeta({ name: 'Test Person' });
  assert.doesNotMatch(JSON.stringify(await ledger.exportData()), /fake-secret-key|ai_key/);
});
