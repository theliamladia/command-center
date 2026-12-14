import { NextResponse } from 'next/server';
import { checkPassword, sessionToken, COOKIE } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const form = await request.formData();
  const url = new URL('/', request.url);
  if (!checkPassword(form.get('password'))) {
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
