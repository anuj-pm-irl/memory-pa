from __future__ import annotations

import argparse
import getpass
import sys
import warnings
from datetime import date
from importlib.metadata import version
from importlib.resources import files
from pathlib import Path

from . import providers, update_commands
from .board import workspace_snapshot, write_board, write_snapshot_board
from .errors import Conflict, MemoryPAError, ReviewRequired, UncertainWrite
from .files import (
    MAX_FILE_BYTES,
    MAX_TREE_BYTES,
    digest,
    export_tree,
    json_bytes,
    parse_json,
    read_tree,
)
from .imprint import commands as imprint
from .imprint.backend import extension
from .imprint.index import notify
from .imprint.install import MANIFEST, bundle, with_imprint
from .memory import MAX_SOURCE_BYTES, Workspace, empty_workspace
from .settings import remember, select_store, settings_data
from .storage import open_storage
from .storage.local import LocalStorage
from .workspace_guide import GUIDES, OLDER_GUIDES, with_guides

SECTIONS = ("title", "summary", "decisions", "action-items", "entities", "source-text")


def _read(name, maximum):
    if name == "-":
        content = sys.stdin.buffer.read(maximum + 1)
    else:
        with Path(name).expanduser().open("rb") as stream:
            content = stream.read(maximum + 1)
    if len(content) > maximum:
        raise MemoryPAError("The input exceeds the v1 size limit. Select a smaller excerpt.")
    return content


def _proposal(args):
    if args.proposal:
        if args.topic or args.title or args.date:
            raise MemoryPAError("Set the title, date, and topic inside the JSON proposal.")
        return parse_json(_read(args.proposal, MAX_FILE_BYTES), "the proposal")
    if not args.title or not args.topic:
        raise MemoryPAError("Give the note a --title and a --topic when using --file.")
    return {
        "format_version": 1,
        "topic": args.topic,
        "title": args.title,
        "date": args.date,
        "source": {"kind": "note" if args.file == "-" else "file"},
        "text": _read(args.file, MAX_SOURCE_BYTES).decode("utf-8"),
    }


def _error_json(exc) -> dict:
    response = {"status": exc.status, "message": str(exc)}
    if isinstance(exc, ReviewRequired):
        response["candidates"] = exc.candidates
    return response


def _output(args, data, lines=()):
    if args.json:
        print(json_bytes(data).decode("utf-8"), end="")
    else:
        for line in lines:
            print(line)


def _action_review(proposal, source):
    """Compare the assistant's independent checklist to resolved action text."""
    def positions(items):
        result = {}
        for number, item in enumerate(items, 1):
            key = " ".join(item.casefold().split())
            result.setdefault(key, []).append(number)
        return result

    actual = positions(action["text"] for action in source["actions"])
    warnings = []
    for rows in actual.values():
        if len(rows) > 1:
            warnings.append(f"Repeated action text at positions {rows}.")
    if "expected_actions" not in proposal:
        if actual or source["origin"]["kind"] in {"meeting", "recording"}:
            warnings.append("Action coverage unchecked. Compare the full authorized source with the actions.")
    else:
        expected = positions(proposal["expected_actions"])
        for key, rows in expected.items():
            if len(rows) > 1:
                warnings.append(f"Repeated checklist text at positions {rows}.")
            if key not in actual:
                warnings.append(f"Checklist item {rows[0]} has no matching action.")
        for key, rows in actual.items():
            if key not in expected:
                warnings.append(f"Action {rows[0]} is absent from the checklist.")
    return warnings


def _coverage_line(counts):
    return (
        f"{counts['people']} profiles. {counts['unlinked']} unlinked name references. "
        "Run memory-pa people --json for details."
    )


def _people(args, board, revision):
    if "people_coverage" not in board:
        raise MemoryPAError("This workspace needs an adapter with people coverage.")
    rows = [
        {"source_id": n["id"], "note": n["note"], **item}
        for n in board["notes"]
        for item in n.get("people_review", [])
    ]
    counts = board["people_coverage"]
    unchecked = [n["note"] for n in board["notes"] if n.get("needs_name_inventory")]
    _output(
        args,
        {"revision": revision, **counts, "review": rows, "inventory_gaps": unchecked},
        [
            f"{counts['people']} profiles. {len(rows)} name references need review.",
            *(f"{path} · Missing name inventory" for path in unchecked),
            *(f"{r['note']} · {r['name']} · {r['role']}" for r in rows),
        ],
    )


