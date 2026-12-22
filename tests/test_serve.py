"""The replay server: what it serves, what it refuses, and where it listens.

The requests go through http.client, which, unlike urllib, does not read the proxy settings of the
environment.
"""

import http.client
import os
import socket
import struct
import sys
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import parse_qs, urljoin, urlsplit

import pytest

import auction_night.serve as serve
from auction_night.serve import ReplayServer, open_server, page_folder

REPOSITORY = Path(__file__).resolve().parents[1]
PRIVATE = ("events.jsonl", "calls.jsonl", "human.jsonl", "config.yaml")  # of a night directory
TYPES = {
    "html": "text/html; charset=utf-8",
    "js": "text/javascript; charset=utf-8",
    "css": "text/css; charset=utf-8",
    "json": "application/json; charset=utf-8",
}


@pytest.fixture
def night(tmp_path: Path) -> Path:
    """A night directory: its replay, and the files that must not be served."""
    folder = tmp_path / "night"
    folder.mkdir()
    (folder / "replay.json").write_bytes(b'{"night": 1}\n')
    for name in PRIVATE:
        (folder / name).write_text(f"secret {name}\n", encoding="utf-8")
    return folder


@pytest.fixture
def viewer(tmp_path: Path) -> Path:
    """A small stand-in for the viewer folder."""
    folder = tmp_path / "viewer"
    (folder / "lib").mkdir(parents=True)
    files = {
        "index.html": "<!doctype html>\n",
        "app.js": "const app = 1;\n",
        "lib/load.js": "const load = 2;\n",
        "style.css": "body { color: black; }\n",
        "package.json": "{}\n",
        "notes.txt": "not a kind that is served\n",
    }
    for name, text in files.items():
        (folder / name).write_text(text, encoding="utf-8")
    return folder


@contextmanager
def serving(server: ReplayServer) -> Iterator[ReplayServer]:
    """``server`` answering in a thread, closed and joined at the end."""
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01})
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=10)
        assert not thread.is_alive()


@pytest.fixture
def server(viewer: Path, night: Path) -> Iterator[ReplayServer]:
    with serving(open_server(viewer, night / "replay.json", 0)) as running:
        yield running


def fetch(
    server: ReplayServer, path: str, method: str = "GET"
) -> tuple[int, http.client.HTTPMessage, bytes]:
    connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=10)
    try:
        connection.request(method, path)
        response = connection.getresponse()
        return response.status, response.headers, response.read()
    finally:
        connection.close()


def exchange(server: ReplayServer, request: bytes) -> bytes:
    """Send raw bytes and read all that comes back, which http.client would not show."""
    with socket.create_connection(("127.0.0.1", server.server_port), timeout=10) as connection:
        connection.sendall(request)
        received = b""
        while chunk := connection.recv(65536):
            received += chunk
    return received


def occupied() -> socket.socket:
    """A socket that listens on a port of its own."""
    holder = socket.socket()
    holder.bind(("127.0.0.1", 0))
    holder.listen()
    return holder


def free_port() -> int:
    with occupied() as holder:
        return holder.getsockname()[1]


# --------------------------------------------------------------------------------- serving


def test_the_root_leads_to_the_page_that_plays_the_replay(
    server: ReplayServer, viewer: Path, night: Path
) -> None:
    status, headers, body = fetch(server, "/")
    assert status == 302 and body == b"" and headers["Content-Length"] == "0"
    assert headers["Location"] == "/viewer/index.html?replay=../night/replay.json"
    page = urlsplit(urljoin(server.address, headers["Location"]))
    status, _, text = fetch(server, f"{page.path}?{page.query}")
    assert status == 200 and text == (viewer / "index.html").read_bytes()
    # the value of ?replay=, resolved against the page as the viewer does it, is the replay
    replay = urlsplit(urljoin(page.geturl(), parse_qs(page.query)["replay"][0]))
    assert replay.netloc == page.netloc and replay.path == "/night/replay.json"
    assert fetch(server, replay.path)[2] == (night / "replay.json").read_bytes()


