import { NextResponse } from 'next/server';
import { isSignedIn } from '@/lib/auth';
import { taskRev, listDocs, patchTask, addTask, getDates, setDates, lastIntake } from '@/lib/tasks';
import { sendTeams } from '@/lib/msuser';
export const dynamic = 'force-dynamic';

// Data for the task list page inside the Command Center (see embed/shim.js).
export async function GET(request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const have = new URL(request.url).searchParams.get('rev');
  const [rev, dates, checked] = await Promise.all([taskRev(), getDates(), lastIntake()]);
  const meta = { sync: checked ? { lastChecked: checked } : null, dates: { items: dates.items } };
  const out = have === rev ? { same: true, meta } : { rev, docs: await listDocs(), meta };
  return NextResponse.json(out, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  try {
    let out;
    if (b.add) out = await addTask(b.add, 'me');
    else if (Array.isArray(b.dates)) out = await setDates(b.dates);
    else if (b.teams) {
      // Only the page's two fixed messages, only to a chat one of his tasks came from.
      const chatId = String(b.teams);
      const docs = Object.values(await listDocs());
      const known = docs.some((d) => d.source === 'teams' && (d.link.includes(encodeURIComponent(chatId)) || d.link.includes(chatId)));
      if (!known) return NextResponse.json({ error: 'not a task chat' }, { status: 400 });
      out = await sendTeams({ chatId }, b.done ? 'Liam has completed this.' : 'Liam has this and is working on it.', 'veruca');
    } else out = await patchTask(b.id, b.fields || {});
    return NextResponse.json(out, { status: out.error ? 400 : 200 });
  } catch (e) {
    return NextResponse.json({ error: String(e.message || e) }, { status: 502 });
  }
}
