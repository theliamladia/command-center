import { NextResponse } from 'next/server';
import { isPushAllowed } from '@/lib/auth';
import { loadBrief } from '@/lib/state';

export const dynamic = 'force-dynamic';

// GET /api/brief?agent=katya with the push key. Read by the manager's own run.
export async function GET(request) {
  if (!isPushAllowed(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const agent = new URL(request.url).searchParams.get('agent') || '';
  const brief = await loadBrief(agent);
  if (!brief) return NextResponse.json({ error: 'unknown agent' }, { status: 404 });
  return NextResponse.json(brief, { headers: { 'cache-control': 'no-store' } });
}
