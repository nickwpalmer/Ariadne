"""Opaque-box DOM, CSS, layout, touch, and error probes for Ariadne mobile E2E."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

from playwright.sync_api import Locator, Page

# Selectors where a 44x44px hit target is strictly required on mobile touch viewports.
PRIMARY_CHROME_SELECTOR = (
    "nav.nav a, "
    ".home-v52-top button, .home-v52-top a, "
    ".fab, .fb-bubble, "
    ".sheet-h button, "
    ".page-h .icon-btn, .page-h .btn, "
    ".btn.primary"
)


class ProbeError(AssertionError):
    """Raised when an E2E assertion fails with structured diagnostic details."""


@dataclass
class PageGuard:
    """Tracks console errors, uncaught page errors, and failed requests."""

    origin: str
    page_errors: list[str] = field(default_factory=list)
    console_errors: list[str] = field(default_factory=list)
    local_failures: list[str] = field(default_factory=list)
    external_failures: list[str] = field(default_factory=list)

    def attach(self, page: Page) -> None:
        page.on("pageerror", self._on_page_error)
        page.on("console", self._on_console)
        page.on("requestfailed", self._on_request_failed)
        page.on("response", self._on_response)

    def _on_page_error(self, err: Exception) -> None:
        self.page_errors.append(str(err))

    def _on_console(self, msg: Any) -> None:
        if msg.type != "error":
            return
        text = msg.text or ""
        # Ignore Chromium/WebKit console noise solely for offline third-party fonts.
        loc = (msg.location or {}).get("url", "") if isinstance(msg.location, dict) else ""
        if loc and not loc.startswith(self.origin) and "Failed to load resource" in text:
            self.external_failures.append(f"console-ext: {loc} :: {text}")
            return
        self.console_errors.append(f"{text}" + (f" @ {loc}" if loc else ""))

    def _on_request_failed(self, req: Any) -> None:
        url = req.url or ""
        failure = req.failure or "failed"
        entry = f"{req.method} {url} ({failure})"
        if url.startswith(self.origin):
            self.local_failures.append(entry)
        else:
            self.external_failures.append(entry)

    def _on_response(self, res: Any) -> None:
        if res.status < 400:
            return
        url = res.url or ""
        entry = f"HTTP {res.status} {url}"
        if url.startswith(self.origin):
            self.local_failures.append(entry)
        else:
            self.external_failures.append(entry)

    def errors(self) -> list[str]:
        out: list[str] = []
        for e in self.page_errors:
            out.append(f"pageerror: {e}")
        for e in self.console_errors:
            out.append(f"console.error: {e}")
        for e in self.local_failures:
            out.append(f"local_request_failed: {e}")
        return out

    def assert_clean(self, context: str = "") -> None:
        errs = self.errors()
        if errs:
            prefix = f"[{context}] " if context else ""
            raise ProbeError(f"{prefix}Runtime errors detected:\n  - " + "\n  - ".join(errs[:12]))


def wait_app_ready(page: Page, timeout_ms: int = 10000, wait_skeleton: bool = True) -> None:
    """Wait until the shell/auth screen renders and lazy skeletons settle."""
    page.wait_for_function(
        """() => {
            const root = document.getElementById('app') || document.body;
            if (!root) return false;
            return !!(
                document.querySelector('main.app') ||
                document.querySelector('form[aria-label="Connect device"]') ||
                document.querySelector('.clock, #clock, #bMorning, .bedside') ||
                (root.innerText && root.innerText.trim().length > 0)
            );
        }""",
        timeout=timeout_ms,
    )
    if wait_skeleton:
        try:
            page.wait_for_function(
                "() => document.querySelectorAll('.skeleton').length === 0",
                timeout=timeout_ms,
            )
        except Exception:
            pass
    page.wait_for_timeout(180)


def goto_route(page: Page, base_url: str, route: str, demo: bool = True, timeout_ms: int = 10000) -> None:
    """Navigate cleanly to a hash route under /Ariadne/."""
    clean = route.lstrip("#/")
    query = "?demo" if demo else ""
    target = f"{base_url}{query}#/{clean}"
    current_base = page.url.split("#", 1)[0]
    expected_base = f"{base_url}{query}"
    if current_base == expected_base and page.url.startswith(expected_base):
        page.evaluate("(h) => { location.hash = h; }", f"#/{clean}")
    else:
        page.goto(target, wait_until="domcontentloaded", timeout=timeout_ms)
    wait_app_ready(page, timeout_ms=timeout_ms)
    # Give lazy chunk + thread layout transitions a brief settle window.
    page.wait_for_timeout(200)


def probe_overflow(page: Page) -> dict[str, Any]:
    """Detect horizontal doc overflow AND clipped right-edge interactive controls."""
    return page.evaluate(
        """() => {
            const vw = window.innerWidth;
            const de = document.documentElement;
            const docScrollW = Math.max(de.scrollWidth, document.body ? document.body.scrollWidth : 0);
            const docClientW = de.clientWidth || vw;
            const hasDocOverflow = docScrollW > docClientW + 1;

            const isVis = (el) => {
                if (!el) return false;
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
                const r = el.getBoundingClientRect();
                return r.width > 1 && r.height > 1;
            };

            const isInHScroller = (el) => {
                let p = el.parentElement;
                while (p && p !== document.documentElement) {
                    const cs = getComputedStyle(p);
                    if (/(auto|scroll)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1) {
                        return true;
                    }
                    p = p.parentElement;
                }
                return false;
            };

            const nearestClipAncestor = (el) => {
                let p = el.parentElement;
                while (p && p !== document.documentElement) {
                    const cs = getComputedStyle(p);
                    if (/(hidden|clip)/.test(cs.overflowX)) {
                        return p;
                    }
                    p = p.parentElement;
                }
                return null;
            };

            const clipped = [];
            const candidates = document.querySelectorAll('a, button, input, select, textarea, [role="button"], [role="tab"]');
            for (const el of candidates) {
                if (el.getAttribute('aria-hidden') === 'true') continue;
                if (el.dataset && el.dataset.hapticProxy === 'true') continue;
                if (el.classList.contains('skip-link')) continue;
                if (!isVis(el)) continue;
                if (isInHScroller(el)) continue;

                const r = el.getBoundingClientRect();
                // Skip elements clearly parked off-screen horizontally (e.g. closed drawers or haptic inputs).
                if (r.left < -100) continue;

                // Check viewport clipping.
                if (r.right > vw + 1.5) {
                    clipped.push({
                        reason: 'viewport',
                        tag: el.tagName.toLowerCase(),
                        cls: (typeof el.className === 'string' ? el.className : '').slice(0, 80),
                        text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40),
                        right: Math.round(r.right * 10) / 10,
                        limit: vw,
                        delta: Math.round((r.right - vw) * 10) / 10,
                    });
                    continue;
                }

                // Check hidden/clip ancestor clipping (catches overflow hidden behind #app { overflow-x: clip }).
                const anc = nearestClipAncestor(el);
                if (anc) {
                    const ar = anc.getBoundingClientRect();
                    if (r.right > ar.right + 1.5) {
                        clipped.push({
                            reason: 'ancestor:' + (anc.className || anc.tagName).toString().slice(0, 40),
                            tag: el.tagName.toLowerCase(),
                            cls: (typeof el.className === 'string' ? el.className : '').slice(0, 80),
                            text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40),
                            right: Math.round(r.right * 10) / 10,
                            limit: Math.round(ar.right * 10) / 10,
                            delta: Math.round((r.right - ar.right) * 10) / 10,
                        });
                    }
                }
            }

            return {
                vw,
                docClientW,
                docScrollW,
                hasDocOverflow,
                clippedCount: clipped.length,
                clipped: clipped.slice(0, 12),
            };
        }"""
    )


def assert_no_overflow(page: Page, context: str) -> dict[str, Any]:
    res = probe_overflow(page)
    issues: list[str] = []
    if res["hasDocOverflow"]:
        issues.append(f"document overflow {res['docScrollW']}px > {res['docClientW']}px")
    for c in res["clipped"]:
        issues.append(
            f"clipped {c['tag']}.{c['cls']} ({c['text']!r}) right={c['right']} > {c['limit']} ({c['reason']}, +{c['delta']}px)"
        )
    if issues:
        raise ProbeError(f"[{context}] Overflow/clipping detected:\n  - " + "\n  - ".join(issues))
    return res


def probe_input_fonts(page: Page) -> dict[str, Any]:
    """Check visible text-entry inputs/textareas/selects for iOS Safari auto-zoom (<16px)."""
    return page.evaluate(
        """() => {
            const NON_TEXT = new Set(['checkbox', 'radio', 'switch', 'range', 'color', 'file', 'button', 'submit', 'reset', 'hidden', 'image']);
            const offending = [];
            let total = 0;

            const els = document.querySelectorAll('input, textarea, select');
            for (const el of els) {
                if (el.getAttribute('aria-hidden') === 'true') continue;
                if (el.closest('[aria-hidden="true"]')) continue;
                if (el.dataset && el.dataset.hapticProxy === 'true') continue;
                const tag = el.tagName.toLowerCase();
                if (tag === 'input') {
                    const t = (el.getAttribute('type') || 'text').toLowerCase();
                    if (NON_TEXT.has(t)) continue;
                }
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
                const r = el.getBoundingClientRect();
                if (r.width <= 1 || r.height <= 1 || r.left < -100) continue;
                total += 1;
                const fs = parseFloat(cs.fontSize);
                if (Number.isFinite(fs) && fs < 15.9) {
                    offending.push({
                        tag,
                        type: tag === 'input' ? (el.getAttribute('type') || 'text') : tag,
                        placeholder: (el.getAttribute('placeholder') || el.getAttribute('aria-label') || '').slice(0, 40),
                        cls: (typeof el.className === 'string' ? el.className : '').slice(0, 60),
                        fontSize: Math.round(fs * 100) / 100,
                    });
                }
            }
            return { total, offending };
        }"""
    )


def assert_input_fonts_16px(page: Page, context: str) -> dict[str, Any]:
    res = probe_input_fonts(page)
    if res["offending"]:
        lines = [
            f"{o['tag']}[type={o['type']}] .{o['cls']} ({o['placeholder']!r}) font-size={o['fontSize']}px"
            for o in res["offending"]
        ]
        raise ProbeError(f"[{context}] Sub-16px inputs (iOS auto-zoom risk):\n  - " + "\n  - ".join(lines))
    return res


def probe_touch_targets(page: Page, primary_selector: str = PRIMARY_CHROME_SELECTOR) -> dict[str, Any]:
    """Measure mobile touch targets including ::after/::before expansion and overlap."""
    return page.evaluate(
        """(primarySel) => {
            const parseInsetPx = (val) => {
                const n = parseFloat(val);
                return Number.isFinite(n) ? n : 0;
            };
            const effectiveRect = (el) => {
                const r = el.getBoundingClientRect();
                let left = r.left, right = r.right, top = r.top, bottom = r.bottom;
                for (const pseudo of ['::after', '::before']) {
                    const ps = getComputedStyle(el, pseudo);
                    if (ps.content === 'none' || ps.display === 'none') continue;
                    if (ps.position !== 'absolute') continue;
                    const pl = parseInsetPx(ps.left);
                    const pr = parseInsetPx(ps.right);
                    const pt = parseInsetPx(ps.top);
                    const pb = parseInsetPx(ps.bottom);
                    if (pl < 0) left += pl;
                    if (pr < 0) right -= pr;
                    if (pt < 0) top += pt;
                    if (pb < 0) bottom -= pb;
                }
                return { left, right, top, bottom, width: right - left, height: bottom - top };
            };
            const isVis = (el) => {
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
                if (cs.pointerEvents === 'none') return false;
                const r = el.getBoundingClientRect();
                return r.width > 0.5 && r.height > 0.5 && r.left >= -10;
            };

            const primarySmall = [];
            const severeSmall = [];
            const compactSub44 = [];

            const primaryEls = new Set(Array.from(document.querySelectorAll(primarySel)));
            const all = document.querySelectorAll('a, button, input:not([type="hidden"]), select, textarea, [role="button"], [role="switch"], [role="tab"]');
            let total = 0;

            for (const el of all) {
                if (el.getAttribute('aria-hidden') === 'true') continue;
                if (el.closest('[aria-hidden="true"]')) continue;
                if (el.classList.contains('skip-link')) continue;
                if (el.dataset && el.dataset.hapticProxy === 'true') continue;
                if (el.tagName === 'INPUT' && el.getAttribute('type') === 'checkbox' && el.closest('label')) continue;
                if (!isVis(el)) continue;

                total += 1;
                const eff = effectiveRect(el);
                const w = Math.round(eff.width * 10) / 10;
                const h = Math.round(eff.height * 10) / 10;
                const info = {
                    tag: el.tagName.toLowerCase(),
                    cls: (typeof el.className === 'string' ? el.className : '').slice(0, 60),
                    label: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 35),
                    w,
                    h,
                };

                if (primaryEls.has(el) && (w < 43.5 || h < 43.5)) {
                    primarySmall.push(info);
                } else if (w < 23.5 || h < 23.5) {
                    severeSmall.push(info);
                } else if (w < 43.5 || h < 43.5) {
                    compactSub44.push(info);
                }
            }

            // Detect overlapping hitboxes among siblings in critical chrome containers.
            const overlaps = [];
            const containers = document.querySelectorAll('nav.nav, .home-v52-top, .sheet-h, .seg, .chips');
            for (const c of containers) {
                if (!isVis(c)) continue;
                const items = Array.from(c.querySelectorAll('a, button')).filter(isVis);
                for (let i = 0; i < items.length; i++) {
                    const a = effectiveRect(items[i]);
                    for (let j = i + 1; j < items.length; j++) {
                        // Ignore nested parent/child interactive elements.
                        if (items[i].contains(items[j]) || items[j].contains(items[i])) continue;
                        const b = effectiveRect(items[j]);
                        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                        if (ox >= 4 && oy >= 4) {
                            overlaps.push({
                                container: (c.className || c.tagName).toString().slice(0, 40),
                                a: (items[i].innerText || items[i].getAttribute('aria-label') || items[i].className || '').trim().slice(0, 25),
                                b: (items[j].innerText || items[j].getAttribute('aria-label') || items[j].className || '').trim().slice(0, 25),
                                ox: Math.round(ox * 10) / 10,
                                oy: Math.round(oy * 10) / 10,
                            });
                        }
                    }
                }
            }

            return {
                total,
                primarySmall,
                severeSmall,
                compactSub44Count: compactSub44.length,
                compactSub44Sample: compactSub44.slice(0, 10),
                overlaps: overlaps.slice(0, 10),
            };
        }""",
        primary_selector,
    )


def probe_typography_floor(page: Page, min_px: float = 10.9) -> dict[str, Any]:
    """Detect visible text nodes rendered below the minimum legibility floor (11px)."""
    return page.evaluate(
        """(minPx) => {
            const bad = [];
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = walker.nextNode())) {
                const text = (node.nodeValue || '').trim();
                if (!text) continue;
                const el = node.parentElement;
                if (!el) continue;
                if (el.closest('svg, [aria-hidden="true"], .sr-only, script, style')) continue;
                if (el.classList.contains('skip-link')) continue;
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
                const r = el.getBoundingClientRect();
                if (r.width <= 0.5 || r.height <= 0.5) continue;
                const fs = parseFloat(cs.fontSize);
                if (Number.isFinite(fs) && fs < minPx) {
                    bad.push({
                        tag: el.tagName.toLowerCase(),
                        cls: (typeof el.className === 'string' ? el.className : '').slice(0, 50),
                        text: text.slice(0, 32),
                        fontSize: Math.round(fs * 100) / 100,
                    });
                }
            }
            return { count: bad.length, items: bad.slice(0, 15) };
        }""",
        min_px,
    )


def assert_typography_floor(page: Page, context: str, min_px: float = 10.9) -> dict[str, Any]:
    res = probe_typography_floor(page, min_px=min_px)
    if res["count"] > 0:
        lines = [f"{i['tag']}.{i['cls']} ({i['text']!r})={i['fontSize']}px" for i in res["items"]]
        raise ProbeError(f"[{context}] Sub-11px text detected ({res['count']}):\n  - " + "\n  - ".join(lines))
    return res


def probe_fixed_chrome_collisions(page: Page) -> dict[str, Any]:
    """Check bounding-box collisions among bottom chrome and top-center floating pills."""
    return page.evaluate(
        """() => {
            const getBox = (sel) => {
                const el = document.querySelector(sel);
                if (!el) return null;
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return null;
                const r = el.getBoundingClientRect();
                if (r.width < 1 || r.height < 1) return null;
                return { sel, left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
            };
            const hit = (a, b) => {
                if (!a || !b) return null;
                const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                if (ox >= 2 && oy >= 2) {
                    return { a: a.sel, b: b.sel, ox: Math.round(ox * 10) / 10, oy: Math.round(oy * 10) / 10 };
                }
                return null;
            };

            const collisions = [];
            const toast = getBox('.toast');
            const fab = getBox('.fab');
            const fb = getBox('.fb-bubble');
            const nav = getBox('nav.nav');
            for (const pair of [[toast, fab], [toast, fb], [toast, nav], [fab, fb], [fab, nav], [fb, nav]]) {
                const c = hit(pair[0], pair[1]);
                if (c) collisions.push(c);
            }

            const topPills = ['.timer-pill', '.sync-pill', '.ptr', '.sync-panel'].map(getBox).filter(Boolean);
            for (let i = 0; i < topPills.length; i++) {
                for (let j = i + 1; j < topPills.length; j++) {
                    const c = hit(topPills[i], topPills[j]);
                    if (c) collisions.push(c);
                }
            }

            // Timer pill vs visible header actions.
            const timer = getBox('.timer-pill');
            if (timer) {
                const headerBtns = document.querySelectorAll('.home-v52-top button, .home-v52-top a, .page-h button, .page-h a');
                for (const el of headerBtns) {
                    const cs = getComputedStyle(el);
                    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
                    const r = el.getBoundingClientRect();
                    if (r.width < 1 || r.height < 1) continue;
                    const c = hit(timer, { sel: 'header:' + (el.getAttribute('aria-label') || el.className || el.tagName).toString().slice(0, 30), left: r.left, right: r.right, top: r.top, bottom: r.bottom });
                    if (c) collisions.push(c);
                }
            }

            return {
                present: { toast: !!toast, fab: !!fab, fb: !!fb, nav: !!nav, timer: !!timer },
                collisions,
            };
        }"""
    )


def assert_no_chrome_collisions(page: Page, context: str) -> dict[str, Any]:
    res = probe_fixed_chrome_collisions(page)
    if res["collisions"]:
        lines = [f"{c['a']} × {c['b']} ({c['ox']}×{c['oy']}px)" for c in res["collisions"]]
        raise ProbeError(f"[{context}] Fixed chrome collisions:\n  - " + "\n  - ".join(lines))
    return res


def probe_kb_state(page: Page) -> dict[str, Any]:
    """Inspect html.kb-open, activeElement (detecting haptic proxy traps), and chrome visibility."""
    return page.evaluate(
        """() => {
            const ae = document.activeElement;
            const labelParent = ae ? ae.closest('label[aria-hidden="true"]') : null;
            const isHapticProxy = !!(
                ae && (
                    ae.getAttribute('data-haptic-proxy') === 'true' ||
                    (ae.tagName === 'INPUT' && ae.getAttribute('type') === 'checkbox' && ae.hasAttribute('switch')) ||
                    (ae.tagName === 'INPUT' && ae.getAttribute('type') === 'checkbox' && labelParent)
                )
            );
            const disp = (sel) => {
                const el = document.querySelector(sel);
                return el ? getComputedStyle(el).display : null;
            };
            return {
                hash: location.hash,
                kbOpen: document.documentElement.classList.contains('kb-open'),
                activeTag: ae ? ae.tagName : null,
                activeType: ae ? (ae.getAttribute('type') || '') : '',
                activeAriaHidden: ae ? (ae.getAttribute('aria-hidden') || (labelParent ? 'parent-true' : '')) : '',
                isHapticProxy,
                navDisplay: disp('nav.nav'),
                fabDisplay: disp('.fab'),
                fbDisplay: disp('.fb-bubble'),
            };
        }"""
    )


def probe_bottom_clearance(page: Page) -> dict[str, Any]:
    """Scroll to bottom and verify last visible content block clears nav.nav."""
    return page.evaluate(
        """() => {
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
            const nav = document.querySelector('nav.nav');
            if (!nav) return { hasNav: false, occluded: false };
            const ncs = getComputedStyle(nav);
            if (ncs.display === 'none' || ncs.visibility === 'hidden') return { hasNav: false, occluded: false };
            const navTop = nav.getBoundingClientRect().top;

            const view = document.querySelector('main.app .view');
            if (!view) return { hasNav: true, occluded: false };
            let maxBottom = 0;
            let lowestEl = '';
            const kids = view.querySelectorAll('section, article, .card, .list > *, p, ul, form, .home-v52-card, .row');
            for (const el of kids) {
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
                if (cs.position === 'fixed') continue;
                const r = el.getBoundingClientRect();
                if (r.height < 8 || r.width < 8) continue;
                if (r.bottom > maxBottom) {
                    maxBottom = r.bottom;
                    lowestEl = `${el.tagName.toLowerCase()}.${(el.className || '').toString().slice(0, 40)}`;
                }
            }
            return {
                hasNav: true,
                navTop: Math.round(navTop),
                maxBottom: Math.round(maxBottom),
                lowestEl,
                occluded: maxBottom > navTop + 4,
            };
        }"""
    )


def probe_modal_surface(page: Page, dialog: Locator) -> dict[str, Any]:
    """Verify an open modal/dialog is sized sensibly, unclipped, and has an opaque/frosted backing."""
    handle = dialog.element_handle(timeout=5000)
    if handle is None:
        raise ProbeError("Modal dialog handle not found")
    return page.evaluate(
        """(dlg) => {
            const parseAlpha = (bg) => {
                if (!bg || bg === 'transparent') return 0;
                const m = bg.match(/rgba?\\(([^)]+)\\)/);
                if (!m) return 1;
                const parts = m[1].split(',').map((s) => parseFloat(s.trim()));
                return parts.length >= 4 ? parts[3] : 1;
            };
            const vw = window.innerWidth;
            const box = dlg.querySelector('.sheet, .cmd-box, .dialog-card, [role="document"]') || dlg;
            const r = box.getBoundingClientRect();
            const cs = getComputedStyle(box);
            let maxAlpha = parseAlpha(cs.backgroundColor);
            let hasBackdropBlur = (cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none');

            // Inspect direct surface children if outer shell is a glass wrapper.
            const inner = box.querySelectorAll('.sheet-body, .cmd-results, .card, .qh-grid, .qh-act, .input, textarea, .btn.primary');
            let solidChildren = 0;
            for (const el of inner) {
                const ecs = getComputedStyle(el);
                const a = parseAlpha(ecs.backgroundColor);
                if (a >= 0.55) solidChildren += 1;
                if (el.classList.contains('sheet-body') || el.classList.contains('cmd-results') || el.classList.contains('card')) {
                    if (a > maxAlpha) maxAlpha = a;
                }
            }

            // Check fixed-height clipping trap (like old ChangelogModal height: 270px).
            const cmdRes = box.querySelector('.cmd-results');
            const cmdResHeight = cmdRes ? Math.round(cmdRes.getBoundingClientRect().height) : null;

            return {
                vw,
                boxCls: (box.className || box.tagName).toString().slice(0, 60),
                w: Math.round(r.width * 10) / 10,
                h: Math.round(r.height * 10) / 10,
                left: Math.round(r.left * 10) / 10,
                right: Math.round(r.right * 10) / 10,
                clippedH: r.left < -1.5 || r.right > vw + 1.5,
                bg: cs.backgroundColor,
                maxAlpha: Math.round(maxAlpha * 100) / 100,
                hasBackdropBlur,
                solidChildren,
                cmdResHeight,
            };
        }""",
        handle,
    )


def assert_modal_legible(page: Page, dialog: Locator, context: str, min_width_ratio: float = 0.72) -> dict[str, Any]:
    res = probe_modal_surface(page, dialog)
    issues: list[str] = []
    if res["clippedH"]:
        issues.append(f"modal clipped horizontally: left={res['left']} right={res['right']} vw={res['vw']}")
    if res["h"] < 80:
        issues.append(f"modal suspiciously short: h={res['h']}px")
    if res["maxAlpha"] < 0.55 and not res["hasBackdropBlur"]:
        issues.append(f"modal surface appears transparent: bg={res['bg']} maxAlpha={res['maxAlpha']} blur={res['hasBackdropBlur']}")
    min_w = min(280, res["vw"] * min_width_ratio)
    if res["w"] < min_w:
        issues.append(f"modal too narrow on mobile: w={res['w']}px < {round(min_w)}px")
    if issues:
        raise ProbeError(f"[{context}] Modal legibility check failed ({res['boxCls']}):\n  - " + "\n  - ".join(issues))
    return res


def probe_heading_hierarchy(page: Page) -> dict[str, Any]:
    return page.evaluate(
        """() => {
            const h1s = Array.from(document.querySelectorAll('h1')).filter((el) => {
                const cs = getComputedStyle(el);
                return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getBoundingClientRect().height > 0;
            });
            return {
                count: h1s.length,
                sizes: h1s.map((el) => Math.round(parseFloat(getComputedStyle(el).fontSize) * 10) / 10),
                texts: h1s.map((el) => (el.innerText || '').trim().slice(0, 30)),
            };
        }"""
    )


def save_shot(page: Page, shots_dir: Optional[Path], name: str) -> Optional[Path]:
    """Capture a viewport screenshot when --screenshots is configured."""
    if shots_dir is None:
        return None
    shots_dir.mkdir(parents=True, exist_ok=True)
    safe = re.sub(r"[^a-zA-Z0-9._-]+", "_", name).strip("_")
    out = shots_dir / f"{safe}.png"
    page.screenshot(path=str(out), full_page=False)
    return out
