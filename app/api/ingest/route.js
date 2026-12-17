import { NextResponse } from 'next/server';
import { MANAGER_FIRST } from '@/lib/managers';
import { db, clip, safeLink } from '@/lib/db';
import { isPushAllowed } from '@/lib/auth';
import { managerById } from '@/lib/managers';

export const dynamic = 'force-dynamic';

const RUN_STATUS = new Set(['succeeded', 'failed', 'needs_you', 'running']);
const SNAPSHOT_KINDS = new Set(['tasks', 'artifacts', 'chats']);

function bad(message, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

// Claude Code hook payloads arrive as-is from stdin. Only the event name, the
// project folder name and a short notification message are kept. Prompts and
// transcripts are never stored.
async function hook(sql, body) {
  const event = clip(body.hook_event_name, 40);
  const session = clip(body.session_id, 120);
  if (!event || !session) return bad('hook payload needs hook_event_name and session_id');
  const project = clip(String(body.cwd || '').split(/[\\/]/).filter(Boolean).pop() || 'Claude Code', 80);
  const message = event === 'Notification' ? clip(body.message, 300) : null;

  await sql`INSERT INTO events (kind, source, title, detail, ref) VALUES ('hook', ${project}, ${event}, ${message}, ${session})`;

  if (event === 'Notification') {
    const open = await sql`SELECT id FROM decisions WHERE source = 'claude-code' AND ref = ${session} AND done_at IS NULL LIMIT 1`;
    if (open.length) {
      await sql`UPDATE decisions SET detail = ${message}, created_at = now(), snoozed_until = NULL WHERE id = ${open[0].id}`;
    } else {
      await sql`INSERT INTO decisions (title, detail, source, ref) VALUES (${'Claude Code is waiting in ' + project}, ${message}, 'claude-code', ${session})`;
    }
  } else if (['UserPromptSubmit', 'Stop', 'SessionEnd', 'SessionStart'].includes(event)) {
    await sql`UPDATE decisions SET done_at = now() WHERE source = 'claude-code' AND ref = ${session} AND done_at IS NULL`;
  }
  return NextResponse.json({ ok: true });
}

export async function POST(request) {
  if (!isPushAllowed(request)) return bad('unauthorized', 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return bad('body must be JSON');
  }
  if (!body || typeof body !== 'object') return bad('body must be a JSON object');
  const sql = await db();

  if (body.hook_event_name) return hook(sql, body);

  switch (body.type) {
    case 'run': {
      const task = clip(body.task, 200);
      const status = String(body.status || '').toLowerCase();
      if (!task || !RUN_STATUS.has(status)) return bad('run needs task and status (succeeded, failed, needs_you, running)');
      const summary = clip(body.summary, 600);
      const link = safeLink(body.link);
      await sql`INSERT INTO events (kind, source, title, detail, status, link, ref) VALUES ('run', 'scheduled', ${task}, ${summary}, ${status}, ${link}, ${task})`;
      if (MANAGER_FIRST.includes(task)) {
        // Its manager reads the run in her brief and decides what reaches Liam.
      } else if (status === 'failed' || status === 'needs_you') {
        const title = status === 'failed' ? task + ' failed' : task + ' needs you';
        const open = await sql`SELECT id FROM decisions WHERE source = 'run' AND ref = ${task} AND done_at IS NULL LIMIT 1`;
        if (open.length) {
          await sql`UPDATE decisions SET title = ${title}, detail = ${summary}, link = ${link}, created_at = now(), snoozed_until = NULL WHERE id = ${open[0].id}`;
        } else {
          await sql`INSERT INTO decisions (title, detail, link, source, ref) VALUES (${title}, ${summary}, ${link}, 'run', ${task})`;
        }
      } else if (status === 'succeeded') {
        await sql`UPDATE decisions SET done_at = now() WHERE source = 'run' AND ref = ${task} AND done_at IS NULL`;
      }
      return NextResponse.json({ ok: true });
    }
    case 'snapshot': {
      const kind = String(body.kind || '');
      if (!SNAPSHOT_KINDS.has(kind) || !Array.isArray(body.items)) return bad('snapshot needs kind (tasks, artifacts, chats) and items[]');
      const items = body.items.slice(0, 200).map((item) => {
        const out = {};
        for (const [k, v] of Object.entries(item || {}).slice(0, 20)) {
          if (typeof v === 'boolean' || typeof v === 'number' || v === null) out[k] = v;
          else if (k === 'url' || k === 'link') out[k] = safeLink(v);
          else out[k] = clip(v, 400);
        }
        return out;
      });
      await sql`INSERT INTO snapshots (kind, items, updated_at) VALUES (${kind}, ${JSON.stringify(items)}::jsonb, now())
                ON CONFLICT (kind) DO UPDATE SET items = EXCLUDED.items, updated_at = now()`;
      await sql`INSERT INTO events (kind, source, title, detail) VALUES ('sync', 'scheduled', ${'Synced ' + kind}, ${items.length === 1 ? '1 item' : items.length + ' items'})`;
      return NextResponse.json({ ok: true, count: items.length });
    }
    case 'decision': {
      const title = clip(body.title, 200);
      if (!title) return bad('decision needs title');
      const agent = body.agent ? managerById(String(body.agent)) : null;
      if (body.agent && !agent) return bad('unknown agent');
      const source = agent ? agent.id : 'claude';
      const ref = clip(body.ref, 200);
      if (ref) {
        const open = await sql`SELECT id FROM decisions WHERE source = ${source} AND ref = ${ref} AND done_at IS NULL LIMIT 1`;
        if (open.length) {
          await sql`UPDATE decisions SET title = ${title}, detail = ${clip(body.detail, 600)}, link = ${safeLink(body.link)} WHERE id = ${open[0].id}`;
          return NextResponse.json({ ok: true, updated: true });
        }
      }
      await sql`INSERT INTO decisions (title, detail, link, source, ref) VALUES (${title}, ${clip(body.detail, 600)}, ${safeLink(body.link)}, ${source}, ${ref})`;
      return NextResponse.json({ ok: true });
    }
    case 'resolve': {
      const agent = managerById(String(body.agent || ''));
      const ref = clip(body.ref, 200);
      if (!agent || !ref) return bad('resolve needs agent and ref');
      await sql`UPDATE decisions SET done_at = now() WHERE source = ${agent.id} AND ref = ${ref} AND done_at IS NULL`;
      return NextResponse.json({ ok: true });
    }
    case 'instruction': {
      const agent = managerById(String(body.agent || ''));
      // An order Liam gave the manager directly in a chat: log it on her card as already handled.
      if (agent && body.id === undefined && body.text) {
        const st = ['done', 'failed', 'declined'].includes(body.status) ? body.status : 'done';
        const text = clip(String(body.text).trim(), 1000);
        const result = clip(body.result, 600);
        await sql`INSERT INTO instructions (agent, text, status, result, done_at) VALUES (${agent.id}, ${'In chat: ' + text}, ${st}, ${result}, now())`;
        await sql`INSERT INTO events (kind, source, title, detail, status) VALUES ('instruction', ${agent.id}, ${agent.name + ' ' + st + ' (chat)'}, ${result}, ${st})`;
        return NextResponse.json({ ok: true });
      }
      const id = Number(body.id);
      const status = ['done', 'failed', 'declined', 'in_progress'].includes(body.status) ? body.status : null;
      if (!agent || !Number.isInteger(id) || !status) return bad('instruction needs agent, id and status (done, failed, declined, in_progress)');
      const result = clip(body.result, 600);
      if (status === 'in_progress') {
        await sql`UPDATE instructions SET status = 'in_progress', result = ${result} WHERE id = ${id} AND agent = ${agent.id} AND status IN ('open', 'in_progress')`;
      } else {
        await sql`UPDATE instructions SET status = ${status}, result = ${result}, done_at = now() WHERE id = ${id} AND agent = ${agent.id} AND status IN ('open', 'in_progress')`;
      }
      await sql`INSERT INTO events (kind, source, title, detail, status, ref) VALUES ('instruction', ${agent.id}, ${agent.name + ' ' + status.replace('_', ' ')}, ${result}, ${status}, ${String(id)})`;
      // Post the outcome into the manager's dashboard chat, so Liam sees it where he asked.
      if (status !== 'in_progress') {
        const label = status === 'done' ? 'Done' : status === 'failed' ? 'Failed' : 'Declined';
        await sql`INSERT INTO chat (agent, role, text) VALUES (${agent.id}, 'event', ${clip(label + ' (queued item ' + id + '): ' + (result || 'no details given.'), 700)})`;
      }
      return NextResponse.json({ ok: true });
    }
    case 'ask': {
      // A question for a scheduled run. Returns its number for the QUESTION #<id> note.
      const task = clip(body.task, 200);
      const question = clip(String(body.question || '').trim(), 1500);
      const askedBy = clip(body.from || 'Liam', 60);
      if (!task || !question) return bad('ask needs task and question');
      const rows = await sql`INSERT INTO messages (asked_by, task, question) VALUES (${askedBy}, ${task}, ${question}) RETURNING id`;
      const id = Number(rows[0].id);
      await sql`INSERT INTO events (kind, source, title, detail, status, ref) VALUES ('message', ${askedBy}, ${'Asked ' + task}, ${question}, 'asked', ${String(id)})`;
      return NextResponse.json({ ok: true, id });
    }
    case 'answer': {
      const id = Number(body.id);
      const status = body.status === 'unable' ? 'unable' : 'answered';
      const answer = clip(String(body.answer || '').trim(), 2000);
      if (!Number.isInteger(id) || !answer) return bad('answer needs id and answer');
      const rows = await sql`UPDATE messages SET answer = ${answer}, status = ${status}, answered_at = now() WHERE id = ${id} AND status = 'asked' RETURNING task`;
      if (!rows.length) return bad('no open question with that id', 404);
      await sql`INSERT INTO events (kind, source, title, detail, status, ref) VALUES ('message', ${rows[0].task}, ${rows[0].task + ' answered'}, ${answer}, ${status}, ${String(id)})`;
      return NextResponse.json({ ok: true });
    }
    case 'report': {
      const agent = managerById(String(body.agent || ''));
      if (!agent) return bad('report needs a known agent');
      const headline = clip(body.headline, 240);
      if (!headline) return bad('report needs headline');
      const status = ['on_track', 'watching', 'needs_you'].includes(body.status) ? body.status : 'on_track';
      // body is plain text, or a structured report: {needs, today, emails, waitlist, watching}.
      let text = null;
      if (body.body && typeof body.body === 'object') {
        const r = body.body;
        const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
        const str = (v, n = 300) => (v === null || v === undefined ? null : clip(String(v), n));
        const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
        const clean = {
          v: 2,
          needs: list(r.needs, 8).map((x) => str(x)),
          today: list(r.today, 10).map((x) => ({ task: str(x?.task, 80), state: ['ok', 'quiet', 'miss', 'warn'].includes(x?.state) ? x.state : 'ok', text: str(x?.text) })),
          emails: list(r.emails, 20).map((x) => ({ email: str(x?.email, 20), status: str(x?.status, 30), date: str(x?.date, 20), open: num(x?.open), click: num(x?.click), responses: num(x?.responses), kind: str(x?.kind, 20) })),
          waitlist: r.waitlist && typeof r.waitlist === 'object' ? { total: num(r.waitlist.total), new: num(r.waitlist.new), latest: str(r.waitlist.latest, 200) } : null,
          watching: list(r.watching, 8).map((x) => str(x)),
          stats: list(r.stats, 8).map((x) => ({ label: str(x?.label, 40), value: str(x?.value, 30), note: str(x?.note, 120) })),
        };
        text = JSON.stringify(clean);
        if (text.length > 12000) return bad('report body too large');
      } else {
        text = clip(body.body, 6000);
      }
      await sql`INSERT INTO events (kind, source, title, detail, status, ref) VALUES ('report', ${agent.id}, ${headline}, ${text}, ${status}, ${agent.id})`;
      return NextResponse.json({ ok: true });
    }
    default:
      return bad('type must be run, snapshot, decision, resolve, report, instruction, ask or answer');
  }
}
