'use client';
import { useCallback, useEffect, useState } from 'react';

const TZ = 'America/New_York';
const dayKey = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ });
const clockOf = (t) => new Date(t).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const dateOf = (t) => new Date(t).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
const STATE = { launched: 'Launched', sending: 'Sending now', scheduled: 'Scheduled', error: 'Error' };
// Inside one campaign's pill the campaign name is already the color, so show the short part.
const short = (i) => { const m = i.title.match(/-\s+(Email\s*\d+.*)$/i); return m ? i.series.replace(/^FP Prospects\s+/i, '') + ' ' + m[1].replace(/^Email\s*/i, '') : i.title.replace(/\s+\d{2}\.\d{2}\.\d{4}$/, ''); };

function Proof({ i, children, ...p }) {
  return i.proof_link ? <a href={i.proof_link} target="_blank" rel="noopener noreferrer" {...p}>{children}</a> : <span {...p}>{children}</span>;
}

const daysTo = (t) => { const n = Math.round((Date.parse(dayKey(t)) - Date.parse(dayKey(Date.now()))) / 86_400_000); return n <= 0 ? 'a few hours' : n === 1 ? '1 day' : n + ' days'; };

// Opens and closes, and remembers which way he left it on this device.
function Section({ id, title, note, bad, children }) {
  const key = 'kat-closed-' + id;
  const [open, setOpen] = useState(true);
  useEffect(() => { try { if (localStorage.getItem(key)) setOpen(false); } catch {} }, [key]);
  const flip = () => { const o = !open; setOpen(o); try { o ? localStorage.removeItem(key) : localStorage.setItem(key, '1'); } catch {} };
  return (
    <section className="kat-sec">
      <h2 className="kat-h">
        <button type="button" aria-expanded={open} aria-controls={'kat-' + id} onClick={flip}>
          <span className="kat-chev" aria-hidden="true">›</span>{title}<small className={bad ? 'kat-note-bad' : ''}>{note}</small>
        </button>
      </h2>
      <div id={'kat-' + id} hidden={!open}>{children}</div>
    </section>
  );
}

function Rows({ items, color, note }) {
  return (
    <ul className="kat-list">
      {items.map((i) => (
        <li key={i.id} className={i.state === 'error' ? 'kat-bad' : ''}>
          <span className={'kat-st kat-st-' + i.state}>{STATE[i.state]}</span>
          <i className="kat-dot" style={{ background: color(i) }} />
          <span className="kat-what"><Proof i={i}>{i.title}</Proof>{i.subject ? <small className="kat-sub">Subject: {i.subject}</small> : null}<small>{note(i)}</small></span>
          <span className="kat-when">{i.send_time ? dateOf(i.send_time) + ', ' + clockOf(i.send_time) : 'No send time'}</span>
        </li>
      ))}
    </ul>
  );
}

