import { NextResponse } from 'next/server';
import { isSignedIn, isPushAllowed } from '@/lib/auth';
import { emailCalendar, calendarBrief, setColor } from '@/lib/calendar';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request) {
  try {
    if (await isSignedIn()) return NextResponse.json(await emailCalendar({ fresh: new URL(request.url).searchParams.has('fresh') }), { headers: { 'cache-control': 'no-store' } });
    if (isPushAllowed(request)) return NextResponse.json(await calendarBrief());
    return NextResponse.json({ error: 'signed out' }, { status: 401 });
  } catch (e) {
    return NextResponse.json({ error: String(e.message || e) }, { status: 502 });
  }
}
export async function POST(request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const out = await setColor(b.series, b.color);
  return NextResponse.json(out, { status: out.error ? 400 : 200 });
}
