import { NextResponse } from 'next/server';
import { isSignedIn, isPushAllowed } from '@/lib/auth';
import { managerById } from '@/lib/managers';
import { history, reply, addNote } from '@/lib/chat';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request) {
  if (!isPushAllowed(request) && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const agent = managerById(new URL(request.url).searchParams.get('agent') || '');
  if (!agent) return NextResponse.json({ error: 'unknown agent' }, { status: 400 });
  return NextResponse.json({ messages: await history(agent.id) });
}

export async function POST(request) {
  const push = isPushAllowed(request);
  if (!push && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  // From a Claude chat (bearer key): log a note to the thread, no reply.
  if (push) {
    const a = managerById(String(body.agent || ''));
    const t = String(body.text || '').trim();
    if (!a || !t) return NextResponse.json({ error: 'note needs agent and text' }, { status: 400 });
    await addNote(a.id, t);
    return NextResponse.json({ ok: true });
  }
  const agent = managerById(String(body.agent || ''));
  const text = String(body.text || '').trim();
  if (!agent) return NextResponse.json({ error: 'unknown agent' }, { status: 400 });
  if (!text) return NextResponse.json({ error: 'message is empty' }, { status: 400 });
  try {
    return NextResponse.json({ messages: await reply(agent.id, text) });
  } catch (e) {
    return NextResponse.json({ error: String(e.message || e), messages: await history(agent.id).catch(() => []) }, { status: 502 });
  }
}
