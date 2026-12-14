import { NextResponse } from 'next/server';
import { isSignedIn } from '@/lib/auth';
import { loadState } from '@/lib/state';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  try {
    return NextResponse.json(await loadState(), { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return NextResponse.json({ error: String(err.message || err) }, { status: 500 });
  }
}
