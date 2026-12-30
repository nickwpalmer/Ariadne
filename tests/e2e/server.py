"""Ephemeral static HTTP server mounting a built dist/ folder at /Ariadne/."""

from __future__ import annotations

import mimetypes
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Optional
from urllib.parse import unquote, urlsplit

MOUNT_PREFIX = "/Ariadne/"

# Ensure modern web MIME types regardless of minimal container /etc/mime.types.
EXTRA_MIME_TYPES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".map": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
}


def guess_mime(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in EXTRA_MIME_TYPES:
        return EXTRA_MIME_TYPES[ext]
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def _make_handler(dist_dir: Path):
    dist_root = dist_dir.resolve()

    class AriadneHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args) -> None:  # noqa: A002
            return

        def _send_bytes(self, status: int, content_type: str, body: bytes, head_only: bool = False) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if not head_only:
                self.wfile.write(body)

        def _handle(self, head_only: bool = False) -> None:
            parsed = urlsplit(self.path)
            raw_path = unquote(parsed.path)

            if raw_path in ("/", "/Ariadne"):
                self.send_response(HTTPStatus.FOUND)
                self.send_header("Location", MOUNT_PREFIX)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            if not raw_path.startswith(MOUNT_PREFIX):
                self._send_bytes(HTTPStatus.NOT_FOUND, "text/plain; charset=utf-8", b"Not Found", head_only)
                return

            rel = raw_path[len(MOUNT_PREFIX) :]
            if rel == "" or rel.endswith("/"):
                rel = f"{rel}index.html"

            candidate = (dist_root / rel).resolve()
            # Prevent path traversal outside dist_root.
            try:
                candidate.relative_to(dist_root)
            except ValueError:
                self._send_bytes(HTTPStatus.FORBIDDEN, "text/plain; charset=utf-8", b"Forbidden", head_only)
                return

            if candidate.is_dir():
                candidate = candidate / "index.html"

            if candidate.is_file():
                body = candidate.read_bytes()
                self._send_bytes(HTTPStatus.OK, guess_mime(candidate), body, head_only)
                return

            # SPA fallback for extensionless paths under /Ariadne/.
            if "." not in Path(rel).name:
                fallback = dist_root / "404.html"
                if not fallback.is_file():
                    fallback = dist_root / "index.html"
                if fallback.is_file():
                    body = fallback.read_bytes()
                    self._send_bytes(HTTPStatus.OK, "text/html; charset=utf-8", body, head_only)
                    return

            self._send_bytes(HTTPStatus.NOT_FOUND, "text/plain; charset=utf-8", b"Not Found", head_only)

        def do_GET(self) -> None:  # noqa: N802
            self._handle(head_only=False)

        def do_HEAD(self) -> None:  # noqa: N802
            self._handle(head_only=True)

    return AriadneHandler


class DistServer:
    """Context manager serving dist_dir at http://127.0.0.1:<ephemeral>/Ariadne/."""

    def __init__(self, dist_dir: Path) -> None:
        self.dist_dir = dist_dir.resolve()
        self._server: Optional[ThreadingHTTPServer] = None
        self._thread: Optional[threading.Thread] = None
        self.port: int = 0
        self.origin: str = ""
        self.base_url: str = ""

    def __enter__(self) -> "DistServer":
        if not self.dist_dir.is_dir():
            raise FileNotFoundError(f"dist directory does not exist: {self.dist_dir}")
        index_html = self.dist_dir / "index.html"
        if not index_html.is_file():
            raise FileNotFoundError(f"Missing index.html in dist directory: {index_html}")

        handler = _make_handler(self.dist_dir)
        self._server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self._server.daemon_threads = True
        self.port = self._server.server_address[1]
        self.origin = f"http://127.0.0.1:{self.port}"
        self.base_url = f"{self.origin}{MOUNT_PREFIX}"
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()
            self._server = None
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None
