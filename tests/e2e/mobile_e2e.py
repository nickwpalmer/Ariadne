#!/usr/bin/env python3
"""Single CLI entrypoint for Ariadne's Tiers 1-4 mobile Playwright E2E suite."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Optional

# Support direct execution (`python3 tests/e2e/mobile_e2e.py`) without installing a package.
if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from tests.e2e.server import DistServer
from tests.e2e.suite import REGISTRY, run_suite, summarize_results, write_json_report
from tests.e2e import tiers as _tiers  # noqa: F401  (registers tests)


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        prog="mobile_e2e.py",
        description="Run Ariadne's opaque-box mobile Playwright E2E suite (Tiers 1-4) against a built dist/ folder.",
    )
    p.add_argument("--dist", type=Path, default=Path("dist"), help="Path to built Ariadne dist/ directory (default: dist)")
    p.add_argument(
        "--browser",
        choices=("webkit", "chromium", "both"),
        default="webkit",
        help="Browser engine(s) to execute (default: webkit)",
    )
    p.add_argument(
        "--tier",
        choices=("1", "2", "3", "4", "all"),
        default="all",
        help="Test tier to run (default: all)",
    )
    p.add_argument(
        "--filter",
        dest="name_filter",
        default="",
        help="Optional substring filter matched against test IDs and titles",
    )
    p.add_argument(
        "--screenshots",
        type=Path,
        default=None,
        help="Optional directory to save PNG screenshots (never written unless specified or enabled)",
    )
    p.add_argument(
        "--json-out",
        type=Path,
        default=None,
        help="Optional path to write full JSON summary report",
    )
    p.add_argument("--fail-fast", action="store_true", help="Stop on first failing test per browser")
    p.add_argument("--list", action="store_true", help="List matching tests and exit without launching browsers")
    return p.parse_args(argv)


def select_cases(tier: str, name_filter: str):
    cases = list(REGISTRY)
    if tier != "all":
        t = int(tier)
        cases = [c for c in cases if c.tier == t]
    if name_filter:
        needle = name_filter.lower()
        cases = [c for c in cases if needle in c.id.lower() or needle in c.title.lower()]
    return cases


def main(argv: Optional[list[str]] = None) -> int:
    args = parse_args(argv)
    cases = select_cases(args.tier, args.name_filter)

    if args.list:
        for c in cases:
            print(f"T{c.tier} {c.id}: {c.title}")
        print(f"\nTotal: {len(cases)} test(s)")
        return 0

    if not cases:
        print("No tests matched the given --tier / --filter criteria.", file=sys.stderr)
        return 2

    if not args.dist.is_dir():
        print(f"Error: dist directory not found: {args.dist} (run `npm run build` or pass --dist <path>)", file=sys.stderr)
        return 2

    browsers = ["webkit", "chromium"] if args.browser == "both" else [args.browser]

    # Defer Playwright import so `--list` and `--help` remain instant.
    from playwright.sync_api import sync_playwright

    all_results = []
    with DistServer(args.dist) as srv:
        print(f"Serving {srv.dist_dir} at {srv.base_url} (ephemeral port {srv.port})")
        print(f"Running {len(cases)} test(s) on: {', '.join(browsers)}\n", flush=True)
        with sync_playwright() as pw:
            for bname in browsers:
                launcher = getattr(pw, bname)
                browser = launcher.launch(headless=True)
                try:
                    res = run_suite(
                        cases=cases,
                        browser_name=bname,
                        browser=browser,
                        base_url=srv.base_url,
                        origin=srv.origin,
                        shots_dir=args.screenshots,
                        fail_fast=args.fail_fast,
                    )
                    all_results.extend(res)
                finally:
                    browser.close()

    summary = summarize_results(all_results)
    print("\n=== Mobile E2E Summary ===")
    print(f"Total: {summary['total']}  Pass: {summary['pass']}  Fail: {summary['fail']}  Skip: {summary['skip']}")
    for tkey in sorted(summary["by_tier"]):
        t = summary["by_tier"][tkey]
        print(f"  {tkey}: pass={t['pass']} fail={t['fail']} skip={t['skip']}")
    for bkey in sorted(summary["by_browser"]):
        b = summary["by_browser"][bkey]
        print(f"  {bkey}: pass={b['pass']} fail={b['fail']} skip={b['skip']}")

    if args.json_out is not None:
        write_json_report(summary, args.json_out)
        print(f"JSON report written to: {args.json_out}")

    if args.screenshots is not None:
        print(f"Screenshots directory: {args.screenshots}")

    return 0 if summary["fail"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