export default function KatyaPage({ data, error, reload }) {
  const today = dayKey(Date.now());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState(false);
  const go = (n) => { const [y, m] = month.split('-').map(Number); setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); };
  const setColor = useCallback(async (series, color) => {
    setPick(null);
    await fetch('/api/calendar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ series, color }) }).catch(() => {});
    reload();
  }, [reload]);
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = first.getUTCDay();
  const size = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((lead + size) / 7) * 7 }, (_, i) => (i < lead || i >= lead + size ? null : `${month}-${String(i - lead + 1).padStart(2, '0')}`));
  const items = (data?.items || []).filter((i) => i.send_time);
  const inMonth = items.filter((i) => dayKey(i.send_time).startsWith(month));
  const byDay = {};
  for (const i of inMonth) (byDay[dayKey(i.send_time)] ||= []).push(i);
  const used = [...new Set(inMonth.map((i) => i.series))];
  const color = (i) => data.colors[i.series];
  const title = first.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  // Errors always show, whichever month is open.
  const errors = (data?.items || []).filter((i) => i.alert && (!i.send_time || !dayKey(i.send_time).startsWith(month)));
  const checks = [...errors, ...inMonth.filter((i) => i.state === 'error'), ...inMonth.filter((i) => ['launched', 'sending'].includes(i.state)).reverse()];
  const upcoming = items.filter((i) => i.state === 'scheduled');
  const problems = checks.filter((i) => i.state === 'error').length;
  const sent = inMonth.filter((i) => i.report).reverse();
  const count = (s) => inMonth.filter((i) => i.state === s).length;
  return (
    <section className="kat">
      <header className="tasks-head">
        <img src="/katya.png" alt="" aria-hidden="true" className="tasks-av kat-av" />
        <div>
          <h1 className="display tasks-title">Katya's Email Calendar</h1>
          <p className="lede">Mailchimp, live. All times Eastern.</p>
        </div>
        <div className="tasks-sync">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={async () => { setBusy(true); await reload(true); setBusy(false); }}>{busy ? 'Checking…' : 'Check now'}</button>
          {data ? <span className="tasks-note">checked {clockOf(data.checked)}</span> : null}
        </div>
      </header>
      {error ? <p className="kat-err" role="alert">Could not read Mailchimp: {error}</p> : null}
      {!data ? (error ? null : <p className="tasks-empty">Loading the calendar…</p>) : (
        <>
          <div className="kat-bar">
            <button type="button" className="btn" aria-label="Previous month" onClick={() => go(-1)}>‹</button>
            <h2 className="kat-month">{title}</h2>
            <button type="button" className="btn" aria-label="Next month" onClick={() => go(1)}>›</button>
            {month !== today.slice(0, 7) ? <button type="button" className="btn btn-ghost" onClick={() => setMonth(today.slice(0, 7))}>Today</button> : null}
            <div className="kat-legend">
              {used.map((s) => (
                <span key={s} className="kat-key">
                  <button type="button" aria-expanded={pick === s} title="Change color" onClick={() => setPick(pick === s ? null : s)}><i style={{ background: data.colors[s] }} />{s}</button>
                  {pick === s ? (
                    <span className="kat-pal">
                      {data.palette.map((c) => <button key={c} type="button" aria-label={'Use color ' + c} className={c === data.colors[s] ? 'on' : ''} style={{ background: c }} onClick={() => setColor(s, c)} />)}
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
          <div className="kat-grid">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="kat-dow">{d}</div>)}
            {cells.map((d, n) => (
              <div key={n} className={'kat-day' + (d ? '' : ' kat-out') + (d === today ? ' kat-today' : '') + (byDay[d] ? ' kat-has' : '')}>
                {d ? <span className="kat-num"><span className="kat-wd">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][n % 7]} </span>{Number(d.slice(8))}</span> : null}
                {(byDay[d] || []).map((i) => (
                  <Proof key={i.id} i={i} className={'kat-pill kat-' + i.state} style={{ '--c': color(i) }} title={`${i.title}\n${i.subject}\n${clockOf(i.send_time)} · ${STATE[i.state]}`}>
                    <b>{short(i)}</b><span>{i.state === 'launched' ? '✓ ' : i.state === 'error' ? '! ' : ''}{clockOf(i.send_time)}</span>
                  </Proof>
                ))}
              </div>
            ))}
          </div>
          {!inMonth.length ? <p className="tasks-empty">Nothing on the calendar for {title}.</p> : null}

          <Section id="upcoming" title="Upcoming" note={upcoming.length ? `${upcoming.length} scheduled, all months` : 'nothing scheduled'}>
            {upcoming.length ? <Rows items={upcoming} color={color} note={(i) => 'In ' + daysTo(i.send_time)} /> : <p className="tasks-empty">Nothing is scheduled in Mailchimp.</p>}
          </Section>

          <Section id="launch" title="Launch check" bad={problems > 0} note={[title, problems ? problems + ' with a problem' : 'no problems', count('launched') + ' launched'].join(' · ')}>
            {checks.length ? <Rows items={checks} color={color} note={(i) => i.note} /> : <p className="tasks-empty">Nothing has been due to go out in {title}{month > today.slice(0, 7) ? ' yet' : ''}.</p>}
          </Section>

          <Section id="reports" title="Reports" note={`${title} · ${sent.length} sent`}>
          {sent.length ? (
            <div className="kat-scroll">
              <table className="kat-table">
                <thead><tr><th>Email</th><th>Sent</th><th>People</th><th>Opened</th><th>Clicked</th><th>Bounced</th><th>Unsubscribed</th></tr></thead>
                <tbody>
                  {sent.map((i) => (
                    <tr key={i.id}>
                      <th scope="row"><i className="kat-dot" style={{ background: color(i) }} /><span><Proof i={i}>{i.title}</Proof>{i.subject ? <small className="kat-sub">Subject: {i.subject}</small> : null}</span></th>
                      <td>{dateOf(i.send_time)}</td>
                      <td>{i.report.sent.toLocaleString('en-US')}</td>
                      <td><b>{i.report.open_rate.toFixed(1)}%</b> <small>{i.report.opened}</small></td>
                      <td><b>{i.report.click_rate.toFixed(1)}%</b> <small>{i.report.clicked}</small></td>
                      <td>{i.report.bounced}</td>
                      <td>{i.report.unsubscribed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="tasks-empty">Nothing has gone out in {title}{month > today.slice(0, 7) ? ' yet' : ''}.</p>}
          {sent.length ? <p className="tasks-note">Opens leave out Apple Mail's automatic ones. Clicks can include email security scanners.</p> : null}
          </Section>
        </>
      )}
    </section>
  );
}

// Loaded once for the whole dashboard, so the tab can show a red count from any screen.
export function useCalendar() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(async (fresh) => {
    try {
      const r = await fetch('/api/calendar' + (fresh === true ? '?fresh' : ''), { cache: 'no-store' });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error || 'error ' + r.status);
      setData(b); setError(null);
      if (b.stale) setTimeout(reload, 15_000);
    } catch (e) { setError(String(e.message || e)); }
  }, []);
  useEffect(() => {
    reload();
    const t = setInterval(() => { if (!document.hidden) reload(); }, 5 * 60_000);
    return () => clearInterval(t);
  }, [reload]);
  return { data, error, reload };
}
