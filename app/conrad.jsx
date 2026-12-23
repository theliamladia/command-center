'use client';
import { useCallback, useEffect, useState } from 'react';

// Liam sends screenshots straight from a phone or Mac, so shrink them before they leave.
export async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  for (const q of [0.85, 0.7, 0.5]) {
    const url = c.toDataURL('image/jpeg', q);
    if (url.length < 900_000) return url;
  }
  throw new Error('That picture is too large.');
}

export function Linked({ text }) {
  return String(text || '').split(/(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])/g).map((p, i) => (i % 2 ? <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p.replace(/^https?:\/\//, '').replace(/^(.{44}).+$/, '$1…')}</a> : p));
}

const DOES = [
  ['Runs the team', 'Sees what Katya, Veruca and Lukas are doing, gives them work, and brings you one answer.'],
  ['Builds', 'Changes this Command Center, your web apps, documents and spreadsheets, then tests and publishes.'],
  ['Runs the schedule', 'Creates and changes your scheduled tasks, and tracks what ran and what failed.'],
  ['Decides what needs you', 'Tells you what matters first and brings a fix or an approval to click.'],
  ['Handles it directly', 'Mail, Teams, Mailchimp, your task list, your Journal, your websites and web research.'],
  ['Protects the operation', 'Nothing goes to another person without your click. He watches keys, access and cost.'],
];

function Workshop() {
  const [on, setOn] = useState(null);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [prompt, setPrompt] = useState('');
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetch('/api/coo', { cache: 'no-store' }).then((r) => r.json()).then((b) => { setOn(Boolean(b.workshop)); setPrompt(b.prompt || ''); }).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  async function save(e) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await fetch('/api/coo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'connect', url, token }) }).catch(() => null);
    const b = r ? await r.json().catch(() => ({})) : { error: 'Could not reach the server.' };
    setBusy(false);
    if (b.error) return setMsg(b.error);
    setToken(''); load();
  }
  if (on === null) return null;
  const form = (
    <form className="ws-form" onSubmit={save}>
      <button className="btn" type="button" disabled={!prompt} onClick={async () => { try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setMsg('Copying is blocked in this browser. Open this page in Chrome or Safari.'); } }}>{copied ? 'Copied' : 'Copy the instructions'}</button>
      <label>Fire URL<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.anthropic.com/v1/…" autoComplete="off" /></label>
      <label>Token<input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="sk-ant-…" autoComplete="off" /></label>
      <button className="btn btn-primary" type="submit" disabled={busy || !url || !token}>{busy ? 'Testing…' : 'Connect'}</button>
      {msg ? <p className="warn">{msg}</p> : null}
    </form>
  );
  return (
    <section className="con-box">
      <h2>Workshop <span className={'ws-dot' + (on ? ' ws-on' : '')}>{on ? 'Connected' : 'Not connected'}</span></h2>
      <p>{on ? 'Where he builds. He starts it himself when a job needs it, and the result lands in the chat.' : 'Where he builds. Until it is connected, he can answer, look things up and prepare approvals, but not build.'}</p>
      {on ? <details><summary>Replace the key</summary>{form}</details> : form}
    </section>
  );
}

export default function ConradPage({ chat }) {
  return (
    <div className="con">
      <div className="con-chat">{chat}</div>
      <aside className="con-side">
        <div className="con-id">
          <img src="/conrad.png" alt="" aria-hidden="true" />
          <div><h1>Conrad</h1><p>Chief Operating Officer</p></div>
        </div>
        <Workshop />
        <section className="con-box">
          <h2>What he does</h2>
          <dl>{DOES.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
        </section>
      </aside>
    </div>
  );
}
