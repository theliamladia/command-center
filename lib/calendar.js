import { after } from 'next/server';
import { db } from './db';
import { calendarData } from './mailchimp';

// Katya's email calendar: what goes out when, whether each one launched, and how it did.
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const COLORS = ['#6fa8ff', '#74dcb4', '#ff9f6e', '#d69bff', '#ffd166', '#ff7fae', '#5fd4e6', '#a6d95b', '#c9a27e', '#9aa3b5'];

// "FP Prospects Five Pillars - Email 3" belongs to "FP Prospects Five Pillars". New series named this way sort themselves.
export function seriesOf(title) {
  const t = String(title || '').trim();
  const m = t.match(/^(.+?)\s+-\s+Email\s*\d+/i);
  if (m) return m[1];
  if (/^AI Newsletter/i.test(t)) return 'AI Newsletter';
  if (/^(DJ|CRH|DJ\/CRH) Email|^CRH Webinar/i.test(t)) return 'DJ/CRH Emails';
  if (/Agenda|BluePrint|RSVP|PX Recap/i.test(t)) return 'BluePrint and PX';
  if (/\bWC\b/.test(t)) return 'WC';
  return 'Other';
}

const kv = async (sql, key) => { const [r] = await sql`SELECT value FROM kv WHERE key = ${key}`; try { return r ? JSON.parse(r.value) : {}; } catch { return {}; } };
const setKv = (sql, key, v) => sql`INSERT INTO kv (key, value) VALUES (${key}, ${JSON.stringify(v)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;

export async function setColor(series, color) {
  if (!series || !/^#[0-9a-f]{6}$/i.test(String(color))) return { error: 'Pick a color.' };
  const sql = await db();
  const map = await kv(sql, 'mc_colors');
  if (!(series in map)) return { error: 'No campaign with that name.' };
  await setKv(sql, 'mc_colors', { ...map, [series]: color });
  return { ok: true };
}

const LAUNCH_GRACE = 30 * MIN;
function launch(c, now) {
  const at = c.send_time ? Date.parse(c.send_time) : null;
  if (c.status === 'sent') return c.emails_sent > 0 ? ['launched', `Sent to ${c.emails_sent.toLocaleString('en-US')} people`] : ['error', 'Mailchimp marked it sent, but it reached 0 people'];
  if (c.status === 'sending') return at && now - at > 3 * HOUR ? ['error', 'Still sending after 3 hours'] : ['sending', 'Going out now'];
  if (c.status === 'schedule') return at && now - at > LAUNCH_GRACE ? ['error', 'Its send time passed and it did not go out'] : ['scheduled', 'On the schedule'];
  if (c.status === 'paused') return ['error', 'Paused in Mailchimp. It will not go out until someone resumes it'];
  if (/cancel/.test(c.status)) return ['error', 'Canceled while sending'];
  return null; // drafts
}

// Mailchimp takes about 10 seconds to answer, so the last answer is kept and shown at once
// while a new one is fetched behind it.
async function pull(sql) {
  const cache = { at: Date.now(), data: await calendarData() };
  await setKv(sql, 'mc_cache', cache);
  return cache;
}
export async function emailCalendar({ fresh = false } = {}) {
  const now = Date.now();
  const sql = await db();
  let cache = fresh ? null : await kv(sql, 'mc_cache');
  if (!cache?.data) cache = await pull(sql);
  const stale = now - cache.at > 4 * MIN;
  if (stale) after(() => pull(sql).catch(() => {}));
  const { campaigns, reports } = cache.data;
  const [colors, seen] = await Promise.all([kv(sql, 'mc_colors'), kv(sql, 'mc_schedule')]);

  const items = [];
  const drafts = [];
  for (const c of campaigns) {
    const title = c.settings?.title || c.settings?.subject_line || 'Untitled';
    const base = { id: c.id, title, subject: c.settings?.subject_line || '', series: seriesOf(title), audience: c.recipients?.list_name || '', people: c.recipients?.recipient_count || 0, send_time: c.send_time || null, proof_link: `https://us5.admin.mailchimp.com/campaigns/show-email?id=${c.web_id}` };
    const l = launch(c, now);
    if (!l) { drafts.push(base); continue; }
    const r = reports[c.id];
    items.push({ ...base, state: l[0], note: l[1], report: c.status === 'sent' && r ? {
      sent: r.emails_sent, open_rate: Math.round((r.opens?.proxy_excluded_open_rate ?? r.opens?.open_rate ?? 0) * 1000) / 10, opened: r.opens?.proxy_excluded_unique_opens ?? r.opens?.unique_opens ?? 0,
      click_rate: Math.round((r.clicks?.click_rate || 0) * 1000) / 10, clicked: r.clicks?.unique_subscriber_clicks ?? 0,
      bounced: (r.bounces?.hard_bounces || 0) + (r.bounces?.soft_bounces || 0) + (r.bounces?.syntax_errors || 0), unsubscribed: r.unsubscribed || 0, spam: r.abuse_reports || 0,
    } : null });
  }

  // An email that was scheduled and then fell back to a draft, or vanished, leaves no trace in
  // Mailchimp. Remember what was scheduled so it shows here as an error instead of disappearing.
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const draftById = Object.fromEntries(drafts.map((d) => [d.id, d]));
  const next = {};
  for (const i of items) if (i.state === 'scheduled') next[i.id] = { title: i.title, send_time: i.send_time, proof_link: i.proof_link };
  for (const [id, s] of Object.entries(seen)) {
    if (byId[id] || now - Date.parse(s.send_time) > 14 * DAY) continue;
    next[id] = s;
    const passed = Date.parse(s.send_time) < now;
    const why = draftById[id] ? 'it was taken off the schedule and is a draft again' : 'it is no longer in Mailchimp';
    items.push({ id, title: s.title, subject: draftById[id]?.subject || '', series: seriesOf(s.title), audience: draftById[id]?.audience || '', people: 0, send_time: s.send_time, proof_link: draftById[id] ? s.proof_link : null, state: 'error', note: (passed ? 'Did not go out: ' : 'Will not go out: ') + why, report: null });
  }
  if (JSON.stringify(next) !== JSON.stringify(seen)) await setKv(sql, 'mc_schedule', next);

  items.sort((a, b) => String(a.send_time).localeCompare(String(b.send_time)));
  // Old leftovers (an email paused months ago) stay in their own month and do not nag.
  for (const i of items) i.alert = i.state === 'error' && (!i.send_time || Date.parse(i.send_time) > now - 30 * DAY);
  const names = [...new Set(items.map((i) => i.series))];
  const map = { ...colors };
  for (const n of names) if (!map[n]) map[n] = n === 'Other' ? '#9aa3b5' : COLORS.find((c) => !Object.values(map).includes(c)) || COLORS[Object.keys(map).length % COLORS.length];
  if (JSON.stringify(map) !== JSON.stringify(colors)) await setKv(sql, 'mc_colors', map);
  return { items, colors: Object.fromEntries(names.map((n) => [n, map[n]])), palette: COLORS, checked: new Date(cache.at).toISOString(), stale };
}

// The short version for Katya: problems, the next two weeks, and the last two weeks of results.
export async function calendarBrief() {
  const { items, checked } = await emailCalendar({ fresh: true });
  const now = Date.now();
  const et = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
  const slim = (i) => ({ title: i.title, campaign: i.series, when: i.send_time ? et(i.send_time) : null, state: i.state, note: i.note, proof_link: i.proof_link, ...(i.report || {}) });
  const t = (i) => Date.parse(i.send_time || 0);
  return {
    checked,
    did_not_launch: items.filter((i) => i.state === 'error' && (!i.send_time || t(i) > now - 14 * DAY)).map(slim),
    going_out_next_21_days: items.filter((i) => i.state === 'scheduled' && t(i) < now + 21 * DAY).map(slim),
    scheduled_later: items.filter((i) => i.state === 'scheduled' && t(i) >= now + 21 * DAY).length,
    sent_last_14_days: items.filter((i) => ['launched', 'sending'].includes(i.state) && t(i) > now - 14 * DAY).map(slim),
    note: 'Open rates leave out automatic opens by Apple Mail. Click rates can include security scanners.',
  };
}
