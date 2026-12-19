"""Use fictional releases and temporary workspaces. Never contact a release service."""

import io
import json
import os
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stdout
from importlib.metadata import version
from pathlib import Path
from unittest.mock import patch

from memory_pa import cli, update_install, updates
from memory_pa.errors import Conflict, MemoryPAError
from memory_pa.files import PUBLIC_REPO, PUBLIC_REPO_URL, digest, read_tree
from memory_pa.imprint.index import Index, exclusive, location
from memory_pa.imprint.notices import Notices
from memory_pa.memory import empty_workspace
from memory_pa.settings import StoreSelection
from memory_pa.storage.local import LocalStorage

RELEASE = "2.10.3"
INSTALLED = "2.9.9"
WHEEL = b"fictional wheel contents"


def metadata(target):
    return {
        "version": target,
        "format": 1,
        "workspace_change": "managed",
        "workspace_format": 1,
        "minimum_reader": target,
        "minimum_python": "3.11",
        "highlights": ["A fictional improvement."],
    }


def record(target):
    return {
        "tag_name": "v" + target,
        "draft": False,
        "prerelease": False,
        "html_url": f"{PUBLIC_REPO_URL}/releases/tag/v{target}",
        "assets": [
            {
                "name": updates.wheel_name(target),
                "state": "uploaded",
                "browser_download_url": updates.wheel_url(target),
                "digest": "sha256:" + digest(WHEEL),
            }
        ],
    }


