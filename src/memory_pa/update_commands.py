"""Agent-facing commands for stable release notices and explicit installation."""

import argparse
import os
import subprocess
import sys

from . import update_install, updates
from .settings import select_store


def register(command):
    actions = command(
        "update", "check releases or review an installation"
    ).add_subparsers(dest="action", required=True)

    def sub(name, help_text):
        parser = actions.add_parser(name, help=help_text)
        parser.add_argument("--json", action="store_true", default=argparse.SUPPRESS)
        return parser

    check = sub("check", "check public releases without opening your workspace")
    check.add_argument("--refresh", action="store_true", help="bypass the daily cache")
    check.add_argument(
        "--notify", action="store_true", help="claim this agent reminder once"
    )
    for action, help_text in (
        ("dismiss", "skip a version"),
        ("snooze", "remind me later"),
    ):
        choice = sub(action, help_text)
        choice.add_argument("version", metavar="X.Y.Z")
        if action == "snooze":
            choice.add_argument("--days", type=int, default=7)
    sub("preview", "review the release, selected workspace and installer")
    apply = sub("apply", "install a reviewed version and verify the same workspace")
    apply.add_argument("--approve", required=True, metavar="PREVIEW_TOKEN")


def dispatch(args, output):
    if args.action == "check":
        result = updates.check(refresh=args.refresh, notify=args.notify)
    elif args.action in ("dismiss", "snooze"):
        result = updates.check(
            action=args.action, target=args.version, days=getattr(args, "days", 7)
        )
    else:
        selection = select_store(args.store, args.git_branch, args.aws_profile)
        if args.action == "preview":
            result = update_install.preview(selection)
        else:
            result = update_install.apply(selection, args.approve)
    lines = [f"memory-pa {result['installed']} · {result['status']}"]
    if result.get("latest"):
        lines.append(f"Latest stable release is {result['latest']}.")
    if result.get("release_url"):
        lines.extend([*result.get("highlights", ()), result["release_url"]])
    if result.get("workspace"):
        info = result["workspace"]
        lines.append(f"Workspace {info['workspace_id']} at {info['revision']}")
    if result.get("message"):
        lines.append(result["message"])
    if result.get("approval"):
        lines.append(f"Backups will stay in {result['backup_directory']}")
        lines.append(
            f"All readers must support version {result['minimum_reader']} or later."
        )
        tool = (
            subprocess.list2cmdline([sys.executable, "-m", "memory_pa"])
            if os.name == "nt"
            else "memory-pa"
        )
        lines.append(
            f"After approval, run {tool} update apply --approve {result['approval']}"
        )
    if result.get("upgrade"):
        lines.extend(
            [f"Private backup at {result['backup']}", *result["upgrade"]["files"]]
        )
    output(args, result, lines)
