"""End-to-end tests use only fictional notes and disposable stores."""

import http.client
import json
import os
import shutil
import subprocess
import tempfile
import threading
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from test_memory import example
from test_storage import mock_aws

from memory_pa.errors import (
    Conflict,
    MemoryPAError,
    ReviewRequired,
    Unavailable,
    UncertainWrite,
)
from memory_pa.imprint.backend import WorkspaceBackend
from memory_pa.imprint.index import Index
from memory_pa.imprint.install import APP, MANAGED, MANIFEST, bundle, with_imprint
from memory_pa.imprint.server import Portal
from memory_pa.imprint.sync import Sync
from memory_pa.memory import Workspace, empty_workspace
from memory_pa.storage.git import GitStorage
from memory_pa.storage.local import LocalStorage
from memory_pa.storage.s3 import S3Storage

if mock_aws:
    import boto3


def change(item, state="done"):
    return {"kind": "status", "operation": uuid.uuid4().hex, "id": item["id"], "state": state}


def capture(text, kind="task"):
    return {"kind": kind, "operation": uuid.uuid4().hex, "topic": "robot-club", "text": text}


class StoreCase(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.store = LocalStorage(self.root / "notes")

    def start(self):
        self.files = Workspace(empty_workspace()).prepare(example()).files
        self.first = self.store.publish(None, self.files)
        self.index = Index(self.root / "state")
        self.engine = Sync(WorkspaceBackend(self.store), self.index)
        self.engine.sync()
        (self.task,) = self.index.load().board["items"]

    def external(self, text="The blue lanterns arrived.", title="Shipping"):
        before = self.store.read()
        proposal = dict(
            format_version=1, topic="robot-club", title=title, source={"kind": "note"}, text=text
        )
        tree = Workspace(before.files).prepare(proposal).files
        return self.store.publish(before.token, tree)

    def round_trip(self):
        self.start()
        view = self.index.load()
        self.assertEqual(view.revision, self.first)
        self.assertEqual(len(view.board["notes"]), 1)
        original = self.task["source"]
        rev = self.first
        for status in ("done", "open", "waiting", "needs_review", "cancelled", "open"):
            before = self.store.read()
            self.assertEqual(self.engine.change(rev, change(self.task, status)), "saved")
            latest = self.store.read()
            self.assertEqual(latest.token, self.index.load().revision)
            self.assertNotEqual(rev, latest.token)
            rev = latest.token
            memory = Workspace(latest.files)
            for path, content in before.files.items():
                if path.startswith("sources/") or (
                    path.startswith("topics/") and "_summary" not in path
                ):
                    self.assertEqual(content, latest.files[path])
            current, source = memory.actions[self.task["id"]]
            self.assertEqual(current["status"], status)
            self.assertEqual(
                current["previous_source"], Workspace(before.files).actions[current["id"]][1]["id"]
            )
            (row,) = self.index.load().board["items"]
            self.assertEqual(row["head"], source["id"])
            self.assertEqual(row["source"], original)
            self.assertEqual(row["status"], status)
            self.assertEqual(source["origin"]["external"]["provider"], "imprint")
        self.engine.change(rev, capture("Put the lamps away"))
        rev = self.engine.status()["revision"]
        self.assertEqual(len(self.index.load().board["items"]), 2)
        self.engine.change(rev, capture("Next workshop on the moon", "note"))
        self.assertIn("moon", Workspace(self.store.read().files).search("moon", 1)[0]["text"])
        self.assertEqual(self.index.status()["pending"], [])
        new = self.external()
        self.assertEqual(self.engine.sync()["revision"], new)
        changed = self.engine.status()["history"][0]["changes"]
        self.assertEqual(changed["notes"], {"added": 1, "removed": 0, "changed": 0})
        self.assertEqual(changed["items"]["changed"], 0)
        with patch.object(
            self.store, "read", side_effect=AssertionError("head probe should suffice")
        ):
            self.assertEqual(self.engine.sync()["revision"], new)


class LocalSync(StoreCase):
    def test_local(self):
        self.round_trip()

    def test_legacy_and_tamper_protection(self):
        old = {k: v for k, v in empty_workspace().items() if k not in MANAGED}
        workspace = Workspace(old)
        self.store.publish(None, old)
        with self.assertRaises(MemoryPAError):
            WorkspaceBackend(self.store).read()
        new = with_imprint(old)
        self.assertEqual(workspace.id, Workspace(new).id)
        self.assertEqual(with_imprint(new), new)
        self.assertNotIn(b"blue lantern for the welcome table", new[APP])
        with self.assertRaises(MemoryPAError):
            Workspace({**new, APP: b"<script>untrusted()</script>"})
        with self.assertRaises(MemoryPAError):
            with_imprint({**new, MANIFEST: b"{}"})
        self.assertEqual(new[MANIFEST], bundle()[MANIFEST])

    def test_stale_write_and_wrong_workspace(self):
        self.start()
        remote = self.external()
        with self.assertRaises(Conflict):
            self.engine.change(self.first, change(self.task))
        self.assertEqual(self.store.read().token, remote)
        self.assertEqual(self.engine.status()["revision"], remote)
        self.store.publish(remote, empty_workspace())
        with self.assertRaises(Conflict):
            self.engine.sync()
        self.assertEqual(self.engine.status()["health"], "blocked")
        self.assertEqual(self.engine.status()["revision"], remote)

    def test_queued_operations_survive_restart_and_rebuild(self):
        self.start()
        with patch.object(self.store, "tip", side_effect=Unavailable("Offline")):
            with self.assertRaises(Unavailable):
                self.engine.sync()
            self.assertEqual(self.engine.status()["health"], "offline")
            self.assertEqual(
                self.engine.change(self.first, change(self.task), queue=True), "queued"
            )
            self.engine.change(self.first, capture("Repair telescope"), queue=True)
            with self.assertRaises(Conflict):
                self.engine.change(self.first, change(self.task), queue=True)
        self.assertEqual(self.first, self.store.read().token)
        restarted = Sync(self.engine.backend, Index(self.index.directory))
        self.assertEqual(len(restarted.status()["pending"]), 2)
        restarted.sync(rebuild=True)
        self.assertFalse(restarted.status()["pending"])
        self.assertEqual(
            {item["status"] for item in self.index.load().board["items"]}, {"open", "done"}
        )
        self.assertEqual(3, len(Workspace(self.store.read().files).sources))

    def test_queued_conflict_is_visible_and_never_auto_overwrites(self):
        self.start()
        self.index.health("offline")
        req = change(self.task)
        self.engine.change(self.first, req, queue=True)
        remote = self.external()
        self.assertEqual(self.engine.sync()["pending"][0]["state"], "conflict")
        self.engine.sync()
        self.assertEqual(remote, self.store.read().token)
        self.engine.discard(req["operation"])
        self.assertEqual([], self.index.pending())

    def test_read_only_cannot_drain_queue(self):
        self.start()
        self.index.health("offline")
        req = change(self.task)
        self.engine.change(self.first, req, queue=True)
        ro = Sync(self.engine.backend, self.index, read_only=True)
        self.assertTrue(ro.sync()["pending"])
        with self.assertRaises(MemoryPAError):
            ro.change(self.first, req)
        with self.assertRaises(MemoryPAError):
            ro.discard(req["operation"])
        self.assertEqual(self.first, self.store.read().token)

    def test_lost_receipt_and_crash_do_not_replay(self):
        self.start()
        publish = self.store.publish

        def lost(*args):
            publish(*args)
            raise UncertainWrite("Unknown response.")

        with (
            patch.object(self.store, "publish", side_effect=lost),
            self.assertRaises(UncertainWrite),
        ):
            self.engine.change(self.first, change(self.task))
        self.index.enqueue(capture("Check robots"), self.first, "sending")
        self.engine.sync()
        self.assertEqual(["uncertain", "uncertain"], [r["state"] for r in self.index.pending()])
        self.assertEqual(2, len(Workspace(self.store.read().files).sources))
        self.assertEqual("done", self.index.load().board["items"][0]["status"])

    def test_rejects_invalid_changes(self):
        self.start()
        for req in [
            None,
            {},
            {**change(self.task), "state": "maybe"},
            {**change(self.task), "id": "missing"},
            {**change(self.task), "extra": "field"},
            capture("two\nlines"),
            {**capture("hi"), "topic": "../escape"},
            capture(self.task["title"]),
        ]:
            with self.subTest(req=req), self.assertRaises(MemoryPAError):
                self.engine.change(self.first, req)
        self.assertFalse(self.engine.status()["pending"])
        self.assertEqual(self.first, self.store.tip())

    def test_duplicate_commands_and_concurrent_processes(self):
        self.start()
        with self.index.locked(), self.assertRaises(Conflict):
            self.engine.change(self.first, change(self.task))
        req = change(self.task)
        self.engine.change(self.first, req)
        with self.assertRaises((Conflict, ReviewRequired)):
            self.engine.change(self.store.tip(), req)
        self.assertEqual(2, len(Workspace(self.store.read().files).sources))


@unittest.skipUnless(shutil.which("git"), "Requires Git")
class GitSync(StoreCase):
    def test_private_branch_round_trip(self):
        remote = self.root / "team.git"
        subprocess.run(["git", "init", "--bare", "-q", str(remote)], check=True)
        stable = GitStorage(remote.as_uri(), "production")
        reference = stable.publish(None, empty_workspace())
        self.store = GitStorage(remote.as_uri(), "review")
        self.round_trip()
        self.assertEqual(stable.tip(), reference)


@unittest.skipUnless(mock_aws, "Install test extras")
class S3Sync(StoreCase):
    def test_s3(self):
        self.enterContext(mock_aws())
        client = boto3.client("s3", region_name="us-east-1")
        client.create_bucket(Bucket="fictional-imprint")
        self.store = S3Storage("s3://fictional-imprint/notes", client=client)
        self.round_trip()


class PortalTests(StoreCase):
    def setUp(self):
        super().setUp()
        self.start()
        self.enterContext(patch.dict("os.environ", MEMORY_PA_NO_UPDATE_CHECK="1"))
        self.portal = self.enterContext(Portal(self.engine))
        thread = threading.Thread(target=self.portal.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(self.portal.shutdown)

    def request(self, path="/", body=None, **header):
        client = http.client.HTTPConnection("127.0.0.1", self.portal.server_port, timeout=10)
        try:
            headers = {"Origin": self.portal.origin, "Content-Type": "application/json", **header}
            client.request(
                "POST" if body is not None else "GET",
                path,
                None if body is None else json.dumps(body),
                headers,
            )
            res = client.getresponse()
            return res.status, dict(res.getheaders()), res.read().decode()
        finally:
            client.close()

    def test_mac_unlock_needs_local_approval_and_one_use_challenge(self):
        self.portal.helper = "/fictional/helper"
        self.assertIn("Use Touch ID", self.request()[2])
        self.assertEqual(self.request("/connected")[0], 403)
        with patch("memory_pa.imprint.server.subprocess.run") as run:
            self.assertEqual(self.request("/challenge", {}, Origin="null")[0], 403)
            self.assertEqual(self.request("/unlock", {})[0], 403)
            run.assert_not_called()
            for result in [1, 0]:
                challenge = json.loads(self.request("/challenge", {})[2])
                run.return_value.returncode = result
                status, headers, _ = self.request("/unlock", challenge)
                run.assert_called_with(
                    [self.portal.helper, challenge["code"]], timeout=60, capture_output=True
                )
                self.assertEqual(self.request("/unlock", challenge)[0], 403)
                if result:
                    self.assertEqual(status, 403)
                    self.assertNotIn("Set-Cookie", headers)
                else:
                    cookie = headers["Set-Cookie"].split(";")[0]
                    self.assertEqual(self.request("/connected", Cookie=cookie)[0], 200)
                    self.assertIn("Rainy Robot", self.request("/", Cookie=cookie)[2])

    def test_update_preferences_require_a_session_and_cannot_install(self):
        req = {"action": "snooze", "version": "2.0.0"}
        self.assertEqual(self.request("/updates", req)[0], 403)
        _, headers, _ = self.request("/session", {"key": self.portal.key})
        cookie = headers["Set-Cookie"].split(";")[0]
        self.assertEqual(self.request("/updates", req, Cookie=cookie, Origin="null")[0], 403)
        self.portal.notices.notice = {"latest": "2.0.0", "installed": "1.0.0"}
        with patch("memory_pa.imprint.notices.updates.check") as check:
            for action in ("apply", "preview", "install", "check"):
                self.assertEqual(
                    self.request("/updates", {**req, "action": action}, Cookie=cookie)[0], 400
                )
            self.assertEqual(self.request("/updates", {**req, "url": "other"}, Cookie=cookie)[0], 400)
            check.assert_not_called()
            self.assertEqual(self.request("/updates", req, Cookie=cookie)[0], 200)
            check.assert_called_once_with(action="snooze", target="2.0.0")
            self.assertEqual(self.request("/updates", req, Cookie=cookie)[0], 409)
            self.assertEqual(self.request("/update/apply", req, Cookie=cookie)[0], 404)

    def test_session_and_write_boundary(self):
        self.assertNotIn("Rainy Robot", self.request()[2])
        self.assertEqual(self.request("/state")[0], 403)
        self.assertEqual(self.request("/session", {"key": "wrong"})[0], 403)
        self.assertEqual(
            self.request("/session", {"key": self.portal.key}, Origin="https://invalid.test")[0],
            403,
        )
        status, headers, body = self.request("/session", {"key": self.portal.key})
        self.assertEqual(status, 200)
        self.assertIn("HttpOnly", headers["Set-Cookie"])
        cookie = headers["Set-Cookie"].split(";")[0]
        status, headers, page = self.request(Cookie=cookie)
        self.assertEqual(status, 200)
        self.assertIn("Rainy Robot", page)
        self.assertIn("nonce-", headers["Content-Security-Policy"])
        self.assertNotIn(self.portal.key, page)
        self.assertEqual(self.request("/state", Cookie=cookie, Host="invalid.test")[0], 403)
        req = {"revision": self.first, "command": change(self.task)}
        self.assertEqual(self.request("/change", req, Cookie=cookie, Origin="null")[0], 403)
        self.assertEqual(self.request("/change", req, Cookie=cookie)[0], 200)
        self.assertEqual(self.request("/change", req, Cookie=cookie)[0], 409)
        result = json.loads(self.request("/state?revision=" + self.first, Cookie=cookie)[2])
        self.assertEqual(result["board"]["items"][0]["status"], "done")
        updated = self.request("/state?revision=" + result["revision"], Cookie=cookie)
        self.assertNotIn("board", json.loads(updated[2]))

    def test_blocked_workspace_does_not_expose_cached_notes(self):
        cookie = self.portal.cookie + "=" + self.portal.key
        self.store.publish(self.first, empty_workspace())
        self.portal.pull()
        status = json.loads(self.request("/state", Cookie=cookie)[2])
        self.assertEqual(status["health"], "blocked")
        self.assertNotIn("board", status)
        for path in ("/", "/blocked"):
            result, _, body = self.request(path, Cookie=cookie)
            self.assertEqual(result, 503)
            self.assertIn("Check your workspace", body)
            self.assertNotIn("Rainy Robot", body)

    def test_literal_source_stays_data(self):
        payload = "</script><script>window.bad=1</script>"
        self.external(payload)
        self.engine.sync()
        _, _, page = self.request(Cookie=self.portal.cookie + "=" + self.portal.key)
        self.assertNotIn(payload, page)
        self.assertIn(r"\u003c/script>", page)
        if os.name != "nt":
            self.assertEqual(self.index.path.stat().st_mode & 0o777, 0o600)


class IncrementalUpdates(StoreCase):
    def test_only_changed_rows_are_sent(self):
        self.start()
        latest = self.external()
        self.engine.sync()
        patch = self.index.delta(self.first)
        self.assertEqual(patch["revision"], latest)
        self.assertEqual(set(patch["changes"]), {"notes"})
        self.assertEqual(len(patch["changes"]["notes"]["updated"]), 1)
        self.assertEqual(len(patch["changes"]["notes"]["order"]), 2)
        self.engine.change(latest, change(self.task))
        self.assertIsNone(self.index.delta(self.first))
        delta = self.index.delta(latest)["changes"]
        self.assertEqual(delta["items"]["updated"][0]["status"], "done")
        self.assertNotIn("entities", delta)

    def test_deleted_data_does_not_remain_in_projection(self):
        self.start()
        before = self.store.read()
        current = self.external()
        self.engine.sync()
        self.store.publish(current, before.files)
        self.engine.sync()
        delta = self.index.delta(current)["changes"]["notes"]
        self.assertEqual(delta["updated"], [])
        self.assertEqual(delta["order"], [self.task["source"]])
        self.assertNotIn("arrived", json.dumps(self.index.load().board))


class SyncIntegrity(StoreCase):
    def test_other_process_advances_cache_without_bypassing_this_runtime(self):
        self.start()
        current = self.external()
        Sync(WorkspaceBackend(self.store), self.index).sync()
        with patch.object(self.engine.backend, "read", wraps=self.engine.backend.read) as read:
            self.assertEqual(self.engine.sync()["revision"], current)
            read.assert_called_once()
        self.assertEqual(self.index.delta(self.first)["revision"], current)

    def test_lost_access_cannot_make_a_blocked_workspace_readable(self):
        self.start()
        self.store.publish(self.first, empty_workspace())
        with self.assertRaises(Conflict):
            self.engine.sync()
        with (
            patch.object(self.store, "read", side_effect=Unavailable()),
            self.assertRaises(MemoryPAError) as error,
        ):
            self.engine.sync()
        self.assertNotIsInstance(error.exception, Unavailable)
        self.assertEqual(self.index.status()["health"], "blocked")
        with self.assertRaises(Conflict):
            self.engine.change(self.first, change(self.task), queue=True)

    def test_an_unrelated_revision_cannot_confirm_a_write(self):
        self.start()
        for command in (change(self.task), capture("Check another light", "note")):

            def unrelated(current, command):
                return self.external(command["operation"], "Delivery " + command["kind"])

            with (
                self.subTest(kind=command["kind"]),
                patch.object(self.engine.backend, "apply", side_effect=unrelated),
            ):
                with self.assertRaises(UncertainWrite):
                    self.engine.change(self.store.tip(), command)
                self.assertEqual(self.engine.status()["pending"][0]["state"], "uncertain")
                self.engine.sync()
                self.engine.discard(command["operation"])
                self.assertEqual(self.index.load().board["items"][0]["status"], "open")

    def test_older_runtime_cannot_replace_a_newer_bundle(self):
        old = empty_workspace()
        manifest = json.loads(old[MANIFEST])
        for invalid in ("99.0.1", "not-a-version"):
            manifest["version"] = invalid
            with self.assertRaises(MemoryPAError):
                with_imprint({**old, MANIFEST: json.dumps(manifest).encode()})

    def test_storage_adapter_without_fast_probe_refreshes_from_read(self):
        from types import SimpleNamespace

        self.start()
        store = SimpleNamespace(read=self.store.read, publish=self.store.publish)
        engine = Sync(WorkspaceBackend(store, "custom"), self.index)
        current = self.external()
        self.assertEqual(engine.sync()["revision"], current)
        self.assertEqual(engine.change(current, change(self.task)), "saved")
        self.assertEqual(self.index.load().board["items"][0]["status"], "done")

    def test_only_an_installed_distinct_scheme_can_override_projection(self):
        from unittest.mock import Mock

        from memory_pa.imprint.backend import extension
        from memory_pa.settings import StoreSelection

        instance = Mock()
        entry = Mock()
        entry.load.return_value.return_value = instance
        chosen = StoreSelection("fiction+file:///lab", "review", None, "flag")
        with patch("memory_pa.imprint.backend.entry_points", return_value=[entry]) as registry:
            self.assertIs(extension(chosen), instance)
            registry.assert_called_once_with(
                group="memory_pa.imprint_backends", name="fiction+file"
            )
            entry.load.return_value.assert_called_once_with(chosen)
            for url in ("git+file:///lab", "s3://demo/key", str(self.root)):
                self.assertIsNone(extension(StoreSelection(url, "review", None, "flag")))
            self.assertEqual(registry.call_count, 1)
        with (
            patch("memory_pa.imprint.backend.entry_points", return_value=[entry, entry]),
            self.assertRaises(MemoryPAError),
        ):
            extension(chosen)

    def test_check_in_progress_serializes_an_edit_in_same_session(self):
        from concurrent.futures import ThreadPoolExecutor

        self.start()
        checking = threading.Event()
        release = threading.Event()
        saving = threading.Event()

        def delayed_tip():
            checking.set()
            self.assertTrue(release.wait(3))
            return self.store.tip()

        def save():
            saving.set()
            return self.engine.change(self.first, change(self.task))

        with (
            patch.object(self.engine.backend, "tip", side_effect=delayed_tip),
            ThreadPoolExecutor(2) as pool,
        ):
            pending = pool.submit(self.engine.sync)
            self.assertTrue(checking.wait(2))
            edit = pool.submit(save)
            self.assertTrue(saving.wait(2))
            try:
                from concurrent.futures import wait

                wait([edit], timeout=0.1)
            finally:
                release.set()
            pending.result()
            self.assertEqual(edit.result(), "saved")
            self.assertEqual(self.index.load().board["items"][0]["status"], "done")

    def test_shutdown_waits_for_publication_and_refuses_new_writes(self):
        from concurrent.futures import ThreadPoolExecutor

        self.start()
        reached_store = threading.Event()
        release = threading.Event()
        publish = self.store.publish

        def delayed(*args):
            reached_store.set()
            self.assertTrue(release.wait(4))
            return publish(*args)

        with (
            patch.object(self.store, "publish", side_effect=delayed),
            ThreadPoolExecutor(2) as pool,
        ):
            edit = pool.submit(self.engine.change, self.first, change(self.task))
            self.assertTrue(reached_store.wait(2))
            shutdown = pool.submit(self.engine.close)
            try:
                self.assertTrue(self.engine._closing.wait(2))
                self.assertFalse(shutdown.done())
            finally:
                release.set()
            self.assertEqual(edit.result(), "saved")
            shutdown.result()
        self.assertEqual(self.index.load().board["items"][0]["status"], "done")
        with self.assertRaises(Conflict):
            self.engine.change(self.store.tip(), change(self.task, "open"))