@pytest.mark.parametrize("path", ["/viewer/", "/viewer/index.html", "/viewer/?replay=x.json"])
def test_the_page_opens_without_a_query_and_with_one(
    server: ReplayServer, viewer: Path, path: str
) -> None:
    status, headers, body = fetch(server, path)
    assert status == 200 and headers["Content-Type"] == TYPES["html"]
    assert body == (viewer / "index.html").read_bytes()


@pytest.mark.parametrize(
    ("path", "file", "kind"),
    [
        ("/viewer/index.html", "viewer/index.html", "html"),
        ("/viewer/app.js", "viewer/app.js", "js"),
        ("/viewer/lib/load.js", "viewer/lib/load.js", "js"),
        ("/viewer/style.css", "viewer/style.css", "css"),
        ("/viewer/package.json", "viewer/package.json", "json"),
        ("/night/replay.json", "night/replay.json", "json"),
        ("/viewer/lib/%6coad.js", "viewer/lib/load.js", "js"),  # an encoded letter is fine
    ],
)
def test_a_file_is_sent_with_its_type_and_length_and_is_not_to_be_kept(
    server: ReplayServer, tmp_path: Path, path: str, file: str, kind: str
) -> None:
    status, headers, body = fetch(server, path)
    assert status == 200 and body == (tmp_path / file).read_bytes()
    assert headers["Content-Type"] == TYPES[kind]
    assert headers["Content-Length"] == str(len(body))
    assert headers["Cache-Control"] == "no-cache"
    assert headers["X-Content-Type-Options"] == "nosniff"


def test_head_sends_the_headers_and_no_body(server: ReplayServer, viewer: Path) -> None:
    size = (viewer / "app.js").stat().st_size
    for path, status in (("/viewer/app.js", b"200"), ("/", b"302"), ("/nowhere", b"404")):
        received = exchange(server, f"HEAD {path} HTTP/1.0\r\n\r\n".encode())
        head, separator, body = received.partition(b"\r\n\r\n")
        assert head.split()[1] == status and separator and body == b"", path
    head = exchange(server, b"HEAD /viewer/app.js HTTP/1.0\r\n\r\n")
    assert f"Content-Length: {size}\r\n".encode() in head
    assert b"Content-Type: text/javascript; charset=utf-8\r\n" in head


def test_the_replay_is_read_from_the_disk_at_each_request(
    server: ReplayServer, night: Path, tmp_path: Path
) -> None:
    target = night / "replay.json"
    assert fetch(server, "/night/replay.json")[2] == target.read_bytes()
    scratch = tmp_path / "new.json"  # as an export does it: a new file in place of the old one
    scratch.write_bytes(b'{"night": 2, "longer": true}\n')
    os.replace(scratch, target)
    status, headers, body = fetch(server, "/night/replay.json")
    assert status == 200 and body == b'{"night": 2, "longer": true}\n'
    assert headers["Content-Length"] == str(len(body))
    target.unlink()
    assert fetch(server, "/night/replay.json")[0] == 404


@pytest.mark.parametrize("method", ["POST", "PUT", "DELETE", "OPTIONS"])
def test_only_get_and_head_are_accepted(server: ReplayServer, method: str) -> None:
    status, _, body = fetch(server, "/night/replay.json", method)
    assert status == 501 and b"secret" not in body and b'"night"' not in body


# ---------------------------------------------------------------------------- the page


def test_the_page_is_the_viewer_folder_of_the_repository() -> None:
    assert page_folder() == REPOSITORY / "viewer"


