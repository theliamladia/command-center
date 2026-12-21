import { redirectAllowed, clientFor } from '@/lib/oauth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Connect Claude to Command Center' };

export default async function Authorize({ searchParams }) {
  const q = await searchParams;
  const get = (k) => (typeof q?.[k] === 'string' ? q[k] : '');
  const ok = redirectAllowed(get('redirect_uri')) && (await clientFor(get('client_id'), get('redirect_uri'))) && get('code_challenge');
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <form method="post" action="/api/oauth/approve" style={{ width: '100%', maxWidth: 360, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Connect Claude</h1>
        {ok ? (
          <>
            <p style={{ margin: 0, opacity: 0.75, fontSize: 14 }}>
              Claude is asking to use your Command Center: Katya and Veruca's tools, your brief, Teams and Outlook as you. Anything that reaches other people still needs your approval.
            </p>
            {get('error') ? <p role="alert" style={{ margin: 0, color: '#ff6b6b', fontSize: 14 }}>{get('error')}</p> : null}
            {['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method'].map((k) => (
              <input key={k} type="hidden" name={k} value={get(k)} />
            ))}
            <input type="password" name="password" placeholder="Command Center password" autoComplete="current-password" required autoFocus
              style={{ font: 'inherit', fontSize: 16, padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.06)', color: 'inherit' }} />
            <button type="submit" className="btn">Allow</button>
          </>
        ) : (
          <p style={{ margin: 0, fontSize: 14 }}>This sign-in link is not valid. Start again from Claude's connector settings.</p>
        )}
      </form>
    </main>
  );
}
