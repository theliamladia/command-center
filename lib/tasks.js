import { randomBytes } from 'node:crypto';
import { db, clip, safeLink } from './db';

// Veruca's Task List, mirrored from her Claude page. Changes made here are marked
// dirty until a Claude run copies them to the page and reports back.
const AREAS = ['Firm', 'Freedom Practice', 'Other'];
const area = (v) => (AREAS.includes(v) ? v : 'Firm');

function shape(r) {
  return {
    id: r.id, title: r.title, detail: r.detail || '', area: r.area, source: r.source, from: r.from_name || '',
    link: r.link || '', status: r.status, receivedAt: r.received_at, doneAt: r.done_at,
    totalMs: Number(r.total_ms || 0), pendingSync: !!r.dirty,
  };
}

export async function listTasks() {
  const sql = await db();
  const rows = await sql`SELECT * FROM tasks WHERE status IN ('open','active')
    OR (status = 'done' AND done_at > now() - interval '2 days') ORDER BY received_at DESC LIMIT 200`;
  return rows.map(shape);
}

export async function addTask({ title, detail, area: a }, by = 'veruca') {
  const t = clip(String(title || '').trim(), 120);
  if (!t) return { error: 'A task needs a title.' };
  const sql = await db();
  const id = 'v' + randomBytes(8).toString('hex');
  await sql`INSERT INTO tasks (id, title, detail, area, source, from_name, status, dirty, is_new)
    VALUES (${id}, ${t}, ${clip(String(detail || ''), 300)}, ${area(a)}, ${by === 'veruca' ? 'veruca' : 'manual'}, ${by === 'veruca' ? 'Veruca' : 'Me'}, 'open', true, true)`;
  return { added: t, id };
}

export async function changeTask(id, action, fields = {}) {
  const sql = await db();
  const [row] = await sql`SELECT * FROM tasks WHERE id = ${String(id)}`;
  if (!row) return { error: 'No task with that id.' };
  if (row.status === 'active') return { error: 'Liam is timing that task right now on the task list page. Leave it until he pauses or finishes it.' };
  if (action === 'done' || action === 'dismiss') {
    await sql`UPDATE tasks SET status = ${action === 'done' ? 'done' : 'dismissed'}, done_at = now(), dirty = true, updated_at = now() WHERE id = ${row.id}`;
  } else if (action === 'reopen') {
    await sql`UPDATE tasks SET status = 'open', done_at = NULL, dirty = true, updated_at = now() WHERE id = ${row.id}`;
  } else if (action === 'edit') {
    const title = clip(String(fields.title || row.title).trim(), 120) || row.title;
    const detail = fields.detail === undefined ? row.detail : clip(String(fields.detail), 300);
    await sql`UPDATE tasks SET title = ${title}, detail = ${detail}, area = ${fields.area ? area(fields.area) : row.area}, dirty = true, updated_at = now() WHERE id = ${row.id}`;
  } else return { error: 'Unknown action.' };
  return { ok: true, task: row.title, action };
}

// What a Claude run must copy to the page.
export async function dirtyTasks() {
  const sql = await db();
  const rows = await sql`SELECT * FROM tasks WHERE dirty ORDER BY updated_at`;
  return rows.map((r) => ({ ...shape(r), isNew: !!r.is_new, createdAt: r.received_at }));
}

// A Claude run reports the page's tasks and which changes it copied over.
export async function syncTasks({ tasks = [], applied = [], complete = false }) {
  const sql = await db();
  const ids = applied.map(String);
  if (ids.length) await sql`UPDATE tasks SET dirty = false, is_new = false WHERE id = ANY(${ids})`;
  let n = 0;
  for (const t of tasks.slice(0, 500)) {
    const id = String(t.id || '');
    const title = clip(String(t.title || '').trim(), 120);
    if (!id || !title) continue;
    const st = ['open', 'active', 'done', 'dismissed'].includes(t.status) ? t.status : 'open';
    const rec = Date.parse(t.receivedAt || t.createdAt || '') ? new Date(t.receivedAt || t.createdAt).toISOString() : new Date().toISOString();
    const done = Date.parse(t.doneAt || '') ? new Date(t.doneAt).toISOString() : null;
    await sql`INSERT INTO tasks (id, title, detail, area, source, from_name, link, status, received_at, done_at, total_ms, dirty, is_new)
      VALUES (${id}, ${title}, ${clip(String(t.detail || ''), 300)}, ${area(t.area)}, ${clip(String(t.source || 'manual'), 20)}, ${clip(String(t.from || ''), 120)}, ${safeLink(t.link)}, ${st}, ${rec}, ${done}, ${Math.max(0, Number(t.totalMs) || 0)}, false, false)
      ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, detail = EXCLUDED.detail, area = EXCLUDED.area, source = EXCLUDED.source,
        from_name = EXCLUDED.from_name, link = EXCLUDED.link, status = EXCLUDED.status, received_at = EXCLUDED.received_at,
        done_at = EXCLUDED.done_at, total_ms = EXCLUDED.total_ms, updated_at = now()
      WHERE NOT tasks.dirty`;
    n++;
  }
  if (complete) {
    const keep = tasks.map((t) => String(t.id || ''));
    await sql`DELETE FROM tasks WHERE NOT dirty AND NOT (id = ANY(${keep}))`;
  }
  await sql`INSERT INTO kv (key, value) VALUES ('tasks_synced', ${new Date().toISOString()})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
  return { ok: true, received: n, applied: ids.length };
}

export async function lastSync() {
  const sql = await db();
  const [r] = await sql`SELECT value FROM kv WHERE key = 'tasks_synced'`;
  return r ? r.value : null;
}
