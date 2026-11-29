import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_CHATS, chatTitle, createChatStore, hasRoom } from '../lib/chats.js';
import { api } from '../lib/client/api.js';
import { newId } from '../lib/ledger.js';

const NONE = [];

// Lives in the page, so a chat survives switching tabs, even while an answer is on the way.
export default function useChats(backend) {
  const store = useMemo(() => (backend ? createChatStore(backend) : null), [backend]);
  const [chats, setChats] = useState(NONE);
  const [status, setStatus] = useState('loading');
  // '' is a new chat that has no saved messages yet.
  const [activeId, setActiveId] = useState('');
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [removeError, setRemoveError] = useState('');
  const asking = useRef(false);

  const load = useCallback(async () => {
    if (!store) return;
    setStatus('loading');
    setError('');
    try {
      const saved = await store.list();
      setChats(saved);
      setActiveId(saved[0]?.id ?? '');
      setStatus('ready');
    } catch {
      setStatus('failed');
    }
  }, [store]);

  useEffect(() => {
    load();
  }, [load]);

  const active = chats.find((c) => c.id === activeId);

  function select(id) {
    if (asking.current) return;
    setActiveId(id);
    setError('');
  }

  async function remove(id) {
    if (asking.current) return;
    setRemoveError('');
    try {
      await store.remove(id);
      setChats((list) => list.filter((c) => c.id !== id));
      if (id === activeId) {
        setActiveId('');
        setError('');
      }
    } catch {
      setRemoveError('The chat was not deleted. Try again.');
    }
  }

  // Returns false if there is no answer, so the question can be put back in the field.
  async function send(question, { key, model, data }) {
    if (asking.current || status !== 'ready') return false;
    const before = active?.messages ?? [];
    if (!active && chats.length >= MAX_CHATS) {
      setError(`You can keep up to ${MAX_CHATS} chats. Delete one first.`);
      return false;
    }
    if (!hasRoom(before, question)) {
      setError('This chat is full. Start a new one.');
      return false;
    }
    asking.current = true;
    const messages = [...before, { role: 'user', content: question }];
    setPending(messages);
    setError('');
    let reply;
    try {
      // The last few turns, starting with a question.
      ({ reply } = await api('/api/chat', { key, model, data, messages: messages.slice(-7) }));
    } catch (e) {
      setPending(null);
      setError(e.message);
      asking.current = false;
      return false;
    }
    const chat = {
      id: active?.id ?? newId(),
      title: active?.title ?? chatTitle(question),
      updated: Date.now(),
      messages: [...messages, { role: 'assistant', content: reply }],
    };
    setChats((list) => [chat, ...list.filter((c) => c.id !== chat.id)]);
    setActiveId(chat.id);
    setPending(null);
    try {
      await store.save(chat);
    } catch (e) {
      setError(`This chat could not be saved. ${e.message}`);
    }
    asking.current = false;
    return true;
  }

  return {
    chats, status, activeId, error, removeError, load, select, remove, send,
    messages: pending ?? active?.messages ?? NONE,
    waiting: pending !== null,
  };
}
