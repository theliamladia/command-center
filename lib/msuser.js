// Microsoft Graph as Liam himself (delegated sign-in). Used for the things an
// app-only token cannot do: send Teams messages, write drafts, send mail.
import crypto from 'crypto';
import { db } from './db';

const SCOPE = 'offline_access User.Read User.ReadBasic.All ChatMessage.Send Chat.ReadWrite Mail.ReadWrite Mail.Send';
// Refreshes ask for whatever Liam has already approved, so adding a scope above
// never breaks the saved sign-in; he picks up the new scope at his next Connect.
const REFRESH_SCOPE = 'https://graph.microsoft.com/.default offline_access';
let cached = null;
let me = null;

export function redirectUri() {
  return (process.env.CC_BASE_URL || 'https://leems-cc.vercel.app') + '/api/ms/callback';
}
function key() {
  return crypto.createHash('sha256').update('ms:' + process.env.CC_PUSH_KEY).digest();
}
function enc(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}
function dec(blob) {
  const [iv, tag, body] = blob.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}
async function save(refresh) {
  const sql = await db();
  const v = enc(refresh);
  await sql`INSERT INTO kv (key, value) VALUES ('ms_refresh', ${v})
            ON CONFLICT (key) DO UPDATE SET value = ${v}, updated_at = now()`;
}
async function load() {
  const sql = await db();
  const rows = await sql`SELECT value FROM kv WHERE key = 'ms_refresh'`;
  if (!rows.length) return null;
  try { return dec(rows[0].value); } catch { return null; }
}

export function authorizeUrl(state) {
  const q = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID, response_type: 'code', redirect_uri: redirectUri(),
    response_mode: 'query', scope: SCOPE, state, login_hint: process.env.MS_USER || '',
  });
  return `https://login.microsoftonline.com/${encodeURIComponent(process.env.MS_TENANT_ID)}/oauth2/v2.0/authorize?${q}`;
}

async function tokenRequest(params) {
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(process.env.MS_TENANT_ID)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.MS_CLIENT_ID, client_secret: process.env.MS_CLIENT_SECRET, scope: params.grant_type === 'refresh_token' ? REFRESH_SCOPE : SCOPE, ...params }),
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error_description?.split('\r\n')[0] || 'Microsoft sign-in failed');
  return body;
}

export async function connect(code) {
  const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() });
  const who = await (await fetch('https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName', { headers: { authorization: 'Bearer ' + t.access_token } })).json();
  const want = String(process.env.MS_USER || '').toLowerCase();
  if (![who.mail, who.userPrincipalName].some((x) => String(x || '').toLowerCase() === want)) throw new Error('Signed in as a different account than ' + process.env.MS_USER);
  if (!t.refresh_token) throw new Error('Microsoft did not return a refresh token');
  await save(t.refresh_token);
  cached = { value: t.access_token, expires: Date.now() + (t.expires_in || 3600) * 1000 };
  me = who.id;
}

export async function connected() {
  return Boolean(process.env.MS_CLIENT_ID && (await load()));
}

async function accessToken() {
  if (cached && cached.expires > Date.now() + 60_000) return cached.value;
  const refresh = await load();
  if (!refresh) throw new Error('Microsoft is not connected. Click Connect Microsoft on the dashboard.');
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh });
  if (t.refresh_token && t.refresh_token !== refresh) await save(t.refresh_token);
  cached = { value: t.access_token, expires: Date.now() + (t.expires_in || 3600) * 1000 };
  return cached.value;
}

async function g(method, path, body) {
  const res = await fetch('https://graph.microsoft.com/v1.0' + path, {
    method,
    headers: { authorization: 'Bearer ' + (await accessToken()), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error?.message || `Microsoft Graph error ${res.status}`);
  return out;
}

// Read-only Graph call as Liam (his own mailbox, chats and the directory's basic profiles).
export async function graphGet(path) {
  return g('GET', path);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const html = (s) => esc(s).replace(/\n/g, '<br>');
const recipients = (to) => (Array.isArray(to) ? to : String(to || '').split(/[,;]/)).map((a) => String(a).trim()).filter(Boolean).map((address) => ({ emailAddress: { address } }));

// Signature line added to everything a manager sends or drafts for Liam, in italics.
const SIGS = {
  conrad: 'Conrad \uD83D\uDFE0 AI Chief Operating Officer to Liam Ladia',
  veruca: 'Veruca \u2728 AI Executive Assistant to Liam Ladia',
  katya: 'Katya \uD83D\uDD34 AI Social Media & Marketing Manager to Liam Ladia',
  lukas: 'Lukas \uD83D\uDD35 AI Tech & Web Development Lead to Liam Ladia',
};
const OLD_SIG = 'Sent using my AI Agent, who I refuse to name.';
function signed(text, agent) {
  const sig = SIGS[agent];
  let clean = String(text || '').replace(OLD_SIG, '');
  if (sig) clean = clean.replace(sig, '');
  clean = clean.replace(/[_*\s]+$/, '');
  return html(clean) + (sig ? '<br><br><em>' + esc(sig) + '</em>' : '');
}

// target: 'self', { chatId } or { userId } (one on one).
export async function sendTeams(target, text, agent) {
  let chatId;
  if (target === 'self') chatId = '48:notes';
  else if (target.chatId) chatId = target.chatId;
  else {
    if (!me) me = (await g('GET', '/me?$select=id')).id;
    const bind = (id) => ({ '@odata.type': '#microsoft.graph.aadUserConversationMember', roles: ['owner'], 'user@odata.bind': `https://graph.microsoft.com/v1.0/users('${id}')` });
    chatId = (await g('POST', '/chats', { chatType: 'oneOnOne', members: [bind(me), bind(target.userId)] })).id;
  }
  const m = await g('POST', `/me/chats/${encodeURIComponent(chatId)}/messages`, { body: { contentType: 'html', content: signed(text, agent) } });
  return { sent: true, id: m.id };
}

// A reply draft that keeps the quoted thread, with our text and signature on top.
async function replyDraft(replyToId, body, agent) {
  const d = await g('POST', `/me/messages/${encodeURIComponent(replyToId)}/createReply`, {});
  const ours = '<div>' + signed(body, agent) + '</div><br>';
  const old = d.body?.content || '';
  const content = /<body[^>]*>/i.test(old) ? old.replace(/<body[^>]*>/i, (t) => t + ours) : ours + old;
  await g('PATCH', `/me/messages/${encodeURIComponent(d.id)}`, { body: { contentType: 'HTML', content } });
  return d;
}

export async function draftNew({ to, subject, body }, agent) {
  const m = await g('POST', '/me/messages', { subject: subject || '', body: { contentType: 'HTML', content: signed(body, agent) }, toRecipients: recipients(to) });
  return { draft: true, link: m.webLink };
}
export async function draftReply({ replyToId, body }, agent) {
  const d = await replyDraft(replyToId, body, agent);
  return { draft: true, link: d.webLink };
}
export async function sendNew({ to, subject, body }, agent) {
  await g('POST', '/me/sendMail', { message: { subject: subject || '', body: { contentType: 'HTML', content: signed(body, agent) }, toRecipients: recipients(to) } });
  return { sent: true };
}
export async function sendReply({ replyToId, body }, agent) {
  const d = await replyDraft(replyToId, body, agent);
  await g('POST', `/me/messages/${encodeURIComponent(d.id)}/send`);
  return { sent: true };
}
