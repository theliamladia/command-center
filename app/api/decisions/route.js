import { NextResponse } from 'next/server';
import { isSignedIn } from '@/lib/auth';
import { db, clip, safeLink } from '@/lib/db';
import { tomorrowMorning } from '@/lib/time';

export const dynamic = 'force-dynamic';

// Your own items, plus Done and Later on any decision.
export async function POST(request) {
  if (!(await isSignedIn())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const sql = await db();
  const key = String(body.key || '');

  if (body.action === 'add') {
    const title = clip(String(body.title || '').trim(), 200);
    if (!title) return NextResponse.json({ error: 'title is empty' }, { status: 400 });
    await sql`INSERT INTO decisions (title, detail, link, source) VALUES (${title}, ${clip(body.detail, 600)}, ${safeLink(body.link)}, 'you')`;
    return NextResponse.json({ ok: true });
  }

  if (body.action !== 'done' && body.action !== 'later') {
    return NextResponse.json({ error: 'action must be add, done or later' }, { status: 400 });
  }
  const until = body.action === 'later' ? tomorrowMorning() : null;

  if (key.startsWith('d:')) {
    const id = Number(key.slice(2));
    if (!Number.isInteger(id)) return NextResponse.json({ error: 'bad key' }, { status: 400 });
    if (until) await sql`UPDATE decisions SET snoozed_until = ${until} WHERE id = ${id}`;
    else await sql`UPDATE decisions SET done_at = now() WHERE id = ${id}`;
  } else if (key) {
    await sql`INSERT INTO dismissals (key, until) VALUES (${clip(key, 900)}, ${until})
              ON CONFLICT (key) DO UPDATE SET until = EXCLUDED.until, created_at = now()`;
  } else {
    return NextResponse.json({ error: 'key is missing' }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
