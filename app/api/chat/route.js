import { NextResponse } from 'next/server';
import { isSignedIn, isPushAllowed } from '@/lib/auth';
import { managerById } from '@/lib/managers';
import { history, reply, addNote, teamReply } from '@/lib/chat';
import { pending, pendingAll } from '@/lib/actions';
import { saveImages } from '@/lib/coo';
import { connected } from '@/lib/msuser';

async function view(id) {
  if (id === 'team') {
    const [messages, actions, ms] = await Promise.all([history('team'), pendingAll(), connected().catch(() => false)]);
    return { messages, actions, connected: ms };
  }
  const [messages, actions, ms] = await Promise.all([history(id), pending(id), connected().catch(() => false)]);
  return { messages, actions, connected: ms };
}

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request) {
  if (!isPushAllowed(request) && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const id = new URL(request.url).searchParams.get('agent') || '';
  if (id === 'team') return NextResponse.json(await view('team'));
  const agent = managerById(id);
  if (!agent) return NextResponse.json({ error: 'unknown agent' }, { status: 400 });
  return NextResponse.json(await view(agent.id));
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
  if (String(body.agent) === 'team') {
    const t = String(body.text || '').trim();
    if (!t) return NextResponse.json({ error: 'message is empty' }, { status: 400 });
    try {
      await teamReply(t);
      return NextResponse.json(await view('team'));
    } catch (e) {
      return NextResponse.json({ error: String(e.message || e), ...(await view('team').catch(() => ({ messages: [] }))) }, { status: 502 });
    }
  }
  const agent = managerById(String(body.agent || ''));
  const text = String(body.text || '').trim();
  if (!agent) return NextResponse.json({ error: 'unknown agent' }, { status: 400 });
  let images = [];
  if (agent.id === 'conrad' && Array.isArray(body.images)) {
    try { images = await saveImages(body.images); } catch (e) { return NextResponse.json({ error: String(e.message || e) }, { status: 400 }); }
  }
  if (!text && !images.length) return NextResponse.json({ error: 'message is empty' }, { status: 400 });
  try {
    await reply(agent.id, text, images);
    return NextResponse.json(await view(agent.id));
  } catch (e) {
    return NextResponse.json({ error: String(e.message || e), ...(await view(agent.id).catch(() => ({ messages: [] }))) }, { status: 502 });
  }
}
