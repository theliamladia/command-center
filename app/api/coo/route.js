import { NextResponse } from 'next/server';
import { isSignedIn, isPushAllowed } from '@/lib/auth';
import { workshopPack, workshopPrompt, workshopOn, connectWorkshop, startWaiting, updateJob, saveHandbook, say } from '@/lib/coo';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// With the push key: the workshop session. Signed in: Liam's own page.
export async function GET(request) {
  if (isPushAllowed(request)) return NextResponse.json(await workshopPack(new URL(request.url).origin), { headers: { 'cache-control': 'no-store' } });
  if (await isSignedIn()) return NextResponse.json({ workshop: await workshopOn(), prompt: await workshopPrompt() });
  return NextResponse.json({ error: 'signed out' }, { status: 401 });
}
export async function POST(request) {
  const push = isPushAllowed(request);
  if (!push && !(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  let out = { error: 'unknown request' };
  if (push) {
    if (b.type === 'job') out = await updateJob(b);
    else if (b.type === 'note') out = await say(b.text);
    else if (b.type === 'handbook') out = await saveHandbook(b.text);
  } else if (b.type === 'connect') {
    out = await connectWorkshop(b);
    if (out.ok) await startWaiting().catch(() => {});
  }
  return NextResponse.json(out, { status: out.error ? 400 : 200 });
}
