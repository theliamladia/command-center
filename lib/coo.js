// Conrad, the COO: his handbook, his jobs, the pictures Liam sends him, and the workshop,
// a Claude Code session that starts on demand for work a chat reply cannot do.
import crypto from 'node:crypto';
import { db, clip } from './db';
import { MANAGERS, managerById } from './managers';

const kv = async (sql, key) => { const [r] = await sql`SELECT value FROM kv WHERE key = ${key}`; return r ? r.value : null; };
const setKv = (sql, key, v) => sql`INSERT INTO kv (key, value) VALUES (${key}, ${v}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;

const secret = () => crypto.createHash('sha256').update('coo:' + process.env.CC_PUSH_KEY).digest();
function enc(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secret(), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}
function dec(blob) {
  const [iv, tag, body] = blob.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', secret(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

export async function getHandbook() {
  return (await kv(await db(), 'coo_handbook')) || '';
}
export async function saveHandbook(text) {
  const t = String(text || '').trim();
  const old = await getHandbook();
  // A much shorter text is almost always a mistake, not an edit.
  if (t.length < 200 || (old && t.length < old.length * 0.6)) return { error: 'That is much shorter than the current handbook. Send the complete text.' };
  if (t.length > 40000) return { error: 'The handbook is limited to 40,000 characters. Tighten it.' };
  const sql = await db();
  if (old) await setKv(sql, 'coo_handbook_prev', old);
  await setKv(sql, 'coo_handbook', t);
  return { ok: true, length: t.length };
}

// ---- workshop ----
// The text Liam pastes when he creates the workshop. Kept in the database: it holds a key.
export async function workshopPrompt() {
  return (await kv(await db(), 'coo_workshop_prompt')) || '';
}
export async function workshopOn() {
  return Boolean(await kv(await db(), 'coo_workshop'));
}
async function fire(text, creds) {
  const { url, token } = creds || JSON.parse(dec(await kv(await db(), 'coo_workshop')));
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01', 'content-type': 'application/json' },
    body: JSON.stringify({ text }), cache: 'no-store',
  });
  if (res.ok) return { ok: true };
  const out = await res.json().catch(() => ({}));
  return { ok: false, reason: `The workshop did not start (${res.status}${out.error?.message ? ': ' + out.error.message : ''}).` };
}
export async function connectWorkshop({ url, token }) {
  const u = String(url || '').trim();
  const t = String(token || '').trim();
  if (!/^https:\/\/api\.anthropic\.com\/v1\/[\w./-]+$/.test(u)) return { error: 'That address does not look right. It starts with https://api.anthropic.com/v1/' };
  if (!/^sk-ant-[\w-]{20,}$/.test(t)) return { error: 'That key does not look right. It starts with sk-ant-' };
  const test = await fire('Connection test.', { url: u, token: t }).catch(() => ({ ok: false, reason: 'Could not reach it.' }));
  if (!test.ok) return { error: test.reason };
  await setKv(await db(), 'coo_workshop', enc(JSON.stringify({ url: u, token: t })));
  return { ok: true };
}

const jobShape = (r) => ({ id: Number(r.id), status: r.status, brief: r.text, result: r.result, at: r.created_at, doneAt: r.done_at });
export async function listJobs(limit = 12) {
  const sql = await db();
  return (await sql`SELECT * FROM instructions WHERE agent = 'conrad' AND (status IN ('open','in_progress') OR created_at > now() - interval '7 days') ORDER BY id DESC LIMIT ${limit}`).map(jobShape);
}
export async function startJob({ title, brief }) {
  const text = clip([String(title || '').trim(), String(brief || '').trim()].filter(Boolean).join('\n\n'), 6000);
  if (!text) return { error: 'A job needs a title and a brief.' };
  const sql = await db();
  const [row] = await sql`INSERT INTO instructions (agent, text) VALUES ('conrad', ${text}) RETURNING id`;
  const id = Number(row.id);
  if (!(await workshopOn())) return { id, started: false, note: 'Saved, not started: the workshop is not connected yet. Liam connects it once, in the Workshop box on your tab. Waiting jobs start then.' };
  const f = await fire(`Job ids to handle: ${id}. Handle only these.`).catch(() => ({ ok: false, reason: 'The workshop did not start.' }));
  return f.ok ? { id, started: true, note: 'The workshop is starting. The result will show in this chat.' } : { id, started: false, note: f.reason };
}
export async function startWaiting() {
  const sql = await db();
  const ids = (await sql`SELECT id FROM instructions WHERE agent = 'conrad' AND status = 'open' ORDER BY id`).map((r) => Number(r.id));
  return ids.length ? fire(`Job ids to handle: ${ids.join(', ')}. Handle only these.`) : { ok: true };
}
export async function updateJob({ id, status, result }) {
  if (!['in_progress', 'done', 'failed', 'declined'].includes(status)) return { error: 'bad status' };
  const sql = await db();
  const res = result ? clip(String(result).replace(/\u2014/g, ', ').trim(), 3500) : null;
  const rows = await sql`UPDATE instructions SET status = ${status}, result = COALESCE(${res}, result), done_at = ${status === 'in_progress' ? null : new Date().toISOString()}
    WHERE id = ${Number(id)} AND agent = 'conrad' AND status IN ('open','in_progress') RETURNING id`;
  if (!rows.length) return { error: 'No open job with that id.' };
  if (status !== 'in_progress') await say(res || (status === 'done' ? 'Done, sir.' : 'That job did not go through, sir.'));
  return { ok: true };
}
export async function say(text) {
  const t = clip(String(text || '').replace(/\u2014/g, ', ').trim(), 4000);
  if (!t) return { error: 'empty' };
  const sql = await db();
  await sql`INSERT INTO chat (agent, role, text) VALUES ('conrad', 'assistant', ${t})`;
  return { ok: true };
}

// ---- pictures ----
export async function saveImages(list) {
  const sql = await db();
  const ids = [];
  for (const x of (Array.isArray(list) ? list : []).slice(0, 4)) {
    const m = String(x || '').match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
    if (!m || m[2].length > 2_000_000) throw new Error('That picture is too large or not a picture.');
    const [r] = await sql`INSERT INTO chat_images (mime, data) VALUES (${m[1]}, ${m[2]}) RETURNING id`;
    ids.push(Number(r.id));
  }
  return ids;
}
export async function getImage(id) {
  const sql = await db();
  const [r] = await sql`SELECT mime, data FROM chat_images WHERE id = ${Number(id) || 0}`;
  return r || null;
}

// The whole operation at a glance.
export async function overview() {
  const sql = await db();
  const [snap, reports, cards, acts, jobs, instr, runs] = await Promise.all([
    sql`SELECT items, updated_at FROM snapshots WHERE kind = 'tasks'`,
    sql`SELECT DISTINCT ON (source) source, title, status, created_at FROM events WHERE kind = 'report' ORDER BY source, created_at DESC`,
    sql`SELECT id, title, detail, source, ref, created_at FROM decisions WHERE done_at IS NULL ORDER BY created_at DESC LIMIT 25`,
    sql`SELECT id, agent, kind, payload, created_at FROM actions WHERE status = 'pending' ORDER BY id`,
    listJobs(8),
    sql`SELECT id, agent, text, status, created_at FROM instructions WHERE agent <> 'conrad' AND status IN ('open','in_progress') ORDER BY id`,
    sql`SELECT title, status, detail, created_at FROM events WHERE kind = 'run' AND created_at > now() - interval '30 hours' ORDER BY created_at DESC LIMIT 20`,
  ]);
  return {
    team: MANAGERS.filter((m) => m.id !== 'conrad').map((m) => {
      const r = reports.find((x) => x.source === m.id);
      return { id: m.id, name: m.name, title: m.title, runs: m.tasks, lastReport: r ? { headline: r.title, status: r.status, at: r.created_at } : null };
    }),
    openCards: cards.map((d) => ({ ...d, id: Number(d.id) })),
    pendingApprovals: acts.map((a) => ({ id: Number(a.id), agent: a.agent, kind: a.kind, what: clip(a.payload, 300) })),
    managersQueued: instr.map((i) => ({ id: Number(i.id), agent: i.agent, text: clip(i.text, 200), status: i.status })),
    myJobs: jobs.map((j) => ({ ...j, brief: clip(j.brief, 200), result: clip(j.result, 400) })),
    recentRuns: runs,
    scheduledTasks: (snap[0]?.items || []).filter((t) => t.enabled).map((t) => ({ name: t.name, next: t.next_run_at, last: t.last_fired_at, status: t.last_status })),
    scheduledTasksSynced: snap[0]?.updated_at || null,
  };
}

// Everything a workshop session needs. liam_said is only what Liam typed himself.
export async function workshopPack(base) {
  const sql = await db();
  const [handbook, jobs, said, chat, ov] = await Promise.all([
    getHandbook(), listJobs(),
    sql`SELECT id, text, images, created_at FROM chat WHERE agent = 'conrad' AND role = 'user' ORDER BY id DESC LIMIT 15`,
    sql`SELECT role, text, created_at FROM chat WHERE agent = 'conrad' ORDER BY id DESC LIMIT 30`,
    overview(),
  ]);
  return {
    now: new Date().toISOString(),
    jobs,
    liam_said: said.reverse().map((r) => ({ at: r.created_at, text: r.text, images: (r.images || []).map((i) => ({ url: `${base}/api/image/${i}` })) })),
    recentChat: chat.reverse().map((r) => ({ from: r.role === 'assistant' ? 'you' : r.role === 'user' ? 'Liam' : r.role, text: r.text, at: r.created_at })),
    overview: ov,
    handbook,
  };
}

export const COO_TOOLS = [
  {
    name: 'start_work',
    description: 'Conrad only. Start real work in your workshop: a full Claude Code session with his repos, scheduled tasks and connectors. Use it for building or changing anything (the Command Center, his web apps, a page, a document, a spreadsheet), changing scheduled tasks, or long research. It runs for minutes, then the result posts here. title: a few plain words. brief: what Liam wants, in full, with every detail and decision from this chat, since the workshop starts fresh. Never add work he did not ask for.',
    input_schema: { type: 'object', properties: { title: { type: 'string' }, brief: { type: 'string' } }, required: ['title', 'brief'] },
  },
  { name: 'work_status', description: 'Conrad only. Your jobs from the last 7 days: waiting, running, done or failed, with results.', input_schema: { type: 'object', properties: {} } },
  {
    name: 'ask_manager',
    description: "Conrad only. Pass something to Katya, Veruca or Lukas and get the answer back. Use it for work in their area, or when you need what they know. message: the request, with the facts. Anything they want to send still needs Liam's click on a card.",
    input_schema: { type: 'object', properties: { manager: { type: 'string', enum: ['katya', 'veruca', 'lukas'] }, message: { type: 'string' } }, required: ['manager', 'message'] },
  },
];
export const isManager = (id) => id !== 'conrad' && Boolean(managerById(id));
