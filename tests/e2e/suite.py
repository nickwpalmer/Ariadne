"""Lightweight E2E test registry, runner, and structured reporter."""

from __future__ import annotations

import json
import time
import traceback
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

from playwright.sync_api import Browser, BrowserContext, Page

from .probes import PageGuard


@dataclass
class TestContext:
    """Per-test execution context passed into every test function."""

    browser_name: str
    browser: Browser
    base_url: str
    origin: str
    shots_dir: Optional[Path]
    notes: list[str] = field(default_factory=list)
    metrics: dict[str, Any] = field(default_factory=dict)

    def new_mobile_page(
        self,
        width: int = 390,
        height: int = 844,
        device_scale_factor: int = 3,
        is_mobile: bool = True,
        has_touch: bool = True,
        color_scheme: str = "dark",
    ) -> tuple[BrowserContext, Page, PageGuard]:
        ctx = self.browser.new_context(
            viewport={"width": width, "height": height},
            device_scale_factor=device_scale_factor,
            is_mobile=is_mobile,
            has_touch=has_touch,
            color_scheme=color_scheme,
        )
        page = ctx.new_page()
        guard = PageGuard(origin=self.origin)
        guard.attach(page)
        return ctx, page, guard

    def shot_name(self, label: str) -> str:
        return f"{self.browser_name}_{label}"

    def note(self, msg: str) -> None:
        self.notes.append(msg)


TestFn = Callable[[TestContext], None]


@dataclass
class TestCase:
    id: str
    tier: int
    title: str
    fn: TestFn


@dataclass
class TestResult:
    id: str
    tier: int
    title: str
    browser: str
    status: str  # "PASS" | "FAIL" | "SKIP"
    duration_ms: float
    error: Optional[str] = None
    notes: list[str] = field(default_factory=list)
    metrics: dict[str, Any] = field(default_factory=dict)


REGISTRY: list[TestCase] = []


def register_test(test_id: str, tier: int, title: str) -> Callable[[TestFn], TestFn]:
    def decorator(fn: TestFn) -> TestFn:
        REGISTRY.append(TestCase(id=test_id, tier=tier, title=title, fn=fn))
        return fn

    return decorator


class SkipTest(Exception):
    """Raised when a test cannot run cleanly due to optional UI absence."""


def run_suite(
    cases: list[TestCase],
    browser_name: str,
    browser: Browser,
    base_url: str,
    origin: str,
    shots_dir: Optional[Path],
    fail_fast: bool = False,
) -> list[TestResult]:
    results: list[TestResult] = []
    for tc in cases:
        tctx = TestContext(
            browser_name=browser_name,
            browser=browser,
            base_url=base_url,
            origin=origin,
            shots_dir=shots_dir,
        )
        start = time.perf_counter()
        status = "PASS"
        error: Optional[str] = None
        try:
            tc.fn(tctx)
        except SkipTest as sk:
            status = "SKIP"
            error = str(sk)
        except Exception as exc:
            status = "FAIL"
            detail = f"{type(exc).__name__}: {exc}"
            if not isinstance(exc, AssertionError):
                tb = traceback.format_exc().strip().splitlines()
                tail = " | ".join(tb[-3:])
                detail = f"{detail}\n{tail}"
            error = detail
        dur_ms = round((time.perf_counter() - start) * 1000, 1)
        res = TestResult(
            id=tc.id,
            tier=tc.tier,
            title=tc.title,
            browser=browser_name,
            status=status,
            duration_ms=dur_ms,
            error=error,
            notes=tctx.notes,
            metrics=tctx.metrics,
        )
        results.append(res)
        badge = {"PASS": "PASS", "FAIL": "FAIL", "SKIP": "SKIP"}[status]
        print(f"  [{badge}] [{browser_name}] T{tc.tier} {tc.id} — {tc.title} ({dur_ms:.0f}ms)", flush=True)
        for n in tctx.notes:
            print(f"         note: {n}", flush=True)
        if error:
            indented = "\n".join(f"         {line}" for line in error.splitlines())
            print(indented, flush=True)
        if fail_fast and status == "FAIL":
            break
    return results


def summarize_results(results: list[TestResult]) -> dict[str, Any]:
    by_tier: dict[str, dict[str, int]] = {}
    by_browser: dict[str, dict[str, int]] = {}
    passed = failed = skipped = 0
    for r in results:
        if r.status == "PASS":
            passed += 1
        elif r.status == "FAIL":
            failed += 1
        else:
            skipped += 1
        tkey = f"tier_{r.tier}"
        by_tier.setdefault(tkey, {"pass": 0, "fail": 0, "skip": 0})
        by_tier[tkey][r.status.lower()] += 1
        by_browser.setdefault(r.browser, {"pass": 0, "fail": 0, "skip": 0})
        by_browser[r.browser][r.status.lower()] += 1
    return {
        "total": len(results),
        "pass": passed,
        "fail": failed,
        "skip": skipped,
        "by_tier": by_tier,
        "by_browser": by_browser,
        "results": [
            {
                "id": r.id,
                "tier": r.tier,
                "title": r.title,
                "browser": r.browser,
                "status": r.status,
                "duration_ms": r.duration_ms,
                "error": r.error,
                "notes": r.notes,
                "metrics": r.metrics,
            }
            for r in results
        ],
    }


def write_json_report(summary: dict[str, Any], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
