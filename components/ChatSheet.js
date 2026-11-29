import { confirmAction } from '../lib/client/telegram.js';
import { today, whenLabel } from '../lib/dates.js';
import { Icon, Sheet } from './ui.js';

// A saved time shown in the user's local calendar.
function when(updated) {
  const date = new Date(updated);
  const pad = (n) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return whenLabel(day, date.getHours() * 60 + date.getMinutes(), today());
}

export default function ChatSheet({ chats, onClose }) {
  async function remove(chat) {
    if (await confirmAction(`Delete the chat “${chat.title}”?`)) await chats.remove(chat.id);
  }

  return (
    <Sheet title="Chats" onClose={onClose}>
      {!chats.chats.length && <p className="muted center">No saved chats.</p>}
      {chats.removeError && <p role="alert">{chats.removeError}</p>}
      <ul className="chat-list">
        {chats.chats.map((chat) => (
          <li key={chat.id}>
            <button className="chat-row" aria-current={chat.id === chats.activeId ? 'true' : undefined}
              disabled={chats.waiting} onClick={() => { chats.select(chat.id); onClose(); }}>
              <strong>{chat.title}</strong>
              <small>{when(chat.updated)}</small>
            </button>
            <button className="round" aria-label={`Delete chat ${chat.title}`} disabled={chats.waiting}
              onClick={() => remove(chat)}>
              <Icon name="delete" size={20} />
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
