export const dynamic = 'force-dynamic';

export default async function Login({ searchParams }) {
  const params = await searchParams;
  const missing = !process.env.CC_VIEW_PASSWORD;
  return (
    <main className="login">
      <form className="login-card" method="post" action="/api/login">
        <p className="eyebrow">Command Center</p>
        <h1 className="display">A sense of what&apos;s next.</h1>
        {missing ? (
          <p className="warn">Set CC_VIEW_PASSWORD in Vercel to sign in.</p>
        ) : (
          <>
            <input className="field" type="password" name="password" placeholder="Password" autoFocus aria-label="Password" />
            {params?.wrong ? <p className="warn">{params.wrong === '2' ? 'Too many wrong passwords. Wait 15 minutes and try again.' : 'That password is wrong.'}</p> : null}
            <button className="btn btn-primary" type="submit">Sign in</button>
          </>
        )}
      </form>
    </main>
  );
}
