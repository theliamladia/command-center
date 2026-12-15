import { NextResponse } from 'next/server';
import { isSignedIn } from '@/lib/auth';
import { resolve } from '@/lib/actions';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Only Liam, signed in, can approve or cancel a proposed action.
export async function POST(request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const id = Number(body.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'bad id' }, { status: 400 });
  const out = await resolve(id, body.action === 'confirm');
  return NextResponse.json(out, { status: out.error ? 400 : 200 });
}
