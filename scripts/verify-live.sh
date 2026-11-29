#!/usr/bin/env bash
# PackTrace Prime — one-shot live-pipeline verification.  Usage: scripts/verify-live.sh [https://your-app.vercel.app]
# Needs: curl, python3.  Exits non-zero on the first failing check.
set -u
BASE="${1:-https://packtraceprimebymrinal.vercel.app}"
ok(){ printf '  \033[32m✔\033[0m %s\n' "$1"; }; bad(){ printf '  \033[31m✘\033[0m %s\n' "$1"; FAIL=1; }
FAIL=0

echo "1) /api/health"
H=$(curl -s -m 20 "$BASE/api/health"); echo "$H" | python3 -m json.tool 2>/dev/null | head -40
py(){ echo "$H" | python3 -c "import sys,json; d=json.load(sys.stdin); print($1)" 2>/dev/null; }
[ "$(py "d['mode']")" = "live" ]            && ok "mode=live (NEXT_PUBLIC_MOCK=0 baked into this build)" || bad "mode is not live — set NEXT_PUBLIC_MOCK=0 and REDEPLOY"
[ "$(py "d['supabase']['status']")" = "connected" ] && ok "supabase connected" || bad "supabase: $(py "d['supabase'].get('error')") | $(py "d.get('diagnosis')")"
case "$(py "d['key']['role']")" in service_role|sb_secret) ok "key role = $(py "d['key']['role']")";; *) bad "key role = $(py "d['key']['role']") (must be service_role / sb_secret)";; esac
[ "$(py "d['pipeline']")" = "flowing" ]     && ok "pipeline flowing (last event $(py "d['latest_event_age_ms']") ms ago)" || bad "pipeline = $(py "d['pipeline']") | $(py "d.get('diagnosis')")"

echo "1b) /api/health?probe=write (can the Vercel key WRITE to Supabase?)"
W=$(curl -s -m 25 "$BASE/api/health?probe=write" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('write_probe',{}).get('ok'))" 2>/dev/null)
[ "$W" = "True" ] && ok "Vercel key can write to Supabase (so an empty/stalled pipeline is a Condense-side problem)" || bad "write probe failed — see /api/health?probe=write → write_probe"

echo "2) /api/snapshot source header"
SRC=$(curl -s -m 30 -D - -o /dev/null "$BASE/api/snapshot" | tr -d '\r' | grep -i '^x-packtrace-' )
echo "$SRC" | sed 's/^/    /'
echo "$SRC" | grep -qi 'x-packtrace-source: supabase' && ok "snapshot served from Supabase" || bad "snapshot is NOT from Supabase (fallback data)"

echo "3) /api/stream (6 s sample)"
S=$(curl -s -N -m 6 "$BASE/api/stream?topics=passport,pipeline,pos" 2>/dev/null)
echo "$S" | head -8 | sed 's/^/    /' | cut -c1-160
echo "$S" | grep -q '^data:' && ok "SSE data frames arriving" || bad "no SSE data frames in 6 s"
echo "$S" | grep -q 'source-error' && bad "stream reported source-error (see message above)"

[ "$FAIL" = 0 ] && echo "ALL CHECKS PASSED" || { echo "SOME CHECKS FAILED"; exit 1; }
