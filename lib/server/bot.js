// Server only. Bot logic. A reply is returned in the webhook response itself.
export const commandOf = (update) => {
  const text = update?.message?.text;
  return typeof text === 'string' ? text.split(/[\s@]/)[0] : '';
};

export function botReply(update, allowed) {
  const message = update?.message;
  if (!message || message.chat?.type !== 'private') return null;
  // Strangers get no reply at all.
  if (!allowed.has(String(message.from?.id)) || message.chat.id !== message.from.id) return null;

  const command = commandOf(update);
  const text =
    command === '/start'
      ? 'Welcome to MFT. Tap the Open button next to the message field.'
      : command === '/help'
        ? 'Tap the Open button next to the message field. Entries are added in the app, not in this chat.'
        : 'To add or view your entries, tap the Open button next to the message field.';

  return { method: 'sendMessage', chat_id: message.chat.id, text };
}
