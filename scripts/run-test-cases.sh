#!/usr/bin/env bash
# Executes the POST /sessions test cases TC01-TC07 against the DEPLOYED service and prints Pass/Fail.
# Needs kubectl access to the cluster. Exit code is 1 if any case fails.
# (BASE_URL, PSQL_CMD and REDIS_CMD can be overridden to run the same checks elsewhere.)
set -uo pipefail
NS="${NS:-rp-cloud-labs}"
PSQL="${PSQL_CMD:-kubectl -n $NS exec deploy/postgres -- psql -U rpcloud -d rpcloud -tA}"
REDIS="${REDIS_CMD:-kubectl -n $NS exec deploy/redis -- redis-cli}"
BASE="${BASE_URL:-}"
PF_PID=""
cleanup() { [ -n "$PF_PID" ] && kill "$PF_PID" 2>/dev/null; rm -rf "$TMP"; }
TMP=$(mktemp -d); trap cleanup EXIT

if [ -z "$BASE" ]; then
  kubectl -n "$NS" port-forward svc/tool-session-service 8080:3000 >/dev/null 2>&1 &
  PF_PID=$!; BASE="http://localhost:8080"
fi
for i in $(seq 1 30); do curl -fs "$BASE/health" >/dev/null 2>&1 && break; sleep 1; done

q() { $PSQL -c "$1" | tr -d '[:space:]'; }
COLLEGE=$(q "SELECT id FROM colleges WHERE code='RP-KIGALI'")
CAP=$(q "SELECT license_capacity FROM colleges WHERE code='RP-KIGALI'")
GOOD=$(q "SELECT id FROM students WHERE reg_number='26RP00001'")
BAD=$(q "SELECT id FROM students WHERE reg_number='26RP00002'")
TOOL=$(q "SELECT MIN(id) FROM tools")
echo "Service: $BASE | college=$COLLEGE capacity=$CAP validated student=$GOOD unvalidated student=$BAD tool=$TOOL"

reset() { $PSQL -c "DELETE FROM tool_sessions" >/dev/null; $REDIS del "college:$COLLEGE:active_sessions" >/dev/null; }
post() { curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/sessions" -H 'content-type: application/json' -d "$1"; }

PASS=0; FAIL=0
record() {  # id, description, expected, actual
  local res=FAIL; [ "$3" = "$4" ] && res=PASS
  [ "$res" = PASS ] && PASS=$((PASS+1)) || FAIL=$((FAIL+1))
  printf "%-5s | %-48s | expected %-6s | actual %-6s | %s\n" "$1" "$2" "$3" "$4" "$res"
}

reset
record TC01 "Valid request creates a session" 201 "$(post "{\"studentId\":$GOOD,\"toolId\":$TOOL}")"
record TC02 "Account not validated" 403 "$(post "{\"studentId\":$BAD,\"toolId\":$TOOL}")"

reset
for i in $(seq 1 "$CAP"); do post "{\"studentId\":$GOOD,\"toolId\":$TOOL}" >/dev/null; done
record TC03 "College capacity full ($CAP licences used)" 409 "$(post "{\"studentId\":$GOOD,\"toolId\":$TOOL}")"

record TC04 "Invalid field (studentId = abc)" 400 "$(post "{\"studentId\":\"abc\",\"toolId\":$TOOL}")"
record TC05 "Unknown student" 404 "$(post "{\"studentId\":999999999,\"toolId\":$TOOL}")"
record TC06 "Unknown tool" 404 "$(post "{\"studentId\":$GOOD,\"toolId\":999999999}")"

reset
N=$((CAP+5))
for i in $(seq 1 "$N"); do ( echo "$(post "{\"studentId\":$GOOD,\"toolId\":$TOOL}")" > "$TMP/r$i" ) & done
wait
OK=$(cat "$TMP"/r* | grep -c 201); FULL=$(cat "$TMP"/r* | grep -c 409)
record TC07 "$N simultaneous requests: exactly $CAP get 201" "$CAP/5" "$OK/$FULL"
reset

echo "---"
echo "Test cases executed: $((PASS+FAIL)) | Passed: $PASS | Failed: $FAIL"
[ "$FAIL" -eq 0 ]
