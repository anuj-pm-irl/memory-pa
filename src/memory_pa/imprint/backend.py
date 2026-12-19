"""Project the selected memory store, keeping its own revision and write rules."""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass
from datetime import date
from importlib.metadata import entry_points
from typing import Protocol

from ..board import workspace_snapshot
from ..errors import Conflict, MemoryPAError, ReviewRequired
from ..memory import Workspace
from ..people import pending_person, verify_person
from ..records import check_text, normalize
from ..storage import open_storage
from .install import MANIFEST, bundle

STATES = ("open", "waiting", "needs_review", "done", "cancelled")


@dataclass(frozen=True)
class Projection:
    workspace_id: str
    revision: str
    board: dict


class Backend(Protocol):
    """Custom workspaces can keep their existing importer and privacy policy."""

    name: str
    interval: float

    def tip(self) -> str | None:
        """Cheap provider revision. Return None to request a full read."""

    def read(self) -> Projection:
        """Return a validated view of allowed records only."""

    def apply(self, current: Projection, command: dict) -> str:
        """Commit against current.revision or raise Conflict. Return the written revision."""


def extension(selection) -> Backend | None:
    url = selection.store or ""
    scheme = url.partition("://")[0] if "://" in url else ""
    if scheme and scheme not in {"git+https", "git+ssh", "git+file", "s3"}:
        extensions = list(entry_points(group="memory_pa.imprint_backends", name=scheme))
        if len(extensions) == 1:
            return extensions[0].load()(selection)
        if extensions:
            raise MemoryPAError("More than one Imprint backend handles this store.")
    return None


def open_backend(selection) -> Backend:
    custom = extension(selection)
    if custom is not None:
        return custom
    url = selection.store or ""
    scheme = url.partition("://")[0] if "://" in url else ""
    store = open_storage(selection.store, selection.git_branch, aws_profile=selection.aws_profile)
    return WorkspaceBackend(store, "Git" if scheme.startswith("git+") else scheme or "Local")


def validate_command(board, command):
    if not isinstance(command, dict) or not all(isinstance(v, str) for v in command.values()):
        raise MemoryPAError("Choose a task or enter a capture.")
    if not re.fullmatch("[0-9a-f]{32}", command.get("operation", "")):
        raise MemoryPAError("Expected a unique operation ID.")
    for value in command.values():
        check_text(value)
    kind = command.get("kind")
    if kind == "person" and set(command) == {"kind", "operation", "source", "name"}:
        pending_person(board, command)
        return
    if kind == "status" and set(command) == {"kind", "operation", "id", "state"}:
        item = next((row for row in board["items"] if row["id"] == command["id"]), None)
        if not item or item.get("locked"):
            raise ReviewRequired("This task needs review before it can change.")
        if command["state"] not in STATES or command["state"] == item["status"]:
            raise Conflict("Review the latest task state before changing it.")
        return
    if kind in board.get("capture", []) and set(command) == {"kind", "operation", "topic", "text"}:
        text = command["text"]
        if (
            not re.fullmatch("[a-z0-9]+(?:-[a-z0-9]+)*", command["topic"])
            or len(command["topic"]) > 64
        ):
            raise MemoryPAError("Choose a topic or enter a short slug such as field-notes.")
        if board.get("fixed_topics") and command["topic"] not in board["topics"]:
            raise MemoryPAError("Choose an existing topic.")
        if not text.strip() or len(text) > (2000 if kind == "task" else 8000):
            raise MemoryPAError("Enter a task or note within the size limit.")
        if kind == "task":
            if "\n" in text or "\r" in text:
                raise MemoryPAError("Use one line for a task.")
            if any(
                a["topic"] == command["topic"]
                and normalize(a["title"]).casefold() == normalize(text).casefold()
                for a in board["items"]
            ):
                raise ReviewRequired("This task already exists in the topic. Check To-dos.")
        return
    raise MemoryPAError("Unsupported change for this workspace.")


def _item(action, source, workspace):
    original = source
    cursor = action
    while cursor["previous_source"]:
        original = workspace.sources[cursor["previous_source"]]
        cursor = next(a for a in original["actions"] if a["id"] == action["id"])
    return {
        "id": action["id"],
        "title": action["text"],
        "status": action["status"],
        "source": original["id"],
        "head": source["id"],
        "date": source["date"],
        "topic": source["topic"],
        "owner": action["owner"],
        "due": action["due"],
    }


