#!/usr/bin/env python3
"""Fail-safe Antigravity lifecycle hooks for Ariadne.

Implements the strict camelCase protojson contract documented in
agy-customizations docs/hooks.md:
  - pre-tool-use: prompt ("ask") before gas:push, clasp push, or force push.
  - stop: one-shot reminder if UI/CSS/SW/route files are dirty in git status.

Always exits 0 with valid JSON on stdout so hooks never break normal dev flow.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

UI_PATH_PREFIXES = (
    "src/",
    "index.html",
    "vite.config.ts",
    "public/bedside.html",
    "public/manifest",
)

SEGMENT_SPLIT_RE = re.compile(r"(?:&&|\|\||;|\||\n)+")
LEADING_ENV_RE = re.compile(r"^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+")
RISKY_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"^(?:sudo\s+)?npm\s+run\s+gas:push(?:\s|$)"),
        "Confirm before pushing Apps Script changes (`npm run gas:push`) to the live deployment.",
    ),
    (
        re.compile(r"^(?:sudo\s+)?(?:npx(?:\s+--yes|\s+-y)?\s+(?:@google/)?clasp(?:@\S+)?|clasp)\b.*\bpush\b"),
        "Confirm before running `clasp push` against the live Apps Script project.",
    ),
    (
        re.compile(
            r"^(?:sudo\s+)?git\s+(?:-C\s+\S+\s+)?push\b.*(?:\s--force(?:-with-lease)?(?:\s|$)|\s-[a-zA-Z]*f[a-zA-Z]*(?:\s|$))"
        ),
        "Confirm before force-pushing git history (`git push --force` / `-f`).",
    ),
]


def emit(obj: dict[str, object]) -> None:
    sys.stdout.write(json.dumps(obj) + "\n")


def read_payload() -> dict[str, object]:
    raw = sys.stdin.read().strip()
    if not raw:
        return {}
    data = json.loads(raw)
    return data if isinstance(data, dict) else {}


def handle_pre_tool_use(payload: dict[str, object]) -> dict[str, object]:
    tool_call = payload.get("toolCall")
    if not isinstance(tool_call, dict):
        return {"decision": "allow"}
    args = tool_call.get("args")
    if not isinstance(args, dict):
        return {"decision": "allow"}
    cmd = args.get("CommandLine")
    if not isinstance(cmd, str) or not cmd.strip():
        return {"decision": "allow"}

    for raw_seg in SEGMENT_SPLIT_RE.split(cmd):
        seg = LEADING_ENV_RE.sub("", raw_seg.strip()).strip()
        if not seg:
            continue
        for pat, reason in RISKY_PATTERNS:
            if pat.search(seg):
                return {"decision": "ask", "reason": reason}

    return {"decision": "allow"}


def resolve_repo_root(payload: dict[str, object]) -> Path:
    cwd = payload.get("cwd")
    if isinstance(cwd, str) and cwd.strip():
        p = Path(cwd)
        if p.is_dir():
            return p
    ws = payload.get("workspacePaths")
    if isinstance(ws, list) and ws and isinstance(ws[0], str):
        p = Path(ws[0])
        if p.is_dir():
            return p
    # .agents/hooks/ariadne_hooks.py -> repo root
    return Path(__file__).resolve().parents[2]


def handle_stop(payload: dict[str, object]) -> dict[str, object]:
    if not payload:
        return {"decision": "stop"}
    # Guard against continuation loops and non-normal terminations.
    if payload.get("continuationActive"):
        return {"decision": "stop"}
    reason = payload.get("terminationReason")
    if reason and reason != "NO_TOOL_CALL":
        return {"decision": "stop"}
    if payload.get("fullyIdle") is False:
        return {"decision": "stop"}

    repo_root = resolve_repo_root(payload)
    proc = subprocess.run(
        ["git", "status", "--porcelain", "--untracked-files=no"],
        cwd=str(repo_root),
        capture_output=True,
        text=True,
        timeout=2,
        check=False,
    )
    if proc.returncode != 0 or not proc.stdout.strip():
        return {"decision": "stop"}

    touched_ui: list[str] = []
    for line in proc.stdout.splitlines():
        if len(line) < 4:
            continue
        rel = line[3:].strip()
        if " -> " in rel:
            rel = rel.split(" -> ", 1)[1].strip()
        if rel.startswith(UI_PATH_PREFIXES):
            touched_ui.append(rel)

    if not touched_ui:
        return {"decision": "stop"}

    sample = ", ".join(touched_ui[:4])
    extra = f" (+{len(touched_ui) - 4} more)" if len(touched_ui) > 4 else ""
    return {
        "decision": "continue",
        "reason": (
            f"UI/CSS/SW/route files are modified ({sample}{extra}). "
            "Before finishing, make sure you have run `npx tsc --noEmit`, `npm test`, "
            "`npm run build`, and WebKit mobile QA "
            "(`python3 tests/e2e/mobile_e2e.py --dist dist --browser webkit`). "
            "If already verified, summarize the results and finish."
        ),
    }


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    fallback: dict[str, object] = {"decision": "stop"} if mode == "stop" else {"decision": "allow"}
    try:
        payload = read_payload()
        if not payload:
            emit(fallback)
        elif mode == "pre-tool-use":
            emit(handle_pre_tool_use(payload))
        elif mode == "stop":
            emit(handle_stop(payload))
        else:
            emit(fallback)
    except Exception:
        emit(fallback)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
