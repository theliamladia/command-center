import { neon } from '@neondatabase/serverless';

let client = null;
let ready = null;

// Local testing only: CC_TEST_PGLITE=1 runs an in-memory Postgres (dev dependency).
async function testClient() {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = globalThis.__ccPg || (globalThis.__ccPg = new PGlite());
  return (strings, ...values) =>
    pg.query(strings.reduce((acc, part, i) => acc + '$' + i + part), values).then((r) => r.rows);
}

function connect() {
  if (!client) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('DATABASE_URL is not set. Add Neon Postgres under Storage in Vercel.');
    client = neon(url);
  }
  return client;
}

// Creates the tables on first use, so there is no migration step.
export async function db() {
  if (process.env.CC_TEST_PGLITE === '1' && !client) client = await testClient();
  const sql = connect();
  if (!ready) {
    ready = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS events (
        id BIGSERIAL PRIMARY KEY,
        kind TEXT NOT NULL,
        source TEXT,
        title TEXT,
        detail TEXT,
        status TEXT,
        link TEXT,
        ref TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`CREATE INDEX IF NOT EXISTS events_created_idx ON events (created_at DESC)`;
      await sql`CREATE INDEX IF NOT EXISTS events_kind_ref_idx ON events (kind, ref, created_at DESC)`;
      await sql`CREATE TABLE IF NOT EXISTS snapshots (
        kind TEXT PRIMARY KEY,
        items JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS decisions (
        id BIGSERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        detail TEXT,
        link TEXT,
        source TEXT NOT NULL DEFAULT 'you',
        ref TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        snoozed_until TIMESTAMPTZ,
        done_at TIMESTAMPTZ
      )`;
      await sql`CREATE TABLE IF NOT EXISTS instructions (
        id BIGSERIAL PRIMARY KEY,
        agent TEXT NOT NULL,
        text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        result TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        done_at TIMESTAMPTZ
      )`;
      await sql`CREATE TABLE IF NOT EXISTS messages (
        id BIGSERIAL PRIMARY KEY,
        asked_by TEXT NOT NULL,
        task TEXT NOT NULL,
        question TEXT NOT NULL,
        answer TEXT,
        status TEXT NOT NULL DEFAULT 'asked',
        asked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        answered_at TIMESTAMPTZ
      )`;
      await sql`CREATE TABLE IF NOT EXISTS chat (
        id BIGSERIAL PRIMARY KEY,
        agent TEXT NOT NULL,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`CREATE INDEX IF NOT EXISTS chat_agent_idx ON chat (agent, created_at DESC)`;
      await sql`CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS actions (
        id BIGSERIAL PRIMARY KEY,
        agent TEXT NOT NULL,
        kind TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        result TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        done_at TIMESTAMPTZ
      )`;
      await sql`ALTER TABLE chat ADD COLUMN IF NOT EXISTS speaker TEXT`;
      await sql`CREATE TABLE IF NOT EXISTS journal (
        id BIGSERIAL PRIMARY KEY,
        day DATE NOT NULL,
        kind TEXT NOT NULL DEFAULT 'did',
        text TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'veruca',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS site_backups (
        id BIGSERIAL PRIMARY KEY,
        site TEXT NOT NULL,
        kind TEXT NOT NULL,
        object_id TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS oauth_clients (
        id TEXT PRIMARY KEY,
        name TEXT,
        redirect_uris TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS oauth_grants (
        hash TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        client_id TEXT NOT NULL,
        redirect_uri TEXT,
        challenge TEXT,
        expires_at TIMESTAMPTZ NOT NULL,
        used BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        detail TEXT,
        area TEXT NOT NULL DEFAULT 'Firm',
        source TEXT NOT NULL DEFAULT 'manual',
        from_name TEXT,
        link TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        done_at TIMESTAMPTZ,
        total_ms BIGINT NOT NULL DEFAULT 0,
        dirty BOOLEAN NOT NULL DEFAULT false,
        is_new BOOLEAN NOT NULL DEFAULT false,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      // extra: the page's other fields (timers, pinned, today). patch: changes waiting to reach the page.
      await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS extra JSONB NOT NULL DEFAULT '{}'::jsonb`;
      await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS patch JSONB NOT NULL DEFAULT '{}'::jsonb`;
      await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS skip_if_active BOOLEAN NOT NULL DEFAULT false`;
      await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ`;
      await sql`ALTER TABLE chat ADD COLUMN IF NOT EXISTS images JSONB`;
      await sql`CREATE TABLE IF NOT EXISTS chat_images (
        id BIGSERIAL PRIMARY KEY,
        mime TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS dismissals (
        key TEXT PRIMARY KEY,
        until TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  await ready;
  return sql;
}

export function clip(value, max = 500) {
  if (value === null || value === undefined) return null;
  const text = String(value);
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

export function safeLink(value) {
  if (typeof value !== 'string') return null;
  return /^https:\/\//i.test(value) ? clip(value, 2000) : null;
}
