import { NextResponse } from 'next/server';
import { approve, redirectAllowed } from '@/lib/oauth';
export const dynamic = 'force-dynamic';

// The sign-in form posts here. On success, back to Claude with the code.
export async function POST(request) {
  const f = await request.formData();
  const v = (k) => String(f.get(k) || '');
  const redirect = v('redirect_uri');
  const back = new URL('/oauth/authorize', request.url);
  for (const k of ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method']) back.searchParams.set(k, v(k));
  if (!redirectAllowed(redirect)) return NextResponse.json({ error: 'bad redirect' }, { status: 400 });
  const out = await approve({ password: v('password'), client_id: v('client_id'), redirect_uri: redirect, code_challenge: v('code_challenge'), code_challenge_method: v('code_challenge_method') });
  if (out.error) {
    back.searchParams.set('error', out.error);
    return NextResponse.redirect(back, 303);
  }
  const to = new URL(redirect);
  to.searchParams.set('code', out.code);
  if (v('state')) to.searchParams.set('state', v('state'));
  return NextResponse.redirect(to, 303);
}
