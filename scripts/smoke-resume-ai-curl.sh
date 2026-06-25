#!/usr/bin/env bash
#
# Smoke test for /api/resume-ai/improve-experience against the LIVE Gemini API.
# Run this on your own machine where the Cowork sandbox restrictions don't apply.
#
# Usage:
#   1. Start the backend in another terminal:
#        cd backend && npm run dev
#   2. Run this script:
#        bash backend/scripts/smoke-resume-ai-curl.sh
#
# What it checks:
#   - Auth rejection works (no token = 401)
#   - improve-experience returns improved STAR (and NOT a verbatim echo of input)
#   - improve-summary returns improved English prose
#
# Environment variables:
#   API_BASE  - default: http://localhost:5001
#   JWT       - your JWT (login via the frontend, then copy from localStorage
#               key "nexlabs_token")

set -euo pipefail

API_BASE="${API_BASE:-http://localhost:5001}"
JWT="${JWT:-}"

if [ -z "$JWT" ]; then
  echo "❌  Set JWT env var first."
  echo "   1. Login via frontend at http://localhost:5173"
  echo "   2. Open DevTools → Application → Local Storage → copy value of 'nexlabs_token'"
  echo "   3. Re-run:  JWT=eyJ... bash $0"
  exit 1
fi

bold()    { printf '\033[1m%s\033[0m\n' "$1"; }
ok()      { printf '\033[32m✔\033[0m %s\n'  "$1"; }
fail()    { printf '\033[31m✘\033[0m %s\n'  "$1"; }

# ─── Test 1: Auth rejection ────────────────────────────────────────────────
bold "Test 1: improve-experience without token → expect 401"
status=$(curl -s -o /tmp/resp.json -w "%{http_code}" \
  -X POST "$API_BASE/api/resume-ai/improve-experience" \
  -H "Content-Type: application/json" \
  -d '{"experience":{"situation":"x","action":"y","result":"z"}}')
if [ "$status" = "401" ]; then ok "401 Not authenticated"; else fail "expected 401, got $status — $(cat /tmp/resp.json)"; fi

# ─── Test 2: improve-experience happy path ────────────────────────────────
bold "Test 2: improve-experience with Concise + Professional"
ORIGINAL_SITUATION="I built a chatbot for the team"
ORIGINAL_ACTION="I coded it in python"
ORIGINAL_RESULT="It works fine"

curl -s -X POST "$API_BASE/api/resume-ai/improve-experience" \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json" \
  -d "$(cat <<JSON
{
  "experience": {
    "title":"AI Chatbot",
    "role":"Team Lead",
    "organization":"Tech Lab",
    "startDate":"2023",
    "endDate":"2024",
    "situation":"$ORIGINAL_SITUATION",
    "action":"$ORIGINAL_ACTION",
    "result":"$ORIGINAL_RESULT"
  },
  "profession":"Backend Developer",
  "experienceType":"project",
  "tone":"professional",
  "wordLimit":"concise"
}
JSON
)" > /tmp/resp.json

if grep -q '"success":true' /tmp/resp.json; then
  ok "200 OK with success=true"
  echo "----- improvedExperience -----"
  node -e 'const r=require("/tmp/resp.json"); console.log(JSON.stringify(r.improvedExperience, null, 2));' || cat /tmp/resp.json
  echo ""
  # Sanity check: the AI must NOT just echo back the user's exact input
  if grep -q "$ORIGINAL_ACTION" /tmp/resp.json; then
    fail "AI echoed back the user's original 'action' verbatim — bug not fixed!"
    exit 1
  else
    ok "AI did NOT echo the user's original 'action' — fix is working"
  fi
else
  fail "improve-experience failed:"
  cat /tmp/resp.json
  exit 1
fi

# ─── Test 3: improve-experience with Friendly + Detailed ──────────────────
bold "Test 3: improve-experience with Friendly + Detailed"
curl -s -X POST "$API_BASE/api/resume-ai/improve-experience" \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "experience": {
      "title":"Hackathon",
      "role":"Developer",
      "organization":"TUDev",
      "startDate":"2024",
      "endDate":"Present",
      "situation":"Hard to keep track of tasks",
      "action":"Made a bot using node",
      "result":"Team uses it daily"
    },
    "profession":"Frontend Developer",
    "experienceType":"competition",
    "tone":"friendly",
    "wordLimit":"detailed"
  }' > /tmp/resp.json

if grep -q '"success":true' /tmp/resp.json; then
  ok "Friendly+Detailed returned improved STAR"
  node -e 'const r=require("/tmp/resp.json"); console.log(JSON.stringify(r.improvedExperience, null, 2));' || cat /tmp/resp.json
else
  fail "Friendly+Detailed call failed:"
  cat /tmp/resp.json
fi

# ─── Test 4: improve-summary ──────────────────────────────────────────────
bold "Test 4: improve-summary with Professional"
curl -s -X POST "$API_BASE/api/resume-ai/improve-summary" \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "summary":"I am a developer who likes coding and learning new tech",
    "role":"Backend Developer",
    "skills":["Node.js","PostgreSQL","Docker"],
    "tone":"professional"
  }' > /tmp/resp.json

if grep -q '"success":true' /tmp/resp.json; then
  ok "improve-summary returned improved text"
  node -e 'const r=require("/tmp/resp.json"); console.log("\n----- improvedSummary -----\n"+r.improvedSummary+"\n");' || cat /tmp/resp.json
else
  fail "improve-summary call failed:"
  cat /tmp/resp.json
fi

bold "Done."
