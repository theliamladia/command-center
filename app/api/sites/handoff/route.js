import { NextResponse } from 'next/server';
import { isPushAllowed } from '@/lib/auth';
import { saveHandoff, getHandoff } from '@/lib/sites';
export const dynamic = 'force-dynamic';
export async function POST(request) {
  if (!isPushAllowed(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  if (!b.name || !b.text) return NextResponse.json({ error: 'name and text' }, { status: 400 });
  await saveHandoff(String(b.name).slice(0, 60), String(b.text).slice(0, 60000));
  return NextResponse.json({ ok: true });
}
export async function GET(request) {
  if (!isPushAllowed(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return NextResponse.json(await getHandoff());
}
