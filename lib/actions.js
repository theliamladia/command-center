// Actions a manager proposes in chat. Anything that reaches another person or
// changes Mailchimp waits here until Liam clicks Send on the dashboard.
import { db, clip } from './db';
import { sendTeams, sendNew, sendReply } from './msuser';
import { schedule, unschedule } from './mailchimp';
import { commentOnPost } from './meta';

export const KINDS = ['teams', 'email_new', 'email_reply', 'mc_schedule', 'mc_unschedule', 'fb_comment'];

export async function propose(agent, kind, payload) {
  if (!KINDS.includes(kind)) return { error: 'unknown kind' };
  const p = payload || {};
  if (kind === 'teams' && !(p.text && (p.user_id || p.chat_id))) return { error: 'teams needs text and user_id or chat_id (use find_teams_target)' };
  if (kind === 'email_new' && !(p.to && p.body)) return { error: 'email_new needs to and body' };
  if (kind === 'email_reply' && !(p.reply_to_id && p.body)) return { error: 'email_reply needs reply_to_id and body' };
  if (kind === 'mc_schedule' && !(p.campaign_id && p.send_time)) return { error: 'mc_schedule needs campaign_id and send_time' };
  if (kind === 'mc_unschedule' && !p.campaign_id) return { error: 'mc_unschedule needs campaign_id' };
  if (kind === 'fb_comment' && !(p.post_id && p.text)) return { error: 'fb_comment needs post_id (from fb_recent_posts) and text' };
  const sql = await db();
  const [row] = await sql`INSERT INTO actions (agent, kind, payload) VALUES (${agent}, ${kind}, ${clip(JSON.stringify(p), 8000)}) RETURNING id`;
  return { pending: Number(row.id), note: 'Liam now sees a card with Send and Cancel. Nothing happens until he clicks Send. Tell him to check the card.' };
}

export async function pending(agent) {
  const sql = await db();
  const rows = await sql`SELECT id, kind, payload, created_at FROM actions WHERE agent = ${agent} AND status = 'pending' ORDER BY id ASC`;
  return rows.map((r) => ({ id: Number(r.id), kind: r.kind, payload: JSON.parse(r.payload), at: r.created_at }));
}

export async function pendingAll() {
  const sql = await db();
  const rows = await sql`SELECT id, agent, kind, payload, created_at FROM actions WHERE status = 'pending' ORDER BY id ASC`;
  return rows.map((r) => ({ id: Number(r.id), agent: r.agent, kind: r.kind, payload: JSON.parse(r.payload), at: r.created_at }));
}

export function label(kind, p) {
  if (kind === 'teams') return `Teams message to ${p.to_name || 'chat'}`;
  if (kind === 'email_new') return `Email to ${p.to}`;
  if (kind === 'email_reply') return `Reply to ${p.to_name || 'email'}`;
  if (kind === 'fb_comment') return `Facebook comment on ${p.title || 'post'}`;
  if (kind === 'mc_schedule') return `Scheduled ${p.title || 'campaign'} for ${p.send_time}`;
  return `Unscheduled ${p.title || 'campaign'}`;
}

export async function resolve(id, confirm) {
  const sql = await db();
  const rows = await sql`UPDATE actions SET status = ${confirm ? 'running' : 'cancelled'}, done_at = now() WHERE id = ${id} AND status = 'pending' RETURNING agent, kind, payload`;
  if (!rows.length) return { error: 'That action is no longer pending.' };
  const { agent, kind } = rows[0];
  const p = JSON.parse(rows[0].payload);
  if (!confirm) {
    await sql`INSERT INTO chat (agent, role, text) VALUES (${agent}, 'event', ${'Cancelled by Liam: ' + label(kind, p)})`;
    return { ok: true };
  }
  try {
    if (kind === 'teams') await sendTeams(p.chat_id ? { chatId: p.chat_id } : { userId: p.user_id }, p.text, agent);
    else if (kind === 'email_new') await sendNew(p, agent);
    else if (kind === 'email_reply') await sendReply({ replyToId: p.reply_to_id, body: p.body }, agent);
    else if (kind === 'mc_schedule') await schedule(p.campaign_id, p.send_time);
    else if (kind === 'mc_unschedule') await unschedule(p.campaign_id);
    else if (kind === 'fb_comment') {
      await commentOnPost(p.post_id, p.text);
      // The link comment was what the Daily FELP Post card was waiting for.
      await sql`UPDATE decisions SET done_at = now() WHERE source = 'run' AND ref = 'Daily FELP Post' AND done_at IS NULL`;
    }
    await sql`UPDATE actions SET status = 'done' WHERE id = ${id}`;
    await sql`INSERT INTO chat (agent, role, text) VALUES (${agent}, 'event', ${'Done, approved by Liam: ' + label(kind, p)})`;
    return { ok: true };
  } catch (e) {
    const msg = String(e.message || e);
    await sql`UPDATE actions SET status = 'failed', result = ${clip(msg, 500)} WHERE id = ${id}`;
    await sql`INSERT INTO chat (agent, role, text) VALUES (${agent}, 'event', ${'Failed: ' + label(kind, p) + '. ' + clip(msg, 200)})`;
    return { error: msg };
  }
}
