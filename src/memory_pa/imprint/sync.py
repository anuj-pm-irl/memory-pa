"""One synchronization path shared by the browser, CLI and optional local service."""

from __future__ import annotations

from contextlib import contextmanager
from threading import Event, Lock

from ..errors import Conflict, MemoryPAError, Unavailable, UncertainWrite
from .backend import Backend, validate_command
from .index import Index


class Sync:
    def __init__(self, backend: Backend, index: Index, read_only=False):
        self.backend = backend
        self.index = index
        self.read_only = read_only
        # The session's own periodic probe must not spuriously reject a user edit.
        # The file lock still protects separate processes sharing this index.
        self._session = Lock()
        self._closing = Event()
        self.verified_revision = None

    @contextmanager
    def _locked(self):
        with self._session:
            if self._closing.is_set():
                raise Conflict("This session is stopping. Reopen Imprint.")
            with self.index.locked():
                yield

    def close(self):
        """Finish any active publication before the service releases its control file."""
        self._closing.set()
        with self._session:
            pass

    def status(self):
        return {**self.index.status(), "provider": self.backend.name, "read_only": self.read_only}

    def _pull(self, rebuild=False):
        try:
            previous = self.index.status()
            # Another process may have advanced this cache using a different runtime.
            # Only skip the read for a revision verified in this process.
            if (
                self.verified_revision
                and not rebuild
                and previous["health"] != "blocked"
                and self.verified_revision == previous["revision"] == self.backend.tip()
            ):
                self.index.health("live")
                return
            view = self.backend.read()
            self.index.replace(view, rebuild)
            self.verified_revision = view.revision
        except (Unavailable, OSError) as exc:
            if self.index.status()["health"] == "blocked":
                raise MemoryPAError(
                    "Cannot reopen a blocked workspace without verification."
                ) from exc
            self.index.health("offline", "Store unreachable. Showing the last verified copy.")
            raise Unavailable("Cannot reach the memory store. Check access and retry.") from exc
        except Exception:
            self.index.health(
                "blocked", "Memory validation failed. Check the selected store and version."
            )
            raise

    def _publish(self, current, command):
        op = command["operation"]
        self.index.mark(op, "sending")
        try:
            validate_command(current.board, command)
            written = self.backend.apply(current, command)
        except UncertainWrite:
            self.index.mark(op, "uncertain")
            raise
        except (Conflict, MemoryPAError) as exc:
            self.index.mark(op, "conflict" if isinstance(exc, Conflict) else "review")
            raise
        except Exception as exc:
            self.index.mark(op, "uncertain")
            raise UncertainWrite("Save unconfirmed. Review memory before retrying.") from exc
        try:
            after = self.backend.read()
            if (
                after.workspace_id != current.workspace_id
                or after.revision != written
                or after.revision == current.revision
            ):
                raise Conflict("The receipt does not match the expected workspace revision.")
            if command["kind"] == "status" and not any(
                row["id"] == command["id"] and row["status"] == command["state"]
                for row in after.board["items"]
            ):
                raise Conflict("The requested task state is missing from the receipt.")
            verify = getattr(self.backend, "verify", None)
            if verify is not None:
                verify(after, command)
            self.index.replace(after)
            self.verified_revision = after.revision
        except Exception as exc:
            self.index.mark(op, "uncertain")
            self.verified_revision = None
            if isinstance(exc, (MemoryPAError, KeyError)) and not isinstance(exc, Unavailable):
                self.index.health(
                    "blocked", "Could not verify memory. Recheck the store and version."
                )
            else:
                self.index.health(
                    "verifying", "Read-back pending. Review the store before retrying."
                )
            raise UncertainWrite("Write sent but read-back did not confirm the revision.") from exc
        self.index.mark(op, "saved", advance=(current.revision, written))

    def sync(self, rebuild=False):
        with self._locked():
            self._pull(rebuild)
            if not self.read_only:
                for pending in self.index.pending():
                    # A confirmed earlier edit advances only the queued operations based
                    # on its own parent. Re-read that base before the next comparison.
                    row = pending
                    row["base"], row["state"] = self.index.operation_state(row["operation"])
                    if row["state"] == "sending":
                        # A prior process exited while publishing. Never replay a possible write.
                        self.index.mark(row["operation"], "uncertain")
                        continue
                    if row["state"] != "queued":
                        continue
                    current = self.index.load()
                    if row["base"] != current.revision:
                        self.index.mark(row["operation"], "conflict")
                        continue
                    self._publish(current, row["command"])
            return self.status()

    def change(self, revision, command, *, queue=False):
        if self.read_only:
            raise MemoryPAError("Read-only session. Changes are disabled.")
        with self._locked():
            current = self.index.load()
            if not current or current.revision != revision:
                raise Conflict("Memory changed. Review the latest version before saving.")
            validate_command(current.board, command)
            if queue:
                if self.index.status()["health"] != "offline":
                    raise Conflict("The connection changed. Review before saving.")
                self.index.enqueue(command, revision, "queued")
                return "queued"
            self._pull()
            if self.index.status()["revision"] != revision:
                raise Conflict("Another writer changed memory. Review the latest version.")
            if self.index.pending():
                raise Conflict("Resolve pending changes in Sync before saving.")
            self.index.enqueue(command, revision, "sending")
            self._publish(current, command)
            return "saved"

    def discard(self, operation):
        if self.read_only:
            raise MemoryPAError("Read-only session.")
        with self._locked():
            self.index.mark(operation, "discard")
