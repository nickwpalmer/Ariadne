#!/usr/bin/env bash
set -euo pipefail

# One-time Mac setup for Ariadne Google Apps Script deployments via clasp + GitHub Actions.
# Never commits Script IDs, Deployment IDs, or OAuth tokens to this repository.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GAS_DIR="$ROOT_DIR/gas"
CLASP_JSON="$GAS_DIR/.clasp.json"
CLASPRC="$HOME/.clasprc.json"
CLASP_BIN=(npx --yes @google/clasp@2.4.2)

echo "==> Ariadne Apps Script (clasp) setup"
echo
echo "Step 1: Make sure the Google Apps Script API is turned ON:"
echo "        https://script.google.com/home/usersettings"
echo
read -r -p "Press Enter once that toggle is ON..." _

echo
echo "Step 2: Signing in to clasp (a browser window will open)..."
"${CLASP_BIN[@]}" login

echo
SCRIPT_ID=""
if [ -f "$CLASP_JSON" ] && command -v jq >/dev/null 2>&1; then
  SCRIPT_ID="$(jq -r '.scriptId // empty' "$CLASP_JSON")"
fi
if [ -n "$SCRIPT_ID" ]; then
  read -r -p "Found existing Script ID ($SCRIPT_ID). Press Enter to reuse or paste a new one: " NEW_ID
  [ -n "$NEW_ID" ] && SCRIPT_ID="$NEW_ID"
else
  echo "Find your Script ID in Apps Script: Project Settings (gear icon) -> IDs -> Script ID"
  read -r -p "Paste Script ID: " SCRIPT_ID
fi
SCRIPT_ID="$(printf '%s' "$SCRIPT_ID" | tr -d '[:space:]')"
if [ -z "$SCRIPT_ID" ]; then
  echo "Error: Script ID is required." >&2
  exit 1
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "Error: jq is required to write gas/.clasp.json safely (install via 'brew install jq')." >&2
  exit 1
fi
jq -n --arg id "$SCRIPT_ID" '{scriptId: $id, rootDir: "."}' > "$CLASP_JSON"
chmod 600 "$CLASP_JSON"
echo "Saved local gas/.clasp.json (gitignored)."

echo
echo "Step 3: Pushing gas/Code.js and gas/appsscript.json to Apps Script..."
(cd "$GAS_DIR" && "${CLASP_BIN[@]}" push --force)

echo
echo "Step 4: Active deployments:"
(cd "$GAS_DIR" && "${CLASP_BIN[@]}" deployments) || true
echo
echo "Paste your active Web App Deployment ID (starts with AKfycb..., NOT @HEAD) to redeploy in place"
echo "(keeps your existing Web App URL and Echo Show token unchanged)."
read -r -p "Deployment ID (leave blank to skip redeploy): " DEPLOY_ID
DEPLOY_ID="$(printf '%s' "$DEPLOY_ID" | tr -d '[:space:]')"

if [ -n "$DEPLOY_ID" ]; then
  (cd "$GAS_DIR" && "${CLASP_BIN[@]}" deploy -i "$DEPLOY_ID" -d "Ariadne v5 backend")
  echo "Live Web App deployment updated!"
fi

echo
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  read -r -p "Upload clasp secrets to GitHub Actions for automatic deploys on every push to gas/**? [Y/n]: " UPLOAD
  UPLOAD="${UPLOAD:-Y}"
  if [[ "$UPLOAD" =~ ^[Yy]$ ]]; then
    if [ ! -f "$CLASPRC" ]; then
      echo "Error: $CLASPRC not found." >&2
      exit 1
    fi
    gh secret set CLASPRC_JSON --repo nickwpalmer/Ariadne < "$CLASPRC"
    printf '%s' "$SCRIPT_ID" | gh secret set GAS_SCRIPT_ID --repo nickwpalmer/Ariadne
    if [ -n "$DEPLOY_ID" ]; then
      printf '%s' "$DEPLOY_ID" | gh secret set GAS_DEPLOYMENT_ID --repo nickwpalmer/Ariadne
    fi
    echo "GitHub Actions secrets configured on nickwpalmer/Ariadne!"
    echo "Future pushes touching gas/** will automatically push and redeploy."
  fi
else
  echo "Optional: To enable automatic GitHub Actions deploys on every push to gas/**,"
  echo "install/login with GitHub CLI ('gh auth login') and add these repo secrets on nickwpalmer/Ariadne:"
  echo "  - CLASPRC_JSON      (contents of ~/.clasprc.json)"
  echo "  - GAS_SCRIPT_ID     (your Script ID)"
  echo "  - GAS_DEPLOYMENT_ID (your Web App Deployment ID)"
fi

echo
echo "Done!"
