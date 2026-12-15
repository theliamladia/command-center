import { NextResponse } from 'next/server';
import { isPushAllowed } from '@/lib/auth';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

// GET /api/messages?id=12 (or ?task=Name) with the push key: read a question and its answer.
export async function GET(request) {
  if (!isPushAllowed(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const url = new URL(request.url);
  const sql = await db();
  const id = Number(url.searchParams.get('id'));
  const task = url.searchParams.get('task');
  const rows = Number.isInteger(id) && id > 0
    ? await sql`SELECT * FROM messages WHERE id = ${id}`
    : task
      ? await sql`SELECT * FROM messages WHERE task = ${task} ORDER BY asked_at DESC LIMIT 10`
      : await sql`SELECT * FROM messages ORDER BY asked_at DESC LIMIT 20`;
  return NextResponse.json({ messages: rows }, { headers: { 'cache-control': 'no-store' } });
}
