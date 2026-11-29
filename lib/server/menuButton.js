// Server only. Puts the "Open" menu button in one chat. Call it only for an allowed user.
export async function setOpenButton(chatId, { botToken, appUrl }) {
  if (!botToken || !appUrl?.startsWith('https://')) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/setChatMenuButton`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        menu_button: { type: 'web_app', text: 'Open', web_app: { url: new URL(appUrl).href } },
      }),
    });
    return (await response.json()).ok === true;
  } catch {
    // Never logged: the request URL contains the token. The bot still replies.
    return false;
  }
}
