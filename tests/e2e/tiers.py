"""Tiers 1-4 opaque-box mobile E2E test definitions for Ariadne."""

from __future__ import annotations

from typing import Optional

from playwright.sync_api import Page

from .probes import (
    ProbeError,
    assert_input_fonts_16px,
    assert_modal_legible,
    assert_no_chrome_collisions,
    assert_no_overflow,
    assert_typography_floor,
    goto_route,
    probe_bottom_clearance,
    probe_heading_hierarchy,
    probe_kb_state,
    probe_touch_targets,
    save_shot,
    wait_app_ready,
)
from .suite import SkipTest, TestContext, register_test

ALL_ROUTES: list[tuple[str, str]] = [
    ("home", "home"),
    ("menu", "menu"),
    ("tasks", "tasks"),
    ("tasks_inbox", "tasks?view=inbox"),
    ("atlas", "atlas"),
    ("calendar", "calendar"),
    ("log", "log"),
    ("journal", "journal"),
    ("school", "school"),
    ("school_degree", "school/degree"),
    ("school_scholarships", "school/scholarships"),
    ("school_history", "school/history"),
    ("health", "health"),
    ("health_mind", "health/mind"),
    ("habits", "habits"),
    ("reading", "reading"),
    ("goals", "goals"),
    ("review", "review"),
    ("review_patterns", "review/patterns"),
    ("people", "people"),
    ("records", "records"),
    ("records_things", "records/things"),
    ("notes", "notes"),
    ("more", "more"),
    ("settings", "settings"),
    ("help", "help"),
    ("checkin_morning", "checkin/morning"),
    ("checkin_night", "checkin/night"),
    ("area_education", "area/education"),
]

KEY_VIEWPORT_ROUTES: list[str] = [
    "home",
    "menu",
    "tasks",
    "calendar",
    "calendar/free",
    "habits",
    "log",
    "journal",
    "school",
    "health",
    "health/mind",
    "atlas",
    "settings",
]

ALL_VIEWPORTS: list[tuple[str, int, int]] = [
    ("se_320x568", 320, 568),
    ("mini_375x812", 375, 812),
    ("iphone_390x844", 390, 844),
    ("pro_402x874", 402, 874),
    ("promax_430x932", 430, 932),
    ("landscape_844x390", 844, 390),
    ("kb_402x478", 402, 478),
]


def _close_any_dialog(page: Page) -> None:
    """Close the topmost open dialog via its Close/Esc button or Escape key."""
    dlg = page.locator('[role="dialog"]').last
    if dlg.count() == 0 or not dlg.is_visible():
        return
    for sel in ('button[aria-label="Close"]', 'button:has-text("Esc")', 'button:has-text("Got it")'):
        btn = dlg.locator(sel).first
        if btn.count() > 0 and btn.is_visible():
            try:
                btn.tap(timeout=2000)
            except Exception as exc:
                if "does not support tap" in str(exc):
                    btn.click(timeout=2000)
            page.wait_for_timeout(280)
            if dlg.count() == 0 or not dlg.is_visible():
                return
            break
    page.keyboard.press("Escape")
    page.wait_for_timeout(280)


def _find_visible_search_trigger(page: Page):
    """Find a visible Search button on the current screen (ignoring hidden desktop sidebar)."""
    candidates = page.locator('button[aria-label="Search"], button:has-text("Search"), a:has-text("Search")')
    for i in range(candidates.count()):
        el = candidates.nth(i)
        if el.is_visible():
            box = el.bounding_box()
            if box and box["width"] > 10 and box["height"] > 10 and box["x"] >= 0:
                return el
    return None


def _open_first_task_sheet(page: Page) -> bool:
    """Open TaskSheet for the first visible task on #/tasks."""
    row_btns = page.locator("main.app .task .t-body, main.app .task .t-title, main.app button.t-main, main.app .task-title")
    for i in range(row_btns.count()):
        el = row_btns.nth(i)
        if el.is_visible():
            el.tap()
            page.wait_for_timeout(200)
            if page.locator('[role="dialog"]').count() > 0:
                return True
    # Fallback: click any button inside a task row that is not a checkbox/snooze/delete.
    fallback = page.locator('main.app .task button:not(.check):not(.snooze-btn):not([aria-label*="Delete"]):not([aria-label*="Remove"])')
    for i in range(fallback.count()):
        el = fallback.nth(i)
        if el.is_visible():
            el.tap()
            page.wait_for_timeout(200)
            if page.locator('[role="dialog"]').count() > 0:
                return True
    return False


def _trigger_toast(page: Page, base_url: str) -> None:
    """Create a synthetic note via Capture to reliably display a real toast."""
    fab = page.locator("button.fab")
    if fab.count() > 0 and fab.first.is_visible():
        fab.first.tap()
        page.wait_for_timeout(160)
        # FAB fan expands with Capture / Task button
        task_btn = page.locator('.fan button:has-text("Task"), .fan button[aria-label*="Task"]').first
        if task_btn.count() > 0 and task_btn.is_visible():
            task_btn.tap()
        else:
            note_btn = page.locator('.fan button:has-text("Note"), .fan button[aria-label*="Note"]').first
            if note_btn.count() > 0 and note_btn.is_visible():
                note_btn.tap()
        page.wait_for_timeout(220)
    else:
        goto_route(page, base_url, "tasks")
        fab.first.tap()
        page.wait_for_timeout(220)

    dlg = page.locator('[role="dialog"]').last
    if dlg.count() > 0 and dlg.is_visible():
        ta = dlg.locator("textarea").first
        ta.fill("Synthetic E2E toast check task")
        dlg.locator('button.btn.primary:has-text("Save")').first.tap()
        page.wait_for_timeout(250)


def _toggle_theme(page: Page) -> str:
    """Click the visible theme toggle or switch theme via CommandPalette."""
    btn = page.locator("button.theme-toggle").first
    if btn.count() > 0 and btn.is_visible():
        btn.tap()
        page.wait_for_timeout(220)
        return page.evaluate("() => document.documentElement.dataset.theme || 'dark'")
    # Fallback via CommandPalette
    page.keyboard.press("Control+k")
    page.wait_for_timeout(180)
    dlg = page.locator('[role="dialog"]').last
    if dlg.count() > 0 and dlg.is_visible():
        inp = dlg.locator("input").first
        inp.fill("Toggle Daylight")
        page.wait_for_timeout(100)
        dlg.locator('.cmd-row:has-text("Toggle Daylight")').first.tap()
        page.wait_for_timeout(240)
    return page.evaluate("() => document.documentElement.dataset.theme || 'dark'")


# =============================================================================
# TIER 1 — Feature Coverage (Isolated Happy Paths)
# =============================================================================

