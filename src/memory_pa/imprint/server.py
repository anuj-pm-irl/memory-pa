"""Authenticated, loopback-only Imprint session. No credentials in HTTP URLs or logs."""

from __future__ import annotations

import hmac
import json
import os
import secrets
import threading
import time
import webbrowser
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from ..errors import (
    Conflict,
    MemoryPAError,
    ReviewRequired,
    Unavailable,
    UncertainWrite,
)
from ..files import parse_json
from .index import encode, exclusive
from .install import template

BLOCKED = """<!doctype html><meta charset="utf-8"><title>Imprint · Check memory</title>
<body style="font:17px system-ui;margin:10%;color:#204338;background:#f7f9f1">
<h1>Check your workspace</h1>
<p>Imprint could not verify this memory. Check the selected store and app version, then reopen Imprint.</p>
<code>memory-pa validate --json</code></body>"""

LANDING = """<!doctype html><meta charset="utf-8"><title>Imprint · Connect</title>
<body style="font:17px system-ui;margin:10%;color:#204338;background:#f7f9f1">
<h1>Imprint</h1><p id="help">Open the private launcher from memory-pa on this computer.</p>
<script>
if(location.hash){
  const key=location.hash.slice(1);
  history.replaceState(null,"","/");
  fetch("/session",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({key})}).then(r=>{
      if(r.ok) location.reload();
      else document.querySelector("#help").textContent="Session expired. Run memory-pa imprint again.";
    });
}
</script></body>"""


def save_private(path: Path, text: str):
    temp = path.with_name(secrets.token_hex(16))
    with os.fdopen(
        os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8"
    ) as handle:
        handle.write(text)
    temp.replace(path)


def _same(value, expected):
    return isinstance(value, str) and value.isascii() and hmac.compare_digest(value, expected)


