import { NextResponse } from 'next/server';
import { isPushAllowed } from '@/lib/auth';
import { saveSiteKey, siteStatus } from '@/lib/sites';
export const dynamic = 'force-dynamic';
// Bearer push key only. Body: { site, authorization } or { site, user, password }.
export async function POST(request) {
  if (!isPushAllowed(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const out = await saveSiteKey(String(body.site || ''), body);
  return NextResponse.json(out, { status: out.error ? 400 : 200 });
}
export async function GET(request) {
  if (!isPushAllowed(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.json(await siteStatus());
}
