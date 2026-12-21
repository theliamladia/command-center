import { NextResponse } from 'next/server';
import { token } from '@/lib/oauth';
export const dynamic = 'force-dynamic';
export async function POST(request) {
  const type = request.headers.get('content-type') || '';
  let params;
  if (type.includes('application/json')) params = new URLSearchParams(Object.entries(await request.json().catch(() => ({}))));
  else params = new URLSearchParams(await request.text());
  const out = await token(params);
  return NextResponse.json(out, { status: out.error ? 400 : 200, headers: { 'cache-control': 'no-store' } });
}
