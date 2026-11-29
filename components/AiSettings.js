import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/client/api.js';
import { loadKey, removeKey, restoreKey, saveKey } from '../lib/client/secureKey.js';
import { confirmAction, webApp } from '../lib/client/telegram.js';

// A stable model that Google lists with a free tier.
const PREFERRED_MODEL = 'gemini-3.5-flash-lite';
const KEY_PAGE = 'https://aistudio.google.com/apikey';

export default function AiSettings({ backend, ai, setAi }) {
  const [list, setList] = useState({ models: null, loading: false, error: '' });
  const [search, setSearch] = useState('');
  const [choice, setChoice] = useState('');
  const [draft, setDraft] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const latest = useRef(0);

  // Gemini lists models only for a key.
  const loadModels = useCallback(async (apiKey) => {
    const request = ++latest.current;
    setList({ models: null, loading: true, error: '' });
    try {
      const { models } = await api('/api/ai/models', { key: apiKey });
      if (request === latest.current) setList({ models, loading: false, error: '' });
    } catch (error) {
      if (request === latest.current) setList({ models: null, loading: false, error: error.message });
    }
  }, []);

  useEffect(() => {
    if (ai.key) loadModels(ai.key);
  }, [ai.key, loadModels]);

  const { models } = list;
  // A saved model that is no longer offered falls back to the preferred one.
  const preferred = models?.includes(ai.model) ? ai.model : PREFERRED_MODEL;
  const selected = models?.includes(choice) ? choice : models?.includes(preferred) ? preferred : '';
  const matches = (models ?? []).filter((m) => m.includes(search.trim().toLowerCase()));
  const key = draft.trim() || ai.key;

  // A list loaded with one key must not be used with another.
  function editKey(value) {
    latest.current++;
    setDraft(value);
    setMessage('');
    setList({ models: null, loading: false, error: '' });
  }

  async function testAndSave(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('Testing…');
    try {
      await api('/api/ai/test', { key, model: selected });
    } catch (error) {
      setMessage(`${error.message} Your previous settings are unchanged.`);
      setBusy(false);
      return;
    }
    // Only a new key is written; otherwise the stored one stays as it is.
    const stored = draft.trim() ? await saveKey(key) : ai.status === 'found';
    // If the new key was not stored, drop any old one so it does not come back later.
    if (draft.trim() && !stored) await removeKey().catch(() => {});
    let modelSaved = true;
    await backend.setItem('ai_model', selected).catch(() => { modelSaved = false; });
    setAi({ key, model: selected, status: stored ? 'found' : ai.status === 'unsupported' ? 'unsupported' : 'empty' });
    setDraft('');
    setShow(false);
    setMessage([
      'AI is ready.',
      !stored && 'The key could not be stored securely, so enter it again after closing the app.',
      !modelSaved && 'The model choice could not be saved.',
    ].filter(Boolean).join(' '));
    setBusy(false);
  }

  async function remove() {
    if (!(await confirmAction('Remove the API key from this device? This does not delete it in Google AI Studio.'))) return;
    setBusy(true);
    try {
      await removeKey();
      setAi({ ...ai, key: '', status: (await loadKey()).status });
      editKey('');
      setMessage('Key removed.');
    } catch {
      setMessage('Could not remove the key. Try again, or delete it in Google AI Studio.');
    }
    setBusy(false);
  }

  async function restore() {
    setBusy(true);
    try {
      const value = await restoreKey();
      if (!value) throw new Error('empty');
      setAi({ ...ai, key: value, status: 'found' });
      setMessage('Key restored.');
    } catch {
      setMessage('The key was not restored.');
    }
    setBusy(false);
  }

  const openKeys = (event) => {
    if (!webApp()?.initData) return;
    event.preventDefault();
    webApp().openLink(KEY_PAGE);
  };

  return (
    <form className="card" onSubmit={testAndSave}>
      <h2>AI (Google Gemini)</h2>
      <label>
        API key
        <input type={show ? 'text' : 'password'} value={draft} maxLength={256} autoComplete="off"
          autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={busy}
          placeholder={ai.key ? 'Key saved' : ''}
          onChange={(e) => editKey(e.target.value)} />
      </label>
      <div className="row">
        <button type="button" onClick={() => setShow(!show)} disabled={!draft} className="text-button">{show ? 'Hide' : 'Show'}</button>
        <a href={KEY_PAGE} target="_blank" rel="noreferrer" onClick={openKeys}>Get a key ↗</a>
      </div>
      {ai.status === 'restorable' && !ai.key && (
        <button type="button" className="button" onClick={restore} disabled={busy}>Restore key</button>
      )}
      {ai.status === 'unsupported' && (
        <p className="muted small">Secure storage is not available here. The key will be kept only until you close the app.</p>
      )}
      {!models && (
        <button type="button" className="button" disabled={busy || !key || list.loading} onClick={() => loadModels(key)}>
          {list.loading ? 'Loading…' : 'Load models'}
        </button>
      )}
      <label>
        Search models
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} disabled={busy} />
      </label>
      <label>
        Model
        <select value={matches.includes(selected) ? selected : ''} disabled={busy || !models}
          onChange={(e) => setChoice(e.target.value)}>
          <option value="" disabled>
            {!models ? 'Load models first' : matches.length ? 'Select a model' : 'No matches'}
          </option>
          {matches.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </label>
      {models && ai.model && !models.includes(ai.model) && (
        <p role="alert">Your saved model is no longer listed. Choose another.</p>
      )}
      {list.error && <p role="alert">{list.error}</p>}
      <button className="button primary" disabled={busy || !key || !selected}>Test and save</button>
      <p className="muted small">
        Chat messages and category totals are sent to Google. On the free tier, Google may use them to
        improve its products, and people may review them.
      </p>
      <p role="status">{message}</p>
      {(ai.key || ai.status === 'found') && (
        <button type="button" className="button danger" onClick={remove} disabled={busy}>Remove key</button>
      )}
    </form>
  );
}
