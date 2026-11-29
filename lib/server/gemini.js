// Server only. The only code that talks to the Gemini API. The host is fixed, and the key
// travels in a header, never in a URL.
import { HttpError } from './http.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
// Letters, digits, dots and dashes only, so a model name cannot change the request path.
const MODEL_NAME = /^gemini-[a-z0-9][a-z0-9.-]{0,80}$/;
// Gemini models made for something other than text chat.
const NOT_CHAT = /(tts|image|audio|live|embedding|robotics|computer-use|transcribe)/;
const MAX_PAGES = 5;

export function parseKey(key) {
  // Printable ASCII without spaces, so the key cannot alter request headers.
  if (typeof key !== 'string' || !/^[\x21-\x7e]{8,256}$/.test(key)) {
    throw new HttpError(400, 'bad_key');
  }
  return key;
}

export function parseCredentials(body) {
  const key = parseKey(body?.key);
  const { model } = body;
  if (typeof model !== 'string' || !MODEL_NAME.test(model)) throw new HttpError(400, 'bad_model');
  return { key, model };
}

// Reads Google's error only to choose one of our codes. Its text is never passed on.
function errorCode(status, error) {
  const reasons = (error?.details ?? []).map((d) => d?.reason);
  if (status === 401 || reasons.includes('API_KEY_INVALID')) return 'key_rejected';
  if (status === 400 && error?.status === 'FAILED_PRECONDITION') return 'not_available';
  if (status === 402) return 'payment_required';
  if (status === 403) return 'access_denied';
  if (status === 404) return 'model_unavailable';
  if (status === 429) return 'usage_limit';
  if (status >= 500) return 'ai_busy';
  return 'ai_error';
}

async function gemini(key, path, { body, timeout }) {
  let response;
  let data;
  try {
    response = await fetch(`${BASE}${path}`, {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
      headers: { 'x-goog-api-key': key, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    data = await response.json().catch(() => null);
  } catch {
    throw new HttpError(502, 'ai_unreachable');
  }
  if (!response.ok) throw new HttpError(502, errorCode(response.status, data?.error));
  if (!data) throw new HttpError(502, 'ai_error');
  return data;
}

// The text chat models this key can see. Being listed does not mean a model is free.
export async function listModels(key) {
  const names = [];
  let pageToken = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = `?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const data = await gemini(key, `/models${query}`, { timeout: 15_000 });
    for (const model of data.models ?? []) {
      const name = String(model.name).replace(/^models\//, '');
      if (
        model.supportedGenerationMethods?.includes('generateContent') &&
        MODEL_NAME.test(name) && !NOT_CHAT.test(name)
      ) names.push(name);
    }
    pageToken = data.nextPageToken ?? '';
    if (!pageToken) break;
  }
  if (!names.length) throw new HttpError(502, 'models_unavailable');
  return [...new Set(names)].sort();
}

// Takes messages with the roles system, user and assistant. Returns the reply text.
export async function chat({ key, model, messages, maxTokens }) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const data = await gemini(key, `/models/${model}:generateContent`, {
    timeout: 75_000,
    body: {
      ...(system && { systemInstruction: { parts: [{ text: system }] } }),
      contents: messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: maxTokens },
    },
  });
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
    .trim();
  const blocked = data.promptFeedback?.blockReason ||
    ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'].includes(candidate?.finishReason);
  if (!text && blocked) throw new HttpError(502, 'ai_blocked');
  return text;
}
