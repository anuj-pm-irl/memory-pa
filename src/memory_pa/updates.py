"""Stable release discovery and prompt preferences. Never read a user's notes here."""

from __future__ import annotations

import os
import re
import tempfile
import time
from http.client import HTTPException
from importlib.metadata import version
from pathlib import Path
from urllib.request import HTTPRedirectHandler, Request, build_opener

from packaging.version import Version

from .errors import Conflict, MemoryPAError
from .files import PUBLIC_REPO, PUBLIC_REPO_URL, json_bytes, parse_json, private_path
from .imprint.index import exclusive

API = f"https://api.github.com/repos/{PUBLIC_REPO}/releases"
DAY = 86400
MAX_BYTES = 256 * 1024
NUMBER = r"(?:0|[1-9][0-9]{0,6})"
OFFLINE = "Release check unavailable. Your memory is unaffected."


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _get(url):
    request = Request(
        url, headers={"User-Agent": "memory-pa", "Accept": "application/json"}
    )
    with build_opener(_NoRedirect).open(request, timeout=4) as response:
        raw = response.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("Oversized release metadata")
    return parse_json(raw, "public release metadata")


def stable(value):
    return isinstance(value, str) and bool(
        re.fullmatch(rf"{NUMBER}\.{NUMBER}\.{NUMBER}", value)
    )


def _manifest(data, target):
    if not isinstance(data, dict):
        raise MemoryPAError("Missing update metadata")
    changes = data.get("highlights")
    if not (
        type(data.get("format")) is int
        and data["format"] == 1
        and data.get("version") == target
        and stable(data.get("minimum_reader"))
        and Version(data["minimum_reader"]) <= Version(target)
        and isinstance(data.get("minimum_python"), str)
        and re.fullmatch(rf"{NUMBER}\.{NUMBER}", data["minimum_python"])
        and type(data.get("workspace_format")) is int
        and data.get("workspace_change") in ("none", "managed", "migration")
        and isinstance(changes, list)
        and 1 <= len(changes) <= 6
        and all(
            isinstance(text, str)
            and text.strip()
            and len(text) <= 220
            and text.isprintable()
            for text in changes
        )
    ):
        raise ValueError("Incompatible update metadata")
    # Release text is display data. No command, install URL or option comes from this file.
    return {
        k: data[k]
        for k in (
            "minimum_reader",
            "minimum_python",
            "workspace_format",
            "workspace_change",
            "highlights",
        )
    }


def wheel_name(target):
    return f"memory_pa-{target}-py3-none-any.whl"


def wheel_url(target):
    if not stable(target):
        raise ValueError("Invalid release")
    return f"{PUBLIC_REPO_URL}/releases/download/v{target}/{wheel_name(target)}"


def release_info(target=None):
    if target is not None and not stable(target):
        raise ValueError("Invalid tag")
    record = _get(API + ("/latest" if target is None else "/tags/v" + target))
    if not isinstance(record, dict):
        raise MemoryPAError("Invalid release")
    tag = record.get("tag_name")
    if not (
        isinstance(tag, str)
        and tag.startswith("v")
        and stable(tag[1:])
        and (target is None or tag == "v" + target)
        and record.get("draft") is False
        and record.get("prerelease") is False
        and record.get("html_url") == f"{PUBLIC_REPO_URL}/releases/tag/{tag}"
    ):
        raise ValueError("Unexpected release")
    latest = tag[1:]
    assets = record.get("assets")
    if not isinstance(assets, list):
        raise MemoryPAError("Invalid release assets")
    wheels = [
        a
        for a in assets
        if isinstance(a, dict)
        and a.get("name") == wheel_name(latest)
        and a.get("state") == "uploaded"
        and a.get("browser_download_url") == wheel_url(latest)
    ]
    digest = wheels[0].get("digest") if len(wheels) == 1 else None
    return latest, digest[7:] if isinstance(digest, str) and re.fullmatch(
        r"sha256:[a-f0-9]{64}", digest
    ) else None


def _fetch(installed):
    target, digest = release_info()
    info = {"latest": target, "sha256": digest, "manifest": None}
    if Version(target) > Version(installed):
        url = f"https://raw.githubusercontent.com/{PUBLIC_REPO}/v{target}/release.json"
        try:
            info["manifest"] = _manifest(_get(url), target)
        except (OSError, HTTPException, MemoryPAError, ValueError):
            # The release can be announced without an installable upgrade plan.
            info["manifest"] = None
    return info


def state_file():
    path = Path(
        os.environ.get("MEMORY_PA_UPDATE_STATE", "~/.memory-pa/updates.json")
    ).expanduser()
    if (
        not path.name
        or path.is_symlink()
        or path.with_name(path.name + ".lock").is_symlink()
    ):
        raise MemoryPAError("Choose a regular local file for update preferences.")
    return private_path(path)


