import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { isSignedIn } from '@/lib/auth';
import { authorizeUrl } from '@/lib/msuser';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  if (!(await isSignedIn())) return NextResponse.redirect(new URL('/login', request.url), 303);
  const state = crypto.randomBytes(16).toString('hex');
  const res = NextResponse.redirect(authorizeUrl(state), 303);
  res.cookies.set('cc_ms_state', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600 });
  return res;
}