def _add(args, store, head, workspace, selection):
    proposal = _proposal(args)
    capture = workspace.prepare(proposal)
    source = capture.source
    result = {"source_id": source["id"], "note": source["note"], "revision": head.token}
    if capture.files is None:
        _output(args, {"status": "duplicate", **result}, [f"Already saved in {source['note']}."])
        return
    review = [workspace.id, head.token, selection.store, selection.git_branch, proposal]
    if selection.aws_profile:
        review.append(selection.aws_profile)
    apply_token = digest(json_bytes(review))
    if args.apply is None:
        changes = sorted(
            path for path, body in capture.files.items() if workspace.files.get(path) != body
        )
        action_warnings = _action_review(proposal, source)
        proposed = Workspace(capture.files)
        people = [
            {"id": i, "name": proposed.entities[i]["name"], "new": i not in workspace.entities}
            for i in source["entities"] if proposed.entities[i]["kind"] == "person"
        ]
        note = next(
            n for n in workspace_snapshot(proposed)["notes"] if n["id"] == source["id"]
        )
        warnings = [
            f"{row['name']} · {row['role']} has no linked person." for row in note["people_review"]
        ]
        if "expected_people" not in proposal and source["origin"]["kind"] in {"meeting", "recording"}:
            warnings.append("People coverage unchecked. Review names in the full authorized source.")
        preview = {
            "status": "ready",
            "people": people,
            "people_warnings": warnings,
            "action_warnings": action_warnings,
            "apply_token": apply_token,
            "changed_paths": changes,
            **result,
        }
        _output(
            args,
            preview,
            [
                f"Ready to save {source['note']}",
                *(f"  {path}" for path in changes),
                *(f"{'Create' if p['new'] else 'Link'} person · {p['name']}" for p in people),
                *(f"Review: {warning}" for warning in action_warnings + warnings),
                f"Run the same command with --apply {apply_token} to save.",
            ],
        )
        return
    if args.apply != apply_token:
        raise Conflict("The workspace, destination, or proposal changed. Preview the note again.")
    result["revision"] = store.publish(head.token, capture.files)
    notify(selection)
    _output(args, {"status": "saved", **result}, [f"Saved {source['note']}."])


def _init(args, store, head, selection):
    defaults = None
    if args.remember:
        target = str(store.root) if isinstance(store, LocalStorage) else selection.store
        defaults = settings_data(target, selection.git_branch, selection.aws_profile)
    seed = read_tree(Path(args.seed).expanduser().resolve()) if args.seed else None
    if head.token is not None:
        workspace = Workspace(head.files)
        if seed is not None and with_imprint(with_guides(seed)) != {**GUIDES, **head.files}:
            raise Conflict(
                "That destination already holds a workspace. Choose an empty destination to import."
            )
        result = {"status": "exists", "workspace_id": workspace.id, "revision": head.token}
    else:
        content = with_imprint(with_guides(seed)) if seed is not None else empty_workspace()
        workspace = Workspace(content)
        revision = store.publish(None, content)
        result = {"status": "created", "workspace_id": workspace.id, "revision": revision}
    current = workspace.files.get(MANIFEST) == bundle()[MANIFEST]
    lines = [
        "Your workspace is ready.",
        "Use the same store with memory-pa imprint to open the portal."
        if current
        else "Preview memory-pa upgrade --json to add the current Imprint portal.",
    ]
    if defaults is not None:
        remember(defaults)
        result["default_saved"] = True
        lines.append("Saved this location as your default memory store.")
    _output(args, result, lines)


def _demo_files(directory, prefix=""):
    for item in directory.iterdir():
        path = f"{prefix}{item.name}"
        if item.is_dir():
            yield from _demo_files(item, f"{path}/")
        elif path.endswith((".json", ".md")):
            yield path, item.read_bytes()


def _demo(args):
    workspace = Workspace(dict(_demo_files(files("memory_pa.examples").joinpath("workspace"))))
    replay_date = date(2032, 6, 19)
    # The replay takes place before the note that records completion.
    hits = [
        hit
        for hit in workspace.search("menu cards", 12)
        if hit["section"] == "action-items"
        and hit["date"]
        and hit["date"] <= replay_date.isoformat()
    ]
    note = hits[0]["note"]
    evidence = workspace.show(note, "source-text").decode("utf-8")
    action = workspace.by_path[note]["actions"][0]
    recipient = action["owner"]
    due = date.fromisoformat(action["due"])
    message = (
        f"{recipient.split()[0]}, please bring the sample menu cards "
        f"to the {due:%B} {due.day} handoff dry run."
    )
    _output(
        args,
        {
            "status": "demo",
            "note": note,
            "note_count": len(workspace.sources),
            "results": hits,
            "source_text": evidence,
            "reminder_preview": {"recipient": recipient, "message": message},
        },
        [
            "Explore the Stark Archive, a fictional Avengers dataset.",
            f"Loaded {len(workspace.sources)} notes.",
            "",
            f"{replay_date:%B} {replay_date.day}, {replay_date.year} · Fictional replay",
            "Tony · JARVIS, remind whoever’s bringing the sample menu cards.",
            *(f"Open action · {hit['text'].split(' [act-', 1)[0]}" for hit in hits),
            "",
            f"Reminder preview from JARVIS · To {recipient}",
            message,
            "",
            f"Opened {note}#source-text",
            evidence,
        ],
    )


