import { cookies } from 'next/headers';
import { createHash, timingSafeEqual } from 'node:crypto';

export const COOKIE = 'cc_session';

function digest(text) {
  return createHash('sha256').update(String(text)).digest('hex');
}

function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// The cookie holds a hash of the password plus a salt, never the password.
export function sessionToken() {
  const pass = process.env.CC_VIEW_PASSWORD;
  if (!pass) return null;
  return digest('cc-view:' + pass + ':' + (process.env.CC_PUSH_KEY || ''));
}

export function checkPassword(input) {
  const pass = process.env.CC_VIEW_PASSWORD;
  return Boolean(pass) && same(digest(input || ''), digest(pass));
}

export async function isSignedIn() {
  const token = sessionToken();
  if (!token) return false;
  const jar = await cookies();
  const value = jar.get(COOKIE)?.value;
  return Boolean(value) && same(value, token);
}

// Claude (scheduled tasks, Claude Code hooks) sends: Authorization: Bearer <CC_PUSH_KEY>
export function isPushAllowed(request) {
  const key = process.env.CC_PUSH_KEY;
  if (!key) return false;
  const header = request.headers.get('authorization') || '';
  const given = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  return Boolean(given) && same(digest(given), digest(key));
}