@register_test("T1-01_auth_screen_loads", 1, "Auth screen loads and Demo entry works")
def t1_auth_screen(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        page.goto(ctx.base_url, wait_until="domcontentloaded", timeout=10000)
        wait_app_ready(page)
        form = page.locator('form[aria-label="Connect device"]')
        if form.count() == 0 or not form.first.is_visible():
            raise ProbeError("Auth form 'Connect device' did not render without ?demo")
        assert_no_overflow(page, "auth@390x844")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_auth_390x844"))

        # Enter demo mode via UI button/link if present, otherwise via ?demo.
        demo_trigger = page.locator('a:has-text("demo"), button:has-text("demo"), a:has-text("Demo"), button:has-text("Demo"), a:has-text("Try"), button:has-text("Try")').first
        if demo_trigger.count() > 0 and demo_trigger.is_visible():
            demo_trigger.tap()
            page.wait_for_timeout(350)
            wait_app_ready(page)
        else:
            goto_route(page, ctx.base_url, "home", demo=True)
            ctx.note("No visible demo trigger button on Auth screen; navigated via ?demo")
        if page.locator("main.app").count() == 0:
            raise ProbeError("App shell did not render after entering demo mode")
        guard.assert_clean("T1-01")
    finally:
        pg_ctx.close()


@register_test("T1-02_home_demo_boot_completeness", 1, "Cold ?demo Home boot renders greeting, A stage, and demo-row pills")
def t1_home_demo_boot(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "home", demo=True)
        # Wait slightly longer for lazy demo-rows bootstrap if applicable.
        page.wait_for_timeout(350)
        if page.locator(".home-v52-heading h1").count() == 0:
            raise ProbeError("Home greeting <h1> not visible")
        if page.locator(".home-a-hit").count() == 0:
            raise ProbeError("Home centerpiece A hit target (.home-a-hit) missing")
        if page.locator(".home-v52-deck").count() == 0:
            raise ProbeError("Home deck (.home-v52-deck) missing")

        habits_pill = page.locator(".home-v52-habits")
        sleep_pill = page.locator(".home-v52-sleep")
        if habits_pill.count() == 0 or not habits_pill.first.is_visible():
            raise ProbeError("Cold ?demo Home boot missing Habits pill (.home-v52-habits) — check centralized demo-rows.ts registration")
        if sleep_pill.count() == 0 or not sleep_pill.first.is_visible():
            raise ProbeError("Cold ?demo Home boot missing Sleep/Ring readiness pill (.home-v52-sleep) — check centralized demo-rows.ts registration")

        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_home_night_390x844"))
        guard.assert_clean("T1-02")
    finally:
        pg_ctx.close()


@register_test("T1-03_home_a_tap_to_menu_and_back", 1, "Tap Home centerpiece A -> #/menu -> tap A returns to #/home")
def t1_home_a_menu(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "home")
        page.locator(".home-a-hit").tap()
        page.wait_for_timeout(350)
        wait_app_ready(page)
        if not page.url.endswith("#/menu"):
            raise ProbeError(f"Expected #/menu after tapping Home A, got {page.url}")
        groups = {
            "Reflect": ["journal", "log", "health", "habits", "review"],
            "Explore": ["atlas", "people", "reading", "notes", "records"],
            "Organize": ["plan", "tasks", "calendar", "goals", "school"],
        }
        for name, routes in groups.items():
            page.get_by_role("button", name=name, exact=True).tap()
            links = page.locator(".menu-view-nav:visible a:visible")
            actual = links.evaluate_all("(items) => items.map(a => a.hash.slice(2))")
            if actual != routes:
                raise ProbeError(f"Unexpected rooms in {name}: {actual}")
        assert_no_overflow(page, "room groups")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_menu_night_390x844"))

        page.locator("#ariadne-menu-a-slot").tap()
        page.wait_for_timeout(300)
        if not page.url.endswith("#/home"):
            raise ProbeError(f"Expected #/home after tapping Menu A, got {page.url}")
        guard.assert_clean("T1-03")
    finally:
        pg_ctx.close()


@register_test("T1-03b_rooms_return", 1, "Back restores the room group, scroll position and keyboard focus")
def t1_rooms_return(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(320, 568)
    try:
        goto_route(page, ctx.base_url, "home")
        page.locator(".home-a-hit").tap()
        for group, route in [("Organize", "plan"), ("Organize", "school"), ("Explore", "records")]:
            switch = page.get_by_role("button", name=group, exact=True)
            if switch.get_attribute("aria-pressed") != "true":
                switch.tap()
            room = page.locator(f'.room-index a[href="#/{route}"]')
            # WebKit can scroll again while bringing the tap target into view.
            # Measure where the user actually left the menu, before the hash changes.
            room.evaluate("""a => {
                a.scrollIntoView({block: 'center'})
                a.addEventListener('click', () => { window.roomDepartureY = scrollY }, {once: true, capture: true})
            }""")
            room.tap()
            y = page.evaluate("window.roomDepartureY")
            if route == "records" and y < 1:
                raise ProbeError("Expected a scrolled menu on the small phone")
            page.wait_for_url(f"**#/{route}", timeout=4000)
            page.locator(".room-index").wait_for(state="hidden")
            wait_app_ready(page)
            page.go_back()
            room.wait_for(state="visible", timeout=4000)
            actual = page.evaluate("scrollY")
            if abs(actual - y) >= 2:
                raise ProbeError(f"Returning from {route} restored scrollY={actual}, expected {y}")
            if not room.evaluate("a => document.activeElement === a"):
                raise ProbeError(f"Lost focus returning from {route}")
        assert_no_overflow(page, "room return")
        page.locator("#ariadne-menu-a-slot").tap()
        page.locator(".home-a-hit").wait_for()
        guard.assert_clean("T1-03b")
    finally:
        pg_ctx.close()


@register_test("T1-03c_rooms_keyboard", 1, "All rooms opens at the selected group for keyboard users")
def t1_rooms_keyboard(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(1280, 800, device_scale_factor=1, is_mobile=False, has_touch=False)
    try:
        goto_route(page, ctx.base_url, "home")
        page.get_by_role("link", name="All rooms").press("Enter")
        page.locator('.room-switch button[aria-pressed="true"]:focus').wait_for(timeout=5000)
        page.keyboard.press("Tab")
        page.keyboard.press("Tab")
        page.keyboard.press("Enter")
        page.locator('.room-switch button[aria-pressed="true"]').filter(has_text="Explore").wait_for(timeout=5000)
        page.keyboard.press("Tab")
        page.locator('.room-index a[href="#/atlas"]:focus').wait_for(timeout=5000)
        guard.assert_clean("T1-03c")
    finally:
        pg_ctx.close()


@register_test("T1-04_menu_search_finds_courses_cold", 1, "Menu Search trigger opens CommandPalette and finds courses on cold boot")
def t1_menu_search_courses(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "menu")
        trigger = _find_visible_search_trigger(page)
        if trigger is None:
            raise ProbeError("No visible Search trigger found on #/menu")
        trigger.tap()
        page.wait_for_timeout(220)
        dlg = page.locator('[role="dialog"]').last
        if dlg.count() == 0 or not dlg.is_visible():
            raise ProbeError("CommandPalette dialog did not open from #/menu Search trigger")

        inp = dlg.locator("input").first
        inp.fill("MATH")
        page.wait_for_timeout(180)
        course_hits = dlg.locator('.cmd-row:has-text("MATH")')
        if course_hits.count() == 0:
            raise ProbeError("Cold boot Search for 'MATH' returned 0 matches — verify centralized demo course registration")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_command_palette_390x844"))
        _close_any_dialog(page)
        guard.assert_clean("T1-04")
    finally:
        pg_ctx.close()


def _register_route_tests() -> None:
    for slug, route in ALL_ROUTES:
        def _make_fn(r: str, s: str):
            def _test(ctx: TestContext) -> None:
                pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
                try:
                    goto_route(page, ctx.base_url, r)
                    body_len = page.evaluate("() => (document.querySelector('main.app')?.innerText || '').trim().length")
                    if body_len == 0:
                        raise ProbeError(f"Route #/{r} rendered empty <main.app>")
                    h = probe_heading_hierarchy(page)
                    if h["sizes"]:
                        ctx.metrics["h1_sizes"] = h["sizes"]
                    # Capture key routes for visual QA inspection.
                    if s in ("tasks", "calendar", "habits", "log", "journal", "school", "health_mind", "atlas", "records", "settings"):
                        save_shot(page, ctx.shots_dir, ctx.shot_name(f"t1_route_{s}_390x844"))
                    guard.assert_clean(f"route:#/{r}")
                finally:
                    pg_ctx.close()
            return _test

        register_test(f"T1-route-{slug}", 1, f"Route #/{route} renders cleanly with 0 errors")(_make_fn(route, slug))


_register_route_tests()


@register_test("T1-06_modals_open_close", 1, "Core modals & sheets open and close cleanly")
def t1_modals_open_close(ctx: TestContext) -> None:
    # Mobile modals
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        opened: list[str] = []

        # 1. CommandPalette (via Home Search)
        goto_route(page, ctx.base_url, "home")
        page.locator('.home-v52-top button[aria-label="Search"]').tap()
        palette = page.get_by_role("dialog", name="Global search and command palette")
        palette.get_by_role("button", name="Esc", exact=True).tap()
        palette.wait_for(state="hidden")
        opened.append("CommandPalette")

        # 2. FeedbackSheet (via Home feedback button)
        fb_btn = page.locator('.home-v52-top button.home-fb-btn')
        if fb_btn.count() > 0 and fb_btn.first.is_visible():
            fb_btn.first.tap()
            page.wait_for_timeout(200)
            if page.locator('[role="dialog"]').count() == 0:
                raise ProbeError("FeedbackSheet failed to open")
            save_shot(page, ctx.shots_dir, ctx.shot_name("t1_modal_feedback_390x844"))
            _close_any_dialog(page)
            opened.append("FeedbackSheet")

        # 3. FeelSheet (via Menu Quick Log Mood)
        goto_route(page, ctx.base_url, "menu")
        page.locator('.menu-quick-log button:has-text("Mood")').tap()
        page.get_by_role("dialog", name="Log Mood").wait_for(state="visible")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_modal_feel_390x844"))
        _close_any_dialog(page)
        opened.append("FeelSheet")

        # 4. Capture (via Menu Quick Log Task)
        page.locator('.menu-quick-log button:has-text("Task")').tap()
        page.wait_for_timeout(200)
        if page.locator('[role="dialog"]').count() == 0:
            raise ProbeError("Capture sheet failed to open")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_modal_capture_390x844"))
        _close_any_dialog(page)
        opened.append("Capture")

        # 5. JournalEditor
        goto_route(page, ctx.base_url, "journal")
        page.locator('button[aria-label="New entry"], button:has-text("New entry")').first.tap()
        page.wait_for_timeout(200)
        if page.locator('[role="dialog"]').count() == 0:
            raise ProbeError("JournalEditor failed to open")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_modal_journal_390x844"))
        _close_any_dialog(page)
        opened.append("JournalEditor")

        # 6. TaskSheet
        goto_route(page, ctx.base_url, "tasks")
        if _open_first_task_sheet(page):
            save_shot(page, ctx.shots_dir, ctx.shot_name("t1_modal_task_390x844"))
            _close_any_dialog(page)
            opened.append("TaskSheet")
        else:
            ctx.note("No clickable task row found to open TaskSheet")

        # 7. EventSheet
        goto_route(page, ctx.base_url, "calendar")
        page.locator('button:has-text("Event")').first.tap()
        page.wait_for_timeout(200)
        if page.locator('[role="dialog"]').count() == 0:
            raise ProbeError("EventSheet failed to open")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_modal_event_390x844"))
        _close_any_dialog(page)
        opened.append("EventSheet")

        # 8. ChangelogModal
        goto_route(page, ctx.base_url, "settings")
        cl_btn = page.locator('button:has-text("What’s new"), button:has-text("What\'s new")').first
        cl_btn.scroll_into_view_if_needed()
        cl_btn.tap()
        page.wait_for_timeout(220)
        if page.locator('[role="dialog"]').count() == 0:
            raise ProbeError("ChangelogModal failed to open")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_modal_changelog_390x844"))
        _close_any_dialog(page)
        opened.append("ChangelogModal")

        guard.assert_clean("T1-06-mobile")
        ctx.note(f"Verified mobile modals: {', '.join(opened)}")
    finally:
        pg_ctx.close()

    # 9. QuickHub (desktop/tablet width where Home centerpiece opens QuickHub)
    d_ctx, d_page, d_guard = ctx.new_mobile_page(1024, 768, device_scale_factor=2, is_mobile=False, has_touch=False)
    try:
        goto_route(d_page, ctx.base_url, "home")
        d_page.locator(".home-a-hit").click()
        hub = d_page.get_by_role("dialog")
        hub.wait_for(state="visible")
        save_shot(d_page, ctx.shots_dir, ctx.shot_name("t1_modal_quickhub_1024x768"))
        hub.get_by_role("button", name="Close", exact=True).click()
        hub.wait_for(state="hidden")
        d_guard.assert_clean("T1-06-quickhub")
    finally:
        d_ctx.close()


@register_test("T1-07_bedside_960x480_awake_night", 1, "bedside.html ?demo=awake and ?demo=night at 960×480")
def t1_bedside_echo(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(960, 480, device_scale_factor=1, is_mobile=False, has_touch=True)
    try:
        for mode in ("awake", "night"):
            page.goto(f"{ctx.base_url}bedside.html?demo={mode}", wait_until="domcontentloaded", timeout=10000)
            wait_app_ready(page, wait_skeleton=False)
            assert_no_overflow(page, f"bedside?demo={mode}@960x480")
            save_shot(page, ctx.shots_dir, ctx.shot_name(f"t1_bedside_960x480_{mode}"))
        guard.assert_clean("T1-07")
    finally:
        pg_ctx.close()


@register_test("T1-08_theme_toggle_night_day", 1, "Theme toggle switches Night <-> Daylight colors cleanly")
def t1_theme_toggle(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "home")
        before = page.evaluate("() => ({ theme: document.documentElement.dataset.theme || 'dark', bg: getComputedStyle(document.body).backgroundColor })")
        _toggle_theme(page)
        after = page.evaluate("() => ({ theme: document.documentElement.dataset.theme || 'dark', bg: getComputedStyle(document.body).backgroundColor })")
        if before["theme"] == after["theme"]:
            raise ProbeError(f"Theme did not change on toggle: {before} -> {after}")
        if before["bg"] == after["bg"]:
            raise ProbeError(f"Body background color did not update on theme toggle: {before['bg']}")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t1_home_day_390x844"))
        _toggle_theme(page)
        restored = page.evaluate("() => document.documentElement.dataset.theme || 'dark'")
        if restored != before["theme"]:
            raise ProbeError(f"Theme did not toggle back: expected {before['theme']}, got {restored}")
        guard.assert_clean("T1-08")
    finally:
        pg_ctx.close()


# =============================================================================
# TIER 2 — Boundary, Corner Cases & iOS Safari Traps
# =============================================================================

@register_test("T2-01_p0_haptics_kb_open_regression", 2, "P0: Haptics & non-text focus never trigger kb-open or hide nav/FAB")
def t2_haptics_kb_open(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "home")
        # 1. Tap Home A (invokes haptic() directly in Home.tsx!)
        page.locator(".home-a-hit").tap()
        page.wait_for_timeout(320)
        st_menu = probe_kb_state(page)
        if st_menu["kbOpen"] or st_menu["isHapticProxy"] or st_menu["navDisplay"] == "none":
            raise ProbeError(f"P0 regression after tapping Home A -> #/menu: {st_menu}")

        # 2. Navigate via TabBar to Tasks
        page.locator('nav.nav a[href="#/tasks"]').tap()
        page.wait_for_timeout(280)
        st_tasks = probe_kb_state(page)
        if st_tasks["kbOpen"] or st_tasks["isHapticProxy"] or st_tasks["navDisplay"] == "none" or st_tasks["fabDisplay"] == "none":
            raise ProbeError(f"P0 regression on #/tasks after Home A tap: {st_tasks}")

        # 3. Toggle checkboxes / tabs / chips inside Tasks
        chk = page.locator("main.app .check, main.app button.check").first
        if chk.count() > 0 and chk.is_visible():
            chk.tap()
            page.wait_for_timeout(180)
        st_after_chk = probe_kb_state(page)
        if st_after_chk["kbOpen"] or st_after_chk["isHapticProxy"] or st_after_chk["navDisplay"] == "none":
            raise ProbeError(f"P0 regression after toggling task checkbox: {st_after_chk}")

        # 4. Production installHaptics() simulation: focus a hidden checkbox switch input
        #    (demo mode skips installHaptics(), so we test the syncKb contract directly!)
        page.evaluate(
            """() => {
                const lbl = document.createElement('label');
                lbl.setAttribute('aria-hidden', 'true');
                lbl.style.cssText = 'position:fixed;left:-200px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;';
                const inp = document.createElement('input');
                inp.type = 'checkbox';
                inp.setAttribute('switch', '');
                inp.tabIndex = -1;
                inp.dataset.hapticProxy = 'true';
                lbl.appendChild(inp);
                document.body.appendChild(lbl);
                inp.focus();
                inp.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
                window.__testHapticLbl = lbl;
            }"""
        )
        page.wait_for_timeout(150)
        st_sim = probe_kb_state(page)
        page.evaluate("() => { window.__testHapticLbl?.remove(); delete window.__testHapticLbl; }")
        if st_sim["kbOpen"] or st_sim["navDisplay"] == "none" or st_sim["fabDisplay"] == "none":
            raise ProbeError(f"syncKb falsely treated hidden checkbox switch focus as keyboard-open: {st_sim}")

        # 5. Also verify Settings switches never trip kb-open
        goto_route(page, ctx.base_url, "settings")
        sw = page.locator('main.app [role="switch"], main.app input[type="checkbox"]').first
        if sw.count() > 0 and sw.is_visible():
            sw.tap()
            page.wait_for_timeout(180)
            st_sw = probe_kb_state(page)
            if st_sw["kbOpen"] or st_sw["navDisplay"] == "none":
                raise ProbeError(f"P0 regression after toggling Settings switch: {st_sw}")

        guard.assert_clean("T2-01")
    finally:
        pg_ctx.close()


@register_test("T2-02_viewport_matrix_overflow", 2, "Zero doc overflow & clipped controls across 7 mobile viewports")
def t2_viewport_matrix(ctx: TestContext) -> None:
    failures: list[str] = []
    for label, w, h in ALL_VIEWPORTS:
        pg_ctx, page, guard = ctx.new_mobile_page(w, h)
        try:
            for route in KEY_VIEWPORT_ROUTES:
                goto_route(page, ctx.base_url, route)
                try:
                    assert_no_overflow(page, f"{label} #/{route}")
                except ProbeError as exc:
                    failures.append(str(exc))
                if label == "mini_375x812" and route in ("home", "calendar/free", "tasks"):
                    save_shot(page, ctx.shots_dir, ctx.shot_name(f"t2_{label}_{route.replace('/', '_')}"))
                if label == "landscape_844x390" and route == "home":
                    save_shot(page, ctx.shots_dir, ctx.shot_name(f"t2_{label}_home"))
                if label == "kb_402x478" and route == "tasks":
                    save_shot(page, ctx.shots_dir, ctx.shot_name(f"t2_{label}_tasks"))
            guard_errs = guard.errors()
            if guard_errs:
                failures.append(f"[{label}] runtime errors: {guard_errs[:3]}")
        finally:
            pg_ctx.close()
    if failures:
        raise ProbeError(f"{len(failures)} viewport overflow/clipping failure(s):\n" + "\n".join(failures[:12]))


@register_test("T2-03_all_routes_overflow_390", 2, "Zero overflow & zero right-edge clipped controls across all 29 routes @ 390×844")
def t2_all_routes_overflow(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    failures: list[str] = []
    try:
        for _, route in ALL_ROUTES:
            goto_route(page, ctx.base_url, route)
            try:
                assert_no_overflow(page, f"390x844 #/{route}")
            except ProbeError as exc:
                failures.append(str(exc))
        if guard.errors():
            failures.append(f"Runtime errors: {guard.errors()[:4]}")
    finally:
        pg_ctx.close()
    if failures:
        raise ProbeError(f"{len(failures)} route overflow/clip failure(s):\n" + "\n".join(failures[:12]))


@register_test("T2-04_bedside_narrow_390x844", 2, "bedside.html ?demo=awake and ?demo=night have zero overflow at 390×844")
def t2_bedside_narrow(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    failures: list[str] = []
    try:
        for mode in ("awake", "night"):
            page.goto(f"{ctx.base_url}bedside.html?demo={mode}", wait_until="domcontentloaded", timeout=10000)
            wait_app_ready(page, wait_skeleton=False)
            try:
                assert_no_overflow(page, f"bedside?demo={mode}@390x844")
            except ProbeError as exc:
                failures.append(str(exc))
            save_shot(page, ctx.shots_dir, ctx.shot_name(f"t2_bedside_390x844_{mode}"))
        guard.assert_clean("T2-04")
    finally:
        pg_ctx.close()
    if failures:
        raise ProbeError("\n".join(failures))


@register_test("T2-05_input_font_size_16px", 2, "All visible inputs/textareas/selects >= 16px (closed views + open sheets)")
def t2_input_font_floor(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    failures: list[str] = []
    try:
        # Check closed views that host form inputs.
        for route in ("tasks", "atlas", "notes", "journal", "records", "log", "people", "settings"):
            goto_route(page, ctx.base_url, route)
            try:
                assert_input_fonts_16px(page, f"#/{route}")
            except ProbeError as exc:
                failures.append(str(exc))

        # CommandPalette
        goto_route(page, ctx.base_url, "home")
        page.locator('.home-v52-top button[aria-label="Search"]').tap()
        palette = page.locator('.cmd-box[role="dialog"] input')
        palette.wait_for(state="visible")
        try:
            assert_input_fonts_16px(page, "modal:CommandPalette")
        except ProbeError as exc:
            failures.append(str(exc))
        _close_any_dialog(page)
        palette.wait_for(state="hidden")

        # Capture
        goto_route(page, ctx.base_url, "menu")
        page.locator('.menu-quick-log button:has-text("Task")').tap()
        page.wait_for_timeout(180)
        try:
            assert_input_fonts_16px(page, "modal:Capture")
        except ProbeError as exc:
            failures.append(str(exc))
        _close_any_dialog(page)

        # FeelSheet
        page.locator('.menu-quick-log button:has-text("Mood")').tap()
        page.wait_for_timeout(180)
        try:
            assert_input_fonts_16px(page, "modal:FeelSheet")
        except ProbeError as exc:
            failures.append(str(exc))
        _close_any_dialog(page)

        # FeedbackSheet
        goto_route(page, ctx.base_url, "home")
        fb = page.locator(".home-v52-top button.home-fb-btn")
        if fb.count() > 0 and fb.first.is_visible():
            fb.first.tap()
            page.wait_for_timeout(180)
            try:
                assert_input_fonts_16px(page, "modal:FeedbackSheet")
            except ProbeError as exc:
                failures.append(str(exc))
            _close_any_dialog(page)

        # JournalEditor
        goto_route(page, ctx.base_url, "journal")
        page.locator('button[aria-label="New entry"], button:has-text("New entry")').first.tap()
        page.wait_for_timeout(180)
        try:
            assert_input_fonts_16px(page, "modal:JournalEditor")
        except ProbeError as exc:
            failures.append(str(exc))
        _close_any_dialog(page)

        # TaskSheet (specifically catches subtask "+ Add a step" inline 14px input!)
        goto_route(page, ctx.base_url, "tasks")
        if _open_first_task_sheet(page):
            try:
                assert_input_fonts_16px(page, "modal:TaskSheet")
            except ProbeError as exc:
                failures.append(str(exc))
            _close_any_dialog(page)

        # EventSheet
        goto_route(page, ctx.base_url, "calendar")
        page.locator('button:has-text("Event")').first.tap()
        page.wait_for_timeout(180)
        try:
            assert_input_fonts_16px(page, "modal:EventSheet")
        except ProbeError as exc:
            failures.append(str(exc))
        _close_any_dialog(page)

        guard.assert_clean("T2-05")
    finally:
        pg_ctx.close()
    if failures:
        raise ProbeError("\n".join(failures))


@register_test("T2-06_touch_targets_and_hitboxes", 2, "Primary chrome >=44px, no <24px targets, no overlapping hitboxes @ 390×844")
def t2_touch_targets(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    routes = [
        "home",
        "menu",
        "tasks",
        "tasks?view=inbox",
        "habits",
        "calendar",
        "log",
        "atlas",
        "school",
        "settings",
        "checkin/morning",
        "checkin/night",
    ]
    failures: list[str] = []
    try:
        for route in routes:
            goto_route(page, ctx.base_url, route)
            res = probe_touch_targets(page)
            if res["primarySmall"]:
                sample = ", ".join(f"{i['tag']}.{i['cls']}({i['label']!r})={i['w']}×{i['h']}" for i in res["primarySmall"][:4])
                failures.append(f"[#/{route}] primary chrome <44px: {sample}")
            if res["severeSmall"]:
                sample = ", ".join(f"{i['tag']}.{i['cls']}({i['label']!r})={i['w']}×{i['h']}" for i in res["severeSmall"][:4])
                failures.append(f"[#/{route}] severe tiny target <24px: {sample}")
            if res["overlaps"]:
                sample = ", ".join(f"{o['container']}: {o['a']!r}×{o['b']!r} ({o['ox']}×{o['oy']}px)" for o in res["overlaps"][:4])
                failures.append(f"[#/{route}] overlapping hitboxes: {sample}")
            if res["compactSub44Count"] > 0:
                ctx.note(f"#/{route}: {res['compactSub44Count']} compact control(s) between 24-43.9px")
        guard.assert_clean("T2-06")
    finally:
        pg_ctx.close()
    if failures:
        raise ProbeError("\n".join(failures[:18]))


@register_test("T2-07_typography_floor_11px", 2, "Zero visible text rendered below 11px across key routes")
def t2_typography_floor(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    failures: list[str] = []
    try:
        for route in ("home", "menu", "tasks", "calendar", "atlas", "health", "habits", "school", "records", "settings"):
            goto_route(page, ctx.base_url, route)
            try:
                assert_typography_floor(page, f"#/{route}")
            except ProbeError as exc:
                failures.append(str(exc))
        guard.assert_clean("T2-07")
    finally:
        pg_ctx.close()
    if failures:
        raise ProbeError("\n".join(failures[:12]))


@register_test("T2-08_fixed_chrome_non_overlap", 2, ".toast, .fab, .fb-bubble, and top-center pills do not collide")
def t2_chrome_non_overlap(ctx: TestContext) -> None:
    failures: list[str] = []
    for label, w, h in (("390x844", 390, 844), ("375x812", 375, 812)):
        pg_ctx, page, guard = ctx.new_mobile_page(w, h)
        try:
            goto_route(page, ctx.base_url, "tasks")
            _trigger_toast(page, ctx.base_url)
            if page.locator(".toast").count() == 0:
                ctx.note(f"{label}: toast dismissed before probe; checking baseline chrome")
            try:
                assert_no_chrome_collisions(page, f"tasks+toast@{label}")
            except ProbeError as exc:
                failures.append(str(exc))
            save_shot(page, ctx.shots_dir, ctx.shot_name(f"t2_toast_chrome_{label}"))
            guard.assert_clean(f"T2-08-{label}")
        finally:
            pg_ctx.close()
    if failures:
        raise ProbeError("\n".join(failures))


@register_test("T2-09_missing_css_smoke_check", 2, "Contracted CSS classes (.weekhead, .stackbar, .srow, .med-ring, .tchecks, .g-chev.on) are styled")
def t2_missing_css_smoke(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    failures: list[str] = []
    try:
        # 1. .weekhead on Calendar Month
        goto_route(page, ctx.base_url, "calendar/month")
        wh = page.evaluate(
            """() => {
                const el = document.querySelector('.weekhead');
                if (!el) return null;
                const cs = getComputedStyle(el);
                const cols = (cs.gridTemplateColumns || '').trim().split(/\\s+/).filter(Boolean).length;
                return { display: cs.display, cols, h: Math.round(el.getBoundingClientRect().height) };
            }"""
        )
        if not wh or wh["display"] != "grid" or wh["cols"] != 7:
            failures.append(f".weekhead unstyled or not 7-col grid: {wh}")

        # 2. .stackbar on School Degree Plan
        goto_route(page, ctx.base_url, "school/degree")
        sb = page.evaluate(
            """() => {
                const el = document.querySelector('.stackbar');
                if (!el) return null;
                const r = el.getBoundingClientRect();
                const cs = getComputedStyle(el);
                return { display: cs.display, h: Math.round(r.height), w: Math.round(r.width) };
            }"""
        )
        if not sb or sb["h"] < 4 or sb["w"] < 80:
            failures.append(f".stackbar unstyled or collapsed: {sb}")

        # 3. .srow on Settings -> Sync Health
        goto_route(page, ctx.base_url, "settings")
        sr = page.evaluate(
            """() => {
                const el = document.querySelector('.srow');
                if (!el) return null;
                const cs = getComputedStyle(el);
                return { display: cs.display, h: Math.round(el.getBoundingClientRect().height) };
            }"""
        )
        if sr is None:
            ctx.note(".srow not currently rendered on #/settings (maybe collapsed or renamed)")
        elif sr["display"] not in ("flex", "inline-flex", "grid") or sr["h"] < 20:
            failures.append(f".srow unstyled: {sr}")

        # 4. .med-ring / .med-timer on Health -> Mind -> Meditation timer
        goto_route(page, ctx.base_url, "health/mind")
        med_tile = page.locator('button.tile:has-text("Meditation timer")').first
        if med_tile.count() > 0 and med_tile.is_visible():
            med_tile.tap()
            page.wait_for_timeout(240)
            mr = page.evaluate(
                """() => {
                    const ring = document.querySelector('.med-ring');
                    const tm = document.querySelector('.med-timer');
                    if (!ring || !tm) return { ring: !!ring, tm: !!tm };
                    const rr = ring.getBoundingClientRect();
                    const rcs = getComputedStyle(ring);
                    return {
                        ring: true,
                        tm: true,
                        w: Math.round(rr.width),
                        h: Math.round(rr.height),
                        radius: rcs.borderRadius,
                        borderW: rcs.borderTopWidth,
                    };
                }"""
            )
            if not mr.get("ring") or not mr.get("tm") or mr.get("w", 0) < 60 or mr.get("h", 0) < 60:
                failures.append(f".med-ring/.med-timer unstyled: {mr}")
            _close_any_dialog(page)
        else:
            failures.append("Meditation timer tile not found on #/health/mind")

        # 5. .tchecks / .tcheck / .tbox inside TaskSheet after adding a subtask
        goto_route(page, ctx.base_url, "tasks")
        if _open_first_task_sheet(page):
            dlg = page.locator('[role="dialog"]').last
            sub_in = dlg.locator('input[placeholder*="Add a step"]').first
            if sub_in.count() > 0 and sub_in.is_visible():
                sub_in.fill("CSS smoke step")
                sub_in.press("Enter")
                page.wait_for_timeout(200)
                tc = page.evaluate(
                    """() => {
                        const list = document.querySelector('.tchecks');
                        const row = document.querySelector('.tcheck');
                        const box = document.querySelector('.tbox');
                        if (!list || !row || !box) return { list: !!list, row: !!row, box: !!box };
                        const br = box.getBoundingClientRect();
                        return {
                            list: true, row: true, box: true,
                            listDisplay: getComputedStyle(list).display,
                            boxW: Math.round(br.width),
                            boxH: Math.round(br.height),
                            boxBorder: getComputedStyle(box).borderTopWidth,
                        };
                    }"""
                )
                if not (tc.get("list") and tc.get("row") and tc.get("box")) or tc.get("boxW", 0) < 12 or tc.get("boxH", 0) < 12:
                    failures.append(f".tchecks/.tcheck/.tbox unstyled: {tc}")
            _close_any_dialog(page)

        # 6. .g-chev.on rotation on Help FAQ
        goto_route(page, ctx.base_url, "help")
        faq = page.locator("main.app .faq button[aria-expanded]").first
        if faq.count() > 0 and faq.is_visible():
            faq.tap()
            page.wait_for_timeout(150)
            chev = page.evaluate(
                """() => {
                    const el = document.querySelector('.faq .g-chev.on, .faq .g-chev.up');
                    if (!el) return null;
                    return { cls: el.className, transform: getComputedStyle(el).transform };
                }"""
            )
            if not chev or chev["transform"] == "none":
                failures.append(f"Expanded FAQ chevron missing or has no rotation transform: {chev}")

        guard.assert_clean("T2-09")
    finally:
        pg_ctx.close()
    if failures:
        raise ProbeError("\n".join(failures))


@register_test("T2-10_modal_surface_legibility", 2, "Modals have legible frosted/opaque backing and adequate width @ 390×844")
def t2_modal_legibility(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    failures: list[str] = []
    try:
        # ChangelogModal (historically transparent cmd-box + fixed 270px)
        goto_route(page, ctx.base_url, "settings")
        cl = page.locator('button:has-text("What’s new"), button:has-text("What\'s new")').first
        cl.scroll_into_view_if_needed()
        cl.tap()
        page.wait_for_timeout(200)
        try:
            res = assert_modal_legible(page, page.locator('[role="dialog"]').last, "ChangelogModal")
            if res.get("cmdResHeight") == 270:
                failures.append("ChangelogModal still uses clipped fixed height: 270px .cmd-results")
        except ProbeError as exc:
            failures.append(str(exc))
        _close_any_dialog(page)

        # CommandPalette
        goto_route(page, ctx.base_url, "home")
        page.locator('.home-v52-top button[aria-label="Search"]').tap()
        page.wait_for_timeout(200)
        try:
            assert_modal_legible(page, page.locator('[role="dialog"]').last, "CommandPalette")
        except ProbeError as exc:
            failures.append(str(exc))
        _close_any_dialog(page)

        # FeedbackSheet
        fb = page.locator(".home-v52-top button.home-fb-btn")
        if fb.count() > 0 and fb.first.is_visible():
            fb.first.tap()
            page.wait_for_timeout(200)
            try:
                assert_modal_legible(page, page.locator('[role="dialog"]').last, "FeedbackSheet")
            except ProbeError as exc:
                failures.append(str(exc))
            _close_any_dialog(page)

        # FeelSheet & Capture
        goto_route(page, ctx.base_url, "menu")
        for label, btn_text in (("FeelSheet", "Mood"), ("Capture", "Task")):
            page.locator(f'.menu-quick-log button:has-text("{btn_text}")').tap()
            page.wait_for_timeout(200)
            try:
                assert_modal_legible(page, page.locator('[role="dialog"]').last, label)
            except ProbeError as exc:
                failures.append(str(exc))
            _close_any_dialog(page)

        # JournalEditor
        goto_route(page, ctx.base_url, "journal")
        page.locator('button[aria-label="New entry"], button:has-text("New entry")').first.tap()
        page.wait_for_timeout(200)
        try:
            assert_modal_legible(page, page.locator('[role="dialog"]').last, "JournalEditor")
        except ProbeError as exc:
            failures.append(str(exc))
        _close_any_dialog(page)

        guard.assert_clean("T2-10")
    finally:
        pg_ctx.close()
    if failures:
        raise ProbeError("\n".join(failures))


@register_test("T2-11_invalid_routes_graceful", 2, "Invalid routes fail gracefully without white screen or exceptions")
def t2_invalid_routes(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        for route in ("nonexistent", "school/nonexistent", "records/nonexistent"):
            goto_route(page, ctx.base_url, route)
            text_len = page.evaluate("() => (document.querySelector('main.app')?.innerText || '').trim().length")
            if text_len < 5:
                raise ProbeError(f"Invalid route #/{route} rendered blank screen (len={text_len})")
            assert_no_overflow(page, f"invalid:#/{route}")
        guard.assert_clean("T2-11")
    finally:
        pg_ctx.close()


@register_test("T2-12_landscape_and_keyboard_bounds", 2, "Home landscape (844×390) and tasks/menu at kb height (402×478)")
def t2_landscape_kb(ctx: TestContext) -> None:
    # Landscape Home
    l_ctx, l_page, l_guard = ctx.new_mobile_page(844, 390)
    try:
        goto_route(l_page, ctx.base_url, "home")
        assert_no_overflow(l_page, "home@844x390")
        if l_page.locator(".home-a-hit").count() == 0:
            raise ProbeError("Home centerpiece missing in landscape 844×390")
        l_guard.assert_clean("T2-12-landscape")
    finally:
        l_ctx.close()

    # Soft-keyboard viewport height
    k_ctx, k_page, k_guard = ctx.new_mobile_page(402, 478)
    try:
        for route in ("tasks", "menu", "calendar"):
            goto_route(k_page, ctx.base_url, route)
            assert_no_overflow(k_page, f"{route}@402x478")
        k_guard.assert_clean("T2-12-kb")
    finally:
        k_ctx.close()


@register_test("T2-13_fb_bubble_hidden_on_flow_routes", 2, ".fb-bubble hidden on <Flow> routes (checkin & weekly review)")
def t2_fb_bubble_flow_routes(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        for route in ("checkin/morning", "checkin/night", "review"):
            goto_route(page, ctx.base_url, route)
            fb_vis = page.evaluate(
                """() => {
                    const el = document.querySelector('.fb-bubble');
                    if (!el) return false;
                    const cs = getComputedStyle(el);
                    return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0;
                }"""
            )
            if fb_vis:
                raise ProbeError(f".fb-bubble should be hidden on <Flow> route #/{route}")
        guard.assert_clean("T2-13")
    finally:
        pg_ctx.close()


# =============================================================================
# TIER 3 — Cross-Feature Combinations (Pairwise Interactions)
# =============================================================================

@register_test("T3-01_theme_toggle_across_routes_and_sheet", 3, "Night <-> Day toggle persists across routes and open sheet")
def t3_theme_pairwise(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "home")
        new_theme = _toggle_theme(page)
        for route in ("menu", "tasks", "calendar", "journal", "settings"):
            goto_route(page, ctx.base_url, route)
            cur = page.evaluate("() => document.documentElement.dataset.theme || 'dark'")
            if cur != new_theme:
                raise ProbeError(f"Theme drifted on #/{route}: expected {new_theme}, got {cur}")
            assert_no_overflow(page, f"day:#/{route}")
            if route in ("tasks", "calendar", "settings"):
                save_shot(page, ctx.shots_dir, ctx.shot_name(f"t3_day_{route}_390x844"))

        # Open a sheet while in Day mode
        goto_route(page, ctx.base_url, "menu")
        page.locator('.menu-quick-log button:has-text("Mood")').tap()
        page.wait_for_timeout(200)
        assert_modal_legible(page, page.locator('[role="dialog"]').last, "FeelSheet@Day")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t3_day_feel_390x844"))
        _close_any_dialog(page)
        guard.assert_clean("T3-01")
    finally:
        pg_ctx.close()


@register_test("T3-02_nav_fab_toast_simultaneous", 3, "nav.nav + .fab + .toast coexist without overlap on Tasks/Notes/Calendar")
def t3_nav_fab_toast(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        for route in ("tasks", "notes", "calendar"):
            goto_route(page, ctx.base_url, route)
            _trigger_toast(page, ctx.base_url)
            assert_no_chrome_collisions(page, f"nav+fab+toast@#/{route}")
        guard.assert_clean("T3-02")
    finally:
        pg_ctx.close()


@register_test("T3-03_menu_search_jump_and_back", 3, "Menu -> Search (16px, no overflow) -> jump to course -> back")
def t3_menu_search_jump(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "menu")
        trig = _find_visible_search_trigger(page)
        if trig is None:
            raise ProbeError("Search trigger missing on #/menu")
        trig.tap()
        page.wait_for_timeout(200)
        dlg = page.locator('[role="dialog"]').last
        assert_input_fonts_16px(page, "menu->CommandPalette")
        assert_no_overflow(page, "menu->CommandPalette")

        dlg.locator("input").first.fill("MATH")
        page.wait_for_timeout(160)
        row = dlg.locator('.cmd-row:has(.cmd-k:text-is("Courses"))').first
        if row.count() == 0:
            raise ProbeError("Course MATH not found in CommandPalette")
        row.tap()
        page.wait_for_timeout(320)
        wait_app_ready(page)
        if "#/school" not in page.url:
            raise ProbeError(f"Expected jump to #/school/..., got {page.url}")
        assert_no_overflow(page, "post-search-jump")

        # Navigate back via browser history
        page.go_back()
        page.wait_for_timeout(250)
        wait_app_ready(page)
        if "#/menu" not in page.url:
            ctx.note(f"After back(), landed on {page.url}")
        guard.assert_clean("T3-03")
    finally:
        pg_ctx.close()


@register_test("T3-04_tasksheet_subtask_focus_toggle", 3, "TaskSheet subtask input >=16px -> add step -> blur -> toggle checkbox -> kb-open false")
def t3_tasksheet_subtask(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "tasks")
        if not _open_first_task_sheet(page):
            raise SkipTest("No task available to open TaskSheet")
        dlg = page.locator('[role="dialog"]').last
        sub_in = dlg.locator('input[placeholder*="Add a step"]').first
        if sub_in.count() == 0:
            raise SkipTest("Opened task has no subtask input (may be a subtask itself)")
        sub_in.scroll_into_view_if_needed()
        sub_in.focus()
        page.wait_for_timeout(120)
        assert_input_fonts_16px(page, "TaskSheet-subtask-focused")

        sub_in.fill("Verify mobile step")
        sub_in.press("Enter")
        page.wait_for_timeout(220)
        sub_in.blur()
        page.wait_for_timeout(160)

        step_btn = dlg.locator('.tcheck button:has-text("Verify mobile step")').first
        if step_btn.count() == 0:
            raise ProbeError("Newly added subtask step did not appear in .tcheck list")
        step_btn.tap()
        page.wait_for_timeout(180)
        st = probe_kb_state(page)
        if st["kbOpen"] or st["isHapticProxy"]:
            raise ProbeError(f"kb-open stuck true after subtask toggle: {st}")

        _close_any_dialog(page)
        guard.assert_clean("T3-04")
    finally:
        pg_ctx.close()


@register_test("T3-05_filter_chips_modal_scroll_clearance", 3, "Filter chips + sheet open/close + bottom scroll clearance above nav.nav")
def t3_chips_scroll_clearance(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "tasks")
        chip = page.locator("main.app .chips button.chip").first
        if chip.count() > 0 and chip.is_visible():
            chip.tap()
            page.wait_for_timeout(160)
        if _open_first_task_sheet(page):
            _close_any_dialog(page)
        for route in ("tasks", "school", "records", "settings", "health"):
            goto_route(page, ctx.base_url, route)
            clr = probe_bottom_clearance(page)
            if clr.get("occluded"):
                raise ProbeError(f"Bottom content occluded by nav.nav on #/{route}: {clr}")
        guard.assert_clean("T3-05")
    finally:
        pg_ctx.close()


@register_test("T3-06_editors_reachable_at_402x478", 3, "FeelSheet, JournalEditor, Capture submit/close reachable at 402×478")
def t3_editors_kb_height(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(402, 478)
    try:
        checks = [
            ("menu", '.menu-quick-log button:has-text("Mood")', "FeelSheet"),
            ("menu", '.menu-quick-log button:has-text("Task")', "Capture"),
            ("journal", 'button[aria-label="New entry"], button:has-text("New entry")', "JournalEditor"),
        ]
        for route, opener, name in checks:
            goto_route(page, ctx.base_url, route)
            page.locator(opener).first.tap()
            page.wait_for_timeout(220)
            dlg = page.locator('[role="dialog"]').last
            if dlg.count() == 0 or not dlg.is_visible():
                raise ProbeError(f"{name} failed to open at 402×478")
            assert_no_overflow(page, f"{name}@402x478")
            close_btn = dlg.locator('button[aria-label="Close"]').first
            if close_btn.count() > 0:
                close_btn.scroll_into_view_if_needed()
                if not close_btn.is_visible():
                    raise ProbeError(f"{name} Close button unreachable at 402×478")
            save_btn = dlg.locator('button.btn.primary').first
            if save_btn.count() > 0:
                save_btn.scroll_into_view_if_needed()
                if not save_btn.is_visible():
                    raise ProbeError(f"{name} primary button unreachable at 402×478")
            save_shot(page, ctx.shots_dir, ctx.shot_name(f"t3_kb_{name.lower()}_402x478"))
            _close_any_dialog(page)
        guard.assert_clean("T3-06")
    finally:
        pg_ctx.close()


@register_test("T3-07_active_study_timer_pill_across_routes", 3, "Active .timer-pill never overlaps header actions across routes")
def t3_timer_pill_across_routes(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "school/c-MATH-102")
        start_btn = page.locator('button:has-text("25m Pomodoro"), button:has-text("25m"), button:has-text("Stopwatch")').first
        if start_btn.count() == 0 or not start_btn.is_visible():
            summary = page.locator('details summary:has-text("timer"), details summary:has-text("Focus"), details summary:has-text("Study")').first
            if summary.count() > 0 and summary.is_visible():
                summary.tap()
                page.wait_for_timeout(180)
        start_btn = page.locator('button:has-text("25m Pomodoro"), button:has-text("25m"), button:has-text("Stopwatch")').first
        if start_btn.count() == 0 or not start_btn.is_visible():
            raise SkipTest("No study timer start control visible on #/school/c-MATH-102")
        start_btn.scroll_into_view_if_needed()
        start_btn.tap()
        page.wait_for_timeout(250)
        if page.locator(".timer-pill").count() == 0:
            raise ProbeError("Clicking 25m Pomodoro did not activate .timer-pill")

        for route in ("tasks", "calendar", "home", "settings"):
            goto_route(page, ctx.base_url, route)
            assert_no_overflow(page, f"timer@#/{route}")
            assert_no_chrome_collisions(page, f"timer@#/{route}")
        save_shot(page, ctx.shots_dir, ctx.shot_name("t3_timer_pill_tasks_390x844"))

        # Clean up timer by stopping it if visible.
        stop_btn = page.locator('.timer-pill button[aria-label*="Finish"]').first
        if stop_btn.count() > 0 and stop_btn.is_visible():
            stop_btn.tap()
            page.wait_for_timeout(150)
        guard.assert_clean("T3-07")
    finally:
        pg_ctx.close()


# =============================================================================
# TIER 4 — Real-World End-to-End Mobile User Journeys
# =============================================================================

@register_test("T4-01_morning_boot_menu_checkin", 4, "Journey: cold morning boot -> A -> #/menu -> Morning Check-in -> Home")
def t4_journey_morning(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "home")
        if page.locator(".home-v52-heading h1").count() == 0:
            raise ProbeError("Home greeting missing")
        assert_no_overflow(page, "J1-home")
        page.locator(".home-a-hit").tap()
        page.wait_for_timeout(320)
        wait_app_ready(page)
        if not page.url.endswith("#/menu"):
            raise ProbeError(f"Expected #/menu, got {page.url}")
        assert_no_overflow(page, "J1-menu")

        # Open morning check-in explicitly (quick-log link adapts to time of day).
        morning_link = page.locator('.menu-quick-log a[href="#/checkin/morning"]')
        if morning_link.count() > 0 and morning_link.first.is_visible():
            morning_link.first.tap()
            page.wait_for_timeout(250)
        else:
            goto_route(page, ctx.base_url, "checkin/morning")
        assert_no_overflow(page, "J1-checkin-morning")
        st = probe_kb_state(page)
        if st["kbOpen"]:
            raise ProbeError(f"kb-open unexpectedly true on Morning Check-in: {st}")

        # Click through up to 2 flow steps if Next button is visible.
        for _ in range(2):
            nxt = page.locator('.flow-nav button:has-text("Next"), .flow-nav button.primary').first
            if nxt.count() > 0 and nxt.is_visible() and nxt.is_enabled():
                nxt.tap()
                page.wait_for_timeout(180)
        goto_route(page, ctx.base_url, "home")
        if page.locator("nav.nav").count() > 0 and page.locator("nav.nav").first.is_visible():
            raise ProbeError("Bottom TabBar should be hidden on mobile Home")
        guard.assert_clean("T4-01")
    finally:
        pg_ctx.close()


@register_test("T4-02_task_capture_subtask_complete", 4, "Journey: #/tasks -> FAB Capture -> TaskSheet -> subtask -> complete -> toast clears FAB")
def t4_journey_tasks(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        goto_route(page, ctx.base_url, "tasks")
        page.locator("button.fab").tap()
        page.wait_for_timeout(160)
        cap_btn = page.locator('.fan button:has-text("Task"), .fan button[aria-label*="Task"]').first
        if cap_btn.count() > 0 and cap_btn.is_visible():
            cap_btn.tap()
            page.wait_for_timeout(200)
        dlg = page.locator('[role="dialog"]').last
        dlg.locator("textarea").first.fill("E2E mobile journey task")
        dlg.locator('button.btn.primary:has-text("Save")').first.tap()
        page.wait_for_timeout(300)
        assert_no_chrome_collisions(page, "J2-after-capture-toast")

        # Open captured task or first available task in TaskSheet
        task_item = page.locator('main.app :text("E2E mobile journey task")').first
        if task_item.count() > 0 and task_item.is_visible():
            task_item.tap()
            page.wait_for_timeout(200)
        else:
            _open_first_task_sheet(page)

        if page.locator('[role="dialog"]').count() > 0:
            sheet = page.locator('[role="dialog"]').last
            sub_in = sheet.locator('input[placeholder*="Add a step"]').first
            if sub_in.count() > 0:
                sub_in.fill("Journey substep")
                sub_in.press("Enter")
                page.wait_for_timeout(200)
                sub_in.blur()
                step_btn = sheet.locator('.tcheck button:has-text("Journey substep")').first
                if step_btn.count() > 0:
                    step_btn.tap()
                    page.wait_for_timeout(160)
            _close_any_dialog(page)

        # Complete first visible task checkbox
        chk = page.locator("main.app .task button.check, main.app button.check").first
        if chk.count() > 0 and chk.is_visible():
            chk.tap()
            page.wait_for_timeout(220)
            assert_no_chrome_collisions(page, "J2-after-complete-toast")
            st = probe_kb_state(page)
            if st["kbOpen"] or st["navDisplay"] == "none":
                raise ProbeError(f"Navigation broken after task completion: {st}")
        guard.assert_clean("T4-02")
    finally:
        pg_ctx.close()


@register_test("T4-03_calendar_planning_5_tabs", 4, "Journey: #/calendar cycle all 5 .seg tabs + EventSheet @ 375×812 & 390×844")
def t4_journey_calendar(ctx: TestContext) -> None:
    failures: list[str] = []
    for label, w, h in (("375x812", 375, 812), ("390x844", 390, 844)):
        pg_ctx, page, guard = ctx.new_mobile_page(w, h)
        try:
            goto_route(page, ctx.base_url, "calendar")
            tabs = ["Week", "Month", "Work", "School", "Free time"]
            for tab_name in tabs:
                tab = page.locator(f'.seg a:has-text("{tab_name}")').first
                if tab.count() == 0:
                    failures.append(f"[{label}] Missing Calendar tab {tab_name!r}")
                    continue
                tab.scroll_into_view_if_needed()
                tab.tap()
                page.wait_for_timeout(240)
                try:
                    assert_no_overflow(page, f"calendar:{tab_name}@{label}")
                except ProbeError as exc:
                    failures.append(str(exc))
            if label == "390x844":
                save_shot(page, ctx.shots_dir, ctx.shot_name("t4_calendar_free_390x844"))

            # Open EventSheet and inspect inputs/clipping
            page.locator('button:has-text("Event")').first.tap()
            page.wait_for_timeout(220)
            try:
                assert_no_overflow(page, f"EventSheet@{label}")
                assert_input_fonts_16px(page, f"EventSheet@{label}")
            except ProbeError as exc:
                failures.append(str(exc))
            _close_any_dialog(page)
            guard.assert_clean(f"T4-03-{label}")
        finally:
            pg_ctx.close()
    if failures:
        raise ProbeError("\n".join(failures))


@register_test("T4-04_daily_tracking_health_journey", 4, "Journey: Habits -> Daily Log -> Journal save -> Health/Mind Meditation timer")
def t4_journey_daily_health(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        # Habits
        goto_route(page, ctx.base_url, "habits")
        assert_no_overflow(page, "J4-habits")
        dot = page.locator("main.app button.hdot").first
        if dot.count() > 0 and dot.is_visible():
            dot.tap()
            page.wait_for_timeout(160)

        # Daily Log
        goto_route(page, ctx.base_url, "log")
        assert_no_overflow(page, "J4-log")
        scale_btn = page.locator("main.app .scale button").first
        if scale_btn.count() > 0 and scale_btn.is_visible():
            scale_btn.tap()
            page.wait_for_timeout(160)

        # Journal create & save
        goto_route(page, ctx.base_url, "journal")
        page.locator('button[aria-label="New entry"], button:has-text("New entry")').first.tap()
        page.wait_for_timeout(200)
        dlg = page.locator('[role="dialog"]').last
        ta = dlg.locator("textarea").first
        ta.fill("Synthetic E2E mobile journal check.")
        dlg.locator('button.btn.primary:has-text("Save")').first.tap()
        page.wait_for_timeout(260)
        assert_no_overflow(page, "J4-journal-after-save")

        # Health -> Mind -> Meditation timer
        goto_route(page, ctx.base_url, "health")
        assert_no_overflow(page, "J4-health")
        goto_route(page, ctx.base_url, "health/mind")
        assert_no_overflow(page, "J4-health-mind")
        med = page.locator('button.tile:has-text("Meditation timer")').first
        if med.count() > 0 and med.is_visible():
            med.tap()
            page.wait_for_timeout(220)
            if page.locator(".med-ring").count() == 0:
                raise ProbeError("Meditation timer .med-ring did not render")
            save_shot(page, ctx.shots_dir, ctx.shot_name("t4_meditation_390x844"))
            _close_any_dialog(page)

        guard.assert_clean("T4-04")
    finally:
        pg_ctx.close()


@register_test("T4-05_school_atlas_records_settings", 4, "Journey: School tabs -> Atlas search -> Records -> Settings Sync Health & theme toggle")
def t4_journey_school_records(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844)
    try:
        for route in ("school", "school/degree", "school/scholarships", "school/history"):
            goto_route(page, ctx.base_url, route)
            assert_no_overflow(page, f"J5-{route}")

        goto_route(page, ctx.base_url, "atlas")
        assert_no_overflow(page, "J5-atlas")
        search_in = page.locator('main.app input[placeholder*="Search"]').first
        if search_in.count() > 0 and search_in.is_visible():
            search_in.fill("syllabus")
            search_in.press("Enter")
            page.wait_for_timeout(200)
            assert_no_overflow(page, "J5-atlas-search")

        goto_route(page, ctx.base_url, "records")
        assert_no_overflow(page, "J5-records")

        goto_route(page, ctx.base_url, "settings")
        assert_no_overflow(page, "J5-settings")
        _toggle_theme(page)
        assert_no_overflow(page, "J5-settings-day")
        _toggle_theme(page)

        guard.assert_clean("T4-05")
    finally:
        pg_ctx.close()


@register_test("T2-14_one_thing", 2, "One thing saves a place, resumes via Ask, completes, undoes and pauses")
def t2_one_thing(ctx: TestContext) -> None:
    pg_ctx, page, guard = ctx.new_mobile_page(390, 844, device_scale_factor=1)
    try:
        page.emulate_media(reduced_motion="reduce")
        goto_route(page, ctx.base_url, "plan")
        page.locator(".one-strip a").tap()
        page.locator('[data-gesture="loop"]').wait_for()
        title = page.locator(".one-copy h1").inner_text()
        page.get_by_role("button", name="Save my place").tap()
        note = "Start with the second paragraph."
        page.locator('[role="dialog"] textarea').fill(note)
        page.get_by_role("button", name="Save place", exact=True).tap()
        page.locator('[data-gesture="saved"]').wait_for()
        page.locator(".one-actions a").tap()
        page.get_by_role("button", name="Ask", exact=True).tap()
        page.locator(".entry-field input").fill("Where did I leave off?")
        page.get_by_role("button", name="Open Ask").tap()
        page.get_by_text("Focus on this").tap()
        if page.locator(".one-note").inner_text() != note or page.locator(".one-copy h1").inner_text() != title:
            raise ProbeError("Saved task and note were not restored")
        page.get_by_role("button", name="Done", exact=True).tap()
        page.locator('[data-gesture="done"]').wait_for()
        page.get_by_role("button", name="Undo", exact=True).tap()
        page.locator('[data-gesture="loop"]').wait_for()
        page.set_viewport_size({"width": 844, "height": 390})
        page.wait_for_timeout(450)
        assert_no_overflow(page, "One thing landscape")
        save_shot(page, ctx.shots_dir, ctx.shot_name("one_landscape"))
        page.get_by_text("Take a moment").tap()
        page.locator('[data-gesture="quiet"]').wait_for()
        if note in page.locator(".one-body").inner_text():
            raise ProbeError("Quiet view displayed task notes")
        guard.assert_clean("T2-14")
    finally:
        pg_ctx.close()
