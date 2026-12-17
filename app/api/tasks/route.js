import { NextResponse } from 'next/server';
import { isSignedIn, isPushAllowed } from '@/lib/auth';
import { listTasks, addTask, changeTask, dirtyTasks, syncTasks, lastSync } from '@/lib/tasks';

export const dynamic = 'force-dynamic';

// Signed in: the list. Bearer key (a Claude run): the list plus the changes waiting to be copied to the page.
export async function GET(request) {
  const push = isPushAllowed(request);
  if (!push && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const out = { tasks: await listTasks(), syncedAt: await lastSync() };
  if (push) out.dirty = await dirtyTasks();
  return NextResponse.json(out, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request) {
  const push = isPushAllowed(request);
  if (!push && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  try {
    if (push) return NextResponse.json(await syncTasks({ tasks: Array.isArray(body.tasks) ? body.tasks : [], applied: Array.isArray(body.applied) ? body.applied : [], complete: body.complete === true }));
    const out = body.action === 'add' ? await addTask(body, 'me') : await changeTask(body.id, body.action, body);
    return NextResponse.json(out, { status: out.error ? 400 : 200 });
  } catch (err) {
    return NextResponse.json({ error: String(err.message || err) }, { status: 500 });
  }
}