def _load(path):
    try:
        with path.open("rb") as f:
            raw = f.read(MAX_BYTES + 1)
    except FileNotFoundError:
        return {"format": 1}
    if len(raw) > MAX_BYTES:
        raise MemoryPAError("Update preferences are too large.")
    state = parse_json(raw, "update preferences")
    if (
        not isinstance(state, dict)
        or state.get("format") != 1
        or any(
            type(state[k]) is not int
            for k in ("checked_at", "attempted_at", "remind_after")
            if k in state
        )
        or state.get("latest") is not None
        and not stable(state["latest"])
        or state.get("sha256") is not None
        and not (
            isinstance(state["sha256"], str)
            and re.fullmatch("[a-f0-9]{64}", state["sha256"])
        )
    ):
        raise MemoryPAError("Check your local update preferences.")
    return state


def _write(path, state):
    with tempfile.TemporaryDirectory(dir=path.parent, prefix=".updates-") as temp:
        stage = Path(temp, "state")
        with os.fdopen(
            os.open(stage, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb"
        ) as f:
            f.write(json_bytes(state))
        stage.replace(path)


def disabled():
    return os.environ.get("MEMORY_PA_NO_UPDATE_CHECK", "").lower() in (
        "1",
        "true",
        "yes",
        "on",
    )


def _result(state, installed, now):
    data = {
        "installed": installed,
        "latest": state.get("latest"),
        "status": "current",
        "checked_at": state.get("checked_at"),
        "should_notify": False,
    }
    target = data["latest"]
    if state.get("failed") or not stable(target):
        return {**data, "status": "unavailable", "message": OFFLINE}
    if Version(target) <= Version(installed):
        return data
    if state.get("manifest"):
        data.update(
            _manifest({**state["manifest"], "format": 1, "version": target}, target)
        )
    data["release_url"] = f"{PUBLIC_REPO_URL}/releases/tag/v{target}"
    data["status"] = "available"
    if state.get("dismissed") == target:
        data["status"] = "dismissed"
    elif state.get("snoozed") == target and now < state.get("remind_after", 0):
        data.update(status="snoozed", remind_after=state["remind_after"])
    else:
        data["should_notify"] = state.get("notified") != target
    return data


def check(*, refresh=False, notify=False, action=None, target=None, days=7):
    """Claim a prompt atomically only when an interactive agent asks to present it."""
    installed = version("memory-pa")
    unavailable = {
        "installed": installed,
        "status": "unavailable",
        "should_notify": False,
        "message": OFFLINE,
    }
    if disabled():
        if action:
            raise MemoryPAError("Update checks are disabled.")
        return {
            **unavailable,
            "status": "disabled",
            "message": "Update checks are disabled.",
        }
    try:
        path = state_file()
        path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
        with exclusive(path.with_name(path.name + ".lock")):
            state = _load(path)
            now = int(time.time())
            last = state.get("attempted_at", 0)
            due = state.get("installed") != installed or not 0 <= now - last < DAY
            if not action and (refresh or due):
                try:
                    state.update(_fetch(installed), checked_at=now, failed=False)
                except (OSError, ValueError, HTTPException, MemoryPAError):
                    state["failed"] = True
                state.update(attempted_at=now, installed=installed)
                _write(path, state)
            result = _result(state, installed, now)
            if action:
                if (
                    not stable(target)
                    or result.get("latest") != target
                    or result["status"] not in ("available", "dismissed", "snoozed")
                ):
                    raise Conflict("The release changed. Check again before deciding.")
                if action == "dismiss":
                    state["dismissed"] = target
                    state.pop("snoozed", None)
                elif action == "snooze" and type(days) is int and 1 <= days <= 365:
                    state.update(snoozed=target, remind_after=now + days * DAY)
                    state.pop("dismissed", None)
                    state.pop("notified", None)
                else:
                    raise MemoryPAError(
                        "Choose a release and a reminder between 1 and 365 days."
                    )
                _write(path, state)
                return _result(state, installed, now)
            if notify and result["should_notify"]:
                state["notified"] = result["latest"]
                _write(path, state)
            if result.get("release_url") and state.get("sha256"):
                result["sha256"] = state["sha256"]
            return result
    except (
        OSError,
        MemoryPAError,
        ValueError,
        TypeError,
        OverflowError,
        RecursionError,
    ) as exc:
        if action:
            if isinstance(exc, MemoryPAError):
                raise
            raise MemoryPAError("Could not save your local update preference.") from exc
        return unavailable
