// Saved assistant chats, over the same key-value backend as the ledger.
//
// Keys:  c_<id>_<version>_<part>   one chat, as JSON split into parts. Part 0 starts with
//                                  "<number of parts>|".
//
// A save writes a new version and only then deletes the old one, so a save that stops
// halfway leaves the previous version readable.
import { MAX_KEYS, MAX_VALUE } from './ledger.js';

export const MAX_CHATS = 20;
export const MAX_CHAT_PARTS = 6;
export const MAX_TITLE_CHARS = 40;
const MAX_MESSAGES = 40;
const MAX_TEXT = 4000;
const RESERVED_KEYS = 4;
const BATCH = 100;
// A full-length reply can take about twice its length once escaped as JSON.
const REPLY_ROOM = 8500;
const CHAT_KEY = /^c_([a-z0-9]{4,24})_(\d{1,9})_(\d{1,2})$/;

export class ChatError extends Error {}

const isText = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max;

export function isChat(chat) {
  return Boolean(
    chat && typeof chat.id === 'string' && /^[a-z0-9]{4,24}$/.test(chat.id) &&
    isText(chat.title, MAX_TITLE_CHARS) && Number.isSafeInteger(chat.updated) && chat.updated >= 0 &&
    Array.isArray(chat.messages) && chat.messages.length <= MAX_MESSAGES &&
    chat.messages.every((m) => (m?.role === 'user' || m?.role === 'assistant') && isText(m.content, MAX_TEXT)),
  );
}

// Cuts by whole characters, so an emoji is never split in half.
export function chatTitle(question) {
  let title = '';
  for (const character of question.trim().replace(/\s+/g, ' ')) {
    if (title.length + character.length > MAX_TITLE_CHARS) break;
    title += character;
  }
  return title;
}

// Checked before asking, so an answer is never paid for and then lost.
export function hasRoom(messages, question) {
  const next = [...messages, { role: 'user', content: question }];
  return (
    next.length + 1 <= MAX_MESSAGES &&
    JSON.stringify(next).length + REPLY_ROOM <= MAX_CHAT_PARTS * MAX_VALUE
  );
}

function split(chat) {
  const { id, title, updated, messages } = chat;
  const json = JSON.stringify({ id, title, updated, messages: messages.map(({ role, content }) => ({ role, content })) });
  // Room is left in part 0 for the part count.
  const first = MAX_VALUE - 4;
  const parts = [json.slice(0, first)];
  for (let at = first; at < json.length; at += MAX_VALUE) parts.push(json.slice(at, at + MAX_VALUE));
  if (parts.length > MAX_CHAT_PARTS) throw new ChatError('This chat is full. Start a new one.');
  parts[0] = `${parts.length}|${parts[0]}`;
  return parts;
}

// Returns the chat, or null if this version is incomplete or damaged.
function join(id, parts) {
  const head = /^(\d{1,2})\|/.exec(parts[0] ?? '');
  if (!head) return null;
  const count = Number(head[1]);
  const pieces = Array.from({ length: count }, (_, i) => parts[i]);
  if (pieces.some((p) => !p)) return null;
  pieces[0] = pieces[0].slice(head[0].length);
  try {
    const chat = JSON.parse(pieces.join(''));
    return isChat(chat) && chat.id === id ? chat : null;
  } catch {
    return null;
  }
}

export function createChatStore(backend) {
  // Writes run one at a time.
  let queue = Promise.resolve();
  const serial = (task) => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };
  const matches = (keys) => keys.map((key) => CHAT_KEY.exec(key)).filter(Boolean);

  // Newest first. A damaged chat is skipped; it never blocks the others or the ledger.
  async function list() {
    const found = matches(await backend.getKeys());
    const values = {};
    for (let i = 0; i < found.length; i += BATCH) {
      Object.assign(values, await backend.getItems(found.slice(i, i + BATCH).map((m) => m[0])));
    }
    const versions = new Map();
    for (const [key, id, version, part] of found) {
      if (!versions.has(id)) versions.set(id, new Map());
      const byVersion = versions.get(id);
      if (!byVersion.has(Number(version))) byVersion.set(Number(version), []);
      byVersion.get(Number(version))[Number(part)] = values[key];
    }
    const chats = [];
    for (const [id, byVersion] of versions) {
      for (const version of [...byVersion.keys()].sort((a, b) => b - a)) {
        const chat = join(id, byVersion.get(version));
        if (chat) {
          chats.push(chat);
          break;
        }
      }
    }
    return chats.sort((a, b) => b.updated - a.updated);
  }

  const save = (chat) =>
    serial(async () => {
      if (!isChat(chat)) throw new ChatError('This chat could not be saved.');
      const parts = split(chat);
      const keys = await backend.getKeys();
      const all = matches(keys);
      const old = all.filter((m) => m[1] === chat.id);
      if (!old.length && new Set(all.map((m) => m[1])).size >= MAX_CHATS) {
        throw new ChatError(`You can keep up to ${MAX_CHATS} chats. Delete one first.`);
      }
      if (keys.length + parts.length > MAX_KEYS - RESERVED_KEYS) throw new ChatError('Storage is full.');
      const version = Math.max(0, ...old.map((m) => Number(m[2]))) + 1;
      for (const [i, part] of parts.entries()) await backend.setItem(`c_${chat.id}_${version}_${i}`, part);
      for (const m of old) await backend.removeItem(m[0]);
    });

  const remove = (id) =>
    serial(async () => {
      // Oldest versions go first, so an interrupted delete never brings back an older one.
      const old = matches(await backend.getKeys()).filter((m) => m[1] === id);
      old.sort((a, b) => Number(a[2]) - Number(b[2]));
      for (const m of old) await backend.removeItem(m[0]);
    });

  return { list, save, remove };
}
