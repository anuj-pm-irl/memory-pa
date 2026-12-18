"""User-facing sync, local foreground portal and optional background process."""

from __future__ import annotations

import http.client
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import webbrowser
from pathlib import Path

from ..errors import MemoryPAError
from ..storage.local import LocalStorage
from .backend import WorkspaceBackend, open_backend
from .index import Index, location
from .server import serve
from .sync import Sync


def register(command):
    sync = command("sync", "check the memory revision and update the private Imprint index")
    opts = sync.add_mutually_exclusive_group()
    opts.add_argument(
        "--status", action="store_true", help="read cached status without contacting the provider"
    )
    opts.add_argument(
        "--rebuild", action="store_true", help="rebuild indexed documents after validation"
    )
    sync.add_argument("--read-only", action="store_true", help="leave queued edits untouched")
    portal = command("imprint", "open the local memory portal")
    portal.add_argument(
        "--demo", action="store_true", help="explore the temporary fictional workspace"
    )
    portal.add_argument(
        "--no-browser", action="store_true", help="print the private launcher's path"
    )
    service = command("service", "manage the optional local Imprint process")
    service.add_argument("action", choices=("start", "status", "stop"))
    for sub in (portal, service):
        sub.add_argument("--port", type=int, default=0, help="loopback port (default automatic)")
        sub.add_argument("--interval", type=int, help="provider polling seconds (1 to 3600)")
        sub.add_argument("--read-only", action="store_true", help="disable edits and queued writes")


def control(directory, stop=False):
    """Only contact a literal localhost address. Never route the key through a proxy."""
    try:
        info = json.loads((directory / "service.json").read_text(encoding="utf-8"))
        match = re.fullmatch(r"http://127\.0\.0\.1:(\d+)", info["url"])
        if not match or not re.fullmatch(r"[\w-]{43}", info["key"]):
            return None
        port = int(match[1])
        client = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        try:
            headers = {"Origin": info["url"], "Content-Type": "application/json"}
            client.request(
                "POST", "/stop" if stop else "/session", json.dumps({"key": info["key"]}), headers
            )
            res = client.getresponse()
            res.read()
            if res.status != 200:
                return None
        finally:
            client.close()
        return {
            "url": info["url"],
            "launcher": str(directory / "open.html"),
            "status": "running",
            "read_only": info.get("read_only"),
            "interval": info.get("interval"),
        }
    except (ValueError, KeyError, OSError, OverflowError, http.client.HTTPException):
        return None


def _child(args, selection, directory):
    command = [sys.executable, "-m", "memory_pa"]
    for flag, value in (
        ("--store", selection.store),
        ("--git-branch", selection.git_branch),
        ("--aws-profile", selection.aws_profile),
    ):
        if value:
            command.extend((flag, value))
    command.extend(["imprint", "--no-browser", "--port", str(args.port)])
    if args.interval:
        command.extend(["--interval", str(args.interval)])
    if args.read_only:
        command.append("--read-only")
    flags = (
        {"start_new_session": True}
        if os.name != "nt"
        else {"creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP}
    )
    proc = subprocess.Popen(
        command,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        **flags,
    )
    for _ in range(1200):
        if proc.poll() is not None:
            raise MemoryPAError(
                "Service could not start. Run memory-pa imprint --no-browser to diagnose."
            )
        if result := control(directory):
            return result
        time.sleep(0.1)
    proc.terminate()
    raise MemoryPAError("Service start timed out. Check provider access.")


def run(args, selection, output):
    directory = location(selection)
    if args.command == "sync":
        index = Index(directory)
        if args.status:
            result = index.status()
            if result["health"] == "live":
                result["health"] = "cached"
        else:
            result = Sync(open_backend(selection), index, args.read_only).sync(args.rebuild)
        counts = result["counts"]
        output(
            args,
            result,
            [
                f"{result['health']} · {counts['notes']} notes · "
                f"{counts['items']} tasks · {len(result['pending'])} pending changes",
                f"Revision {result['revision'] or 'unknown'}",
            ],
        )
        return
    if not 0 <= args.port <= 65535 or (
        args.interval is not None and not 1 <= args.interval <= 3600
    ):
        raise MemoryPAError("Choose a valid port and a sync interval between 1 and 3600 seconds.")

    def ready(result):
        lines = [result["status"]]
        if "launcher" in result:
            lines.append("Private launcher · " + result["launcher"])
        output(args, result, lines)
        sys.stdout.flush()

    existing = control(directory)
    if existing and (args.command == "imprint" or args.action == "start"):
        if (
            (args.read_only and not existing["read_only"])
            or (args.interval and args.interval != existing["interval"])
            or (args.port and not existing["url"].endswith(":" + str(args.port)))
        ):
            raise MemoryPAError(
                "A different service is already running. Stop it before changing options."
            )
    if args.command == "service":
        if args.action == "stop" and existing:
            if not control(directory, stop=True):
                raise MemoryPAError("Cannot confirm that the Imprint service stopped.")
            for _ in range(60):
                if not (directory / "service.json").exists():
                    break
                time.sleep(0.1)
            else:
                raise MemoryPAError("The service is still stopping.")
            existing = None
        elif args.action == "start" and not existing:
            existing = _child(args, selection, directory)
        ready(existing or {"status": "stopped"})
    elif existing:
        ready(existing)
        if not args.no_browser:
            webbrowser.open(Path(existing["launcher"]).as_uri())
    else:
        engine = Sync(open_backend(selection), Index(directory), args.read_only)
        serve(engine, args.port, args.interval, not args.no_browser, ready)


def demo(args, files, output):
    """No saved store, credentials, or persistent device index are used for the demo."""
    if not 0 <= args.port <= 65535 or (
        args.interval is not None and not 1 <= args.interval <= 3600
    ):
        raise MemoryPAError("Choose a valid port and sync interval.")
    with tempfile.TemporaryDirectory(prefix="memory-pa-demo-") as directory:
        root = Path(directory)
        store = LocalStorage(root / "notes")
        store.publish(None, files)
        engine = Sync(WorkspaceBackend(store, "Demo"), Index(root / "cache"), read_only=True)

        def ready(result):
            output(
                args,
                result,
                ["Read-only fictional demo", "Private launcher · " + result["launcher"]],
            )
            sys.stdout.flush()

        serve(engine, args.port, args.interval, not args.no_browser, ready)
