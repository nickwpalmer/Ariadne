---
name: ariadne-release
description: >-
  Runs Ariadne's pre-release parity, test, mobile QA, privacy, CI, and
  post-deploy verification checklist. Use this skill when preparing a release,
  bumping the app version, opening a release PR, or verifying a GitHub Pages
  deployment of Ariadne.
---

# Ariadne Release Checklist

Verify version, schema, demo, test, mobile WebKit, privacy, and deployment integrity before and after shipping.

## Steps

1. **Version parity:**
   Confirm the release version matches across:
   - `package.json` (`version`)
   - `src/lib/changelog.ts` (`APP_VERSION` and top `CHANGELOG` entry)
   - `CHANGELOG.md` (top release heading)
   - `README.md` (architecture & code map version references)
   - `DESIGN.md` (major.minor `version` header when design tokens change)

2. **Schema parity:**
   Compare every tab and column header in `gas/Code.js` (`DEFAULT_SHEET_HEADERS`) against the table in `AGENTS.md` (currently 26 tabs). Reconcile any additions or renames before release.

3. **Demo parity:**
   Confirm every `RowTable` in `src/lib/rows.ts` has a synthetic, PII-free demo generator registered at `?demo` boot in `src/lib/demo-rows.ts` so Home and Search work cold.

4. **Type-check, unit/guardrail tests, build & syntax checks:**
   ```bash
   npx tsc --noEmit
   npm test
   npm run build
   node --check gas/Code.js
   bash -n scripts/gas-setup.sh
   python3 -m py_compile scripts/logos.py .agents/hooks/ariadne_hooks.py
   ```
   Confirm every command exits `0`.

5. **Real WebKit mobile QA:**
   Follow the `mobile-qa` skill:
   ```bash
   python3 tests/e2e/mobile_e2e.py --dist dist --browser webkit --screenshots /tmp/ariadne_mobile_qa
   ```
   Inspect key screenshots, fix any defect, then remove `/tmp/ariadne_mobile_qa`.

6. **Git cleanliness & privacy audit:**
   - Run `git status` and confirm `.agents/teamwork/`, `gas/.clasp.json`, `.clasprc.json`, and temporary orchestration scratch files are not staged.
   - Review `git diff` to ensure zero personal data, real addresses, coordinates, schedules, institution names, live Apps Script URLs, or secrets are included.
   - Confirm edits live in the canonical `nickwpalmer/Ariadne` checkout.

7. **Pull request & CI gate:**
   - Open or update a pull request targeting `main` (avoid direct unverified pushes).
   - Confirm `.github/workflows/ci.yml` passes all jobs (`verify` and `mobile-e2e`) before merging.

8. **Post-deploy verification:**
   - Confirm `.github/workflows/deploy.yml` succeeds on `main`.
   - Smoke-check both live endpoints:
     - `https://nickwpalmer.github.io/Ariadne/` (fresh load, `?demo`, Home → Menu navigation, no console/chunk errors)
     - `https://nickwpalmer.github.io/Ariadne/bedside.html` (`960×480` bedside layout and narrow mobile viewport)

## Validation

- All parity checks, automated tests, WebKit mobile E2E, privacy checks, and CI workflows pass with zero errors.
- Both live GitHub Pages routes load cleanly after deployment.