class WorkspaceBackend:
    def __init__(self, store, name="Local"):
        self.store = store
        self.name = name
        self.interval = 1 if name == "Local" else 20

    def tip(self):
        probe = getattr(self.store, "tip", None)
        return probe() if probe else None

    def read(self):
        head = self.store.read()
        if head.token is None:
            raise MemoryPAError("No workspace found. Check the store or run memory-pa init.")
        workspace = Workspace(head.files)
        if head.files.get(MANIFEST) != bundle()[MANIFEST]:
            raise MemoryPAError(
                "Preview memory-pa upgrade --json to update this workspace's Imprint bundle."
            )
        board = workspace_snapshot(workspace, writable=self.name != "Demo")
        for entity in board["entities"]:
            for mention in entity["mentions"]:
                mention["shared_note"] = True
        for note in board["notes"]:
            if note["origin"].get("external", {}).get("provider") == "imprint":
                note["headline"] = note["title"].rsplit(" · ", 1)[0]
                if note["actions"] and note["actions"][0]["previous_source"]:
                    note["standalone"] = True
            if not note["summary"]:
                note["brief"] = note["text"][:320]
            note["source_ids"] = [note["id"]]
            for action in note["actions"]:
                if action["status"] not in STATES:
                    raise MemoryPAError("Unrecognized action state.")
        items = [_item(a, source, workspace) for a, source in workspace.actions.values()]
        items.sort(key=lambda a: (a["date"] or "", a["id"]), reverse=True)
        board.update(
            product="imprint",
            items=items,
            capture=["task", "note"],
            held=0,
            topics=sorted({s["topic"] for s in workspace.sources.values()}),
            archive={
                "name": "My memory",
                "explore": True,
                "revision": head.token,
                "coverage": f"{len(board['notes'])} saved notes · {len(items)} current tasks",
            },
        )
        if self.name == "Git":
            board["branch"] = self.store.ref.removeprefix("refs/heads/")
        if self.name == "Demo":
            board["demo"] = True
            board["environment"] = "Fictional demo · Read only"
            board["archive"]["name"] = "Demo workspace"
        return Projection(workspace.id, head.token, board)

    def verify(self, view, command):
        """Check that this operation, not just a newer revision, was committed."""
        if command["kind"] == "person":
            receipt_id = uuid.uuid5(uuid.UUID(hex=view.workspace_id), "person:" + command["operation"])
            if not verify_person(view.board, command, expected_id=f"ent-{receipt_id.hex}"):
                raise Conflict("The new profile is missing its source.")
            return
        receipt = {"provider": "imprint", "account": view.workspace_id, "id": command["operation"]}
        note = next(
            (n for n in view.board["notes"] if n["origin"].get("external") == receipt), None
        )
        if not note:
            raise Conflict("Missing the saved operation in the returned memory.")
        if command["kind"] == "status":
            if not any(
                a["id"] == command["id"] and a["status"] == command["state"]
                for a in note["actions"]
            ):
                raise Conflict("The recorded task differs from the requested status.")
        else:
            if note["text"] != command["text"].strip() or note["topic"] != command["topic"]:
                raise Conflict("The recorded capture differs from the request.")
            if command["kind"] == "task" and not any(
                item["head"] == note["id"] and item["status"] == "open"
                for item in view.board["items"]
            ):
                raise Conflict("The captured task is missing from memory.")

    def apply(self, current, command):
        validate_command(current.board, command)
        head = self.store.read()
        if head.token != current.revision:
            raise Conflict("Another writer updated memory. Review it before saving.")
        workspace = Workspace(head.files)
        if workspace.id != current.workspace_id:
            raise Conflict("The selected workspace changed.")
        operation = command["operation"]
        kind = command["kind"]
        if kind == "person":
            files = workspace.add_person(command["source"], command["name"], operation)
            return self.store.publish(head.token, files)
        if kind == "status":
            action, evidence = workspace.actions[command["id"]]
            topic = evidence["topic"]
            state = command["state"]
            title = state.replace("_", " ").capitalize() + " · " + action["text"]
            text = f"Changed task from {action['status']} to {state}.\n{action['text']}"
            actions = [{"id": action["id"], "status": state}]
        else:
            text = command["text"].strip()
            title = ("Task · " if kind == "task" else "") + text.splitlines()[0]
            topic = command["topic"]
            actions = [{"text": text}] if kind == "task" else []
        proposal = {
            "format_version": 1,
            "title": f"{title[:176]} · {operation[:8]}",
            "date": date.today().isoformat(),
            "topic": topic,
            "text": text,
            "summary": text[:8000],
            "actions": actions,
            "source": {
                "kind": "note",
                "external": {
                    "provider": "imprint",
                    "account": workspace.id,
                    "id": operation,
                },
            },
        }
        capture = workspace.prepare(proposal)
        if capture.files is None:
            raise Conflict("That edit is already recorded. Refresh the workspace.")
        return self.store.publish(head.token, capture.files)
