// Lukas's access to Liam's WordPress sites: their Elementor MCP servers and the
// WordPress REST API, with application passwords kept encrypted in the database.
// Every write to a post or page is backed up first.
import crypto from 'node:crypto';
import { db, clip } from './db';

export const SITES = {
  slf: { name: 'SheppardLawFirm.com', base: 'https://www.sheppardlawfirm.com', host: 'wpengine' },
  hub: { name: 'Freedom Practice Member Hub', base: 'https://members.4freedompractice.com', host: 'siteground' },
  portal: { name: 'Client Care Portal (current, WP Client)', base: 'https://portal.4freedompractice.com', host: 'siteground' },
};
const MCP_PATH = '/wp-json/mcp/mcp-adapter-default-server';
const PROTO = '2025-11-25';

function key() {
  return crypto.createHash('sha256').update('sites:' + process.env.CC_PUSH_KEY).digest();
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

// authorization: the full "Basic ..." header value, or user and app password.
export async function saveSiteKey(site, { authorization, user, password }) {
  if (!SITES[site]) return { error: 'unknown site' };
  let auth = String(authorization || '').trim();
  if (!auth && user && password) auth = 'Basic ' + Buffer.from(`${user}:${String(password).replace(/\s+/g, ' ')}`).toString('base64');
  if (!/^Basic [A-Za-z0-9+/=]+$/.test(auth)) return { error: 'need a Basic authorization value' };
  const sql = await db();
  await sql`INSERT INTO kv (key, value) VALUES (${'site_auth:' + site}, ${enc(auth)})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
  return { ok: true, site };
}

async function auth(site) {
  const sql = await db();
  const [r] = await sql`SELECT value FROM kv WHERE key = ${'site_auth:' + site}`;
  if (!r) throw new Error(`No key on file for ${SITES[site].name}. Run the key setup command on Liam's Mac.`);
  return dec(r.value);
}

export async function siteStatus() {
  const sql = await db();
  const rows = await sql`SELECT key, updated_at FROM kv WHERE key LIKE 'site_auth:%'`;
  const have = Object.fromEntries(rows.map((r) => [r.key.slice(10), r.updated_at]));
  return Object.entries(SITES).map(([id, s]) => ({ site: id, name: s.name, url: s.base, connected: Boolean(have[id]), keySaved: have[id] || null }));
}

function site(id) {
  const s = SITES[id];
  if (!s) throw new Error('site must be one of: ' + Object.keys(SITES).join(', '));
  return s;
}

function parseMcp(text) {
  const t = String(text || '').trim();
  if (t.startsWith('{') || t.startsWith('[')) return JSON.parse(t);
  const data = t.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean);
  for (let i = data.length - 1; i >= 0; i--) {
    try { return JSON.parse(data[i]); } catch {}
  }
  throw new Error('Unreadable MCP response');
}

async function mcpPost(s, authz, body, sessionId) {
  const headers = { authorization: authz, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': PROTO };
  if (sessionId) headers['mcp-session-id'] = sessionId;
  const res = await fetch(s.base + MCP_PATH, { method: 'POST', headers, body: JSON.stringify(body), cache: 'no-store' });
  const text = await res.text();
  if (!res.ok && res.status !== 202) throw new Error(`MCP ${res.status}: ${clip(text, 300)}`);
  return { session: res.headers.get('mcp-session-id'), json: text ? parseMcp(text) : null };
}

async function mcpSession(s, authz) {
  const init = await mcpPost(s, authz, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: PROTO, capabilities: {}, clientInfo: { name: 'command-center-lukas', version: '1' } } });
  const sid = init.session;
  await mcpPost(s, authz, { jsonrpc: '2.0', method: 'notifications/initialized' }, sid).catch(() => {});
  return sid;
}

export async function siteMcpTools(id) {
  const s = site(id);
  const a = await auth(id);
  const sid = await mcpSession(s, a);
  const out = await mcpPost(s, a, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, sid);
  return (out.json?.result?.tools || []).map((t) => ({ name: t.name, description: clip(t.description, 200) }));
}