def test_an_installed_copy_has_no_page(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    code = tmp_path / "copy" / "src" / "auction_night"
    code.mkdir(parents=True)
    monkeypatch.setattr(serve, "__file__", str(code / "serve.py"))
    assert page_folder() is None
    (tmp_path / "copy" / "viewer").mkdir()
    assert page_folder() is None  # a folder of the name is not the page
    (tmp_path / "copy" / "viewer" / "index.html").write_text("", encoding="utf-8")
    assert page_folder() == (tmp_path / "copy" / "viewer").resolve()  # no .git is needed


def test_every_script_of_the_viewer_is_sent_as_javascript(night: Path) -> None:
    folder = page_folder()
    assert folder is not None
    scripts = sorted(folder.rglob("*.js"))
    assert len(scripts) > 20
    with serving(open_server(folder, night / "replay.json", 0)) as server:
        for script in scripts:
            status, headers, body = fetch(
                server, f"/viewer/{script.relative_to(folder).as_posix()}"
            )
            assert (status, headers["Content-Type"]) == (200, TYPES["js"]), script
            assert body == script.read_bytes(), script
        for name, kind in (("index.html", "html"), ("style.css", "css"), ("package.json", "json")):
            status, headers, body = fetch(server, f"/viewer/{name}")
            assert (status, headers["Content-Type"]) == (200, TYPES[kind]), name
            assert body == (folder / name).read_bytes(), name


# --------------------------------------------------------------------------------- refusals


@pytest.mark.parametrize(
    "path",
    [
        # what is not one of the routes
        "/night",
        "/night/",
        "/night/replay.json/",
        "/viewer",
        "/index.html",
        "/app.js",
        "/favicon.ico",
        "/replay.json",
        # the other files of the night
        *(f"/night/{name}" for name in PRIVATE),
        *(f"/{name}" for name in PRIVATE),
        *(f"/viewer/{name}" for name in PRIVATE),
        # folders, names that are not there and kinds that are not served
        "/viewer/lib",
        "/viewer/lib/",
        "/viewer/app.js/",
        "/viewer/missing.js",
        "/viewer/notes.txt",
        "/viewer/" + "a" * 1000 + ".js",
        # ways out of the folder, and ways to write one
        "/viewer/../secret.json",
        "/viewer/%2e%2e/secret.json",
        "/viewer/%2E%2E/night/replay.json",
        "/viewer/..%2fsecret.json",
        "/viewer/%2e%2e%2fsecret.json",
        "/viewer/..%5csecret.json",
        "/viewer/..\\secret.json",
        "/viewer/lib/../app.js",
        "/viewer/lib%2fload.js",
        "/viewer/lib%2Fload.js",
        "/viewer/lib%5cload.js",
        "/viewer/lib\\load.js",
        "/viewer/app.js%00",
        "/viewer/%00.js",
        "/viewer/%252e%252e/secret.json",
    ],
)
def test_everything_else_is_not_found(server: ReplayServer, tmp_path: Path, path: str) -> None:
    (tmp_path / "secret.json").write_text('{"secret": true}\n', encoding="utf-8")
    status, _, body = fetch(server, path)
    assert status == 404 and b"secret " not in body and b'"secret"' not in body


def test_a_name_that_starts_at_the_root_of_the_disk_is_not_found(
    server: ReplayServer, tmp_path: Path
) -> None:
    secret = tmp_path / "secret.json"
    secret.write_text('{"secret": true}\n', encoding="utf-8")
    assert secret.as_posix().startswith("/")
    assert fetch(server, f"/viewer/{secret.as_posix()}")[0] == 404  # /viewer//...
    assert fetch(server, f"/viewer/%2F{secret.as_posix()[1:]}")[0] == 404


def test_a_link_that_leads_out_of_the_viewer_is_not_followed(
    server: ReplayServer, viewer: Path, night: Path, tmp_path: Path
) -> None:
    secret = tmp_path / "secret.json"
    secret.write_text('{"secret": true}\n', encoding="utf-8")
    try:
        (viewer / "out.json").symlink_to(secret)
        (viewer / "log.json").symlink_to(night / "events.jsonl")
        (viewer / "night").symlink_to(night, target_is_directory=True)
        (viewer / "loop.js").symlink_to(viewer / "loop.js")
        (viewer / "inside.js").symlink_to(viewer / "app.js")
    except OSError as exc:  # a system that does not let this user make links
        pytest.skip(f"cannot make links: {exc}")
    for path in ("/viewer/out.json", "/viewer/log.json", "/viewer/night/replay.json"):
        status, _, body = fetch(server, path)
        assert status == 404 and b"secret" not in body, path
    assert fetch(server, "/viewer/loop.js")[0] == 404
    assert fetch(server, "/viewer/inside.js")[2] == (viewer / "app.js").read_bytes()


# -------------------------------------------------------------------------------- quietness


def test_requests_are_not_logged(server: ReplayServer, capsys: pytest.CaptureFixture[str]) -> None:
    assert fetch(server, "/")[0] == 302
    assert fetch(server, "/night/replay.json")[0] == 200
    assert fetch(server, "/viewer/nowhere.js")[0] == 404
    assert fetch(server, "/viewer/" + "a" * 1000 + ".js")[0] == 404
    assert fetch(server, "/", "POST")[0] == 501
    assert capsys.readouterr() == ("", "")


def test_a_browser_that_goes_away_in_the_middle_prints_nothing(
    viewer: Path, night: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    (viewer / "big.js").write_bytes(b"x" * (32 * 1024 * 1024))  # more than the sockets hold
    server = open_server(viewer, night / "replay.json", 0)
    failures: list[type[BaseException] | None] = []
    closed = threading.Event()
    handle_error, shutdown_request = server.handle_error, server.shutdown_request

    def note_error(request: object, client_address: object) -> None:
        failures.append(type(sys.exception()))
        handle_error(request, client_address)

    def note_end(request: socket.socket) -> None:
        shutdown_request(request)
        closed.set()

    server.handle_error, server.shutdown_request = note_error, note_end
    with serving(server):
        connection = socket.create_connection(("127.0.0.1", server.server_port), timeout=10)
        connection.sendall(b"GET /viewer/big.js HTTP/1.0\r\n\r\n")
        assert connection.recv(100)
        # an abortive close: the server gets a reset while it is still writing
        connection.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
        connection.close()
        assert closed.wait(timeout=10)
    assert failures and all(issubclass(kind, ConnectionError) for kind in failures)
    assert capsys.readouterr() == ("", "")


def test_other_failures_are_still_reported(
    server: ReplayServer, capsys: pytest.CaptureFixture[str]
) -> None:
    try:
        raise ValueError("something else went wrong")
    except ValueError:
        server.handle_error(None, ("127.0.0.1", 1))
    assert "something else went wrong" in capsys.readouterr().err


# ----------------------------------------------------------------------------------- ports


def test_the_server_listens_on_this_computer_only(server: ReplayServer) -> None:
    assert server.socket.getsockname()[0] == "127.0.0.1"
    assert server.server_address[0] == "127.0.0.1"
    assert server.address == f"http://127.0.0.1:{server.server_port}/"
    assert server.daemon_threads


def test_the_default_port_is_used_when_it_is_free(
    viewer: Path, night: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    port = free_port()
    monkeypatch.setattr(serve, "DEFAULT_PORT", port)
    with serving(open_server(viewer, night / "replay.json", None)) as server:
        assert server.address == f"http://127.0.0.1:{port}/"
        assert fetch(server, "/night/replay.json")[0] == 200


def test_a_taken_default_port_gives_way_to_a_free_one(
    viewer: Path, night: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with occupied() as holder:
        taken = holder.getsockname()[1]
        monkeypatch.setattr(serve, "DEFAULT_PORT", taken)
        with serving(open_server(viewer, night / "replay.json", None)) as server:
            assert server.server_port not in (0, taken)
            assert fetch(server, "/night/replay.json")[0] == 200


def test_a_port_that_is_named_is_used_or_is_an_error(viewer: Path, night: Path) -> None:
    port = free_port()
    with serving(open_server(viewer, night / "replay.json", port)) as server:
        assert server.server_port == port
    with occupied() as holder, pytest.raises(OSError):
        open_server(viewer, night / "replay.json", holder.getsockname()[1])


def test_the_default_port_is_8000() -> None:
    assert serve.DEFAULT_PORT == 8000
