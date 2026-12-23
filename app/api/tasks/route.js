import { NextResponse } from 'next/server';
import { isSignedIn, isPushAllowed } from '@/lib/auth';
import { listTasks, addTask, changeTask, dirtyTasks, syncTasks, lastSync, getDates, intake, lastIntake } from '@/lib/tasks';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Signed in: the list. Bearer key (a Claude run): the list plus the changes waiting to be copied to the page.
export async function GET(request) {
  const push = isPushAllowed(request);
  if (!push && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  // The hourly sync reads this with the key: check Outlook and Teams first, so the list
  // keeps filling when no window is open. Skipped if an open window checked just now.
  let checked = null;
  if (push) {
    const last = Date.parse((await lastIntake()) || '') || 0;
    if (Date.now() - last > 5 * 60_000) checked = await intake().catch((e) => ({ error: String(e.message || e) }));
  }
  const out = { tasks: await listTasks(), syncedAt: await lastSync(), intake: checked };
  if (push) {
    out.dirty = await dirtyTasks();
    const d = await getDates();
    out.dates = d.dirty ? d.items : null; // null: nothing to copy to the page
  }
  return NextResponse.json(out, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request) {
  const push = isPushAllowed(request);
  if (!push && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  try {
    if (push) return NextResponse.json(await syncTasks({ tasks: Array.isArray(body.tasks) ? body.tasks : [], applied: Array.isArray(body.applied) ? body.applied : [], complete: body.complete === true, dates: body.dates, datesApplied: Array.isArray(body.datesApplied) ? body.datesApplied : null }));
    const out = body.action === 'add' ? await addTask(body, 'me') : await changeTask(body.id, body.action, body);
    return NextResponse.json(out, { status: out.error ? 400 : 200 });
  } catch (err) {
    return NextResponse.json({ error: String(err.message || err) }, { status: 500 });
  }
}