class Portal(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, engine, port=0, interval=None):
        self.engine = engine
        self.interval = interval or engine.backend.interval
        self.stopping = threading.Event()
        self.syncing = threading.Event()
        self.key = secrets.token_urlsafe(32)
        super().__init__(("127.0.0.1", port), Handler)
        self.origin = f"http://127.0.0.1:{self.server_port}"
        self.cookie = f"imprint_{self.server_port}"

    def state(self):
        status = self.engine.status()
        status["syncing"] = self.syncing.is_set()
        status["interval"] = self.interval
        return status

    def pull(self):
        self.syncing.set()
        try:
            self.engine.sync()
        except (Conflict, ReviewRequired, Unavailable, UncertainWrite):
            pass  # The index records offline/uncertain outcomes. An active writer can finish.
        except Exception:
            self.engine.index.health(
                "blocked", "Could not validate memory. Check the store and version."
            )
        finally:
            self.syncing.clear()

    def watch(self):
        marker = self.engine.index.directory / "changed"
        last = 0
        next_check = time.monotonic() + self.interval
        while not self.stopping.wait(min(self.interval, 0.5)):
            try:
                stamp = marker.stat().st_mtime_ns
            except OSError:
                stamp = 0
            if time.monotonic() >= next_check or stamp != last:
                last = stamp
                self.pull()
                next_check = time.monotonic() + self.interval


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def respond(self, value, code=200, *, html=False, cookie=False):
        nonce = secrets.token_hex(24)
        if html:
            value = value.replace("<script>", f'<script nonce="{nonce}">')
        body = (value if html else encode(value)).encode()
        self.send_response(code)
        self.send_header(
            "Content-Type", ("text/html" if html else "application/json") + "; charset=utf-8"
        )
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; connect-src 'self'; "
            f"script-src 'nonce-{nonce}'; style-src 'unsafe-inline'; img-src data: blob:; "
            "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        if cookie:
            self.send_header(
                "Set-Cookie",
                f"{self.server.cookie}={self.server.key}; HttpOnly; SameSite=Strict; Path=/",
            )
        self.end_headers()
        self.wfile.write(body)

    def authorized(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", "")).get(self.server.cookie)
            return cookie and _same(cookie.value, self.server.key)
        except CookieError:
            return False

    def valid_host(self):
        return self.headers.get_all("Host") == [self.server.origin[7:]]

    def do_GET(self):
        if not self.valid_host():
            return self.respond({}, 403)
        path = urlsplit(self.path)
        if not self.authorized():
            if self.path == "/":
                return self.respond(LANDING, html=True)
            return self.respond({}, 403)
        status = self.server.state()
        if path.path == "/state":
            if status["health"] != "blocked":
                old = parse_qs(path.query).get("revision", [None])[0]
                if status["revision"] != old:
                    delta = (
                        self.server.engine.index.delta(old)
                        if old and "delta" in parse_qs(path.query)
                        else None
                    )
                    if delta:
                        status.update(revision=delta["revision"], delta=delta)
                    else:
                        view = self.server.engine.index.load()
                        if view:
                            status.update(revision=view.revision, board=view.board)
                if status["pending"]:
                    status["pending"] = self.server.engine.index.pending()
            return self.respond(status)
        if self.path == "/blocked" or self.path == "/" and status["health"] == "blocked":
            return self.respond(BLOCKED, 503, html=True)
        if self.path == "/":
            view = self.server.engine.index.load()
            if not view:
                return self.respond({"error": "No validated snapshot."}, 503)
            status["revision"] = view.revision
            status["preferences"] = self.server.engine.index.preferences()
            data = encode({**view.board, "live": status}).replace("<", "\\u003c")
            return self.respond(template().replace("__BOARD_DATA__", data), html=True)
        return self.respond({}, 404)

    def do_POST(self):
        if (
            not self.valid_host()
            or self.headers.get_all("Origin") != [self.server.origin]
            or self.headers.get_content_type() != "application/json"
        ):
            return self.respond({}, 403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 65536:
                return self.respond({}, 413)
            req = parse_json(self.rfile.read(length), "edit")
            if not isinstance(req, dict):
                return self.respond({}, 400)
            if self.path == "/session" and _same(req.get("key"), self.server.key):
                return self.respond({}, cookie=True)
            if self.path == "/stop" and _same(req.get("key"), self.server.key):
                self.respond({})
                self.server.shutdown()
                return
            if not self.authorized():
                return self.respond({}, 403)
            engine = self.server.engine
            if self.path == "/preference":
                engine.index.set_preference(req.get("key"), req.get("value"))
                return self.respond({})
            if self.path == "/sync":
                self.server.pull()
                return self.respond(self.server.state())
            if self.path == "/discard" and isinstance(req.get("operation"), str):
                engine.discard(req["operation"])
                return self.respond({"result": "discarded"})
            if self.path == "/change":
                result = engine.change(
                    req.get("revision"), req.get("command"), queue=req.get("queue") is True
                )
                return self.respond({"result": result, "revision": engine.status()["revision"]})
            return self.respond({}, 404)
        except (Conflict, ReviewRequired, UncertainWrite, Unavailable) as exc:
            return self.respond({"error": str(exc), "status": exc.status}, 409)
        except (ValueError, MemoryPAError):
            return self.respond({"error": "Could not save. Check your entry and workspace."}, 400)
        except (ConnectionError, TimeoutError):
            return
        except Exception:
            return self.respond(
                {"error": "Save unconfirmed. Review sync history before retrying."}, 500
            )


def serve(engine, port, interval, browser, ready):
    directory = engine.index.directory
    control = directory / "service.json"
    launcher = directory / "open.html"
    with exclusive(directory / "service.lock"):
        try:
            engine.sync()
        except Unavailable:
            if not engine.index.load():
                raise
        with Portal(engine, port, interval) as server:
            url = f"{server.origin}/#{server.key}"
            save_private(
                launcher,
                "<!doctype html><title>Opening Imprint</title>"
                f"<script>location.replace({json.dumps(url)})</script>",
            )
            save_private(
                control,
                encode(
                    {
                        "pid": os.getpid(),
                        "url": server.origin,
                        "key": server.key,
                        "read_only": engine.read_only,
                        "interval": server.interval,
                    }
                ),
            )
            worker = threading.Thread(target=server.watch, daemon=True)
            worker.start()
            try:
                ready(
                    {
                        "url": server.origin,
                        "launcher": str(launcher),
                        "status": "running",
                        "read_only": engine.read_only,
                        "interval": server.interval,
                    }
                )
                if browser:
                    webbrowser.open(launcher.as_uri())
                server.serve_forever(poll_interval=0.2)
            except KeyboardInterrupt:
                pass
            finally:
                server.stopping.set()
                engine.close()
                worker.join(timeout=3)
                control.unlink(missing_ok=True)
                launcher.unlink(missing_ok=True)
