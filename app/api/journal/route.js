import { NextResponse } from 'next/server';
import { isSignedIn, isPushAllowed } from '@/lib/auth';
import { readDay, addEntry, removeEntry } from '@/lib/journal';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  if (!isPushAllowed(request) && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  return NextResponse.json(await readDay(new URL(request.url).searchParams.get('day') || ''), { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request) {
  const push = isPushAllowed(request);
  if (!push && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  if (b.action === 'remove' && !push) return NextResponse.json(await removeEntry(b.id));
  const out = await addEntry({ text: b.text, kind: b.kind, day: b.day, source: push ? 'veruca' : 'liam' });
  return NextResponse.json(out, { status: out.error ? 400 : 200 });
}
