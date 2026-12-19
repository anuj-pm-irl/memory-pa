"""Package and service behavior outside a source checkout."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from test_memory import example

from memory_pa.imprint.index import Index, location
from memory_pa.imprint.install import MANAGED
from memory_pa.memory import Workspace, empty_workspace
from memory_pa.settings import StoreSelection
from memory_pa.storage.local import LocalStorage
from memory_pa.workspace_guide import AGENT_GUIDE, OLDER_GUIDES, PRE_IMPRINT_GUIDE


class ImprintCLI(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.target = self.root / "private"
        self.env = {
            **os.environ,
            "MEMORY_PA_CONFIG": str(self.root / "settings"),
            "MEMORY_PA_CACHE": str(self.root / "cache"),
            "MEMORY_PA_STORE": str(self.target),
            "MEMORY_PA_GIT_BRANCH": "review",
        }
        self.store = LocalStorage(self.target)

    def call(self, *args, status=0):
        result = subprocess.run(
            [sys.executable, "-m", "memory_pa", *args, "--json"],
            cwd=self.root,
            env=self.env,
            capture_output=True,
            timeout=50,
            text=True,
        )
        self.assertEqual(result.returncode, status, result.stderr + result.stdout)
        return json.loads(result.stdout)

    def test_new_store_install_and_cache_identity(self):
        init = self.call("init")
        head = self.store.read()
        self.assertTrue(MANAGED <= head.files.keys())
        self.assertIn("memory-pa imprint", (self.target / "AGENTS.md").read_text())
        self.assertEqual(self.call("sync", "--status")["health"], "initial")
        info = self.call("sync")
        self.assertEqual(info["workspace"], init["workspace_id"])
        self.assertEqual(self.call("sync", "--status")["health"], "cached")
        self.assertEqual(self.call("sync", "--rebuild")["revision"], head.token)
        self.assertEqual(self.call("upgrade", "--apply")["status"], "current")
        self.assertEqual(self.store.read(), head)
        for name in head.files:
            self.assertNotIn("sqlite", name)
            self.assertNotIn("session", name)

    def test_legacy_store_preview_and_idempotent_upgrade(self):
        old = {k: v for k, v in empty_workspace().items() if k not in MANAGED}
        old["AGENTS.md"] = PRE_IMPRINT_GUIDE
        legacy = Workspace(old).prepare(example()).files
        base = self.store.publish(None, legacy)
        self.assertIn("upgrade", self.call("sync", status=1)["message"])
        preview = self.call("upgrade")
        self.assertEqual(set(preview["files"]), MANAGED | {"AGENTS.md"})
        self.assertEqual(self.store.tip(), base)
        upgraded = self.call("upgrade", "--apply")
        self.assertEqual(self.call("validate")["workspace_id"], Workspace(legacy).id)
        self.assertEqual(upgraded["workspace_id"], preview["workspace_id"])
        self.assertIn("memory-pa imprint", (self.target / "AGENTS.md").read_text())
        self.assertEqual(self.call("sync")["counts"]["notes"], 1)
        self.assertEqual(self.call("upgrade", "--apply")["status"], "current")
        for name, data in legacy.items():
            if name != "AGENTS.md":
                self.assertEqual(self.store.read().files[name], data)

    def test_versioned_skill_works_without_a_store(self):
        result = self.call("skill")
        self.assertIn("## Update memory-pa", result["content"])
        self.assertIn("--if-revision", result["content"])
        self.assertFalse(self.target.exists())
        self.assertEqual(self.call("init")["workspace_id"], self.call("upgrade")["workspace_id"])
        self.assertEqual(self.call("upgrade")["version"], result["version"])

    def test_all_managed_guide_revisions_update_both_local_copies(self):
        for n, guide in enumerate(OLDER_GUIDES):
            with self.subTest(revision=n):
                folder = self.root / f"legacy-{n}"
                store = LocalStorage(folder)
                self.env["MEMORY_PA_STORE"] = str(folder)
                prior = store.publish(None, {**empty_workspace(), "AGENTS.md": guide})
                preview = self.call("upgrade")
                self.assertEqual(preview["files"], ["AGENTS.md"])
                self.assertEqual(preview["custom_guides"], [])
                self.assertEqual((folder / "AGENTS.md").read_bytes(), guide)
                self.call("upgrade", "--apply", "--if-revision", prior)
                self.assertEqual((folder / "AGENTS.md").read_bytes(), AGENT_GUIDE)
                self.assertEqual(store.read().files["AGENTS.md"], AGENT_GUIDE)
                self.assertEqual(self.call("upgrade")["status"], "current")

    def test_preserves_independently_customized_local_guide(self):
        base = self.store.publish(None, {**empty_workspace(), "AGENTS.md": PRE_IMPRINT_GUIDE})
        text = b"My own workflow\n"
        (self.target / "AGENTS.md").write_bytes(text)
        self.assertEqual(self.call("upgrade")["custom_guides"], ["AGENTS.md"])
        self.call("upgrade", "--apply", "--if-revision", base)
        self.assertEqual((self.target / "AGENTS.md").read_bytes(), text)

    def test_private_workflows_are_preserved(self):
        old = {k: v for k, v in empty_workspace().items() if k not in MANAGED}
        old["AGENTS.md"] = b"Private fictional workflow\n"
        self.store.publish(None, old)
        self.assertEqual(set(self.call("upgrade")["files"]), MANAGED)
        self.call("upgrade", "--apply")
        self.assertEqual(self.store.read().files["AGENTS.md"], old["AGENTS.md"])
        self.assertEqual((self.target / "AGENTS.md").read_bytes(), old["AGENTS.md"])

    def test_background_service_starts_and_stops_without_exposing_key(self):
        self.call("init")
        self.addCleanup(self.call, "service", "stop")
        started = self.call("service", "start", "--interval", "2")
        self.assertEqual(started["status"], "running")
        self.assertNotIn("#", started["url"])
        self.assertNotIn("key", started)
        launcher = Path(started["launcher"])
        self.assertTrue(launcher.is_file())
        self.assertEqual(self.call("service", "status"), started)
        self.assertEqual(self.call("imprint", "--no-browser"), started)
        self.call("imprint", "--read-only", "--no-browser", status=1)
        self.assertEqual(self.call("service", "stop")["status"], "stopped")
        self.assertFalse(launcher.exists())
        self.assertEqual(self.call("service", "status")["status"], "stopped")
        self.assertTrue(self.call("service", "start", "--read-only")["read_only"])

    def test_separate_caches_and_safe_location(self):
        def for_store(store, branch, profile=None):
            return location(StoreSelection(store, branch, profile, "flag"))

        self.assertNotEqual(
            for_store("git+https://example.invalid/demo", "review"),
            for_store("git+https://example.invalid/demo", "other"),
        )
        self.assertNotEqual(
            for_store("s3://fictional/store", "review", "first"),
            for_store("s3://fictional/store", "review", "second"),
        )
        index = Index(self.root / "temporary")
        index.set_preference("star:lamp", True)
        self.assertEqual(Index(index.directory).preferences(), {"star:lamp": True})
        index.set_preference("star:lamp", None)
        self.assertEqual(index.preferences(), {})

    def test_revision_bound_upgrade_rejects_a_later_write(self):
        old = {k: v for k, v in empty_workspace().items() if k not in MANAGED}
        before = self.store.publish(None, old)
        self.assertEqual(self.call("upgrade")["revision"], before)
        current = self.store.publish(before, Workspace(old).prepare(example()).files)
        result = self.call("upgrade", "--apply", "--if-revision", before, status=3)
        self.assertEqual(result["status"], "conflict")
        self.assertEqual(current, self.store.tip())
        approved = self.call("upgrade", "--apply", "--if-revision", current)
        self.assertEqual(approved["status"], "upgraded")
        self.assertEqual(self.call("sync")["counts"]["items"], 1)

    def test_private_board_export_refuses_public_code_checkout(self):
        self.call("init")
        code = self.root / "public"
        code.mkdir()
        (code / "pyproject.toml").write_text('[project]\nname = "memory-pa"\n')
        board = code / "map.html"
        self.call("board", "--output", str(board), status=1)
        self.assertFalse(board.exists())
        # A private adapter cannot opt out by setting the demo bit in a snapshot.
        snapshot = self.root / "input.json"
        snapshot.write_text('{"notes":[],"entities":[],"action_heads":{},"demo":true}')
        self.call("board", "--snapshot", str(snapshot), "--output", str(board), status=1)
        self.assertFalse(board.exists())
        self.call("board", "--demo", "--output", str(board))
        self.assertTrue(board.exists())
