"""Device-local projection, change history and explicitly queued operations."""

from __future__ import annotations

import json
import os
import sqlite3
import time
from contextlib import closing, contextmanager
from pathlib import Path

from ..errors import Conflict, MemoryPAError
from ..files import digest, json_bytes, private_path
from .backend import Projection

COLLECTIONS = ("notes", "entities", "items", "records", "relations")
SCHEMA = """
CREATE TABLE IF NOT EXISTS metadata (
  id INTEGER PRIMARY KEY CHECK(id=1), workspace TEXT, revision TEXT, properties TEXT,
  checked REAL, health TEXT, message TEXT);
CREATE TABLE IF NOT EXISTS documents (
  kind TEXT, key TEXT, position INTEGER, hash TEXT, content TEXT, PRIMARY KEY(kind, key));
CREATE TABLE IF NOT EXISTS delta (
  id INTEGER PRIMARY KEY CHECK(id=1), base TEXT, edits TEXT);
CREATE TABLE IF NOT EXISTS preferences (
  name TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS activity (
  seq INTEGER PRIMARY KEY, created REAL, revision TEXT, changes TEXT);
CREATE TABLE IF NOT EXISTS operations (
  seq INTEGER PRIMARY KEY, operation TEXT UNIQUE, base TEXT, state TEXT, payload TEXT);
"""


def location(selection) -> Path:
    root = Path(os.environ.get("MEMORY_PA_CACHE", "~/.memory-pa/imprint")).expanduser()
    target = selection.describe()["store"]
    if target == "<store address hidden>":
        raise MemoryPAError("Use a store address without secrets or URL options.")
    identity = [target, selection.git_branch, selection.aws_profile]
    return private_path(root / digest(json_bytes(identity)))


def notify(selection):
    """An optional fast path. Provider polling remains authoritative."""
    try:
        path = location(selection)
        if path.is_dir():
            (path / "changed").touch(mode=0o600)
    except (MemoryPAError, OSError):
        pass


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


@contextmanager
def exclusive(path):
    """Serialize writers across the CLI, service and portal. Locks die with their process."""
    with open(path, "a+b") as lock:
        try:
            if os.name == "nt":
                import msvcrt

                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise Conflict("Another sync is in progress. Try again shortly.") from exc
        yield