def _board(args, workspace):
    path = write_board(workspace, args.output, args.demo)
    _output(args, {"path": str(path)}, [str(path)])


def _custom_guides(store, upgraded):
    """Surface private instructions an agent must merge deliberately, including local copies."""
    custom = set()
    for name, guide in GUIDES.items():
        if upgraded.get(name) != guide:
            custom.add(name)
        if isinstance(store, LocalStorage):
            target = store.root / name
            known = (guide, *OLDER_GUIDES) if name == "AGENTS.md" else (guide,)
            if target.is_symlink() or target.exists() and (
                not target.is_file() or target.stat().st_size > MAX_FILE_BYTES
                or target.read_bytes() not in known
            ):
                custom.add(name)
    return sorted(custom)


def _dispatch(args):
    if args.command == "update":
        return update_commands.dispatch(args, _output)
    if args.command == "skill":
        guide = files("memory_pa.agent").joinpath("SKILL.md").read_text(encoding="utf-8")
        if args.json:
            _output(args, {"version": version("memory-pa"), "content": guide})
        else:
            sys.stdout.buffer.write(guide.encode("utf-8"))
        return
    if args.command == "imprint" and args.demo:
        demo = dict(_demo_files(files("memory_pa.examples").joinpath("workspace")))
        imprint.demo(args, with_imprint(demo), _output)
        return
    if args.command == "board" and args.snapshot:
        snapshot = parse_json(_read(args.snapshot, MAX_TREE_BYTES), "the private memory snapshot")
        if (
            not isinstance(snapshot, dict)
            or not {"notes", "entities", "action_heads"} <= snapshot.keys()
        ):
            raise MemoryPAError("Expected a memory snapshot with notes, entities and action heads.")
        path = write_snapshot_board(snapshot, args.output)
        _output(args, {"path": str(path)}, [str(path)])
        return
    if args.command == "board" and args.demo:
        _board(
            args, Workspace(dict(_demo_files(files("memory_pa.examples").joinpath("workspace"))))
        )
        return
    if args.command == "demo":
        _demo(args)
        return
    if args.command == "schema":
        schema = files("memory_pa.schemas").joinpath(f"{args.kind}-v1.json")
        sys.stdout.buffer.write(schema.read_bytes())
        return
    if args.command == "connect":
        if args.check:
            providers.fetch(args.provider, limit=1)
            _output(
                args,
                {"status": "verified", "provider": args.provider},
                [f"{args.provider.capitalize()} connection verified."],
            )
            return
        if not sys.stdin.isatty():
            raise MemoryPAError(
                "Open Terminal or PowerShell yourself to enter the key. Use your scheduler's secret settings for headless runs."
            )
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            try:
                key = getpass.getpass(f"Paste your {args.provider} API key: ")
            except (getpass.GetPassWarning, EOFError) as exc:
                raise MemoryPAError(
                    "Try another terminal so the API key can be entered with hidden input."
                ) from exc
        providers.connect(args.provider, key)
        _output(
            args,
            {"status": "connected", "provider": args.provider},
            ["Connection saved on this computer."],
        )
        return
    if args.command == "disconnect":
        providers.disconnect(args.provider)
        _output(
            args, {"status": "disconnected", "provider": args.provider}, ["Removed the local key."]
        )
        return
    if args.command == "fetch":
        result = providers.fetch(
            args.provider,
            record=args.id,
            since=args.since,
            until=args.until,
            limit=args.limit,
            token=args.page_token,
            transcript=args.transcript,
        )
        print(json_bytes(result).decode("utf-8"), end="")
        return
    selection = select_store(args.store, args.git_branch, args.aws_profile)
    if args.command in {"imprint", "sync", "service"}:
        imprint.run(args, selection, _output)
        return
    if args.command == "config":
        config = selection.describe()
        _output(args, config, [f"Memory store ({config['source']}) · {config['store']}"])
        return
    if args.command == "people":
        custom = extension(selection)
        if custom is not None:
            view = custom.read()
            return _people(args, view.board, view.revision)
    if args.command in {"upgrade", "validate"}:
        custom = extension(selection)
        if custom is not None:
            operation = getattr(custom, args.command, None)
            if not operation:
                raise MemoryPAError(
                    "This backend manages its own workspace validation and upgrades."
                )
            if args.command == "upgrade":
                options = {"apply": args.apply}
                if args.if_revision is not None:
                    options["if_revision"] = args.if_revision
                result = operation(**options)
            else:
                result = operation()
            if result["status"] == "upgraded":
                notify(selection)
            lines = [result["status"], *result.get("files", [])]
            if args.command == "validate" and result.get("people_coverage"):
                lines.append(_coverage_line(result["people_coverage"]))
            _output(args, result, lines)
            return
    store = open_storage(selection.store, selection.git_branch, aws_profile=selection.aws_profile)
    head = store.read()
    if args.command == "init":
        _init(args, store, head, selection)
        return
    if head.token is None:
        raise MemoryPAError("Run memory-pa init to create a workspace first.")
    workspace = Workspace(head.files)
    if args.command == "board":
        _board(args, workspace)
    elif args.command == "people":
        _people(args, workspace_snapshot(workspace), head.token)
    elif args.command == "add":
        _add(args, store, head, workspace, selection)
    elif args.command == "upgrade":
        if args.if_revision is not None and head.token != args.if_revision:
            raise Conflict("The workspace changed since the preview. Review the upgrade again.")
        upgraded = with_imprint(with_guides(head.files, upgrading=True))
        changes = sorted(name for name in upgraded if upgraded[name] != head.files.get(name))
        private_guides = _custom_guides(store, upgraded)
        revision = head.token
        status = "ready" if changes else "current"
        if args.apply:
            if changes:
                Workspace(upgraded)
                revision = store.publish(head.token, upgraded)
                notify(selection)
                status = "upgraded"
            elif isinstance(store, LocalStorage):
                store.ensure_guides(upgraded)
        _output(
            args,
            {
                "status": status,
                "workspace_id": workspace.id,
                "revision": revision,
                "files": changes,
                "custom_guides": private_guides,
                "version": version("memory-pa"),
                "notes": len(workspace.sources),
                "entities": len(workspace.entities),
            },
            [
                {
                    "ready": "Workspace guidance or Imprint updates available. Run upgrade --apply to install it.",
                    "current": "Workspace guidance and Imprint are current.",
                    "upgraded": "Installed workspace guidance and Imprint.",
                }[status],
                *(["Preserved custom instructions in " + ", ".join(private_guides)
                   + ". Review the update reminder in memory-pa skill."] if private_guides else []),
            ],
        )
    elif args.command == "search":
        if not 1 <= args.limit <= 100:
            raise MemoryPAError("Set --limit between 1 and 100.")
        hits = workspace.search(args.query, args.limit)
        lines = [f"{hit['note']}#{hit['section']}\n  {hit['text']}" for hit in hits]
        _output(args, hits, lines or ["No matches. Try a name or a shorter search."])
    elif args.command == "show":
        content = workspace.show(args.selector, args.section)
        if args.json:
            _output(args, {"content": content.decode("utf-8")})
        else:
            sys.stdout.buffer.write(content)
    elif args.command == "validate":
        counts = workspace_snapshot(workspace)["people_coverage"]
        _output(
            args,
            {
                "status": "valid",
                "workspace_id": workspace.id,
                "revision": head.token,
                "format_version": 1,
                "notes": len(workspace.sources),
                "entities": len(workspace.entities),
                "people_coverage": counts,
            },
            [
                f"Workspace is valid. {len(workspace.sources)} notes and {len(workspace.entities)} entities.",
                _coverage_line(counts),
            ],
        )
    elif args.command == "export":
        export_tree(Path(args.directory), head.files)
        _output(
            args,
            {"status": "exported", "revision": head.token, "files": len(head.files)},
            ["Exported a readable copy of this workspace."],
        )