export async function siteMcpCall(id, tool, args) {
  const s = site(id);
  const a = await auth(id);
  const sid = await mcpSession(s, a);
  const out = await mcpPost(s, a, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: tool, arguments: args || {} } }, sid);
  if (out.json?.error) return { error: out.json.error.message || 'MCP error' };
  const r = out.json?.result || {};
  const text = (r.content || []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n');
  return { isError: Boolean(r.isError), result: clip(text, 20000) };
}

const BACKUP_PATH = /^\/wp\/v2\/(pages|posts|elementor_library|elementor_snippet|[a-z_]+)\/(\d+)/;

async function backup(id, s, a, path) {
  const m = path.match(BACKUP_PATH);
  if (!m) return null;
  const res = await fetch(`${s.base}/wp-json/wp/v2/${m[1]}/${m[2]}?context=edit`, { headers: { authorization: a }, cache: 'no-store' });
  if (!res.ok) return null;
  const body = await res.text();
  const sql = await db();
  const [row] = await sql`INSERT INTO site_backups (site, kind, object_id, body) VALUES (${id}, ${m[1]}, ${m[2]}, ${body}) RETURNING id`;
  return Number(row.id);
}

// WordPress REST, as the site's application-password user. path starts after /wp-json, e.g. /wp/v2/pages/7404
export async function siteRest(id, method = 'GET', path = '', body, query) {
  const s = site(id);
  const a = await auth(id);
  const m = String(method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(m)) return { error: 'bad method' };
  const p = '/' + String(path || '').replace(/^\/+/, '').replace(/^wp-json\//, '');
  const qs = query && typeof query === 'object' ? '?' + new URLSearchParams(query).toString() : '';
  let backupId = null;
  if (m !== 'GET') backupId = await backup(id, s, a, p);
  const res = await fetch(s.base + '/wp-json' + p + qs, {
    method: m,
    headers: { authorization: a, 'content-type': 'application/json', accept: 'application/json' },
    body: m === 'GET' || body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    cache: 'no-store',
  });
  const text = await res.text();
  return { status: res.status, ok: res.ok, backup_id: backupId, body: clip(text, 20000), truncated: text.length > 20000 };
}

export async function clearCaches(id) {
  const s = site(id);
  const out = { elementor: null, host: null };
  try { out.elementor = await siteMcpCall(id, 'elementor-clear-cache', {}); } catch (e) { out.elementor = { error: String(e.message || e) }; }
  if (s.host === 'wpengine') {
    try { const r = await siteRest(id, 'POST', '/wpe/cache-plugin/v1/clear_all_caches', {}); out.host = { status: r.status }; } catch (e) { out.host = { error: String(e.message || e) }; }
  } else {
    out.host = 'SiteGround: purge from the wp-admin bar if the page still looks old.';
  }
  return out;
}

export async function listBackups(id, objectId) {
  const sql = await db();
  const rows = await sql`SELECT id, site, kind, object_id, created_at, length(body) AS bytes FROM site_backups
    WHERE site = ${id} AND (${objectId ? String(objectId) : null}::text IS NULL OR object_id = ${objectId ? String(objectId) : ''})
    ORDER BY id DESC LIMIT 20`;
  return rows.map((r) => ({ ...r, id: Number(r.id), bytes: Number(r.bytes) }));
}

// Put a backed-up page or post back: title, content, status and Elementor data.
export async function restoreBackup(backupId) {
  const sql = await db();
  const [b] = await sql`SELECT * FROM site_backups WHERE id = ${Number(backupId)}`;
  if (!b) return { error: 'no such backup' };
  const old = JSON.parse(b.body);
  const meta = old.meta && old.meta._elementor_data !== undefined ? { _elementor_data: old.meta._elementor_data } : undefined;
  const payload = { title: old.title?.raw, content: old.content?.raw, status: old.status, ...(meta ? { meta } : {}) };
  return siteRest(b.site, 'POST', `/wp/v2/${b.kind}/${b.object_id}`, payload);
}

export async function getHandoff() {
  const sql = await db();
  const rows = await sql`SELECT key, value, updated_at FROM kv WHERE key LIKE 'handoff:lukas:%' ORDER BY key`;
  return rows.map((r) => ({ name: r.key.slice(14), updated: r.updated_at, text: r.value }));
}

export async function saveHandoff(name, text) {
  const sql = await db();
  await sql`INSERT INTO kv (key, value) VALUES (${'handoff:lukas:' + name}, ${String(text)})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}
