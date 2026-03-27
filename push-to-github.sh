#!/bin/bash
# ─────────────────────────────────────────────────────────
# push-to-github.sh
# Run this script from inside the workflow-platform folder
# Usage: bash push-to-github.sh
# ─────────────────────────────────────────────────────────

set -e

echo ""
echo "=== Workflow Decision Platform — GitHub Push ==="
echo ""

# ── Step 1: Get credentials ──────────────────────────────
read -p "Your GitHub username: " GH_USER
read -p "Repo name to create (e.g. workflow-decision-platform): " REPO_NAME
read -s -p "Your GitHub Personal Access Token (PAT): " GH_TOKEN
echo ""

# ── Step 2: Create repo via GitHub API ──────────────────
echo ""
echo "Creating GitHub repository '$REPO_NAME'..."

HTTP_CODE=$(curl -s -o /tmp/gh_response.json -w "%{http_code}" \
  -X POST \
  -H "Authorization: token $GH_TOKEN" \
  -H "Accept: application/vnd.github.v3+json" \
  https://api.github.com/user/repos \
  -d "{\"name\":\"$REPO_NAME\",\"description\":\"Configurable Workflow Decision Platform - Hackathon Assignment\",\"private\":false,\"auto_init\":false}")

if [ "$HTTP_CODE" = "201" ]; then
  echo "Repository created successfully!"
elif [ "$HTTP_CODE" = "422" ]; then
  echo "Repository may already exist — continuing with push..."
else
  echo "Warning: GitHub API returned $HTTP_CODE"
  cat /tmp/gh_response.json
  echo ""
fi

# ── Step 3: Init git and push ────────────────────────────
echo ""
echo "Initialising git and pushing code..."

git init
git config user.email "${GH_USER}@users.noreply.github.com"
git config user.name "$GH_USER"

git add .
git commit -m "feat: initial implementation of Workflow Decision Platform

- Configurable YAML-driven workflow engine
- Rules engine with 9 operators and AND/OR logic
- External dependency simulation with retry + backoff
- Idempotency via requestId deduplication
- Full state lifecycle + change history
- Append-only audit trail per request
- REST API: submit, query, audit, workflow management
- Test suite: happy path, rejection, idempotency, retry, dependency failure
- Architecture document and README"

git branch -M main

git remote add origin "https://${GH_USER}:${GH_TOKEN}@github.com/${GH_USER}/${REPO_NAME}.git"

git push -u origin main

echo ""
echo "=========================================="
echo " Done! Your repo is live at:"
echo " https://github.com/${GH_USER}/${REPO_NAME}"
echo "=========================================="
echo ""
