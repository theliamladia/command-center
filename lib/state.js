import { db } from './db';
import { flaggedMail, teamsWaiting } from './graph';
import { repos, openPulls } from './github';
import { MANAGERS, managerFor, managerById, MANAGER_FIRST } from './managers';

async function settle(fn) {
  try {
    const out = await fn();
    return { ok: true, configured: out.configured !== false, items: out.items || [] };
  } catch (err) {
    return { ok: false, configured: true, error: String(err.message || err), items: [] };
  }
}

function taskHealth(task, now, syncedAt = now) {
  if (task.suspension_reason) return { state: 'stuck', note: 'On hold: ' + task.suspension_reason.replace(/_/g, ' ') };
  const status = (task.last_status || '').toLowerCase();
  const inFlight = ['running', 'pending', 'queued', 'starting', 'in progress'];
  if (status && status !== 'succeeded' && !inFlight.includes(status)) {
    return { state: 'failed', note: 'Last run ' + status + (task.failure_reason ? ': ' + task.failure_reason : '') };
  }
  // Missed only if a sync taken well after the scheduled time still showed it
  // as due. Between syncs (nights, weekends) the list is simply old.
  if (task.enabled && task.next_run_at && Date.parse(task.next_run_at) < syncedAt - 20 * 60_000) {
    return { state: 'stuck', note: 'Missed its scheduled time' };
  }
  if (!task.enabled && !task.ended_reason && task.kind === 'One-time' && !task.last_fired_at) {
    return { state: 'stuck', note: 'Paused before it ran' };
  }
  if (!task.enabled) return { state: 'paused', note: task.ended_reason ? 'Ended' : 'Paused' };
  if (inFlight.includes(status)) {
    // The list is a snapshot. A run caught mid-flight by an old sync has most likely finished.
    if (now - syncedAt > 15 * 60_000) return { state: 'checking', note: 'Was running at the last sync. The next sync confirms how it went.' };
    return { state: 'running', note: 'Running now' };
  }
  return { state: 'ok', note: '' };
}

const HOOK_STATE = {
  Notification: 'waiting',
  Stop: 'idle',
  SubagentStop: 'working',
  UserPromptSubmit: 'working',
  SessionStart: 'working',
  PreCompact: 'working',
  SessionEnd: 'ended',
};

