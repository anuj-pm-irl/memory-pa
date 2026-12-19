"""Non-blocking local release notice. The portal cannot install software."""

import threading
import time

from .. import updates
from ..errors import Conflict, MemoryPAError


def _visible(result):
    if result["status"] == "available":
        return {
            k: result[k] for k in ("installed", "latest", "highlights") if k in result
        }
    return None


class Notices:
    def __init__(self):
        self.lock = threading.Lock()
        self.next_check = 0
        self.notice = None

    def current(self):
        if self.lock.acquire(blocking=False):
            if time.monotonic() >= self.next_check:
                self.next_check = time.monotonic() + 45
                threading.Thread(target=self._load, daemon=True).start()
            else:
                self.lock.release()
        return self.notice

    def _load(self):
        try:
            self.notice = _visible(updates.check())
        finally:
            self.lock.release()

    def decide(self, request):
        if set(request) != {"action", "version"} or request["action"] not in (
            "snooze",
            "dismiss",
        ):
            raise MemoryPAError("Choose a reminder or skip this release.")
        with self.lock:
            if not self.notice or self.notice["latest"] != request["version"]:
                raise Conflict("This update changed. Check again.")
            updates.check(action=request["action"], target=request["version"])
            self.notice = None
