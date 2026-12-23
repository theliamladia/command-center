import { NextResponse } from 'next/server';
import { checkPassword, sessionToken, loginLocked, COOKIE } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const form = await request.formData();
  const url = new URL('/', request.url);
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if (await loginLocked(ip)) return NextResponse.redirect(new URL('/login?wrong=2', request.url), 303);
  if (!checkPassword(form.get('password'))) {
    await loginLocked(ip, true);
    await new Promise((r) => setTimeout(r, 600));
    return NextResponse.redirect(new URL('/login?wrong=1', request.url), 303);
  }
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(COOKIE, sessionToken(), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
