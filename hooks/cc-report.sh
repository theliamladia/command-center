#!/bin/sh
# Sends Claude Code hook events to Command Center. Never blocks Claude Code.
# Needs CC_URL and CC_PUSH_KEY, set in ~/.claude/cc-report.env
[ -f "$HOME/.claude/cc-report.env" ] && . "$HOME/.claude/cc-report.env"
if [ -z "$CC_URL" ] || [ -z "$CC_PUSH_KEY" ]; then cat >/dev/null; exit 0; fi
payload=$(cat)
( printf '%s' "$payload" | curl -s -m 4 -X POST "$CC_URL/api/ingest" \
    -H "Authorization: Bearer $CC_PUSH_KEY" \
    -H "content-type: application/json" \
    --data-binary @- >/dev/null 2>&1 ) &
exit 0
