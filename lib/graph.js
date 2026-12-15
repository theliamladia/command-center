// Microsoft Graph, app-only (client credentials).
// Application permissions: Mail.Read, Chat.Read.All, User.Read.All (admin consent).

let cached = null;
let myId = null;

function configured() {
  const { MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MS_USER } = process.env;
  return Boolean(MS_TENANT_ID && MS_CLIENT_ID && MS_CLIENT_SECRET && MS_USER);
}

async function token() {
  if (cached && cached.expires > Date.now() + 60_000) return cached.value;
  const { MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET } = process.env;
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(MS_TENANT_ID)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: MS_CLIENT_ID,
      client_secret: MS_CLIENT_SECRET,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error_description?.split('\r\n')[0] || 'Microsoft sign-in failed');
  cached = { value: body.access_token, expires: Date.now() + (body.expires_in || 3600) * 1000 };
  return cached.value;
}

async function graph(path) {
  const res = await fetch('https://graph.microsoft.com/v1.0' + path, {
    headers: { authorization: 'Bearer ' + (await token()) },
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error?.message || `Microsoft Graph error ${res.status}`);
  return body;
}

function user() {
  return encodeURIComponent(process.env.MS_USER);
}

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
  if (!configured()) return { configured: false, items: [] };
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const filter = encodeURIComponent(`receivedDateTime ge ${since} and flag/flagStatus eq 'flagged'`);
  const body = await graph(
    `/users/${user()}/messages?$filter=${filter}&$orderby=receivedDateTime%20desc&$top=25` +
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
  if (!configured()) return { configured: false, items: [] };
  if (!myId) myId = (await graph(`/users/${user()}?$select=id`)).id;
  const ignore = (process.env.CC_TEAMS_IGNORE || 'Taylor_AI')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const names = (process.env.CC_TEAMS_NAMES || 'Liam')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const body = await graph(`/users/${user()}/chats?$expand=lastMessagePreview&$top=50`);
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
  if (!configured()) throw new Error('Outlook is not connected');
  const sel = '&$select=id,subject,from,receivedDateTime,bodyPreview,isRead,flag,isDraft';
  let body;
  if (query) {
    const q = encodeURIComponent('"' + String(query).replace(/"/g, '') + '"');
    body = await graph(`/users/${user()}/messages?$search=${q}&$top=40` + sel);
    body.value = (body.value || []).sort((a, b) => Date.parse(b.receivedDateTime || 0) - Date.parse(a.receivedDateTime || 0)).slice(0, 15);
  } else {
    const since = new Date(Date.now() - Math.min(Number(days) || 7, 30) * 86_400_000).toISOString();
    const filter = encodeURIComponent(`receivedDateTime ge ${since}`);
    body = await graph(`/users/${user()}/messages?$filter=${filter}&$orderby=receivedDateTime%20desc&$top=25` + sel);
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
  if (!configured()) throw new Error('Outlook is not connected');
  const m = await graph(`/users/${user()}/messages/${encodeURIComponent(id)}?$select=subject,from,toRecipients,receivedDateTime,body,webLink`);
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
  if (!configured()) throw new Error('Microsoft is not connected');
  const q = String(query || '').replace(/'/g, "''").trim();
  if (!q) return { people: [], chats: [] };
  const f = encodeURIComponent(`startswith(displayName,'${q}') or startswith(givenName,'${q}') or startswith(surname,'${q}') or startswith(mail,'${q}')`);
  const [people, chats] = await Promise.all([
    graph(`/users?$filter=${f}&$select=id,displayName,mail&$top=8`).catch(() => ({ value: [] })),
    graph(`/users/${user()}/chats?$top=50`).catch(() => ({ value: [] })),
  ]);
  return {
    people: (people.value || []).filter((u) => u.mail).map((u) => ({ user_id: u.id, name: u.displayName, email: u.mail })),
    chats: (chats.value || []).filter((c) => c.topic && c.topic.toLowerCase().includes(q.toLowerCase())).map((c) => ({ chat_id: c.id, topic: c.topic })),
  };
}
