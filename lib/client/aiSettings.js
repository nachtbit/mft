// AI settings live in Telegram CloudStorage, so every device signed in to the same Telegram
// account shares them. That includes the API key: CloudStorage is not known to be
// end-to-end encrypted. The key is never part of a backup.
// (In development outside Telegram, the backend is this browser's localStorage.)
import { call, insideTelegram, webApp } from './telegram.js';

const KEY = 'ai_key';
const MODEL = 'ai_model';
// Where earlier versions kept the key, on one device only.
const DEVICE_KEY = 'gemini_key';
const UNUSED_DEVICE_KEY = 'ollama_key';

function deviceStore() {
  const app = webApp();
  return insideTelegram() && app.isVersionAtLeast('9.0') ? app.SecureStorage : null;
}

const dropDeviceKey = (secure, name) => call((cb) => secure.removeItem(name, cb), 5000).catch(() => {});

async function readDeviceKey(secure) {
  try {
    const [value] = await call((cb) => secure.getItem(DEVICE_KEY, cb), 5000);
    return value || '';
  } catch {
    return '';
  }
}

export async function loadAiSettings(backend) {
  const saved = await backend.getItems([KEY, MODEL]);
  let key = saved[KEY] || '';
  const secure = deviceStore();
  if (secure) {
    dropDeviceKey(secure, UNUSED_DEVICE_KEY);
    const old = await readDeviceKey(secure);
    if (old && !key) {
      // Moves a key saved on this device to the shared storage. It is deleted from the
      // device only after the shared copy is saved.
      try {
        await backend.setItem(KEY, old);
        dropDeviceKey(secure, DEVICE_KEY);
      } catch {
        // Tried again the next time the app opens.
      }
      key = old;
    } else if (old) {
      dropDeviceKey(secure, DEVICE_KEY);
    }
  }
  return { key, model: saved[MODEL] || '' };
}

export async function saveAiSettings(backend, { key, model }) {
  await backend.setItem(KEY, key);
  await backend.setItem(MODEL, model);
}

// Removes the key for all devices. Throws if a stored copy may still be there.
export async function removeAiKey(backend) {
  // The device copy goes first, so it cannot be moved back to shared storage later.
  const secure = deviceStore();
  if (secure && (await readDeviceKey(secure))) {
    await call((cb) => secure.removeItem(DEVICE_KEY, cb), 5000);
  }
  await backend.removeItem(KEY);
}