class ReleaseCase(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.state = self.root / "notices.json"
        self.enterContext(
            patch.dict(
                os.environ,
                MEMORY_PA_UPDATE_STATE=str(self.state),
                MEMORY_PA_CACHE=str(self.root / "cache"),
                MEMORY_PA_NO_UPDATE_CHECK="0",
                MEMORY_PA_STORE="private+unknown://fictional.invalid/never-open",
            )
        )
        self.now = 1900000000
        self.enterContext(
            patch.object(updates.time, "time", side_effect=lambda: self.now)
        )
        self.enterContext(patch.object(updates, "version", return_value=INSTALLED))
        self.latest = RELEASE
        self.record = record(RELEASE)
        self.manifest = metadata(RELEASE)
        self.fetch = self.enterContext(
            patch.object(updates, "_get", side_effect=self.get)
        )

    def get(self, url):
        self.assertNotIn("private", url)
        if url == updates.API + "/latest":
            return self.record
        if url == updates.API + "/tags/v" + INSTALLED:
            return record(INSTALLED)
        self.assertEqual(
            url,
            f"https://raw.githubusercontent.com/{PUBLIC_REPO}/v{self.latest}/release.json",
        )
        return self.manifest

    def call(self, *args, code=0):
        buf = io.StringIO()
        with redirect_stdout(buf):
            self.assertEqual(cli.main(["update", *args, "--json"]), code)
        return json.loads(buf.getvalue())


class Discovery(ReleaseCase):
    def test_device_cache_and_single_claim_without_a_store(self):
        with patch(
            "memory_pa.update_commands.select_store", side_effect=AssertionError
        ):
            self.assertEqual(self.call("check")["latest"], RELEASE)
            self.assertTrue(self.call("check", "--notify")["should_notify"])
            self.assertFalse(self.call("check", "--notify")["should_notify"])
            self.now += updates.DAY - 1
            self.assertEqual(self.call("check")["status"], "available")
            self.assertEqual(self.fetch.call_count, 2)
            self.now += 1
            self.assertFalse(self.call("check", "--notify")["should_notify"])
            self.assertEqual(self.fetch.call_count, 4)
        self.assertNotIn("private", self.state.read_text())
        if os.name != "nt":
            self.assertEqual(self.state.stat().st_mode & 0o077, 0)

    def test_concurrent_sessions_do_not_double_claim(self):
        updates.check()
        with ThreadPoolExecutor(6) as threads:
            results = list(threads.map(lambda _: updates.check(notify=True), range(15)))
        self.assertEqual(sum(r["should_notify"] for r in results), 1)
        self.assertFalse(updates.check(notify=True)["should_notify"])

    def test_remind_skip_and_new_release(self):
        updates.check(notify=True)
        snooze = self.call("snooze", RELEASE, "--days", "2")
        self.assertEqual(snooze["remind_after"], self.now + 2 * updates.DAY)
        self.now += updates.DAY
        self.assertEqual(updates.check(notify=True)["status"], "snoozed")
        self.now += updates.DAY
        self.assertTrue(updates.check(notify=True)["should_notify"])
        self.assertEqual(self.call("dismiss", RELEASE)["status"], "dismissed")
        self.assertFalse(updates.check(refresh=True, notify=True)["should_notify"])
        self.latest = "3.0.0"
        self.record, self.manifest = record(self.latest), metadata(self.latest)
        self.assertTrue(updates.check(refresh=True, notify=True)["should_notify"])
        self.assertEqual(self.call("dismiss", RELEASE, code=3)["status"], "conflict")
        self.call("snooze", self.latest, "--days", "0", code=1)
        self.assertEqual(self.call("check")["status"], "available")

    def test_offline_negative_cache_refresh_and_opt_out(self):
        self.fetch.side_effect = TimeoutError("fictional private text")
        first = self.call("check", "--notify")
        self.assertFalse(first["should_notify"])
        self.assertNotIn("fictional", str(first))
        self.assertEqual(self.call("check")["status"], "unavailable")
        self.assertEqual(self.fetch.call_count, 1)
        self.fetch.side_effect = self.get
        self.assertTrue(self.call("check", "--refresh", "--notify")["should_notify"])
        self.fetch.reset_mock()
        os.environ["MEMORY_PA_NO_UPDATE_CHECK"] = "1"
        self.assertEqual(self.call("check", "--refresh")["status"], "disabled")
        self.call("dismiss", RELEASE, code=1)
        self.fetch.assert_not_called()

    def test_never_downgrade_or_notify_about_a_prerelease_or_forged_record(self):
        for change in (
            {"draft": True},
            {"prerelease": True},
            {"tag_name": "v2.10.3rc1"},
            {"tag_name": "v2.10.3/other"},
            {"html_url": "https://example.org/"},
            {"assets": {}},
        ):
            self.record = {**record(RELEASE), **change}
            self.assertEqual(updates.check(refresh=True)["status"], "unavailable")
        for old in (INSTALLED, "2.9.8"):
            self.record = record(old)
            result = updates.check(refresh=True)
            self.assertEqual(result["status"], "current")
            self.assertNotIn("highlights", result)
            self.assertFalse(result["should_notify"])

    def test_malformed_cache_cannot_break_session_or_leak_preferences(self):
        for content in (
            b"{",
            b"{}",
            b'{"format":1,"attempted_at":"never"}',
            b'{"format":1,"latest":"untrusted"}',
            b"x" * (updates.MAX_BYTES + 1),
        ):
            self.state.write_bytes(content)
            self.assertEqual(self.call("check")["status"], "unavailable")
            self.call("dismiss", RELEASE, code=1)
            self.assertEqual(self.state.read_bytes(), content)

    def test_portal_refresh_is_async_and_does_not_consume_an_agent_prompt(self):
        notices = Notices()
        entered, finish = threading.Event(), threading.Event()

        def slow(url):
            entered.set()
            finish.wait(3)
            return self.get(url)

        self.fetch.side_effect = slow
        self.assertIsNone(notices.current())
        self.assertTrue(entered.wait(2))
        self.assertIsNone(notices.current())
        finish.set()
        with notices.lock:
            self.assertEqual(notices.notice["latest"], RELEASE)
            self.assertNotIn("sha256", notices.notice)
        self.assertTrue(updates.check(notify=True)["should_notify"])
        with self.assertRaises(Conflict):
            notices.decide({"action": "dismiss", "version": "2.9.8"})
        notices.decide({"action": "snooze", "version": RELEASE})
        self.assertIsNone(notices.current())
        self.assertEqual(updates.check()["status"], "snoozed")
        self.assertEqual(self.fetch.call_count, 2)


class Installation(ReleaseCase):
    def setUp(self):
        super().setUp()
        target = self.root / "fictional"
        self.selection = StoreSelection(str(target), "main", None, "environment")
        self.store = LocalStorage(target)
        self.revision = self.store.publish(None, empty_workspace())
        self.head = self.store.read()
        self.installer = self.enterContext(
            patch.object(
                update_install,
                "_installer",
                return_value={"name": "pip", "python": sys.executable},
            )
        )
        self.enterContext(
            patch.object(update_install, "_incompatible", return_value=False)
        )
        self.download = self.enterContext(
            patch.object(
                update_install,
                "urlopen",
                side_effect=lambda *args, **kwargs: io.BytesIO(WHEEL),
            )
        )
        self.install = self.enterContext(patch.object(update_install, "_install"))
        self.verify = self.enterContext(
            patch.object(
                update_install,
                "_verify",
                return_value={"status": "ready", "files": ["imprint/manifest.json"]},
            )
        )

    def test_preview_is_repeatable_and_install_only_backs_up_the_selected_revision(
        self,
    ):
        os.environ["MEMORY_PA_STORE"] = self.selection.store
        plan = self.call("preview")
        self.assertEqual(plan["status"], "ready")
        self.now += 65
        self.assertEqual(self.call("preview")["approval"], plan["approval"])
        self.assertEqual(self.store.read(), self.head)
        self.download.assert_not_called()
        result = self.call("apply", "--approve", plan["approval"])
        folder = Path(result["backup"])
        self.assertEqual(read_tree(folder / "workspace"), self.head.files)
        self.assertEqual(
            json.loads((folder / "revision.json").read_text())["revision"],
            self.revision,
        )
        self.assertEqual(
            self.install.call_args.args[1].name, updates.wheel_name(RELEASE)
        )
        self.assertEqual(self.download.call_count, 2)
        self.assertEqual(result["installed"], RELEASE)
        self.assertEqual(self.store.read(), self.head)

    def test_failed_validation_reinstalls_and_verifies_previous_version(self):
        token = update_install.preview(self.selection)["approval"]
        self.verify.side_effect = [MemoryPAError("verification"), {}]
        with self.assertRaisesRegex(MemoryPAError, "Verified the previous"):
            update_install.apply(self.selection, token)
        self.assertEqual(
            self.install.call_args.args[1].name, updates.wheel_name(INSTALLED)
        )
        self.assertEqual(self.verify.call_count, 2)
        self.assertEqual(self.store.read(), self.head)
        self.verify.side_effect = MemoryPAError("verification")
        with self.assertRaisesRegex(MemoryPAError, "manually"):
            update_install.apply(self.selection, token)

    def test_changed_target_hash_manifest_or_store_cancels_approval(self):
        plan = update_install.preview(self.selection)
        token = plan["approval"]
        self.record["assets"][0]["digest"] = "sha256:" + "0" * 64
        with self.assertRaises(Conflict):
            update_install.apply(self.selection, token)
        self.record = record(RELEASE)
        self.manifest["highlights"] = ["A different description."]
        with self.assertRaises(Conflict):
            update_install.apply(self.selection, token)
        self.manifest = metadata(RELEASE)
        self.store.publish(self.revision, self.head.files)
        with self.assertRaises(Conflict):
            update_install.apply(self.selection, token)
        self.download.assert_not_called()
        self.install.assert_not_called()

    def test_changed_wheel_and_failed_backup_block_installation(self):
        token = update_install.preview(self.selection)["approval"]
        self.download.side_effect = lambda *a, **k: io.BytesIO(b"wrong")
        with self.assertRaisesRegex(MemoryPAError, "both release wheels"):
            update_install.apply(self.selection, token)
        self.download.side_effect = lambda *a, **k: io.BytesIO(WHEEL)
        with (
            patch.object(update_install, "read_tree", return_value={}),
            self.assertRaisesRegex(MemoryPAError, "backup failed"),
        ):
            update_install.apply(self.selection, token)
        self.install.assert_not_called()

    def test_manual_review_for_unsupported_metadata_or_installer(self):
        for change in (
            {"highlights": [""]},
            {"workspace_format": 2},
            {"minimum_python": "90.0"},
            {"workspace_change": "migration"},
            {"version": "2.10.4"},
            {"format": 2},
        ):
            self.manifest = {**metadata(RELEASE), **change}
            result = update_install.preview(self.selection)
            self.assertEqual(result["status"], "manual")
            self.assertNotIn("approval", result)
        self.manifest = metadata(RELEASE)
        self.record["assets"][0]["browser_download_url"] = "https://example.org/other"
        self.assertEqual(update_install.preview(self.selection)["status"], "manual")
        self.record = record(RELEASE)
        self.installer.return_value = None
        self.assertEqual(update_install.preview(self.selection)["status"], "manual")
        self.install.assert_not_called()

    def test_active_service_or_pending_work_blocks_installation(self):
        token = update_install.preview(self.selection)["approval"]
        directory = location(self.selection)
        with exclusive(directory / "service.lock"):
            self.assertEqual(
                update_install.preview(self.selection)["status"], "blocked"
            )
            with self.assertRaises(Conflict):
                update_install.apply(self.selection, token)
        Index(directory).enqueue({"operation": "a" * 32}, self.revision, "queued")
        self.assertEqual(update_install.preview(self.selection)["status"], "blocked")
        with self.assertRaises(Conflict):
            update_install.apply(self.selection, token)
        self.install.assert_not_called()


class ReleaseMetadata(unittest.TestCase):
    def test_release_matches_installed_tool_and_skill(self):
        root = Path(__file__).resolve().parents[1]
        info = json.loads((root / "release.json").read_text("utf-8"))
        target = version("memory-pa")
        self.assertEqual(info["version"], target)
        self.assertEqual(updates._manifest(info, target)["minimum_python"], "3.11")
        self.assertIn(
            "update check --notify",
            (root / "skills/memory-pa/SKILL.md").read_text("utf-8"),
        )
