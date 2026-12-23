// Microsoft Graph as Liam himself (delegated sign-in, see msuser.js).
// Reads only his own mailbox and chats, plus basic profiles to find colleagues.
// No app-only (firm-wide) permission is used.
import { graphGet, connected } from './msuser';

let myId = null;

function configured() {
  const { MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET } = process.env;
  return Boolean(MS_TENANT_ID && MS_CLIENT_ID && MS_CLIENT_SECRET);
}

async function ready() {
  return configured() && (await connected().catch(() => false));
}

const graph = (path) => graphGet(path);

function plain(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export async function flaggedMail(days = 14) {
  if (!(await ready())) return { configured: false, items: [] };
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const filter = encodeURIComponent(`receivedDateTime ge ${since} and flag/flagStatus eq 'flagged'`);
  const body = await graph(
    `/me/messages?$filter=${filter}&$orderby=receivedDateTime%20desc&$top=25` +
      `&$select=id,subject,from,receivedDateTime,webLink,bodyPreview`
  );
  return {
    configured: true,
    items: (body.value || []).map((m) => ({
      key: 'mail:' + m.id,
      title: m.subject || '(no subject)',
      from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || '',
      quote: plain(m.bodyPreview).slice(0, 220),
      at: m.receivedDateTime,
      link: m.webLink,
    })),
  };
}

// Chats where the newest message is from someone else: they are waiting on you.
// Direct messages always count; group chats only when the message names you.
export async function teamsWaiting(hours = 72) {
  if (!(await ready())) return { configured: false, items: [] };
  if (!myId) myId = (await graph(`/me?$select=id`)).id;
  const ignore = (process.env.CC_TEAMS_IGNORE || 'Taylor_AI')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const names = (process.env.CC_TEAMS_NAMES || 'Liam')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const body = await graph(`/me/chats?$expand=lastMessagePreview&$top=50`);
  const since = Date.now() - hours * 3_600_000;
  const items = [];
  for (const chat of body.value || []) {
    const last = chat.lastMessagePreview;
    if (!last || last.isDeleted || last.messageType !== 'message') continue;
    const at = Date.parse(last.createdDateTime);
    if (!at || at < since) continue;
    const fromUser = last.from?.user;
    if (!fromUser || fromUser.id === myId) continue; // bots and your own messages
    const name = fromUser.displayName || 'Someone';
    if (ignore.includes(name.toLowerCase())) continue;
    const text = plain(last.body?.content);
    if (!text) continue;
    // Group chats are mostly team chatter and automated posts. Keep them only
    // when the last message names you (CC_TEAMS_NAMES, default "Liam").
    if (chat.chatType !== 'oneOnOne' && !names.some((n) => text.toLowerCase().includes(n))) continue;
    items.push({
      key: `teams:${chat.id}:${last.id}`,
      chat: chat.id,
      title: chat.topic || name,
      from: name,
      quote: text.slice(0, 220),
      at: last.createdDateTime,
      link: chat.webUrl,
    });
  }
  items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { configured: true, items };
}

// For the manager chat. Read only.
export async function searchMail(query = '', days = 7) {
  if (!(await ready())) throw new Error('Microsoft is not connected. Click Connect Microsoft on the dashboard.');
  const sel = '&$select=id,subject,from,receivedDateTime,bodyPreview,isRead,flag,isDraft';
  let body;
  if (query) {
    const q = encodeURIComponent('"' + String(query).replace(/"/g, '') + '"');
    body = await graph(`/me/messages?$search=${q}&$top=40` + sel);
    body.value = (body.value || []).sort((a, b) => Date.parse(b.receivedDateTime || 0) - Date.parse(a.receivedDateTime || 0)).slice(0, 15);
  } else {
    const since = new Date(Date.now() - Math.min(Number(days) || 7, 30) * 86_400_000).toISOString();
    const filter = encodeURIComponent(`receivedDateTime ge ${since}`);
    body = await graph(`/me/messages?$filter=${filter}&$orderby=receivedDateTime%20desc&$top=25` + sel);
  }
  return (body.value || []).filter((m) => !m.isDraft && m.from?.emailAddress && m.receivedDateTime).map((m) => ({
    id: m.id,
    subject: m.subject || '(no subject)',
    from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || '',
    at: m.receivedDateTime,
    unread: !m.isRead,
    flagged: m.flag?.flagStatus === 'flagged',
    preview: plain(m.bodyPreview).slice(0, 200),
  }));
}

export async function readMail(id) {
  if (!(await ready())) throw new Error('Microsoft is not connected. Click Connect Microsoft on the dashboard.');
  const m = await graph(`/me/messages/${encodeURIComponent(id)}?$select=subject,from,toRecipients,receivedDateTime,body,webLink`);
  return {
    subject: m.subject,
    from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || '',
    to: (m.toRecipients || []).map((r) => r.emailAddress?.address).join(', '),
    at: m.receivedDateTime,
    link: m.webLink,
    text: plain(m.body?.content).slice(0, 4000),
  };
}

// Find who or which chat a Teams message should go to. Read only.
export async function findTeamsTarget(query) {
  if (!(await ready())) throw new Error('Microsoft is not connected. Click Connect Microsoft on the dashboard.');
  const q = String(query || '').replace(/'/g, "''").trim();
  if (!q) return { people: [], chats: [] };
  const f = encodeURIComponent(`startswith(displayName,'${q}') or startswith(givenName,'${q}') or startswith(surname,'${q}') or startswith(mail,'${q}')`);
  const [people, chats] = await Promise.all([
    graph(`/users?$filter=${f}&$select=id,displayName,mail&$top=8`).catch(() => ({ value: [] })),
    graph(`/me/chats?$top=50`).catch(() => ({ value: [] })),
  ]);
  return {
    people: (people.value || []).filter((u) => u.mail).map((u) => ({ user_id: u.id, name: u.displayName, email: u.mail })),
    chats: (chats.value || []).filter((c) => c.topic && c.topic.toLowerCase().includes(q.toLowerCase())).map((c) => ({ chat_id: c.id, topic: c.topic })),
  };
}

// New inbox mail since a time, newest first (for task intake).
export async function inboxSince(sinceIso, top = 50) {
  if (!(await ready())) throw new Error('Microsoft is not connected');
  const q = `/me/mailFolders/inbox/messages?$top=${top}&$orderby=receivedDateTime desc&$filter=receivedDateTime ge ${encodeURIComponent(sinceIso)}&$select=id,subject,from,receivedDateTime,bodyPreview,webLink,toRecipients`;
  const body = await graph(q);
  return (body.value || []).map((m) => ({
    id: m.id,
    subject: m.subject || '',
    from: m.from?.emailAddress?.name || '',
    addr: (m.from?.emailAddress?.address || '').toLowerCase(),
    to: (m.toRecipients || []).map((r) => r.emailAddress?.address).join(', '),
    text: String(m.bodyPreview || '').slice(0, 500),
    at: m.receivedDateTime,
    link: m.webLink || '',
  }));
}

// Every chat message sent to Liam since a time (for task intake). Reads each chat
// that moved, not just its last message, and keeps Taylor_AI, like the task list page.
export async function teamsSince(sinceIso) {
  if (!(await ready())) throw new Error('Microsoft is not connected');
  if (!myId) myId = (await graph(`/me?$select=id`)).id;
  const since = Date.parse(sinceIso);
  const body = await graph(`/me/chats?$expand=lastMessagePreview&$top=50`);
  const chats = (body.value || []).filter((c) => Date.parse(c.lastMessagePreview?.createdDateTime || '') > since).slice(0, 20);
  const lists = await Promise.all(chats.map(async (c) => {
    const r = await graph(`/me/chats/${encodeURIComponent(c.id)}/messages?$top=25`);
    return (r.value || []).map((m) => ({ m, c }));
  }));
  return lists.flat()
    .filter(({ m }) => m.messageType === 'message' && !m.deletedDateTime && Date.parse(m.createdDateTime) > since && m.from?.user && m.from.user.id !== myId)
    .map(({ m, c }) => ({
      id: m.id,
      from: m.from.user.displayName || 'Someone',
      chat: c.topic || (c.chatType === 'oneOnOne' ? 'one to one chat' : 'group chat'),
      text: plain(m.body?.content).slice(0, 500),
      at: m.createdDateTime,
      link: `https://teams.microsoft.com/l/message/${encodeURIComponent(c.id)}/${m.id}?context=${encodeURIComponent('{"contextType":"chat"}')}`,
    }))
    .filter((x) => x.text);
}
