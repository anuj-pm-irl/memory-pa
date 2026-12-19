import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from memory_pa.memory import Workspace, empty_workspace
from memory_pa.storage.git import GitStorage
from memory_pa.storage.local import LocalStorage
from memory_pa.workspace_guide import GUIDES

from test_memory import example


class CLITests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.store = self.tmp / "private-workspace"
        self.settings = self.tmp / "settings" / "config.json"
        self.environment = {
            name: value
            for name, value in os.environ.items()
            if name not in {"MEMORY_PA_STORE", "MEMORY_PA_GIT_BRANCH"}
        }
        self.environment["MEMORY_PA_CONFIG"] = str(self.settings)

    def call(self, *args, body=None, status=0, use_default=False, cwd=None, environment=None):
        location = [] if use_default else ["--store", str(self.store)]
        result = subprocess.run(
            [sys.executable, "-m", "memory_pa", *location, *args],
            capture_output=True,
            input=body,
            text=True,
            encoding="utf-8",
            check=False,
            cwd=cwd,
            env={**self.environment, **(environment or {})},
        )
        self.assertEqual(result.returncode, status, result.stdout + result.stderr)
        return result.stdout

    def preview(self, proposal):
        return json.loads(self.call("add", "--proposal", "-", "--json", body=json.dumps(proposal)))

    def apply(self, proposal, preview, status=0):
        return json.loads(
            self.call(
                "add",
                "--proposal",
                "-",
                "--json",
                "--apply",
                preview["apply_token"],
                body=json.dumps(proposal),
                status=status,
            )
        )

    def test_people_preview_and_inventory(self):
        self.call("init")
        draft = dict(
            format_version=1, topic="club", title="Test flight", source={"kind": "meeting"},
            text="Owners requested: Kiri and Zoya\nCompare parts with Kiri, Bo and Zoya.",
            actions=[{"text": "Compare parts with Kiri, Bo and Zoya.", "owner": "Kiri"}],
        )
        unchecked = self.preview(draft)
        self.assertFalse(unchecked["people"])
        self.assertEqual(len(unchecked["people_warnings"]), 4)
        self.assertIn("unchecked", unchecked["people_warnings"][-1])
        draft["expected_people"] = ["Bo", "Kiri"]
        preview = self.preview(draft)
        self.assertEqual([p["name"] for p in preview["people"]], ["Bo", "Kiri"])
        self.assertTrue(all(p["new"] for p in preview["people"]))
        self.assertEqual(len(preview["people_warnings"]), 1)
        self.assertIn("Zoya", preview["people_warnings"][0])
        self.assertNotEqual(preview["apply_token"], unchecked["apply_token"])
        saved = self.apply(draft, preview)
        report = json.loads(self.call("people", "--json"))
        self.assertEqual(report["revision"], saved["revision"])
        self.assertEqual(report["people"], 2)
        self.assertEqual(report["linked"], 2)
        self.assertEqual(report["unlinked"], 1)
        self.assertEqual(report["review"][0]["source_id"], saved["source_id"])
        self.assertEqual(report["review"][0]["name"], "Zoya")
        status = json.loads(self.call("validate", "--json"))
        self.assertEqual(status["people_coverage"]["new_names"], 1)
        self.assertFalse(report["inventory_gaps"])
        self.assertEqual(self.preview(draft)["status"], "duplicate")
        self.assertEqual(json.loads(self.call("people", "--json")), report)

    def test_meeting_action_coverage_and_replay(self):
        self.call("init")
        tasks = ["Build a catalog of 10–15 cases", "Prepare two tailored examples",
                 "Brief Jo", "Arrange a three-way session"]
        draft = dict(
            format_version=1, topic="catalog", title="Planning", source={"kind": "meeting"},
            text=("We agreed to build a catalog of 10–15 cases. Maybe shortlist leads in January. "
                  "December 28/29 is a separate trip. Bring two examples. Mira will brief Jo. "
                  "Arrange a three-way session later this week, time to be decided."),
            expected_actions=tasks, actions=[{"text": task} for task in tasks[1:]],
        )
        draft["actions"][1]["owner"] = "Mira"
        partial = self.preview(draft)
        self.assertEqual(partial["status"], "ready")
        self.assertEqual(partial["action_warnings"], ["Checklist item 1 has no matching action."])
        draft["actions"].insert(0, {"text": tasks[0]})
        ready = self.preview(draft)
        self.assertEqual(ready["action_warnings"], [])
        changed = dict(draft, expected_actions=[])
        self.assertEqual(self.apply(changed, ready, status=3)["status"], "conflict")
        self.assertEqual(self.apply(draft, ready)["status"], "saved")
        self.assertEqual(self.preview(draft)["status"], "duplicate")
        workspace = Workspace(LocalStorage(self.store).read().files)
        source = workspace.sources[ready["source_id"]]
        self.assertNotIn("expected_actions", source)
        self.assertEqual([a["owner"] for a in source["actions"]], [None, None, "Mira", None])
        self.assertTrue(all(a["due"] is None for a in source["actions"]))
        self.assertEqual(len(workspace.actions), 4)
        summary = workspace.files["topics/catalog/_summary.md"].decode()
        for task in tasks:
            self.assertEqual(summary.count(task), 1)

    def test_brainstorm_and_repeated_actions(self):
        self.call("init")
        idea = dict(format_version=1, topic="ideas", title="Ideas", source={"kind": "meeting"},
                    text="Maybe build a catalog someday.")
        self.assertIn("unchecked", self.preview(idea)["action_warnings"][0])
        idea["expected_actions"] = []
        extra = dict(idea, actions=[{"text": "Build catalog"}, {"text": "build  CATALOG"}])
        warnings = self.preview(extra)["action_warnings"]
        self.assertTrue(any("Repeated action" in warning for warning in warnings))
        self.assertTrue(any("absent" in warning for warning in warnings))
        preview = self.preview(idea)
        self.assertEqual(preview["action_warnings"], [])
        self.assertEqual(self.apply(idea, preview)["status"], "saved")
        self.assertFalse(Workspace(LocalStorage(self.store).read().files).actions)

    def test_demo_uses_fictional_workspace(self):
        output = self.call("demo")
        self.assertIn("Stark Archive", output)
        self.assertIn("Loaded 18 notes", output)
        self.assertIn("Happy Hogan", output)
        self.assertIn("Open action", output)
        self.assertIn("June 19, 2032 · Fictional replay", output)
        self.assertIn("Reminder preview from JARVIS · To Happy Hogan", output)
        self.assertIn("#source-text", output)
        demo = json.loads(self.call("demo", "--json"))
        self.assertEqual(demo["results"][0]["date"], "2032-06-07")
        preview = demo["reminder_preview"]
        self.assertEqual(preview["recipient"], "Happy Hogan")
        self.assertEqual(
            preview["message"],
            "Happy, please bring the sample menu cards to the June 20 handoff dry run.",
        )
        self.assertFalse(self.store.exists())
        self.assertFalse(self.settings.exists())

    def test_board_preserves_evidence_and_literal_source_text(self):
        self.call("init")
        proposal = example()
        proposal["text"] += "\r\n\t</script> & fictional <lantern> 🏮\n"
        saved = self.apply(proposal, self.preview(proposal))
        before = LocalStorage(self.store).read()
        workspace = Workspace(before.files)
        path = self.tmp / "board.html"
        result = json.loads(self.call("board", "--output", str(path), "--json"))
        self.assertEqual(Path(result["path"]), path)
        page = path.read_text(encoding="utf-8")
        _, marker, after = page.partition('<script type="application/json" id="data">')
        self.assertTrue(marker)
        snapshot = json.loads(after.split("</script>", 1)[0])

        source = workspace.sources[saved["source_id"]]
        (note,) = snapshot["notes"]
        for key in ("id", "summary", "actions", "decisions", "note", "origin", "entities"):
            self.assertEqual(note[key], source[key])
        self.assertEqual(note["text"], proposal["text"])
        self.assertEqual({e["id"]: e for e in snapshot["entities"]}, workspace.entities)
        (action,) = note["actions"]
        self.assertEqual(snapshot["action_heads"][action["id"]], source["id"])
        self.assertEqual(LocalStorage(self.store).read(), before)
        self.call("board", "--output", str(path), status=1)
        self.assertEqual(path.read_text(encoding="utf-8"), page)

    def test_board_renders_reviewed_snapshot_without_a_workspace(self):
        snapshot = self.tmp / "snapshot.json"
        output = self.tmp / "snapshot.html"
        data = {
            "notes": [],
            "entities": [],
            "action_heads": {},
            "archive": {"revision": "fictional-revision"},
        }
        snapshot.write_text(json.dumps(data), encoding="utf-8")
        self.call("board", "--snapshot", str(snapshot), "--output", str(output))
        self.assertIn('"revision":"fictional-revision"', output.read_text(encoding="utf-8"))
        self.assertFalse(self.store.exists())

    def test_upgrade_adds_repo_guidance_to_existing_workspace(self):
        store = LocalStorage(self.store)
        legacy = {path: data for path, data in empty_workspace().items() if path not in GUIDES}
        store.publish(None, legacy)
        proposal = example()
        saved = self.apply(proposal, self.preview(proposal))
        before = store.read()
        state = json.loads(self.call("validate", "--json"))

        preview = json.loads(self.call("upgrade", "--json"))
        self.assertEqual(preview["status"], "ready")
        self.assertEqual(store.read(), before)
        self.assertFalse((self.store / "AGENTS.md").exists())

        upgraded = json.loads(self.call("upgrade", "--apply", "--json"))
        self.assertEqual(upgraded["status"], "upgraded")
        self.assertEqual(upgraded["workspace_id"], state["workspace_id"])
        self.assertEqual(store.read().files, {**before.files, **GUIDES})
        for name, content in GUIDES.items():
            self.assertEqual((self.store / name).read_bytes(), content)
        self.assertIn("blue lantern", self.call("show", saved["note"], "--section", "source-text"))
        again = json.loads(self.call("upgrade", "--apply", "--json"))
        self.assertEqual(again["status"], "current")
        self.assertEqual(again["revision"], upgraded["revision"])

    @unittest.skipUnless(shutil.which("git"), "Git is required")
    def test_upgrade_preserves_private_git_history(self):
        remote = self.tmp / "private.git"
        subprocess.run(["git", "init", "--bare", "--quiet", str(remote)], check=True)
        store = GitStorage(remote.as_uri(), "memory")
        legacy = {path: data for path, data in empty_workspace().items() if path not in GUIDES}
        old_revision = store.publish(None, Workspace(legacy).prepare(example()).files)
        before = store.read()

        result = json.loads(self.call(
            "--store", f"git+{remote.as_uri()}", "--git-branch", "memory",
            "upgrade", "--apply", "--json", use_default=True,
        ))
        self.assertEqual(result["status"], "upgraded")
        self.assertEqual(store.read().files, {**before.files, **GUIDES})
        parent = subprocess.check_output(
            ["git", "-C", str(remote), "rev-parse", "memory^"], text=True
        ).strip()
        self.assertEqual(parent, old_revision)

    def test_remember_a_relative_folder_for_future_commands(self):
        folder = self.tmp / "My memory folder"
        result = json.loads(
            self.call(
                "--store",
                folder.name,
                "init",
                "--remember",
                "--json",
                use_default=True,
                cwd=self.tmp,
            )
        )
        self.assertTrue(result["default_saved"])
        self.assertTrue(folder.is_dir())
        config = json.loads(self.call("config", "--json", use_default=True))
        self.assertEqual(config["store"], str(folder.resolve()))
        self.assertEqual(config["source"], "saved")
        state = json.loads(self.call("validate", "--json", use_default=True))
        self.assertEqual(state["workspace_id"], result["workspace_id"])
        draft = json.dumps(example())
        ready = json.loads(
            self.call("add", "--proposal", "-", "--json", body=draft, use_default=True)
        )
        self.call(
            "add", "--proposal", "-", "--apply", ready["apply_token"], body=draft, use_default=True
        )
        hits = json.loads(self.call("search", "blue lantern", "--json", use_default=True))
        self.assertTrue(any(hit["note"] == ready["note"] for hit in hits))

    def test_flags_and_environment_take_precedence_over_the_saved_store(self):
        self.call("init", "--remember")
        override = self.tmp / "a different folder"
        environment = {"MEMORY_PA_STORE": str(override)}
        active = json.loads(
            self.call("config", "--json", use_default=True, environment=environment)
        )
        self.assertEqual(active["store"], str(override.resolve()))
        self.assertEqual(active["source"], "environment")
        using_flag = json.loads(self.call("config", "--json", environment=environment))
        self.assertEqual(using_flag["store"], str(self.store.resolve()))
        self.assertEqual(using_flag["source"], "flag")
        self.assertFalse(override.exists())

    def test_unsuccessful_setup_keeps_the_previous_default(self):
        self.call("init", "--remember")
        before = self.settings.read_bytes()
        occupied = self.tmp / "occupied"
        occupied.mkdir()
        (occupied / "other.txt").write_text("Fictional notes", encoding="utf-8")
        self.call("--store", str(occupied), "init", "--remember", status=1, use_default=True)
        self.assertEqual(self.settings.read_bytes(), before)

    @unittest.skipUnless(shutil.which("git"), "Git is required")
    def test_remember_git_target_and_branch(self):
        repository = self.tmp / "fictional.git"
        subprocess.run(
            ["git", "init", "--bare", "--quiet", str(repository)], check=True, capture_output=True
        )
        address = f"git+{repository.as_uri()}"
        initialized = json.loads(
            self.call(
                "--store",
                address,
                "--git-branch",
                "notes",
                "init",
                "--remember",
                "--json",
                use_default=True,
            )
        )
        state = json.loads(self.call("validate", "--json", use_default=True))
        self.assertEqual(state["workspace_id"], initialized["workspace_id"])
        active = json.loads(self.call("config", "--json", use_default=True))
        self.assertEqual(active["store"], address)
        self.assertEqual(active["git_branch"], "notes")

    def test_different_processes_can_capture_and_recall(self):
        self.call("init")
        first = self.preview(example())
        modified = {**example(), "summary": "A different proposal."}
        self.assertEqual(self.apply(modified, first, status=3)["status"], "conflict")
        self.assertEqual(self.apply(example(), first)["status"], "saved")
        self.assertEqual(self.apply(example(), first)["status"], "duplicate")
        search = json.loads(self.call("search", "blue lantern", "--json"))
        self.assertTrue(all(item["note"] == first["note"] for item in search))
        self.assertEqual(
            self.call("show", first["note"], "--section", "source-text"), example()["text"]
        )
        self.assertEqual(json.loads(self.call("validate", "--json"))["notes"], 1)

    def test_file_input_and_export_import(self):
        self.call("init")
        source = self.tmp / "selected.txt"
        source.write_text("A cedar bench for the smallest robot.", encoding="utf-8")
        arguments = (
            "add",
            "--file",
            str(source),
            "--title",
            "Bench",
            "--topic",
            "robots",
            "--json",
        )
        preview = json.loads(self.call(*arguments))
        self.call(*arguments, "--apply", preview["apply_token"])
        exported = self.tmp / "export"
        self.call("export", str(exported))
        self.store = self.tmp / "fresh-workspace"
        self.call("init", "--from", str(exported))
        self.assertIn("cedar bench", self.call("show", preview["note"], "--section", "source-text"))
