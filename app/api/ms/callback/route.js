import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { isSignedIn } from '@/lib/auth';
import { connect } from '@/lib/msuser';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const back = (msg) => NextResponse.redirect(new URL('/?ms=' + encodeURIComponent(msg), request.url), 303);
  if (!(await isSignedIn())) return NextResponse.redirect(new URL('/login', request.url), 303);
  const state = (await cookies()).get('cc_ms_state')?.value;
  if (!state || state !== url.searchParams.get('state')) return back('Sign-in expired. Try Connect Microsoft again.');
  const code = url.searchParams.get('code');
  if (!code) return back(url.searchParams.get('error_description')?.split('\n')[0] || 'Microsoft sign-in was cancelled.');
  try {
    await connect(code);
    return back('connected');
  } catch (e) {
    return back(String(e.message || e));
  }
}
