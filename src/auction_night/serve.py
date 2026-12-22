"""The replay page of a night, served to this computer only.

The viewer is a static page made of ES modules, which browsers do not load from ``file://``, so it
needs a server. This one binds 127.0.0.1 and knows two places: the files of the viewer folder under
``/viewer/``, and the one replay under ``/night/replay.json``, read from the disk at each request.
``/`` leads to the page that plays it. Everything else is 404: the log, the recordings and the
configuration of a night cannot be asked for.
"""

import os
import re
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Final
from urllib.parse import unquote

__all__ = ["ReplayServer", "open_server", "page_folder"]

HOST: Final = "127.0.0.1"
DEFAULT_PORT = 8000

_VIEWER_URL: Final = "/viewer/"
_REPLAY_URL: Final = "/night/replay.json"
_START_URL: Final = "/viewer/index.html?replay=../night/replay.json"
# A separator hidden as %2f or %5c has no use in a path of this site and is not decoded into one.
_ENCODED_SEPARATOR: Final = re.compile(r"%(2f|5c)", re.IGNORECASE)
# A table of its own: on Windows, mimetypes reads the registry, which can get .js wrong, and a
# browser does not run a module that arrives as text/plain.
_CONTENT_TYPES: Final = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
}


def page_folder() -> Path | None:
    """The viewer folder of the repository this code runs from, or None for an installed copy."""
    folder = Path(__file__).resolve().parents[2] / "viewer"
    return folder if (folder / "index.html").is_file() else None


class ReplayServer(ThreadingHTTPServer):
    """The viewer folder and one replay, on 127.0.0.1."""

    daemon_threads = True  # a browser that holds a connection open does not keep the program alive
    # On Windows SO_REUSEADDR lets a second program bind a port that is already in use.
    allow_reuse_address = os.name != "nt"

    def __init__(self, viewer: Path, replay: Path, port: int) -> None:
        self.viewer = viewer.resolve()
        self.replay = replay.absolute()  # not resolved: a new export may replace a link
        super().__init__((HOST, port), _Handler)

    @property
    def address(self) -> str:
        """The address to open in a browser."""
        return f"http://{HOST}:{self.server_port}/"

    def handle_error(self, request: object, client_address: object) -> None:
        if isinstance(sys.exception(), ConnectionError):
            return  # the browser went away in the middle of an answer
        super().handle_error(request, client_address)


class _Handler(BaseHTTPRequestHandler):
    server: ReplayServer

    def do_GET(self) -> None:
        self._answer()

    def do_HEAD(self) -> None:
        self._answer()

    def end_headers(self) -> None:
        # Asked again every time, so that a reload shows a replay that was exported again.
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, format: str, *args: object) -> None:
        """Nothing is logged: a line for each request would bury the address in the terminal."""

    def _answer(self) -> None:
        path = self.path.partition("?")[0]
        if path == "/":
            self.send_response(HTTPStatus.FOUND)
            self.send_header("Location", _START_URL)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        found = self._read(path)
        if found is None:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        content_type, body = found
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _read(self, path: str) -> tuple[str, bytes] | None:
        """The content type and the bytes of what ``path`` names, or None when it names nothing."""
        if _ENCODED_SEPARATOR.search(path):
            return None
        decoded = unquote(path)
        if "\\" in decoded or "\0" in decoded or ".." in decoded:
            return None
        try:
            if decoded == _REPLAY_URL:
                target, suffix = self.server.replay, ".json"
            elif decoded.startswith(_VIEWER_URL):
                name = decoded.removeprefix(_VIEWER_URL) or "index.html"
                # resolve() follows links, so that one which leads out of the folder is seen.
                target = (self.server.viewer / name).resolve()
                suffix = target.suffix
                if name.endswith("/") or not target.is_relative_to(self.server.viewer):
                    return None
            else:
                return None
            if suffix not in _CONTENT_TYPES or not target.is_file():
                return None
            return _CONTENT_TYPES[suffix], target.read_bytes()
        except (OSError, RuntimeError):  # unreadable, a name too long, a loop of links
            return None


def open_server(viewer: Path, replay: Path, port: int | None) -> ReplayServer:
    """port None: 8000, or any free port when 8000 is taken. A number: that port, else OSError."""
    if port is not None:
        return ReplayServer(viewer, replay, port)
    try:
        return ReplayServer(viewer, replay, DEFAULT_PORT)
    except OSError:  # taken, or kept back by the system
        return ReplayServer(viewer, replay, 0)