class Index:
    def __init__(self, directory: Path):
        self.directory = private_path(directory)
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.path = self.directory / "index.sqlite3"
        if self.path.is_symlink():
            raise MemoryPAError("Use a private regular file for the sync index.")
        fd = os.open(self.path, os.O_CREAT | os.O_WRONLY, 0o600)
        os.close(fd)
        with self.connect() as db:
            db.executescript(SCHEMA)

    @contextmanager
    def connect(self):
        try:
            with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
                db.row_factory = sqlite3.Row
                db.execute("PRAGMA secure_delete=ON")
                yield db
        except sqlite3.Error as exc:
            raise MemoryPAError("Could not access the private Imprint index.") from exc

    def locked(self):
        return exclusive(self.directory / "sync.lock")

    def status(self):
        with self.connect() as db:
            row = db.execute(
                "SELECT workspace,revision,checked,health,message FROM metadata"
            ).fetchone()
            data = (
                dict(row)
                if row
                else dict(
                    workspace=None,
                    revision=None,
                    checked=None,
                    health="initial",
                    message="Run sync first.",
                )
            )
            data["counts"] = {k: 0 for k in COLLECTIONS}
            data["counts"].update(
                dict(db.execute("SELECT kind,count(*) FROM documents GROUP BY kind"))
            )
            data["history"] = [
                dict(at=t, changes=json.loads(c))
                for t, c in db.execute(
                    "SELECT created,changes FROM activity ORDER BY seq DESC LIMIT 8"
                )
            ]
            data["pending"] = [
                dict(operation=op, state=state)
                for op, state in db.execute(
                    "SELECT operation,state FROM operations WHERE state!='saved' ORDER BY seq"
                )
            ]
            return data

    def health(self, state, message=""):
        with self.connect() as db:
            db.execute("UPDATE metadata SET health=?,message=? WHERE id=1", (state, message))
            if state == "live":
                db.execute("UPDATE metadata SET checked=? WHERE id=1", (time.time(),))

    def load(self):
        with self.connect() as db:
            db.execute("BEGIN")
            row = db.execute("SELECT workspace,revision,properties FROM metadata").fetchone()
            if not row:
                return None
            board = json.loads(row["properties"])
            for key in COLLECTIONS:
                board[key] = [
                    json.loads(doc[0])
                    for doc in db.execute(
                        "SELECT content FROM documents WHERE kind=? ORDER BY position", (key,)
                    )
                ]
            return Projection(row["workspace"], row["revision"], board)

    def replace(self, view: Projection, rebuild=False):
        if not view.workspace_id or not view.revision:
            raise MemoryPAError("Missing workspace identity or revision.")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            current = db.execute("SELECT workspace,revision FROM metadata").fetchone()
            if current and current["workspace"] != view.workspace_id:
                raise Conflict("Another workspace occupies this store. Check its identity.")
            if rebuild:
                db.execute("DELETE FROM documents")
            changes, edits = {}, {}
            for key in COLLECTIONS:
                old = {
                    k: (h, p)
                    for k, h, p in db.execute(
                        "SELECT key,hash,position FROM documents WHERE kind=?", (key,)
                    )
                }
                counts = {"added": 0, "changed": 0}
                seen = set()
                updates = []
                reordered = False
                for position, record in enumerate(view.board.get(key, [])):
                    ident = record["id"]
                    if not isinstance(ident, str) or not ident or ident in seen:
                        raise MemoryPAError("Duplicate or missing Imprint record ID.")
                    seen.add(ident)
                    raw = encode(record)
                    checksum = digest(raw.encode())
                    previous = old.pop(ident, None)
                    if previous and previous[0] == checksum:
                        if position != previous[1]:
                            reordered = True
                            db.execute(
                                "UPDATE documents SET position=? WHERE kind=? AND key=?",
                                (position, key, ident),
                            )
                        continue
                    updates.append(ident)
                    counts["changed" if previous else "added"] += 1
                    db.execute(
                        "INSERT OR REPLACE INTO documents VALUES (?,?,?,?,?)",
                        (key, ident, position, checksum, raw),
                    )
                counts["removed"] = len(old)
                db.executemany(
                    "DELETE FROM documents WHERE kind=? AND key=?", [(key, ident) for ident in old]
                )
                changes[key] = counts
                if updates or old or reordered:
                    edits[key] = updates
            # Keep just the previous transition. A tab further behind receives a fresh projection.
            if not current or rebuild or current["revision"] != view.revision:
                db.execute("DELETE FROM delta")
            if current and not rebuild and current["revision"] != view.revision:
                db.execute("INSERT INTO delta VALUES (1,?,?)", (current["revision"], encode(edits)))
            properties = {k: v for k, v in view.board.items() if k not in COLLECTIONS}
            now = time.time()
            db.execute(
                "INSERT OR REPLACE INTO metadata VALUES (1,?,?,?,?,'live','')",
                (view.workspace_id, view.revision, encode(properties), now),
            )
            if not current or current["revision"] != view.revision:
                db.execute(
                    "INSERT INTO activity(created,revision,changes) VALUES (?,?,?)",
                    (now, view.revision, encode(changes)),
                )
                db.execute("DELETE FROM activity WHERE seq <= (SELECT max(seq)-100 FROM activity)")

    def delta(self, base):
        """Return only updated rows and the new key order for affected collections."""
        with self.connect() as db:
            db.execute("BEGIN")
            row = db.execute(
                "SELECT edits,properties,revision FROM delta JOIN metadata USING(id) WHERE base=?",
                (base,),
            ).fetchone()
            if row is None:
                return None
            changes = {}
            for key, ids in json.loads(row["edits"]).items():
                # IDs carry order and implicitly remove rows that no longer exist.
                order = [
                    r[0]
                    for r in db.execute(
                        "SELECT key FROM documents WHERE kind=? ORDER BY position", (key,)
                    )
                ]
                updated = [
                    json.loads(
                        db.execute(
                            "SELECT content FROM documents WHERE kind=? AND key=?",
                            (key, identifier),
                        ).fetchone()[0]
                    )
                    for identifier in ids
                ]
                changes[key] = {"order": order, "updated": updated}
            return {
                "revision": row["revision"],
                "changes": changes,
                "properties": json.loads(row["properties"]),
            }

    def preferences(self):
        with self.connect() as db:
            return {
                key: json.loads(value)
                for key, value in db.execute("SELECT name,value FROM preferences")
            }

    def set_preference(self, key, value):
        if not isinstance(key, str) or not 1 <= len(key) <= 600:
            raise MemoryPAError("Invalid preference key.")
        if key == "resume":
            if value is not None and (not isinstance(value, str) or len(value) > 512):
                raise MemoryPAError("Invalid reading position.")
        elif not key.startswith(("star:", "read:", "visit:")) or (
            value is not True and value is not None
        ):
            raise MemoryPAError("Invalid local preference.")
        with self.connect() as db:
            if value is None:
                db.execute("DELETE FROM preferences WHERE name=?", (key,))
            else:
                db.execute("INSERT OR REPLACE INTO preferences VALUES (?,?)", (key, encode(value)))

    def enqueue(self, command, revision, state):
        with self.connect() as db:
            op = command["operation"]
            if db.execute("SELECT 1 FROM operations WHERE operation=?", (op,)).fetchone():
                raise Conflict("This edit has already been submitted.")
            if command.get("id") and any(
                json.loads(row[0]).get("id") == command["id"]
                for row in db.execute("SELECT payload FROM operations WHERE state!='saved'")
            ):
                raise Conflict("An edit for that task is already pending.")
            db.execute(
                "INSERT INTO operations(operation,base,state,payload) VALUES (?,?,?,?)",
                (op, revision, state, encode(command)),
            )

    def operation_state(self, operation):
        with self.connect() as db:
            row = db.execute(
                "SELECT base,state FROM operations WHERE operation=?", (operation,)
            ).fetchone()
            return tuple(row) if row else None

    def pending(self):
        with self.connect() as db:
            return [
                dict(operation=o, base=b, state=s, command=json.loads(c))
                for o, b, s, c in db.execute(
                    "SELECT operation,base,state,payload FROM operations WHERE state!='saved' ORDER BY seq"
                )
            ]

    def mark(self, op, state, *, advance=None):
        with self.connect() as db:
            if state == "discard":
                if not db.execute(
                    "DELETE FROM operations WHERE operation=? AND state NOT IN ('saved','sending')",
                    (op,),
                ).rowcount:
                    raise Conflict("The pending request has changed.")
                return
            db.execute("UPDATE operations SET state=? WHERE operation=?", (state, op))
            if state == "saved":
                db.execute("UPDATE operations SET payload='{}' WHERE operation=?", (op,))
            if advance:
                before, after = advance
                db.execute(
                    "UPDATE operations SET base=? WHERE state='queued' AND base=?", (after, before)
                )
