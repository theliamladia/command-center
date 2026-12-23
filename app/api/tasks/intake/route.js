import { NextResponse } from 'next/server';
import { isSignedIn } from '@/lib/auth';
import { intake } from '@/lib/tasks';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
// Called by the Tasks tab while the Command Center is open.
export async function POST() {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  try {
    return NextResponse.json(await intake());
  } catch (e) {
    return NextResponse.json({ error: String(e.message || e) }, { status: 502 });
  }
}
