'use client';

import ConradPage, { shrink, Linked } from './conrad';
import KatyaPage, { useCalendar } from './katya';
import { useCallback, useEffect, useRef, useState } from 'react';

const ZONE = 'America/New_York';
const POLL_MS = 10_000;

const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric' });
const longDay = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'long', month: 'long', day: 'numeric' });
const keyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE });

function when(iso, now = Date.now()) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diff = (now - d.getTime()) / 60000;
  if (diff >= 0 && diff < 1) return 'Just now';
  if (diff >= 0 && diff < 60) return Math.round(diff) + 'm ago';
  const today = keyFmt.format(new Date(now));
  const tomorrow = keyFmt.format(new Date(now + 86_400_000));
  const yesterday = keyFmt.format(new Date(now - 86_400_000));
  const k = keyFmt.format(d);
  if (k === today) return 'Today ' + timeFmt.format(d);
  if (k === tomorrow) return 'Tomorrow ' + timeFmt.format(d);
  if (k === yesterday) return 'Yesterday ' + timeFmt.format(d);
  return dayFmt.format(d);
}

function safe(url) {
  return typeof url === 'string' && /^https:\/\//i.test(url) ? url : null;
}

const KIND_ICON = { Outlook: 'O', Teams: 'T', Run: 'R', 'Claude Code': 'C', Claude: 'C', You: 'Y', GitHub: 'G', Katya: 'K', Veruca: 'V', Conrad: 'C', Lukas: 'L' };

