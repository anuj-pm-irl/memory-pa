"""A reviewed update changes one installation. Store writes stay behind 'upgrade'."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
from contextlib import ExitStack, contextmanager
from http.client import HTTPException
from importlib.metadata import distribution, distributions
from pathlib import Path
from urllib.request import urlopen

from packaging.requirements import Requirement
from packaging.utils import canonicalize_name
from packaging.version import Version

from . import updates
from .errors import Conflict, MemoryPAError
from .files import digest, export_tree, json_bytes, private_path, read_tree
from .imprint.backend import extension
from .imprint.index import Index, exclusive, location
from .imprint.install import installed
from .memory import Workspace
from .storage import open_storage

IDENTITY = ("workspace_id", "revision", "notes", "entities", "tasks")
MAX_WHEEL = 16 * 1024 * 1024
STOP = "Finish syncing pending edits and stop Imprint on this computer before updating."


def _run(args, timeout=120):
    # Keep credentials, provider diagnostics and local file names out of error messages.
    try:
        return (
            subprocess.run(
                args,
                check=True,
                capture_output=True,
                timeout=timeout,
                stdin=subprocess.DEVNULL,
            )
            .stdout.decode("utf-8")
            .strip()
        )
    except (OSError, subprocess.SubprocessError, UnicodeError) as exc:
        raise MemoryPAError("The installer or verification command failed.") from exc


def _installer():
    prefix = Path(sys.prefix).resolve()
    if sys.prefix == sys.base_prefix or not Path(__file__).resolve().is_relative_to(
        prefix
    ):
        return None
    info = distribution("memory-pa")
    if (
        json.loads(info.read_text("direct_url.json") or "{}")
        .get("dir_info", {})
        .get("editable")
    ):
        return None
    receipt = prefix / "uv-receipt.toml"
    if not receipt.exists():
        if not (prefix / "pipx_metadata.json").exists() and shutil.which(
            "pip", path=str(Path(sys.executable).parent)
        ):
            return {"name": "pip", "python": sys.executable}
        return None
    uv = shutil.which("uv")
    tool = tomllib.loads(receipt.read_text("utf-8")).get("tool", {})
    reqs = tool.get("requirements", [])
    if (
        not uv
        or len(reqs) != 1
        or reqs[0].get("name") != "memory-pa"
        or set(reqs[0].get("extras", ())) - {"s3"}
        or set(tool) - {"requirements", "entrypoints", "python"}
        or len(tool.get("entrypoints", [])) != 1
    ):
        return None
    if Path(_run([uv, "tool", "dir"])).resolve() / "memory-pa" != prefix:
        return None
    command = Path(tool["entrypoints"][0]["install-path"])
    if command.parent.resolve() != Path(_run([uv, "tool", "dir", "--bin"])).resolve():
        return None
    return {
        "name": "uv",
        "uv": uv,
        "python": sys.executable,
        "extras": reqs[0].get("extras", []),
        "interpreter": sys._base_executable,
    }


def _incompatible(target):
    for package in distributions():
        for spec in package.requires or ():
            req = Requirement(spec)
            if (
                canonicalize_name(req.name) == "memory-pa"
                and (not req.marker or req.marker.evaluate())
                and (req.url or target not in req.specifier)
            ):
                return True
    return False


def _snapshot(selection):
    backend = extension(selection)
    if backend is not None:
        if not callable(getattr(backend, "validate", None)):
            raise MemoryPAError("Use your adapter's own update procedure.")
        info = backend.validate()
        if info.get("status") != "valid" or not all(k in info for k in IDENTITY[:4]):
            raise MemoryPAError("The adapter could not verify this workspace.")
        return {k: info[k] for k in IDENTITY if k in info}, backend
    store = open_storage(
        selection.store, selection.git_branch, aws_profile=selection.aws_profile
    )
    head = store.read()
    if not head.token:
        raise MemoryPAError("Select an existing memory workspace before updating.")
    workspace = Workspace(head.files)
    installed(head.files)  # Refuse a corrupt or partially edited managed bundle.
    return {
        "workspace_id": workspace.id,
        "revision": head.token,
        "notes": len(workspace.sources),
        "entities": len(workspace.entities),
    }, head.files


@contextmanager
def _idle(selection):
    directory = location(selection)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with ExitStack() as stack:
        try:
            for lock in ("service.lock", "sync.lock"):
                stack.enter_context(exclusive(directory / lock))
        except Conflict as exc:
            raise Conflict(STOP) from exc
        if (directory / "index.sqlite3").exists() and Index(directory).pending():
            raise Conflict(STOP)
        yield


def _plan(selection):
    release = updates.check(refresh=True)
    if release["status"] in ("current", "disabled", "unavailable"):
        return release, None, None
    # A direct review is allowed even for a release whose reminder was hidden.
    result = {**release, "status": "manual", "should_notify": False}
    target = release["latest"]
    if (
        not updates.stable(release["installed"])
        or not release.get("sha256")
        or release.get("workspace_format") != 1
        or release.get("workspace_change") not in {"none", "managed"}
        or Version(release["minimum_python"])
        > Version(f"{sys.version_info.major}.{sys.version_info.minor}")
        or _incompatible(target)
    ):
        result["message"] = (
            "Review release metadata, Python, adapters and reader compatibility."
        )
        return result, None, None
    info, source = _snapshot(selection)
    result["workspace"] = info
    try:
        installer = _installer()
    except (KeyError, ValueError, OSError, TypeError, AttributeError, MemoryPAError):
        installer = None
    if not installer or not (
        isinstance(source, dict) or callable(getattr(source, "backup", None))
    ):
        result["message"] = (
            "Follow the manual guide for this installer or workspace adapter."
        )
        return result, None, None
    result.update(
        status="ready",
        installer=installer["name"],
        backup_directory=str(private_path(updates.state_file().parent / "backups")),
        message="Install the tool only. Review workspace changes separately.",
    )
    binding = {
        k: v for k, v in result.items() if k not in ("checked_at", "remind_after")
    }
    result["approval"] = digest(
        json_bytes(
            [binding, installer, selection.describe(), str(updates.state_file())]
        )
    )
    return result, installer, source


def preview(selection):
    result, _, _ = _plan(selection)
    if result["status"] == "ready":
        try:
            with _idle(selection):
                pass
        except Conflict:
            result.pop("approval")
            result.update(status="blocked", message=STOP)
    return result


def _download(folder, target, sha256):
    if not sha256 or not re.fullmatch("[0-9a-f]{64}", sha256):
        raise MemoryPAError("The release has no verified wheel digest.")
    url = updates.wheel_url(target)
    with urlopen(url, timeout=30) as response:
        data = response.read(MAX_WHEEL + 1)
    if len(data) > MAX_WHEEL or digest(data) != sha256:
        raise MemoryPAError("The downloaded wheel differs from the reviewed release.")
    path = folder / updates.wheel_name(target)
    path.write_bytes(data)
    return path


def _backup(folder, source, info):
    if isinstance(source, dict):
        export_tree(folder / "workspace", source)
        if read_tree(folder / "workspace") != source:
            raise MemoryPAError("The workspace backup failed verification.")
    else:
        source.backup(folder, if_revision=info["revision"])
    (folder / "revision.json").write_bytes(json_bytes(info))


def _install(installer, path):
    python = installer["python"]
    if installer["name"] == "pip":
        pip = [python, "-I", "-m", "pip", "--isolated", "--disable-pip-version-check"]
        _run(
            [
                *pip,
                "install",
                "--no-input",
                "--no-index",
                "--no-deps",
                "--force-reinstall",
                str(path),
            ]
        )
        _run([*pip, "check"])
    else:
        uv = installer["uv"]
        name = "memory-pa[s3]" if "s3" in installer["extras"] else "memory-pa"
        _run(
            [
                uv,
                "tool",
                "install",
                "--python",
                installer["interpreter"],
                f"{name} @ {path.as_uri()}",
            ]
        )
        _run([uv, "pip", "check", "--python", python])


def _verify(installer, selection, info, expected):
    cli = [installer["python"], "-I", "-m", "memory_pa"]
    if _run([*cli, "--version"]) != f"memory-pa {expected}":
        raise MemoryPAError("The installed version differs from the approved release.")
    for flag, value in (
        ("--store", selection.store),
        ("--git-branch", selection.git_branch),
        ("--aws-profile", selection.aws_profile),
    ):
        if value:
            cli.extend([flag, value])
    check = json.loads(_run([*cli, "validate", "--json"]))
    if check.get("status") != "valid" or any(
        check.get(k) != v for k, v in info.items()
    ):
        raise Conflict(
            "Workspace verification changed. Review the workspace before proceeding."
        )
    plan = json.loads(_run([*cli, "upgrade", "--json"]))
    if plan.get("status") not in {"ready", "current"} or any(
        plan.get(k) != info[k] for k in ("revision", "workspace_id")
    ):
        raise Conflict("The workspace changed during verification.")
    return plan


def apply(selection, approval):
    # The installation can be shared by several stores. Serialize by environment too.
    if os.name == "nt" and sys.argv[0].lower().endswith(".exe"):
        raise MemoryPAError(
            "Use this environment's python -m memory_pa update apply on Windows."
        )
    lock = updates.state_file().parent / (
        "install-" + digest(sys.prefix.encode())[:16] + ".lock"
    )
    lock.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    with exclusive(lock), _idle(selection):
        result, installer, source = _plan(selection)
        if (
            result.get("status") != "ready"
            or not approval
            or approval != result.get("approval")
        ):
            raise Conflict(
                "The release, workspace or installation changed. Preview again."
            )
        info = result["workspace"]
        root = Path(result["backup_directory"])
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        folder = Path(
            tempfile.mkdtemp(prefix="before-" + result["latest"] + "-", dir=root)
        )
        try:
            _, previous = updates.release_info(result["installed"])
            old = _download(folder, result["installed"], previous)
            new = _download(folder, result["latest"], result["sha256"])
        except (OSError, ValueError, MemoryPAError, HTTPException) as exc:
            raise MemoryPAError(
                "Could not verify both release wheels. Nothing installed."
            ) from exc
        _backup(folder, source, info)
        if _snapshot(selection)[0] != info:
            raise Conflict("The workspace changed during backup. Preview again.")
        try:
            _install(installer, new)
            plan = _verify(installer, selection, info, result["latest"])
        except (MemoryPAError, OSError, ValueError, TypeError, AttributeError) as exc:
            try:
                _install(installer, old)
                _verify(installer, selection, info, result["installed"])
            except (
                MemoryPAError,
                OSError,
                ValueError,
                TypeError,
                AttributeError,
            ) as recovery:
                raise MemoryPAError(
                    f"Update failed. Verify the previous installation manually. Backup at {folder}"
                ) from recovery
            raise MemoryPAError(
                f"Update failed. Verified the previous version again. Backup at {folder}"
            ) from exc
        return {
            "status": "installed",
            "installed": result["latest"],
            "previous": result["installed"],
            "backup": str(folder),
            "workspace": info,
            "upgrade": plan,
            "message": "Verified the tool. No workspace files were written.",
        }
