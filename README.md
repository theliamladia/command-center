# Command Center

A live dashboard of what needs you: Claude scheduled runs, Claude Code sessions, Outlook flags, Teams chats waiting on a reply, GitHub, and your own items. It refreshes every 20 seconds while open.

## How data gets in

| Section | How | Freshness |
|---|---|---|
| Outlook flags, Teams chats | Microsoft Graph, pulled by the app | Live |
| Code, pull requests | GitHub API, pulled by the app | About 1 minute |
| Scheduled task runs | Each task reports when it finishes (`POST /api/ingest`) | Live |
| Claude Code on your Mac | Claude Code hooks (`hooks/`) | Live |
| Task list, artifacts, chats | One hourly scheduled task sends a snapshot | Hourly |
| Your items | Added on the page | Live |

## Setup

1. **Deploy:** vercel.com/new, then import `theliamladia/command-center`, then Deploy.
2. **Database:** in the Vercel project, open Storage, then add Neon Postgres. That sets `DATABASE_URL`. The tables are created on first load.
3. **Env vars:** copy `.env.example` into Settings > Environment Variables, then redeploy.
4. **Microsoft Graph:** in Entra admin center, open App registrations, then New registration (name: Command Center).
   - API permissions: Microsoft Graph, Application permissions: `Mail.Read`, `Chat.Read.All`, `User.Read.All`. Then click Grant admin consent.
   - Certificates & secrets: New client secret. Put the tenant ID, client ID and secret value in Vercel.
   - `Mail.Read` as an application permission can read every mailbox in the tenant. Limit it to your mailbox with an Exchange application access policy (or RBAC for Applications) scoped to `LLadia@sbshlaw.com`.
5. **GitHub:** create a fine-grained token, set to read only, for your repos: Metadata, Contents, Pull requests. Put it in `GITHUB_TOKEN`.

## Claude Code hooks (Mac)

```sh
cp hooks/cc-report.sh ~/.claude/cc-report.sh && chmod +x ~/.claude/cc-report.sh
printf 'CC_URL=https://YOUR-APP.vercel.app\nCC_PUSH_KEY=YOUR_PUSH_KEY\n' > ~/.claude/cc-report.env
chmod 600 ~/.claude/cc-report.env
```

Then merge `hooks/claude-code-settings.json` into `~/.claude/settings.json`. The app stores only the event name, the project folder name, and the permission message. It never stores prompts or transcripts.

## Report API

`POST /api/ingest` with `Authorization: Bearer <CC_PUSH_KEY>` and a JSON body:

- Run finished: `{"type":"run","task":"Daily FELP Post","status":"succeeded|failed|needs_you|running","summary":"one line","link":"https://..."}`
  A `failed` or `needs_you` run creates a Decide card. The next `succeeded` run clears it.
- Snapshot: `{"type":"snapshot","kind":"tasks|artifacts|chats","items":[...]}`
- Decision: `{"type":"decision","title":"...","detail":"...","link":"https://..."}`

## Local test

`CC_TEST_PGLITE=1 CC_VIEW_PASSWORD=test CC_PUSH_KEY=k npm run build && npm start` runs it on an in-memory database.
