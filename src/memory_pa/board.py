import json
import os
from pathlib import Path

from .errors import MemoryPAError
from .files import private_path
from .imprint.install import template
from .memory import Workspace
from .people import annotate_people


def workspace_snapshot(workspace: Workspace, demo=False, *, writable=False):
    notes = []
    for source in workspace.sources.values():
        note = {
            key: source[key]
            for key in (
                "id",
                "title",
                "topic",
                "date",
                "captured_at",
                "origin",
                "note",
                "summary",
                "entities",
                "decisions",
                "actions",
            )
        }
        note["text"] = workspace.text[source["id"]]
        notes.append(note)

    snapshot = {
        "notes": notes,
        "entities": list(workspace.entities.values()),
        "action_heads": {
            action_id: source["id"] for action_id, (_, source) in workspace.actions.items()
        },
        "demo": demo,
    }
    annotate_people(snapshot, writable=writable and not demo)
    return snapshot


def write_board(workspace: Workspace, destination, demo=False):
    return write_snapshot_board(workspace_snapshot(workspace, demo), destination, fictional=demo)


def write_snapshot_board(snapshot, destination, *, fictional=False):
    """Render a source-linked snapshot as a private, standalone HTML file."""
    snapshot = {k: v for k, v in snapshot.items() if k not in {"live", "template"}}
    # A literal closing script tag in a source note must stay inside the JSON payload.
    data = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    html = template().replace("__BOARD_DATA__", data)

    path = Path(destination).expanduser().absolute()
    if not fictional:
        # Apply the same public-checkout guard as a regular workspace export.
        private_path(path)
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError as exc:
        raise MemoryPAError("Choose a new file for the board.") from exc
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as output:
            output.write(html)
    except OSError:
        path.unlink(missing_ok=True)
        raise
    return path
