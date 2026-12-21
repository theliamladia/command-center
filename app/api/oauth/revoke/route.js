import { NextResponse } from 'next/server';
import { revoke } from '@/lib/oauth';
export const dynamic = 'force-dynamic';
export async function POST(request) {
  const params = new URLSearchParams(await request.text());
  if (params.get('token')) await revoke(params.get('token'));
  return new NextResponse(null, { status: 200 });
}
