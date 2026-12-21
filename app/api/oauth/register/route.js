import { NextResponse } from 'next/server';
import { register } from '@/lib/oauth';
export const dynamic = 'force-dynamic';
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const out = await register(body);
  return NextResponse.json(out, { status: out.error ? 400 : 201 });
}