export async function loadState() {
  const sql = await db();
  const now = Date.now();

  const [decisionRows, dismissRows, snapRows, runRows, hookRows, activityRows, reportRows, instructionRows, messageRows, mail, teams, code, pulls] =
    await Promise.all([
      sql`SELECT id, title, detail, link, source, ref, created_at FROM decisions
          WHERE done_at IS NULL AND (snoozed_until IS NULL OR snoozed_until < now())
          ORDER BY created_at DESC LIMIT 100`,
      sql`SELECT key FROM dismissals WHERE until IS NULL OR until > now()`,
      sql`SELECT kind, items, updated_at FROM snapshots`,
      sql`SELECT DISTINCT ON (title) title, status, detail, link, created_at FROM events
          WHERE kind = 'run' ORDER BY title, created_at DESC`,
      sql`SELECT DISTINCT ON (ref) ref, source, title, detail, created_at FROM events
          WHERE kind = 'hook' AND created_at > now() - interval '7 days'
          ORDER BY ref, created_at DESC`,
      sql`SELECT id, kind, source, title, detail, status, link, created_at FROM events
          ORDER BY created_at DESC LIMIT 25`,
      sql`SELECT DISTINCT ON (source) source, title, detail, status, created_at FROM events
          WHERE kind = 'report' ORDER BY source, created_at DESC`,
      sql`SELECT id, asked_by, task, question, answer, status, asked_at, answered_at FROM messages
          ORDER BY asked_at DESC LIMIT 15`,
      sql`SELECT id, agent, text, status, result, created_at, done_at FROM instructions
          WHERE status IN ('open', 'in_progress') OR done_at > now() - interval '3 days'
          ORDER BY created_at DESC LIMIT 60`,
      settle(() => flaggedMail(14)),
      settle(() => teamsWaiting(72)),
      settle(() => repos()),
      settle(() => openPulls()),
    ]);

  const dismissed = new Set(dismissRows.map((r) => r.key));
  const snaps = Object.fromEntries(snapRows.map((r) => [r.kind, { items: r.items, updated: r.updated_at }]));
  const lastRun = Object.fromEntries(runRows.map((r) => [r.title, r]));

  // Scheduled tasks: hourly list from Claude, overlaid with the latest per-run report.
  const tasks = (snaps.tasks?.items || []).map((t) => {
    const run = lastRun[t.name];
    const merged = { ...t };
    if (run && (!t.last_fired_at || Date.parse(run.created_at) >= Date.parse(t.last_fired_at))) {
      merged.last_status = run.status === 'needs_you' ? 'needs you' : run.status;
      merged.last_fired_at = run.created_at;
      merged.summary = run.detail;
      merged.run_link = run.link;
    }
    const health = taskHealth(merged, now, snaps.tasks?.updated ? Date.parse(snaps.tasks.updated) : now);
    if (run && run.status === 'needs_you' && health.state === 'ok') {
      health.state = 'failed';
      health.note = 'Needs you';
    }
    return { ...merged, ...health };
  });
  // Tasks that reported a run but are not in the hourly list yet.
  for (const run of runRows) {
    if (!tasks.some((t) => t.name === run.title)) {
      tasks.push({
        id: 'run:' + run.title,
        name: run.title,
        enabled: true,
        last_status: run.status.replace('_', ' '),
        last_fired_at: run.created_at,
        summary: run.detail,
        run_link: run.link,
        state: run.status === 'succeeded' ? 'ok' : 'failed',
        note: run.status === 'succeeded' ? '' : 'Last run ' + run.status.replace('_', ' '),
      });
    }
  }

  const decide = [];
  for (const d of decisionRows) {
    const boss = managerById(d.source) || (d.source === 'run' ? managerFor(d.ref) : null);
    decide.push({
      key: 'd:' + d.id,
      id: Number(d.id),
      avatar: boss?.avatar || null,
      kind: boss ? boss.name : { you: 'You', run: 'Run', 'claude-code': 'Claude Code', claude: 'Claude' }[d.source] || d.source,
      title: d.title,
      quote: d.detail,
      at: d.created_at,
      link: d.link,
      action: d.source === 'claude-code' ? 'Open Claude Code' : d.link ? 'Open' : null,
    });
  }
  for (const t of tasks) {
    if (t.state !== 'failed' && t.state !== 'stuck') continue;
    if (MANAGER_FIRST.includes(t.name)) continue; // its manager decides what reaches Liam
    const key = `task:${t.id}:${t.last_fired_at || t.next_run_at || ''}`;
    if (dismissed.has(key)) continue;
    // A per-run report already made a decision card for this task.
    if (decisionRows.some((d) => d.source === 'run' && d.ref === t.name)) continue;
    const boss = managerFor(t.name);
    decide.push({
      key,
      avatar: boss?.avatar || null,
      kind: boss ? boss.name : 'Run',
      title: boss ? `${t.name}: ${t.note.charAt(0).toLowerCase() + t.note.slice(1)}` : t.name,
      quote: boss ? `${boss.name} is tracking this. Open her card for the full report.` : t.note,
      at: t.last_fired_at || t.next_run_at,
      link: 'https://claude.ai/code',
      action: 'Open Claude Code',
    });
  }
  for (const m of mail.items) if (!dismissed.has(m.key)) decide.push({ ...m, kind: 'Outlook', action: 'Review email' });
  for (const m of teams.items) if (!dismissed.has(m.key)) decide.push({ ...m, kind: 'Teams', action: 'Open in Teams' });
  for (const p of pulls.items) if (!dismissed.has(p.key)) decide.push({ ...p, kind: 'GitHub', action: 'Review PR' });

  const order = { 'Claude Code': 0, Run: 1, You: 2, Claude: 2, Teams: 3, Outlook: 4, GitHub: 5 };
  for (const m of MANAGERS) order[m.name] = 1;
  decide.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || Date.parse(b.at || 0) - Date.parse(a.at || 0));

  const sessions = hookRows
    .map((h) => ({
      id: h.ref,
      project: h.source || 'Claude Code',
      state: HOOK_STATE[h.title] || 'working',
      event: h.title,
      note: h.detail,
      at: h.created_at,
    }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 12);

  const reports = Object.fromEntries(reportRows.map((r) => [r.source, r]));
  const managers = MANAGERS.map((m) => {
    // Switched-off tasks stay hers (so they don't drift into Other agents) but leave her card.
    const team = tasks.filter((t) => m.tasks.includes(t.name) && t.state !== 'paused');
    const open = decide.filter((d) => d.kind === m.name).length;
    const trouble = team.filter((t) => t.state === 'failed' || t.state === 'stuck').length;
    const report = reports[m.id] || null;
    const own = m.run ? tasks.find((t) => t.name === m.run) || null : null;
    let status = report?.status || 'on_track';
    if (open || trouble || (own && (own.state === 'failed' || own.state === 'stuck'))) status = 'needs_you';
    return {
      id: m.id,
      name: m.name,
      title: m.title,
      avatar: m.avatar || null,
      status,
      open,
      team,
      report: report ? { headline: report.title, body: report.detail, status: report.status, at: report.created_at } : null,
      instructions: instructionRows
        .filter((i) => i.agent === m.id)
        .slice(0, 8)
        .map((i) => ({ id: Number(i.id), text: i.text, status: i.status, result: i.result, at: i.created_at, doneAt: i.done_at })),
      run: own
        ? { state: own.state, note: own.note, last: own.last_fired_at || null, lastStatus: own.last_status || '', next: own.enabled ? own.next_run_at || null : null }
        : null,
    };
  });
  const managed = new Set(MANAGERS.flatMap((m) => (m.run ? [...m.tasks, m.run] : m.tasks)));

  return {
    now: new Date(now).toISOString(),
    decide,
    managers,
    messages: messageRows.map((r) => ({ ...r, id: Number(r.id) })),
    tasks: tasks.filter((t) => !managed.has(t.name)),
    tasksSynced: snaps.tasks?.updated || null,
    sessions,
    activity: activityRows,
    artifacts: { items: snaps.artifacts?.items || [], updated: snaps.artifacts?.updated || null },
    chats: { items: snaps.chats?.items || [], updated: snaps.chats?.updated || null },
    code: code.items,
    sources: {
      outlook: { ok: mail.ok, configured: mail.configured, error: mail.error || null, count: mail.items.length },
      teams: { ok: teams.ok, configured: teams.configured, error: teams.error || null, count: teams.items.length },
      github: { ok: code.ok && pulls.ok, configured: code.configured, error: code.error || pulls.error || null },
    },
  };
}

