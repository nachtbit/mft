import { useEffect, useRef, useState } from 'react';
import { today } from '../lib/dates.js';
import { healthScore, snapshot } from '../lib/stats.js';
import ChatSheet, { ChatList } from './ChatSheet.js';
import { Icon, Sheet } from './ui.js';

const GREETING = 'Hello! Which part of your budget can we improve today?';
const QUICK = [
  ['local_taxi', 'How much did I spend on taxis?'],
  ['query_stats', 'Forecast my spending'],
  ['tune', 'Optimize my budget'],
];

function Score({ value }) {
  return (
    <div className="score">
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <circle className="track" cx="40" cy="40" r="35" />
        <circle className="fill" cx="40" cy="40" r="35" pathLength="100" strokeDasharray={`${value ?? 0} 100`} />
      </svg>
      <div><strong>{value ?? '—'}</strong><small>100</small></div>
    </div>
  );
}

export default function Assistant({ data, ai, chats, wide, onSetup }) {
  const { meta, items, goals } = data;
  const now = today();
  const score = healthScore(items, meta, goals, now);
  const [input, setInput] = useState('');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [sheet, setSheet] = useState('');
  const end = useRef(null);
  const seen = useRef(null);
  const ready = Boolean(ai.key && ai.model);
  const { messages, waiting } = chats;
  const blocked = waiting || chats.status !== 'ready';

  // Follows a conversation as it grows, without jumping when the tab or a chat is opened.
  useEffect(() => {
    const previous = seen.current;
    seen.current = { id: chats.activeId, count: messages.length };
    if (waiting || (previous && previous.id === chats.activeId && messages.length > previous.count)) {
      end.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [chats.activeId, messages.length, waiting]);

  async function send(text) {
    const question = text.trim();
    if (!question || blocked) return;
    if (!ready) return setNeedsSetup(true);
    setInput('');
    const answered = await chats.send(question, {
      key: ai.key, model: ai.model, data: snapshot(items, meta, goals, now),
    });
    // The unanswered question goes back into the field.
    if (!answered) setInput(question);
  }

  return (
    <div className="assistant-view">
      <div className="assistant-side">
      <button className="card hero-card" onClick={() => setSheet('score')}>
        <span>
          <span className="label">● Insights</span>
          <strong className="headline">{score ? score.label : 'Not enough data'}</strong>
          <span className="muted">
            {score?.penalties[0]?.reason}
          </span>
        </span>
        <Score value={score?.value} />
      </button>

      <div className="chat-bar">
        {!wide && (
          <button className="chip" onClick={() => setSheet('chats')} disabled={chats.status !== 'ready'}>
            Chats{chats.chats.length > 0 && ` (${chats.chats.length})`}
          </button>
        )}
        <button className="chip" onClick={() => { chats.select(''); setInput(''); }} disabled={blocked || !chats.activeId}>
          <Icon name="add" size={18} />New chat
        </button>
      </div>
      {chats.status === 'failed' && (
        <>
          <p role="alert">Your chats could not be loaded.</p>
          <button className="button" onClick={chats.load}>Retry</button>
        </>
      )}

      {wide && chats.status === 'ready' && (
        <div className="card chat-panel"><ChatList chats={chats} /></div>
      )}

      <p className="label section-label">Quick questions</p>
      <div className="quick">
        {QUICK.map(([icon, text]) => (
          <button key={text} onClick={() => send(text)} disabled={blocked}><Icon name={icon} size={18} />{text}</button>
        ))}
      </div>
      </div>

      <div className="assistant-main">
      <div className="messages" aria-live="polite">
        {[{ role: 'assistant', content: GREETING }, ...messages].map((m, i) => (
          <div key={`${chats.activeId}-${i}`} className={`message ${m.role}`}>
            {m.role === 'assistant' && <span className="bot"><Icon name="psychology" size={18} /></span>}
            {/* Rendered as text, never as HTML. */}
            <p>{m.content}</p>
          </div>
        ))}
        {waiting && <p className="muted">The assistant is thinking…</p>}
        <div ref={end} />
      </div>

      {(needsSetup || (!ready && ai.status !== 'loading')) && (
        <div className="card center">
          <button className="button primary" onClick={onSetup}>Set up AI</button>
        </div>
      )}
      {chats.error && <p role="alert">{chats.error}</p>}

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <input value={input} maxLength={500} placeholder="Ask the assistant…" aria-label="Question for the assistant"
          onChange={(e) => setInput(e.target.value)} />
        <button className="send" aria-label="Send" disabled={blocked || !input.trim()}>
          <Icon name="arrow_upward" size={20} />
        </button>
      </form>
      </div>
      {sheet === 'chats' && <ChatSheet chats={chats} onClose={() => setSheet('')} />}
      {sheet === 'score' && (
        <Sheet title="How the score works" onClose={() => setSheet('')}>
          {!score ? <p>Not enough data yet.</p>
            : !score.penalties.length ? <p>No points were taken off.</p>
            : <ul className="plain">{score.penalties.map((p) => <li key={p.reason}><span className="grow">{p.reason}</span><strong>−{p.points}</strong></li>)}</ul>}
        </Sheet>
      )}
    </div>
  );
}
