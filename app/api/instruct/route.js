import { NextResponse } from 'next/server';
import { isSignedIn } from '@/lib/auth';
import { db, clip } from '@/lib/db';
import { managerById } from '@/lib/managers';

export const dynamic = 'force-dynamic';

// Only you, signed in to the dashboard, can give a manager an instruction.
export async function POST(request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const agent = managerById(String(body.agent || ''));
  if (!agent) return NextResponse.json({ error: 'unknown agent' }, { status: 400 });
  const sql = await db();
  if (body.action === 'cancel') {
    const id = Number(body.id);
    if (!Number.isInteger(id)) return NextResponse.json({ error: 'bad id' }, { status: 400 });
    await sql`UPDATE instructions SET status = 'cancelled', done_at = now() WHERE id = ${id} AND agent = ${agent.id} AND status = 'open'`;
    return NextResponse.json({ ok: true });
  }
  const text = clip(String(body.text || '').trim(), 1000);
  if (!text) return NextResponse.json({ error: 'instruction is empty' }, { status: 400 });
  await sql`INSERT INTO instructions (agent, text) VALUES (${agent.id}, ${text})`;
  return NextResponse.json({ ok: true });
}