// What a manager reads before writing a report: her team, their recent runs,
// her last reports and what she already raised with you.
export async function loadBrief(agentId) {
  const m = managerById(agentId);
  if (!m) return null;
  const sql = await db();
  const [snap, runs, reports, open, instructions, msgs, chat] = await Promise.all([
    sql`SELECT items, updated_at FROM snapshots WHERE kind = 'tasks'`,
    sql`SELECT title, status, detail, link, created_at FROM events
        WHERE kind = 'run' AND title = ANY(${m.tasks}) AND created_at > now() - interval '7 days'
        ORDER BY created_at DESC LIMIT 40`,
    sql`SELECT title, detail, status, created_at FROM events
        WHERE kind = 'report' AND source = ${m.id} ORDER BY created_at DESC LIMIT 3`,
    sql`SELECT id, title, detail, ref, source, created_at FROM decisions
        WHERE done_at IS NULL AND (source = ${m.id} OR (source = 'run' AND ref = ANY(${m.tasks})))
        ORDER BY created_at DESC`,
    sql`SELECT id, text, status, result, created_at FROM instructions
        WHERE agent = ${m.id} AND status IN ('open', 'in_progress') ORDER BY created_at ASC`,
    sql`SELECT id, asked_by, task, question, answer, status, asked_at, answered_at FROM messages
        WHERE task = ANY(${m.tasks}) AND asked_at > now() - interval '7 days' ORDER BY asked_at DESC LIMIT 20`,
    sql`SELECT role, text, created_at FROM chat WHERE agent = ${m.id} AND created_at > now() - interval '3 days'
        ORDER BY created_at DESC LIMIT 20`,
  ]);
  const now = Date.now();
  const team = (snap[0]?.items || [])
    .filter((t) => m.tasks.includes(t.name))
    .map((t) => ({ ...t, ...taskHealth(t, now, snap[0]?.updated_at ? Date.parse(snap[0].updated_at) : now) }));
  return {
    manager: { id: m.id, name: m.name, title: m.title, tasks: m.tasks },
    tasksSynced: snap[0]?.updated_at || null,
    team,
    runs,
    lastReports: reports,
    // Decide cards on Liam's dashboard that are yours: ones you raised and ones your team's runs raised.
    openDecisions: open.map((d) => ({ ...d, id: Number(d.id) })),
    conversations: msgs.map((r) => ({ ...r, id: Number(r.id) })),
    // Liam's recent chat with this manager (dashboard and notes from his Claude chats). Context, not orders.
    recentChat: chat.reverse().map((r) => ({ from: r.role === 'assistant' ? 'you' : r.role === 'note' ? 'note from Claude chat' : 'Liam', text: r.text, at: r.created_at })),
    // Orders from Liam, typed by him on the dashboard. The only orders the manager takes.
    instructions: instructions.map((i) => ({ id: Number(i.id), text: i.text, status: i.status, result: i.result, created_at: i.created_at })),
  };
}
