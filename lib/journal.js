// Liam's Journal, kept by Veruca. One page per day (Eastern time):
// "Done" lists what he did (entries plus finished tasks and approved actions, filled in automatically),
// "Notes" holds his own notes. Entries can come from the dashboard, Veruca's chat or the Claude app.
import { db, clip } from './db';
import { label } from './actions';

const TZ = 'America/New_York';

export function today() {
  return new Date().toLocaleDateString('en-CA', { timeZone: TZ });
}
function dayOf(input) {
  const d = String(input || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  if (d === 'yesterday') {
    const t = new Date(Date.now() - 86_400_000);
    return t.toLocaleDateString('en-CA', { timeZone: TZ });
  }
  return today();
}

export async function addEntry({ text, kind = 'did', day, source = 'veruca' }) {
  const t = clip(String(text || '').trim(), 600);
  if (!t) return { error: 'empty entry' };
  const k = kind === 'note' ? 'note' : 'did';
  const d = dayOf(day);
  const sql = await db();
  const [row] = await sql`INSERT INTO journal (day, kind, text, source) VALUES (${d}, ${k}, ${t}, ${clip(source, 20)}) RETURNING id`;
  return { ok: true, id: Number(row.id), day: d, kind: k };
}

export async function removeEntry(id) {
  const sql = await db();
  await sql`DELETE FROM journal WHERE id = ${Number(id)}`;
  return { ok: true };
}

export async function readDay(input) {
  const d = dayOf(input);
  const sql = await db();
  const [entries, tasks, acts] = await Promise.all([
    sql`SELECT id, kind, text, source, created_at FROM journal WHERE day = ${d} ORDER BY created_at`,
    sql`SELECT id, title, area, done_at FROM tasks WHERE status = 'done' AND done_at IS NOT NULL
        AND (done_at AT TIME ZONE ${TZ})::date = ${d}::date ORDER BY done_at`,
    sql`SELECT id, agent, kind, payload, done_at FROM actions WHERE status = 'done' AND done_at IS NOT NULL
        AND (done_at AT TIME ZONE ${TZ})::date = ${d}::date ORDER BY done_at`,
  ]);
  const done = [
    ...entries.filter((e) => e.kind === 'did').map((e) => ({ id: Number(e.id), text: e.text, at: e.created_at, from: e.source })),
    ...tasks.map((t) => ({ id: 'task:' + t.id, text: 'Finished: ' + t.title, at: t.done_at, from: 'task list' })),
    ...acts.map((a) => {
      let p = {};
      try { p = JSON.parse(a.payload); } catch {}
      return { id: 'act:' + a.id, text: label(a.kind, p), at: a.done_at, from: a.agent };
    }),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const notes = entries.filter((e) => e.kind === 'note').map((e) => ({ id: Number(e.id), text: e.text, at: e.created_at, from: e.source }));
  return { day: d, done, notes };
}
