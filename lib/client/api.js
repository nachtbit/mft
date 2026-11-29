import { webApp } from './telegram.js';

const MESSAGES = {
  not_configured: 'The server is missing its settings. Check the Vercel variables and redeploy.',
  unauthorized: 'Sign-in expired or invalid. Close the app and open it again from your bot.',
  forbidden: 'This app is private. Your Telegram account does not have access.',
  slow_down: 'Too many requests. Wait a minute and try again.',
  bad_key: 'That does not look like an API key.',
  bad_model: 'That model is not available. Choose another.',
  bad_data: 'Could not prepare your data for the assistant.',
  bad_message: 'The message is empty or too long.',
  models_unavailable: 'No usable Gemini models were found.',
  key_rejected: 'Gemini rejected the API key.',
  not_available: 'Gemini is not available for this request. Your region or project may require billing.',
  payment_required: 'Google reports that your billing balance needs attention.',
  access_denied: 'Google denied access. Check your key and project in Google AI Studio.',
  model_unavailable: 'Gemini could not find this model. Choose another.',
  usage_limit: 'Gemini limit reached. Wait and try again, or choose another model.',
  ai_busy: 'Gemini is busy right now. Try again shortly.',
  ai_blocked: 'Gemini blocked this answer. Try asking differently.',
  ai_unreachable: 'Could not reach Gemini, or it took too long.',
  ai_empty: 'The model returned no answer. Try again.',
};

export async function api(path, body) {
  let response;
  let data;
  try {
    const initData = webApp()?.initData;
    response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(initData && { Authorization: `tma ${initData}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(90_000),
    });
    data = await response.json();
  } catch {
    throw new Error('Connection failed. Try again.');
  }
  if (!response.ok) throw new Error(MESSAGES[data.error] ?? 'Something went wrong. Try again.');
  return data;
}
