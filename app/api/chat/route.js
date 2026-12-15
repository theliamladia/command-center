import { NextResponse } from 'next/server';
import { isSignedIn } from '@/lib/auth';
import { managerById } from '@/lib/managers';
import { history, reply } from '@/lib/chat';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const agent = managerById(new URL(request.url).searchParams.get('agent') || '');
  if (!agent) return NextResponse.json({ error: 'unknown agent' }, { status: 400 });
  return NextResponse.json({ messages: await history(agent.id) });
}

export async function POST(request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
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
