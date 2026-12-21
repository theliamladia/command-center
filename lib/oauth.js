// OAuth 2.1 for the Command Center connector (Claude custom connector).
// One user: Liam. He signs in with the dashboard password. PKCE (S256) is required,
// redirect URIs must be Claude's own callback, and tokens are stored only as hashes.
import crypto from 'node:crypto';
import { db } from './db';
import { checkPassword } from './auth';

export const BASE = (process.env.CC_BASE_URL || 'https://leems-cc.vercel.app').replace(/\/$/, '');
export const RESOURCE = BASE + '/api/mcp';
const ACCESS_TTL = 3600; // seconds
const REFRESH_TTL = 30 * 86400;
const CODE_TTL = 300;
const ALLOWED_REDIRECT = /^https:\/\/(claude\.ai|claude\.com)\/api\/mcp\/auth_callback$/;

const hash = (v) => crypto.createHash('sha256').update('cc-oauth:' + String(v)).digest('hex');
const random = () => crypto.randomBytes(32).toString('base64url');

export function asMetadata() {
  return {
    issuer: BASE,
    authorization_endpoint: BASE + '/oauth/authorize',
    token_endpoint: BASE + '/api/oauth/token',
    registration_endpoint: BASE + '/api/oauth/register',
    revocation_endpoint: BASE + '/api/oauth/revoke',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['command-center'],
  };
}

export function resourceMetadata() {
  return { resource: RESOURCE, authorization_servers: [BASE], scopes_supported: ['command-center'], bearer_methods_supported: ['header'] };
}

export function redirectAllowed(uri) {
  return ALLOWED_REDIRECT.test(String(uri || ''));
}

export async function register(body) {
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.map(String) : [];
  if (!uris.length || !uris.every(redirectAllowed)) return { error: 'invalid_redirect_uri', error_description: 'Only Claude callback addresses are accepted.' };
  const id = 'cc_' + crypto.randomBytes(12).toString('hex');
  const sql = await db();
  await sql`INSERT INTO oauth_clients (id, name, redirect_uris) VALUES (${id}, ${String(body.client_name || 'Claude').slice(0, 100)}, ${JSON.stringify(uris)})`;
  return {
    client_id: id, client_name: body.client_name || 'Claude', redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
    client_id_issued_at: Math.floor(Date.now() / 1000),
  };
}

export async function clientFor(id, redirectUri) {
  const sql = await db();
  const [c] = await sql`SELECT redirect_uris FROM oauth_clients WHERE id = ${String(id || '')}`;
  if (!c) return null;
  const uris = JSON.parse(c.redirect_uris);
  return uris.includes(redirectUri) ? { id } : null;
}

// Simple lockout: more than 8 wrong passwords in 15 minutes blocks sign-in for a while.
async function locked() {
  const sql = await db();
  const [r] = await sql`SELECT value, updated_at FROM kv WHERE key = 'oauth_fail'`;
  if (!r) return false;
  const v = JSON.parse(r.value);
  return v.count >= 8 && Date.now() - Date.parse(r.updated_at) < 15 * 60_000;
}
async function failed() {
  const sql = await db();
  const [r] = await sql`SELECT value, updated_at FROM kv WHERE key = 'oauth_fail'`;
  const fresh = r && Date.now() - Date.parse(r.updated_at) < 15 * 60_000;
  const count = fresh ? JSON.parse(r.value).count + 1 : 1;
  await sql`INSERT INTO kv (key, value) VALUES ('oauth_fail', ${JSON.stringify({ count })})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}

export async function approve({ password, client_id, redirect_uri, code_challenge, code_challenge_method }) {
  if (await locked()) return { error: 'Too many wrong passwords. Wait 15 minutes and try again.' };
  if (!(await clientFor(client_id, redirect_uri))) return { error: 'Unknown connector registration. Remove the connector in Claude and add it again.' };
  if (code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(String(code_challenge || ''))) return { error: 'This sign-in request is missing its security check.' };
  if (!checkPassword(password)) {
    await failed();
    await new Promise((r) => setTimeout(r, 800));
    return { error: 'Wrong password.' };
  }
  const code = random();
  const sql = await db();
  await sql`INSERT INTO oauth_grants (hash, kind, client_id, redirect_uri, challenge, expires_at)
    VALUES (${hash(code)}, 'code', ${client_id}, ${redirect_uri}, ${code_challenge}, now() + ${CODE_TTL + ' seconds'}::interval)`;
  await sql`DELETE FROM kv WHERE key = 'oauth_fail'`;
  return { code };
}

async function issue(sql, clientId) {
  const access = random();
  const refresh = random();
  await sql`INSERT INTO oauth_grants (hash, kind, client_id, expires_at) VALUES (${hash(access)}, 'access', ${clientId}, now() + ${ACCESS_TTL + ' seconds'}::interval)`;
  await sql`INSERT INTO oauth_grants (hash, kind, client_id, expires_at) VALUES (${hash(refresh)}, 'refresh', ${clientId}, now() + ${REFRESH_TTL + ' seconds'}::interval)`;
  await sql`DELETE FROM oauth_grants WHERE expires_at < now() - interval '1 day'`;
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope: 'command-center' };
}

export async function token(params) {
  const sql = await db();
  const grant = params.get('grant_type');
  const clientId = params.get('client_id') || '';
  if (grant === 'authorization_code') {
    const code = params.get('code') || '';
    const verifier = params.get('code_verifier') || '';
    const [row] = await sql`UPDATE oauth_grants SET used = true WHERE hash = ${hash(code)} AND kind = 'code' AND NOT used AND expires_at > now()
      RETURNING client_id, redirect_uri, challenge`;
    if (!row) return { error: 'invalid_grant' };
    if (clientId && clientId !== row.client_id) return { error: 'invalid_grant' };
    if (params.get('redirect_uri') && params.get('redirect_uri') !== row.redirect_uri) return { error: 'invalid_grant' };
    const check = crypto.createHash('sha256').update(verifier).digest('base64url');
    if (!verifier || check !== row.challenge) return { error: 'invalid_grant', error_description: 'PKCE check failed' };
    return issue(sql, row.client_id);
  }
  if (grant === 'refresh_token') {
    const rt = params.get('refresh_token') || '';
    const [row] = await sql`UPDATE oauth_grants SET used = true WHERE hash = ${hash(rt)} AND kind = 'refresh' AND NOT used AND expires_at > now() RETURNING client_id`;
    if (!row) return { error: 'invalid_grant' };
    if (clientId && clientId !== row.client_id) return { error: 'invalid_grant' };
    return issue(sql, row.client_id);
  }
  return { error: 'unsupported_grant_type' };
}

export async function revoke(tok) {
  const sql = await db();
  await sql`UPDATE oauth_grants SET used = true, expires_at = now() WHERE hash = ${hash(tok)}`;
}

export async function bearerOk(request) {
  const h = request.headers.get('authorization') || '';
  const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!t) return false;
  const sql = await db();
  const [row] = await sql`SELECT 1 FROM oauth_grants WHERE hash = ${hash(t)} AND kind = 'access' AND NOT used AND expires_at > now()`;
  return Boolean(row);
}
