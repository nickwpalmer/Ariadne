---
name: mobile-qa
description: >-
  Builds Ariadne and runs real Playwright WebKit and Chromium mobile E2E checks
  plus screenshot inspection across iPhone viewports. Use this skill whenever
  UI, CSS, modal, navigation, service worker, Thread Canvas, or bedside display
  changes are made before committing or releasing.
---

# Ariadne Mobile QA

Run real-browser mobile verification against the production `dist/` bundle served at `/Ariadne/`.

## Steps

1. **Build the production bundle:**
   ```bash
   npm run build
   ```
   Confirm `tsc --noEmit` and `vite build` exit `0` with no errors.

2. **Ensure Playwright browsers are installed (first run only if missing):**
   ```bash
   python3 -m pip install playwright
   python3 -m playwright install webkit chromium
   ```

3. **Run the mobile E2E suite against `dist/`:**
   - Full cross-engine pass (recommended before releases):
     ```bash
     python3 tests/e2e/mobile_e2e.py --dist dist --browser both --screenshots /tmp/ariadne_mobile_qa
     ```
   - Fast WebKit-focused pass (matches iOS Safari engine):
     ```bash
     python3 tests/e2e/mobile_e2e.py --dist dist --browser webkit --screenshots /tmp/ariadne_mobile_qa
     ```

4. **Confirm every automated assertion passes** across `320×568`, `375×812`, `390×844`, `402×874`, `430×932`, landscape `844×390`, and keyboard-open `402×478`:
   - Zero `html.kb-open` regressions or hidden nav/FAB after haptics or toggle interactions.
   - Zero horizontal overflow (`scrollWidth <= clientWidth`).
   - Zero clipped controls or fixed chrome collisions (Dynamic Island, status bar, toast, FAB, feedback bubble, `.flow-nav`).
   - All text-entry `<input>`, `<textarea>`, and `<select>` elements use `font-size >= 16px` (no iOS Safari auto-zoom).
   - Coarse-pointer touch targets meet `>= 44×44px`.
   - Zero unreadable tiny fonts (`< 11px`).
   - Zero console/page errors or failed lazy-chunk fetches.

5. **Inspect key screenshots in `/tmp/ariadne_mobile_qa`:**
   Open and visually review representative PNG captures for both Night and Daylight themes (Home, Menu, Tasks, Calendar, Habits, Atlas, CommandPalette, Sheets/Modals, landscape, keyboard-open, and `bedside.html`). Look for subtle visual overlap, contrast issues, Thread clipping, or cramped spacing that geometry assertions miss.

6. **Clean up temporary screenshots:**
   ```bash
   rm -rf /tmp/ariadne_mobile_qa
   ```

## Validation

- `python3 tests/e2e/mobile_e2e.py` exits `0`.
- Key screenshots across portrait, landscape, and keyboard-open sizes are visually inspected with no unresolved layout or contrast defects.
- Any defect found is fixed in source and re-verified from Step 1 before committing.