function Chip({ tone = 'plain', children }) {
  return (
    <span className={'chip chip-' + tone}>
      <span className="chip-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

function Empty({ children }) {
  return <p className="empty">{children}</p>;
}

function DecisionCard({ item, onAct, busy }) {
  const link = safe(item.link);
  return (
    <article className="card decide-card">
      <header className="card-top">
        {item.avatar ? (
          <img className="src src-img" src={item.avatar} alt="" aria-hidden="true" />
        ) : (
          <span className={'src src-' + item.kind.replace(/\s/g, '')} aria-hidden="true">{KIND_ICON[item.kind] || '•'}</span>
        )}
        <span className="src-name">{item.kind}</span>
        <Chip tone="decide">Decide{item.at ? ' · ' + when(item.at) : ''}</Chip>
      </header>
      <h3 className="card-title">{item.title}</h3>
      {item.from && item.from !== item.title ? <p className="card-from">{item.from}</p> : null}
      {item.quote ? <blockquote className="quote">“{item.quote}”</blockquote> : null}
      <footer className="card-actions">
        {link ? (
          <a className="link" href={link} target="_blank" rel="noreferrer">
            {item.action || 'Open'} ↗
          </a>
        ) : (
          <span />
        )}
        <span className="act-group">
          <button className="btn btn-ghost" disabled={busy} onClick={() => onAct(item.key, 'later')}>Later</button>
          <button className="btn" disabled={busy} onClick={() => onAct(item.key, 'done')}>Done</button>
        </span>
      </footer>
    </article>
  );
}

const TASK_TONE = { ok: 'ok', running: 'run', checking: 'plain', failed: 'bad', stuck: 'warn', paused: 'plain' };

function TaskCard({ task }) {
  const tone = TASK_TONE[task.state] || 'plain';
  let label = 'Ready';
  if (task.state === 'ok' && task.next_run_at) label = 'Ready · ' + when(task.next_run_at);
  if (task.state === 'running') label = 'Running';
  if (task.state === 'checking') label = 'Checking';
  if (task.state === 'failed') label = 'Failed';
  if (task.state === 'stuck') label = 'Stuck';
  if (task.state === 'paused') label = task.note || 'Paused';
  const link = safe(task.run_link) || 'https://claude.ai/code';
  return (
    <article className={'card task-card task-' + task.state}>
      <header className="card-top">
        <span className="src src-Run" aria-hidden="true">R</span>
        <span className="src-name">{task.kind || 'Scheduled'}</span>
        <Chip tone={tone}>{label}</Chip>
      </header>
      <h3 className="card-title">{task.name}</h3>
      <dl className="meta">
        <div>
          <dt>Last run</dt>
          <dd>{task.last_fired_at ? when(task.last_fired_at) + (task.last_status ? ' · ' + String(task.last_status).toLowerCase() : '') : 'Not yet'}</dd>
        </div>
        <div>
          <dt>Next</dt>
          <dd>{task.enabled && task.next_run_at ? when(task.next_run_at) : '—'}</dd>
        </div>
      </dl>
      {task.state !== 'ok' && task.note ? <p className={task.state === 'checking' ? 'note note-quiet' : 'note'}>{task.note}</p> : null}
      {task.summary ? <blockquote className="quote">“{task.summary}”</blockquote> : null}
      <footer className="card-actions">
        <a className="link" href={link} target="_blank" rel="noreferrer">Open run ↗</a>
      </footer>
    </article>
  );
}

const MANAGER_STATUS = {
  on_track: { tone: 'ok', label: 'On track' },
  watching: { tone: 'warn', label: 'Watching' },
  needs_you: { tone: 'decide', label: 'Needs you' },
};

function teamLabel(t, clock) {
  if (t.state === 'ok') return t.enabled && t.next_run_at ? 'Next · ' + when(t.next_run_at, clock) : 'Ready';
  if (t.state === 'failed') return 'Failed';
  if (t.state === 'stuck') return 'Stuck';
  if (t.state === 'running') return 'Running';
  if (t.state === 'checking') return 'Checking';
  return t.note || 'Paused';
}


const TODAY_MARK = { ok: '✓', quiet: '–', miss: '✕', warn: '!' };

function parseReport(body) {
  if (!body) return null;
  try {
    const r = JSON.parse(body);
    if (r && r.v === 2) return r;
  } catch {}
  // Older plain-text reports: HEADING lines with lines under them.
  const out = { v: 0, sections: [] };
  let cur = null;
  for (const raw of String(body).split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[A-Z][A-Z ]{2,}$/.test(line)) {
      cur = { title: line.charAt(0) + line.slice(1).toLowerCase(), items: [] };
      out.sections.push(cur);
    } else {
      if (!cur) { cur = { title: 'Notes', items: [] }; out.sections.push(cur); }
      cur.items.push(line);
    }
  }
  return out;
}

function pct(v) {
  return typeof v === 'number' ? v.toFixed(1) + '%' : '—';
}

function ReportBody({ body }) {
  const r = parseReport(body);
  if (!r) return null;
  if (r.v !== 2) {
    return (
      <div className="rep">
        {r.sections.map((sec, i) => (
          <section key={i} className={'rep-sec' + (/needs/i.test(sec.title) ? ' rep-needs' : '')}>
            <h4 className="rep-h">{sec.title}</h4>
            <ul className="rep-list">{sec.items.map((t, j) => <li key={j}>{t}</li>)}</ul>
          </section>
        ))}
      </div>
    );
  }
  const sent = (r.emails || []).filter((e) => typeof e.open === 'number');
  return (
    <div className="rep">
      {r.needs?.length ? (
        <section className="rep-sec rep-needs">
          <h4 className="rep-h">Needs you</h4>
          <ul className="rep-list">{r.needs.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </section>
      ) : null}
      {r.today?.length ? (
        <section className="rep-sec">
          <h4 className="rep-h">Today</h4>
          <ul className="rep-today">
            {r.today.map((t, i) => (
              <li key={i} className={'rep-t rep-t-' + t.state}>
                <span className="rep-mark" aria-hidden="true">{TODAY_MARK[t.state] || '·'}</span>
                <span className="rep-t-main">
                  <span className="rep-t-task">{t.task}</span>
                  <span className="rep-t-text">{t.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {r.stats?.length ? (
        <section className="rep-sec">
          <div className="rep-stats">
            {r.stats.map((st, i) => (
              <div key={i} className="rep-stat">
                <span className="rep-big">{st.value}</span>
                <span className="rep-stat-l">{st.label}</span>
                {st.note ? <span className="rep-t-text">{st.note}</span> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {r.emails?.length ? (
        <section className="rep-sec">
          <h4 className="rep-h">
            Email series <span className="rep-sub">{sent.length} of {r.emails.length} sent</span>
          </h4>
          <div className="rep-table-wrap">
            <table className="rep-table">
              <thead>
                <tr><th>Email</th><th>Open</th><th>Click</th><th>Responses</th><th>Status</th></tr>
              </thead>
              <tbody>
                {r.emails.map((e, i) => (
                  <tr key={i} className={typeof e.open === 'number' ? '' : 'rep-row-muted'}>
                    <td>{e.email}</td>
                    <td>{pct(e.open)}</td>
                    <td>{pct(e.click)}</td>
                    <td>{typeof e.responses === 'number' ? e.responses + (e.kind ? ' ' + e.kind : '') : '—'}</td>
                    <td>{e.status}{e.date ? ' · ' + e.date : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {r.waitlist ? (
        <section className="rep-sec rep-wait">
          <h4 className="rep-h">Waitlist</h4>
          <p className="rep-wait-line">
            <span className="rep-big">{r.waitlist.total ?? '—'}</span>
            <span className="rep-wait-text">
              signups{typeof r.waitlist.new === 'number' ? ' · ' + (r.waitlist.new ? '+' + r.waitlist.new + ' new' : 'none new') : ''}
              {r.waitlist.latest ? <span className="rep-t-text">Latest: {r.waitlist.latest}</span> : null}
            </span>
          </p>
        </section>
      ) : null}
      {r.watching?.length ? (
        <section className="rep-sec">
          <h4 className="rep-h">Watching</h4>
          <ul className="rep-list">{r.watching.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </section>
      ) : null}
    </div>
  );
}

const INSTR_LABEL = { open: 'Queued', in_progress: 'Working', done: 'Done', failed: 'Failed', declined: 'Declined', cancelled: 'Cancelled' };
const INSTR_TONE = { open: 'plain', in_progress: 'run', done: 'ok', failed: 'bad', declined: 'warn', cancelled: 'plain' };

const ACT_LABEL = { teams: 'Teams message', email_new: 'Email', email_reply: 'Email reply', mc_schedule: 'Schedule in Mailchimp', mc_unschedule: 'Unschedule in Mailchimp', fb_comment: 'Facebook comment' };

function Chat({ m, clock, onChange, team }) {
  const [msgs, setMsgs] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [canTalk, setCanTalk] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef(null);
  const boss = m.id === 'conrad';
  const max = boss ? 8000 : 2000;
  const [pics, setPics] = useState([]);
  const input = useRef(null);
  const file = useRef(null);
  async function addPics(files) {
    const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 4);
    if (!boss || !list.length) return;
    try {
      const next = await Promise.all(list.map(shrink));
      setPics((cur) => [...cur, ...next].slice(0, 4));
    } catch (e) { setErr(String(e.message || 'Could not read that picture.')); }
  }
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight + 2, 180) + 'px';
  }, [text]);
  useEffect(() => {
    setCanTalk(typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition));
    return () => { try { rec.current?.abort(); } catch {} };
  }, []);
  function talk() {
    if (listening) { try { rec.current?.stop(); } catch {} return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const r = new SR();
    r.lang = 'en-US';
    r.interimResults = true;
    r.continuous = true;
    const base = text.trim() ? text.trim() + ' ' : '';
    r.onresult = (e) => {
      let said = '';
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      setText((base + said).replace(/\s+/g, ' ').slice(0, max));
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setErr('Microphone access is off for this site. Allow it in your browser settings.');
      setListening(false);
    };
    r.onend = () => setListening(false);
    rec.current = r;
    setErr(null);
    try { r.start(); setListening(true); } catch { setListening(false); }
  }
  const [actions, setActions] = useState([]);
  const [connected, setConnected] = useState(true);
  const [full, setFull] = useState(false);
  // Natural pacing: new replies wait in a queue, show "typing" from their speaker,
  // then pop in one at a time. Messages already there on first load show at once.
  const seen = useRef(null);
  const [shown, setShown] = useState(() => new Set());
  const [queue, setQueue] = useState([]);
  const [typer, setTyper] = useState(null);
  const fresh = useRef(new Set());
  const box = useRef(null);
  const wrap = useRef(null);
  const apply = (b) => {
    if (b.messages) {
      setMsgs(b.messages);
      if (seen.current === null) {
        seen.current = new Set(b.messages.map((x) => x.id));
        setShown(new Set(b.messages.map((x) => x.id)));
      } else {
        const add = [];
        const wait = [];
        for (const x of b.messages) {
          if (seen.current.has(x.id)) continue;
          seen.current.add(x.id);
          // The real copy of the message Liam just typed replaces the instant one without a second pop.
          if (!(x.role === 'user' && fresh.current.has('tmp'))) fresh.current.add(x.id);
          if (x.role === 'assistant') wait.push(x);
          else add.push(x.id);
        }
        if (add.length) setShown((cur) => new Set([...cur, ...add]));
        if (wait.length) setQueue((cur) => [...cur, ...wait]);
      }
    }
    if (b.actions) setActions(b.actions);
    if (typeof b.connected === 'boolean') setConnected(b.connected);
  };
  const refresh = useCallback(
    () => fetch('/api/chat?agent=' + m.id, { cache: 'no-store' }).then((r) => r.json()).then(apply).catch(() => setMsgs((c) => c || [])),
    [m.id]
  );
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!boss) return undefined; // his jobs finish on their own time, so keep looking
    const t = setInterval(() => { if (!document.hidden) refresh(); }, 6000);
    return () => clearInterval(t);
  }, [boss, refresh]);
  async function act(id, action) {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch('/api/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, action }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setErr(body.error || 'That did not go through');
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  async function actAll(action) {
    if (action === 'confirm' && !window.confirm('Confirm all ' + actions.length + ' items? This sends, schedules or posts each one.')) return;
    setBusy(true);
    setErr(null);
    try {
      for (const a of actions) {
        const res = await fetch('/api/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: a.id, action }) });
        if (!res.ok) { const body = await res.json().catch(() => ({})); setErr(body.error || 'One did not go through'); break; }
      }
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [msgs, busy, actions, full, shown, queue]);
  useEffect(() => {
    if (!full) return undefined;
    const body = document.body;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';
    body.classList.add('chat-full-open');
    const onKey = (e) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    // Keep the input above the iOS keyboard by tracking the visual viewport.
    const vv = window.visualViewport;
    const fit = () => {
      const el = wrap.current;
      if (!el || !vv) return;
      el.style.height = vv.height + 'px';
      el.style.top = vv.offsetTop + 'px';
      if (box.current) box.current.scrollTop = box.current.scrollHeight;
    };
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
    return () => {
      body.style.overflow = prevOverflow;
      body.classList.remove('chat-full-open');
      window.removeEventListener('keydown', onKey);
      if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); }
      if (wrap.current) { wrap.current.style.height = ''; wrap.current.style.top = ''; }
    };
  }, [full]);
  useEffect(() => {
    if (!queue.length) { setTyper(null); return; }
    const next = queue[0];
    setTyper(next.speaker || m.id);
    const ms = Math.min(2400, 650 + String(next.text || '').length * 9);
    const t = setTimeout(() => {
      setShown((cur) => new Set([...cur, next.id]));
      setQueue((cur) => cur.slice(1));
    }, ms);
    return () => clearTimeout(t);
  }, [queue, m.id]);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(refresh, 1500); // team replies land one by one; show each as it arrives
    return () => clearInterval(t);
  }, [busy, refresh]);
  async function submit(e) {
    e.preventDefault();
    const t = text.trim();
    if ((!t && !pics.length) || busy) return;
    const sendPics = pics;
    setPics([]);
    try { rec.current?.stop(); } catch {}
    setBusy(true);
    setErr(null);
    setText('');
    fresh.current.add('tmp');
    setShown((cur) => new Set([...cur, 'tmp']));
    setMsgs((cur) => [...(cur || []), { id: 'tmp', role: 'user', text: t, pics: sendPics, at: new Date().toISOString() }]);
    try {
      const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: m.id, text: t, ...(sendPics.length ? { images: sendPics } : {}) }) });
      const body = await res.json().catch(() => ({}));
      apply(body);
      if (!res.ok) throw new Error(body.error || 'Not sent');
      onChange();
    } catch (e2) {
      setErr(/did not match|JSON|fetch/i.test(String(e2.message)) ? 'The connection dropped. The answer will still show here if it was sent.' : String(e2.message || e2));
    } finally {
      setBusy(false);
    }
  }
  async function cancel(id) {
    await fetch('/api/instruct', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: m.id, action: 'cancel', id }) });
    onChange();
  }
  const recent = (i) => i.doneAt && clock - Date.parse(i.doneAt) < 6 * 3600_000;
  const queued = (m.instructions || []).filter((i) => i.status === 'open' || i.status === 'in_progress' || (['done', 'failed', 'declined'].includes(i.status) && recent(i)));
  const all = msgs || [];
  const list = all.filter((x) => shown.has(x.id) && !(x.id === 'tmp' && all.some((y) => y.id !== 'tmp' && y.role === 'user' && y.text === x.text && Date.parse(y.at) > Date.parse(x.at) - 60_000)));
  return (
    <div className={'chat' + (full ? ' chat-full' : '')} ref={wrap} role={full ? 'dialog' : undefined} aria-modal={full ? 'true' : undefined} aria-label={full ? 'Chat with ' + m.name : undefined}>
      {full ? (
        <div className="chat-full-head">
          {m.avatar ? <img className="chat-full-av" src={m.avatar} alt="" aria-hidden="true" /> : <span className="chat-full-av" aria-hidden="true">{m.name.charAt(0)}</span>}
          <span className="chat-full-name">{m.name}</span>
          <button type="button" className="chat-expand" onClick={() => setFull(false)} aria-label="Close full screen" title="Close full screen">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" /></svg>
          </button>
        </div>
      ) : (
        <button type="button" className="chat-expand chat-expand-float" onClick={() => setFull(true)} aria-label="Open chat full screen" title="Open chat full screen">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
        </button>
      )}
      <div className="chat-thread" ref={box}>
        {msgs === null ? <p className="chat-empty">Loading…</p> : null}
        {msgs && !list.length ? <p className="chat-empty">Message {m.name}. {boss ? 'He answers within a minute.' : (m.id === 'team' ? 'They answer' : m.id === 'lukas' ? 'He answers' : 'She answers') + ' in seconds.'}</p> : null}
        {list.map((x, i) => {
          if (x.role === 'event') return <p key={x.id + '-' + i} className="chat-note">{x.text}</p>;
          if (x.role === 'note') {
            // Notes between a manager's two copies: one quiet line per run of notes, opened on click.
            if (list[i - 1]?.role === 'note') return null;
            let end = i;
            while (list[end + 1]?.role === 'note') end++;
            const notes = list.slice(i, end + 1);
            return (
              <details key={'notes-' + x.id} className="chat-notes">
                <summary>{notes.length === 1 ? '1 note' : notes.length + ' notes'} from the Claude app</summary>
                {notes.map((n) => <p key={n.id}>{n.text.replace(/^From the Claude app:\s*/i, '')}</p>)}
              </details>
            );
          }
          const mine = x.role === 'user';
          const nextSame = list[i + 1] && list[i + 1].role === x.role && list[i + 1].speaker === x.speaker;
          const prevSame = list[i - 1] && list[i - 1].role === x.role && list[i - 1].speaker === x.speaker;
          return (
            <div key={x.id + '-' + i} className={'bubble-row ' + (mine ? 'bubble-me' : 'bubble-her') + (fresh.current.has(x.id) ? ' bubble-pop' : '')}>
              {!mine ? (nextSame ? <span className="bubble-av-gap" /> : <img className="bubble-av" src={team ? team[x.speaker]?.avatar || '' : m.avatar} alt="" aria-hidden="true" />) : null}
              <span className={'bubble' + (nextSame ? '' : ' bubble-tail')}>
                {team && !mine && x.speaker && !prevSame ? <b className="bubble-who">{team[x.speaker]?.name || x.speaker}</b> : null}
                {(x.pics || (x.images || []).map((id) => '/api/image/' + id)).map((src, k) => <a key={k} href={src.startsWith('/') ? src : undefined} target="_blank" rel="noopener noreferrer"><img className="bubble-pic" src={src} alt="Picture you sent" /></a>)}
                <Linked text={x.text} />
              </span>
            </div>
          );
        })}
        {busy || queue.length ? (
          <div className="bubble-row bubble-her bubble-pop" key={'typing-' + (typer || 'x')}>
            {(team ? team[typer]?.avatar : m.avatar) ? <img className="bubble-av" src={team ? team[typer]?.avatar : m.avatar} alt="" aria-hidden="true" /> : <span className="bubble-av-gap" />}
            <span className="bubble bubble-tail typing" aria-label={(team && typer ? team[typer]?.name : m.name) + ' is typing'}><i /><i /><i /></span>
          </div>
        ) : null}
      </div>
      {actions.length ? (
        <details className="acts" open={actions.length <= 2}>
          <summary className="acts-head">
            <span>{actions.length === 1 ? '1 item waiting for you' : actions.length + ' items waiting for you'}</span>
            {actions.length > 1 ? (
              <span className="acts-all">
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={(e) => { e.preventDefault(); actAll('cancel'); }}>Cancel all</button>
                <button type="button" className="btn act-send" disabled={busy} onClick={(e) => { e.preventDefault(); actAll('confirm'); }}>Confirm all</button>
              </span>
            ) : null}
          </summary>
          {actions.map((a) => (
            <div key={a.id} className="act act-row">
              <div className="act-what">
                <p className="act-head">{ACT_LABEL[a.kind] || a.kind}{a.payload.to_name || a.payload.to || a.payload.title ? ' · ' + (a.payload.to_name || a.payload.to || a.payload.title) : ''}</p>
                {a.payload.subject ? <p className="act-sub">{a.payload.subject}</p> : null}
                {a.payload.send_time ? <p className="act-sub">{new Date(a.payload.send_time).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ET</p> : null}
                {a.payload.text || a.payload.body ? <p className="act-body">{a.payload.text || a.payload.body}</p> : null}
              </div>
              <div className="act-btns">
                <button className="btn btn-ghost" disabled={busy} onClick={() => act(a.id, 'cancel')}>Cancel</button>
                <button className="btn act-send" disabled={busy} onClick={() => act(a.id, 'confirm')}>{a.kind.startsWith('mc_') ? 'Confirm' : a.kind === 'fb_comment' ? 'Post' : 'Send'}</button>
              </div>
            </div>
          ))}
        </details>
      ) : null}
      {err ? <p className="warn">{err}</p> : null}
      {!connected ? <a className="chat-connect" href="/api/ms/connect">Connect Microsoft so {m.name} can send and draft ↗</a> : null}
      {pics.length ? (
        <div className="chat-pics">
          {pics.map((p, i) => <button key={i} type="button" aria-label="Remove picture" onClick={() => setPics((c) => c.filter((_, k) => k !== i))}><img src={p} alt="" /><span aria-hidden="true">×</span></button>)}
        </div>
      ) : null}
      <form className="chat-form" onSubmit={submit} onDragOver={(e) => { if (boss) e.preventDefault(); }} onDrop={(e) => { if (boss) { e.preventDefault(); addPics(e.dataTransfer.files); } }}>
        {boss ? (
          <>
            <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { addPics(e.target.files); e.target.value = ''; }} />
            <button className="chat-mic" type="button" aria-label="Add a picture" onClick={() => file.current?.click()}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            </button>
          </>
        ) : null}
        <textarea ref={input} rows={1} className="chat-input" onPaste={(e) => { if (boss && e.clipboardData.files.length) { e.preventDefault(); addPics(e.clipboardData.files); } }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }} value={text} onChange={(e) => setText(e.target.value)} placeholder={listening ? 'Listening…' : 'Message ' + m.name} aria-label={'Message ' + m.name} maxLength={max} enterKeyHint="send" />
        {canTalk ? (
          <button className={'chat-mic' + (listening ? ' chat-mic-on' : '')} type="button" onClick={talk} aria-label={listening ? 'Stop dictation' : 'Dictate a message'} aria-pressed={listening}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>
        ) : null}
        <button className="chat-send" type="submit" disabled={busy || (!text.trim() && !pics.length)} aria-label="Send">↑</button>
      </form>
      {queued.length ? (
        <ul className="chat-queue">
          {queued.map((i) => (
            <li key={i.id}>
              <span>
                {i.status === 'open' ? 'Queued: ' : i.status === 'in_progress' ? 'Working on: ' : ''}
                {i.text.replace(/^From chat: /, '').split('\n')[0]}
                {i.result && i.status !== 'open' ? <em className="chat-result"> {i.result}</em> : null}
              </span>
              {i.status === 'open' ? <button className="btn btn-ghost" onClick={() => cancel(i.id)}>Cancel</button> : <Chip tone={INSTR_TONE[i.status] || 'plain'}>{INSTR_LABEL[i.status] || i.status}</Chip>}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}


function TaskList({ clock }) {
  const [data, setData] = useState(null);
  const [title, setTitle] = useState('');
  const load = useCallback(
    () => fetch('/api/tasks', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setData(d)).catch(() => {}),
    [],
  );
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 5000);
    return () => clearInterval(t);
  }, [load]);
  async function send(payload) {
    await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }).catch(() => {});
    load();
  }
  function add(e) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    setTitle('');
    send({ action: 'add', title: t });
  }
  const open = (data?.tasks || []).filter((t) => t.status === 'open' || t.status === 'active');
  return (
    <details className="manager-team tasklist">
      <summary className="manager-meta">Task list · {data ? open.length + ' open' : 'loading'}</summary>
      <form className="task-add" onSubmit={add}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task" aria-label="Add a task" />
        <button type="submit" className="btn">Add</button>
      </form>
      <ul className="team-list">
        {open.map((t) => (
          <li key={t.id} className="task-row">
            <button type="button" className="task-check" aria-label={'Finish ' + t.title} disabled={t.status === 'active'} onClick={() => send({ id: t.id, action: 'done' })} />
            <span className="task-what">
              <span className="task-title">{t.title}</span>
              <span className="task-sub">
                {[t.area, t.from, t.status === 'active' ? 'timing now' : when(t.receivedAt, clock), t.pendingSync ? 'not on the page yet' : null].filter(Boolean).join(' · ')}
              </span>
            </span>
          </li>
        ))}
        {data && !open.length ? <li className="team-row team-name">Nothing open.</li> : null}
      </ul>
      <p className="manager-meta">
        <a href="#tasks">Open the full list with timers</a>
        {data?.syncedAt ? ' · synced ' + when(data.syncedAt, clock) : ' · not synced yet'}
      </p>
    </details>
  );
}

function Journal({ clock }) {
  const [day, setDay] = useState('');
  const [data, setData] = useState(null);
  const [note, setNote] = useState('');
  const load = useCallback(
    () => fetch('/api/journal' + (day ? '?day=' + day : ''), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setData(d)).catch(() => {}),
    [day],
  );
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 10000);
    return () => clearInterval(t);
  }, [load]);
  function shift(n) {
    const base = new Date((data?.day || new Date().toISOString().slice(0, 10)) + 'T12:00:00');
    base.setDate(base.getDate() + n);
    setDay(base.toISOString().slice(0, 10));
  }
  async function add(e) {
    e.preventDefault();
    const t = note.trim();
    if (!t) return;
    setNote('');
    await fetch('/api/journal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: t, kind: 'note', day: data?.day }) }).catch(() => {});
    load();
  }
  const label = data ? new Date(data.day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  const time = (iso) => new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
  return (
    <details className="manager-team journal">
      <summary className="manager-meta">Journal · {data ? (data.done.length + data.notes.length ? data.done.length + ' done, ' + data.notes.length + ' notes' : 'nothing yet') : 'loading'}</summary>
      <div className="journal-nav">
        <button type="button" className="btn btn-ghost" onClick={() => shift(-1)} aria-label="Previous day">‹</button>
        <span className="journal-day">{label}</span>
        <button type="button" className="btn btn-ghost" onClick={() => shift(1)} aria-label="Next day">›</button>
      </div>
      <p className="journal-h">Done</p>
      <ul className="team-list">
        {(data?.done || []).map((x) => (
          <li key={x.id} className="journal-row"><span className="journal-time">{time(x.at)}</span><span>{x.text}</span></li>
        ))}
        {data && !data.done.length ? <li className="team-row team-name">Nothing logged yet.</li> : null}
      </ul>
      <p className="journal-h">Notes</p>
      <ul className="team-list">
        {(data?.notes || []).map((x) => (
          <li key={x.id} className="journal-row"><span className="journal-time">{time(x.at)}</span><span className="journal-note">{x.text}</span></li>
        ))}
      </ul>
      <form className="task-add" onSubmit={add}>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a journal entry" aria-label="Add a journal entry" />
        <button type="submit" className="btn">Add</button>
      </form>
    </details>
  );
}

function ManagerCard({ m, clock, onChange }) {
  const st = MANAGER_STATUS[m.status] || MANAGER_STATUS.on_track;
  const healthy = m.team.filter((t) => ['ok', 'running', 'checking'].includes(t.state)).length;
  return (
    <article className={'manager manager-' + m.id} id={m.id}>
      <header className="manager-top">
        {m.avatar ? (
          <img className="avatar avatar-img" src={m.avatar} alt="" aria-hidden="true" />
        ) : (
          <span className="avatar" aria-hidden="true">{m.name.charAt(0)}</span>
        )}
        <span className="manager-who">
          <span className="manager-name">{m.name}</span>
          <span className="manager-title">{m.title}</span>
        </span>
        <Chip tone={st.tone}>{st.label}{m.open ? ' · ' + m.open : ''}</Chip>
      </header>
      {m.run ? (
        <dl className="meta manager-run">
          <div>
            <dt>Last report</dt>
            <dd>{m.run.last ? when(m.run.last, clock) + (m.run.lastStatus ? ' · ' + m.run.lastStatus : '') : 'Not yet'}</dd>
          </div>
          <div>
            <dt>Next report</dt>
            <dd>{m.run.next ? when(m.run.next, clock) : '—'}</dd>
          </div>
          {m.run.state === 'failed' || m.run.state === 'stuck' ? (
            <div>
              <dt>Her run</dt>
              <dd className="note">{m.run.note}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {m.report ? (
        <>
          <p className="manager-headline">{m.report.headline}</p>
          {m.report.body ? (
            <details className="manager-report">
              <summary>Full report · {when(m.report.at, clock)}</summary>
              <ReportBody body={m.report.body} />
            </details>
          ) : (
            <p className="manager-meta">Reported {when(m.report.at, clock)}</p>
          )}
        </>
      ) : (
        <p className="manager-headline manager-quiet" hidden={m.id === 'conrad' || m.id === 'lukas'}>No report yet. The first one lands after the next run.</p>
      )}
      {m.id === 'conrad' ? <p className="manager-headline manager-quiet">Runs the operation and builds what you ask for. <a href="#conrad">Open his page</a></p> : null}
      <Chat m={m} clock={clock} onChange={onChange} />
      {m.id === 'veruca' ? <TaskList clock={clock} /> : null}
      {m.id === 'veruca' ? <Journal clock={clock} /> : null}
      <details className="manager-team">
        <summary className="manager-meta">Team · {healthy} of {m.team.length} running clean</summary>
        <ul className="team-list">
          {m.team.map((t) => (
            <li key={t.id} className="team-row">
              <span className="team-name">{t.name}</span>
              <Chip tone={TASK_TONE[t.state] || 'plain'}>{teamLabel(t, clock)}</Chip>
            </li>
          ))}
          {!m.team.length ? <li className="team-row team-name">Team appears after the next hourly sync.</li> : null}
        </ul>
      </details>
    </article>
  );
}

const SESSION_LABEL = { waiting: 'Waiting on you', working: 'Working', idle: 'Finished turn', ended: 'Ended' };
const SESSION_TONE = { waiting: 'decide', working: 'run', idle: 'ok', ended: 'plain' };

function Section({ id, title, sub, right, children }) {
  return (
    <section className="section" id={id}>
      <div className="section-head">
        <div>
          <h2 className="section-title">{title}</h2>
          {sub ? <p className="section-sub">{sub}</p> : null}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function LinkList({ items, empty, render }) {
  if (!items.length) return <Empty>{empty}</Empty>;
  return <ul className="rows">{items.map(render)}</ul>;
}

const TABS = ['dash', 'conrad', 'tasks', 'katya'];
function Tabs({ tab, setTab, openCount, errors }) {
  return (
    <nav className="tabs-top" aria-label="Views">
      <button type="button" className={'tab-top' + (tab === 'dash' ? ' on' : '')} onClick={() => setTab('dash')}>Command Center</button>
      <button type="button" className={'tab-top' + (tab === 'conrad' ? ' on' : '')} onClick={() => setTab('conrad')}>
        <img src="/conrad.png" alt="" aria-hidden="true" className="tab-av" />Conrad
      </button>
      <button type="button" className={'tab-top' + (tab === 'tasks' ? ' on' : '')} onClick={() => setTab('tasks')}>
        <img src="/veruca.png" alt="" aria-hidden="true" className="tab-av" />Veruca's Task List{openCount ? <span className="tab-n">{openCount}</span> : null}
      </button>
      <button type="button" className={'tab-top' + (tab === 'katya' ? ' on' : '')} onClick={() => setTab('katya')}>
        <img src="/katya.png" alt="" aria-hidden="true" className="tab-av" />Katya's Email Calendar{errors ? <span className="tab-n tab-bad" title="Emails with a problem">{errors}</span> : null}
      </button>
    </nav>
  );
}

export default function Dashboard() {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [clock, setClock] = useState(() => Date.now());
  const [tab, setTabState] = useState('dash');
  const [openCount, setOpenCount] = useState(0);
  const setTab = (t) => {
    setTabState(t);
    try { history.replaceState(null, '', t === 'dash' ? location.pathname : '#' + t); } catch {}
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const fromHash = () => { if (TABS.includes(location.hash.slice(1))) setTabState(location.hash.slice(1)); };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    const f = () => fetch('/api/tasks', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setOpenCount(d.tasks.filter((t) => t.status === 'open' || t.status === 'active').length)).catch(() => {});
    const intake = () => fetch('/api/tasks/intake', { method: 'POST' }).then(f).catch(() => {});
    f();
    intake();
    const t = setInterval(f, 30000);
    const n = setInterval(intake, 10 * 60_000);
    return () => { clearInterval(t); clearInterval(n); window.removeEventListener('hashchange', fromHash); };
  }, []);
  const cal = useCalendar();
  const mailErrors = (cal.data?.items || []).filter((i) => i.alert).length;
  const loading = useRef(false);

  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not load');
      setState(body);
      setError(null);
    } catch (err) {
      setError(String(err.message || err));
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    load();
    const poll = setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);
    const tick = setInterval(() => setClock(Date.now()), 30_000);
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [load]);

  async function post(payload) {
    setBusy(true);
    try {
      const res = await fetch('/api/decisions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'That was not saved');
      await load();
      return true;
    } catch (err) {
      setError(String(err.message || err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function act(key, action) {
    setState((s) => (s ? { ...s, decide: s.decide.filter((d) => d.key !== key) } : s));
    await post({ key, action });
  }

  async function add(e) {
    e.preventDefault();
    const title = draft.trim();
    if (!title) return;
    if (await post({ action: 'add', title })) setDraft('');
  }

  const decide = state?.decide || [];
  const tasks = state?.tasks || [];
  const healthy = tasks.filter((t) => ['ok', 'running', 'checking'].includes(t.state)).length;
  const active = tasks.filter((t) => t.state !== 'paused').length;
  const nextTask = tasks
    .filter((t) => t.enabled && t.next_run_at && Date.parse(t.next_run_at) > clock)
    .sort((a, b) => Date.parse(a.next_run_at) - Date.parse(b.next_run_at))[0];
  const waitingSessions = (state?.sessions || []).filter((s) => s.state === 'waiting').length;
  const sources = state?.sources || {};
  const offline = Object.entries(sources).filter(([, s]) => !s.configured || !s.ok);

  if (tab === 'tasks') {
    return (
      <main className="shell shell-page">
        <Tabs tab={tab} setTab={setTab} openCount={openCount} errors={mailErrors} />
        <iframe src="/veruca-tasks" title="Veruca's Task List" className="page-frame" />
      </main>
    );
  }
  if (tab === 'conrad') {
    const me = state?.managers?.find((x) => x.id === 'conrad') || { id: 'conrad', name: 'Conrad', avatar: '/conrad.png' };
    return (
      <main className="shell shell-page">
        <Tabs tab={tab} setTab={setTab} openCount={openCount} errors={mailErrors} />
        <ConradPage chat={<Chat m={me} clock={clock} onChange={load} />} />
      </main>
    );
  }
  if (tab === 'katya') {
    return (
      <main className="shell shell-wide">
        <Tabs tab={tab} setTab={setTab} openCount={openCount} errors={mailErrors} />
        <KatyaPage {...cal} />
      </main>
    );
  }

  return (
    <main className="shell">
      <Tabs tab={tab} setTab={setTab} openCount={openCount} errors={mailErrors} />
      <header className="hero">
        <p className="eyebrow">
          {longDay.format(new Date(clock))} · {timeFmt.format(new Date(clock))}
          <span className={'live' + (error ? ' live-off' : '')}>{error ? 'Offline' : 'Live'}</span>
        </p>
        <h1 className="display">{decide.length ? 'What needs you.' : 'Nothing needs you.'}</h1>
        <p className="lede">
          {state ? (
            <>
              <b>{decide.length}</b> {decide.length === 1 ? 'thing is' : 'things are'} waiting on you.{' '}
              {tasks.length ? (
                <>
                  <b>{healthy}</b> of <b>{active}</b> agents running clean.
                </>
              ) : (
                'Agents appear after the first hourly sync.'
              )}
            </>
          ) : (
            'Loading…'
          )}
        </p>
        <div className="stats">
          <a className="stat" href="#decide">
            <span className="stat-n">{state ? decide.length : '—'}</span>
            <span className="stat-l">Decide</span>
          </a>
          <a className="stat" href="#agents">
            <span className="stat-n">{state ? `${healthy}/${active}` : '—'}</span>
            <span className="stat-l">Agents healthy</span>
          </a>
          <a className="stat" href="#sessions">
            <span className="stat-n">{state ? waitingSessions : '—'}</span>
            <span className="stat-l">Claude Code waiting</span>
          </a>
          <a className="stat stat-wide" href="#agents">
            <span className="stat-n stat-small">{nextTask ? timeFmt.format(new Date(nextTask.next_run_at)) : '—'}</span>
            <span className="stat-l">{nextTask ? 'Next: ' + nextTask.name : 'Next run'}</span>
          </a>
        </div>
        {error ? <p className="warn">{error}</p> : null}
      </header>

      <Section
        id="decide"
        title="Decide"
        sub="Failed or stuck runs, Claude Code waiting on approval, Teams chats waiting on your reply, Outlook flags from the last 14 days, open pull requests, and your own items."
      >
        <form className="add" onSubmit={add}>
          <input
            className="field"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add something to decide"
            aria-label="Add something to decide"
            maxLength={200}
          />
          <button className="btn btn-primary" type="submit" disabled={busy || !draft.trim()}>Add</button>
        </form>
        {!state ? (
          <div className="grid">{[0, 1, 2].map((i) => <div key={i} className="card skeleton" />)}</div>
        ) : decide.length ? (
          <div className="grid">
            {decide.map((item) => (
              <DecisionCard key={item.key} item={item} onAct={act} busy={busy} />
            ))}
          </div>
        ) : (
          <Empty>Clear. Nothing is waiting on you right now.</Empty>
        )}
      </Section>

      {state?.managers?.length ? (
        <Section id="team" title="Your team" sub="Managers who run your scheduled tasks and report to you. You deal with them, not the tasks.">
          <article className="manager manager-team-chat">
            <header className="manager-top">
              <span className="team-avs" aria-hidden="true">
                {state.managers.map((x) => <img key={x.id} className="avatar avatar-img" src={x.avatar} alt="" />)}
              </span>
              <span className="manager-who">
                <span className="manager-name">Team chat</span>
                <span className="manager-title">{state.managers.map((x) => x.name).join(', ')}. Name someone, or say "team" for everyone.</span>
              </span>
            </header>
            <Chat m={{ id: 'team', name: 'the team', avatar: null }} clock={clock} onChange={load} team={Object.fromEntries(state.managers.map((x) => [x.id, x]))} />
          </article>
          <div className="managers">
            {state.managers.map((m) => (
              <ManagerCard key={m.id} m={m} clock={clock} onChange={load} />
            ))}
          </div>
        </Section>
      ) : null}

      <Section
        id="agents"
        title="Other agents"
        sub="Scheduled tasks no manager owns yet. Each run reports here when it finishes; the full list syncs hourly."

        right={state?.tasksSynced ? <Chip>Synced · {when(state.tasksSynced, clock)}</Chip> : null}
      >
        {tasks.length ? (
          <div className="grid">
            {tasks.map((t) => (
              <TaskCard key={t.id} task={t} />
            ))}
          </div>
        ) : (
          <Empty>No scheduled tasks reported yet.</Empty>
        )}
      </Section>

      <Section id="sessions" title="Claude Code" sub="Sessions on your Mac, reported by Claude Code hooks the moment they change.">
        <LinkList
          items={state?.sessions || []}
          empty="No sessions in the last 7 days. Add the hooks to start seeing them."
          render={(s) => (
            <li key={s.id} className="row">
              <span className="row-main">
                <span className="row-title">{s.project}</span>
                {s.note ? <span className="row-sub">{s.note}</span> : null}
              </span>
              <Chip tone={SESSION_TONE[s.state]}>{SESSION_LABEL[s.state] || s.event}</Chip>
              <span className="row-when">{when(s.at, clock)}</span>
            </li>
          )}
        />
      </Section>

      <Section id="conversations" title="Conversations" sub="Questions you or Katya asked your scheduled runs, and their answers.">
        {state?.messages?.length ? (
          <div className="conv-list">
            {state.messages.map((c) => (
              <article key={c.id} className="conv">
                <header className="card-top">
                  <span className="src-name">
                    #{c.id} · {c.asked_by} asked <b className="conv-task">{c.task}</b>
                  </span>
                  <Chip tone={c.status === 'answered' ? 'ok' : c.status === 'unable' ? 'warn' : 'run'}>
                    {c.status === 'asked' ? 'Waiting · ' + when(c.asked_at, clock) : c.status === 'unable' ? 'Could not answer' : 'Answered · ' + when(c.answered_at, clock)}
                  </Chip>
                </header>
                <p className="conv-q">{c.question}</p>
                {c.answer ? <blockquote className="quote conv-a">{c.answer}</blockquote> : null}
              </article>
            ))}
          </div>
        ) : (
          <Empty>No questions yet. In any chat, ask Claude to check with one of your scheduled runs.</Empty>
        )}
      </Section>

      <div className="split">
        <Section
          id="artifacts"
          title="Artifacts"
          right={state?.artifacts?.updated ? <Chip>Synced · {when(state.artifacts.updated, clock)}</Chip> : null}
        >
          <LinkList
            items={(state?.artifacts?.items || []).slice(0, 12)}
            empty="Appears after the first hourly sync."
            render={(a, i) => (
              <li key={(a.url || '') + i} className="row">
                <span className="row-main">
                  <span className="row-title">{a.title}</span>
                  <span className="row-sub">{a.kind}</span>
                </span>
                <span className="row-when">{when(a.updated, clock)}</span>
                {safe(a.url) ? (
                  <a className="link" href={a.url} target="_blank" rel="noreferrer">Open ↗</a>
                ) : null}
              </li>
            )}
          />
        </Section>

        <Section id="chats" title="Chats" right={state?.chats?.updated ? <Chip>Synced · {when(state.chats.updated, clock)}</Chip> : null}>
          <LinkList
            items={(state?.chats?.items || []).slice(0, 12)}
            empty="Appears after the first hourly sync."
            render={(c, i) => (
              <li key={(c.url || '') + i} className="row">
                <span className="row-main">
                  <span className="row-title">{c.title}</span>
                </span>
                <span className="row-when">{when(c.updated, clock)}</span>
                {safe(c.url) ? (
                  <a className="link" href={c.url} target="_blank" rel="noreferrer">Open ↗</a>
                ) : null}
              </li>
            )}
          />
        </Section>
      </div>

      <div className="split">
        <Section id="code" title="Code" sub="Repos by last push, live from GitHub.">
          <LinkList
            items={(state?.code || []).slice(0, 12)}
            empty={sources.github?.configured === false ? 'Add GITHUB_TOKEN to see your repos.' : 'No repos.'}
            render={(r) => (
              <li key={r.full} className="row">
                <span className="row-main">
                  <span className="row-title">{r.name}</span>
                  <span className="row-sub">{r.visibility}</span>
                </span>
                <span className="row-when">{when(r.pushed, clock)}</span>
                <a className="link" href="https://claude.ai/code" target="_blank" rel="noreferrer">Claude Code ↗</a>
                {safe(r.link) ? (
                  <a className="link" href={r.link} target="_blank" rel="noreferrer">GitHub ↗</a>
                ) : null}
              </li>
            )}
          />
        </Section>

        <Section id="activity" title="Activity" sub="Everything Claude has reported, newest first.">
          <LinkList
            items={state?.activity || []}
            empty="Nothing reported yet."
            render={(e) => (
              <li key={e.id} className="row">
                <span className="row-main">
                  <span className="row-title">{e.title}</span>
                  <span className="row-sub">
                    {e.kind === 'hook' ? e.source : e.kind === 'run' ? (e.status || '').replace('_', ' ') : e.detail}
                  </span>
                </span>
                <span className="row-when">{when(e.created_at, clock)}</span>
              </li>
            )}
          />
        </Section>
      </div>

      <footer className="foot">
        {offline.length ? (
          offline.map(([name, s]) => (
            <p key={name} className="foot-line">
              <Chip tone={s.configured ? 'bad' : 'plain'}>{name}</Chip>{' '}
              {s.configured ? s.error : 'Not connected yet. Add its keys in Vercel.'}
            </p>
          ))
        ) : (
          <p className="foot-line">All live sources connected.</p>
        )}
        <p className="foot-line">Updated {state ? when(state.now, clock) : '—'} · refreshes every 20 seconds while open.</p>
      </footer>
    </main>
  );
}