def parser():
    root = argparse.ArgumentParser(
        prog="memory-pa", description="A personal memory workspace any agent can write to."
    )
    root.add_argument("--version", action="version", version=f"%(prog)s {version('memory-pa')}")
    root.add_argument("--store", help="memory directory or storage URL")
    root.add_argument("--git-branch", help="workspace branch (default main)")
    root.add_argument("--aws-profile", help="named AWS profile for an S3 workspace")
    commands = root.add_subparsers(dest="command", required=True)

    def command(name, help_text):
        sub = commands.add_parser(name, help=help_text)
        sub.add_argument("--json", action="store_true", help="return JSON")
        return sub

    imprint.register(command)
    update_commands.register(command)
    board = command("board", "create an interactive HTML memory board")
    board_input = board.add_mutually_exclusive_group()
    board_input.add_argument("--demo", action="store_true", help="use the fictional archive")
    board_input.add_argument("--snapshot", metavar="FILE", help="use a private atlas snapshot")
    board.add_argument("--output", required=True, metavar="NEW_HTML_FILE")
    command("skill", "print the agent instructions bundled with this installation")
    command("demo", "explore the fictional Avengers archive")
    command("schema", "print an installed v1 schema").add_argument(
        "kind", choices=("proposal", "workspace")
    )
    setup = command("init", "create or check a workspace")
    setup.add_argument(
        "--from", dest="seed", metavar="DIRECTORY", help="start with an exported workspace"
    )
    setup.add_argument(
        "--remember", action="store_true", help="save this store as the local default"
    )
    command("config", "show the selected store without contacting it")
    add = command("add", "preview or save a note")
    inputs = add.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--file", help="read selected UTF-8 text, or - for stdin")
    inputs.add_argument("--proposal", help="read proposal JSON, or - for stdin")
    add.add_argument("--title")
    add.add_argument("--topic")
    add.add_argument("--date", help="source date in YYYY-MM-DD; leave out if unknown")
    add.add_argument("--apply", metavar="TOKEN", help="save using the token from a preview")
    search = command("search", "search notes, decisions, actions, and entities")
    search.add_argument("query")
    search.add_argument("--limit", type=int, default=20)
    show = command("show", "open a note, source, entity, or index")
    show.add_argument("selector", help="workspace-relative path, source ID, or entity ID")
    show.add_argument("--section", choices=SECTIONS)
    command("people", "review unlinked names in saved notes and tasks")
    command("validate", "check the format and links of the current workspace")
    upgrade = command("upgrade", "check or upgrade the workspace guidance and Imprint")
    upgrade.add_argument("--if-revision", help="require the revision returned by the preview")
    upgrade.add_argument(
        "--apply", action="store_true", help="install the current guides and Imprint"
    )
    export = command("export", "copy the current workspace into a new directory")
    export.add_argument("directory")
    connector = command("connect", "set up or check a note taker connection")
    connector.add_argument("provider", choices=providers.APIS)
    connector.add_argument(
        "--check", action="store_true", help="verify API access and print status"
    )
    command("disconnect", "remove a locally saved API key").add_argument(
        "provider", choices=providers.APIS
    )
    fetch = command("fetch", "read a page or one record from Granola or Pocket")
    fetch.add_argument("provider", choices=providers.APIS)
    fetch.add_argument(
        "--since", help="first day in a list window (YYYY-MM-DD, provider time rules)"
    )
    fetch.add_argument(
        "--until", help="last day in a list window (YYYY-MM-DD, provider time rules)"
    )
    fetch.add_argument("--limit", type=int, default=10)
    fetch.add_argument("--page-token", help="continue from the previous response's next_page")
    fetch.add_argument("--id", help="read a selected record")
    fetch.add_argument(
        "--transcript", action="store_true", help="read the selected record's transcript"
    )
    return root


def main(argv=None) -> int:
    args = parser().parse_args(argv)
    try:
        _dispatch(args)
    except (OSError, ValueError) as exc:
        if isinstance(exc, UnicodeError):
            message = "Use valid UTF-8 text."
        elif isinstance(exc, FileNotFoundError):
            message = "Could not find the input file or workspace directory."
        else:
            message = "Could not read or write the requested location. Check the path and access."
        if args.json:
            _output(args, {"status": "error", "message": message})
        else:
            print(message, file=sys.stderr)
        return 1
    except MemoryPAError as exc:
        if args.json:
            _output(args, _error_json(exc))
        else:
            print(str(exc), file=sys.stderr)
            for candidate in getattr(exc, "candidates", ()):
                print(
                    f"  {candidate.get('id') or candidate['source_id']} · {candidate.get('name') or candidate['note']}",
                    file=sys.stderr,
                )
        if isinstance(exc, UncertainWrite):
            return 4
        return 3 if isinstance(exc, (Conflict, ReviewRequired)) else 1
    return 0
