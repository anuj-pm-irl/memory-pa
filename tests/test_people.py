"""Name coverage, identity boundaries and durable, source-backed repairs."""

import tempfile
import unittest
import uuid
from pathlib import Path

from memory_pa.board import workspace_snapshot
from memory_pa.errors import Conflict, MemoryPAError, ReviewRequired
from memory_pa.imprint.backend import WorkspaceBackend, validate_command
from memory_pa.imprint.index import Index
from memory_pa.imprint.sync import Sync
from memory_pa.memory import Workspace, empty_workspace
from memory_pa.people import annotate_people, quoted
from memory_pa.storage.local import LocalStorage


def draft(text, **fields):
    return dict(
        format_version=1,
        title="Garden crew",
        topic="garden",
        source={"kind": "recording"},
        text=text,
        **fields,
    )


class People(unittest.TestCase):
    def setUp(self):
        self.workspace = Workspace(empty_workspace())

    def capture(self, text, **fields):
        return Workspace(self.workspace.prepare(draft(text, **fields)).files)

    def test_explicit_names_include_first_names_and_other_scripts(self):
        after = self.capture(
            "We spoke about Tavi, मीरा and Zoë.",
            expected_people=["Tavi", "मीरा", "Zoë"],
            entities=[
                {
                    "name": "Tavi",
                    "kind": "person",
                    "facts": ["Named in the discussion."],
                }
            ],
        )
        self.assertEqual(len(after.entities), 3)
        (source,) = after.sources.values()
        self.assertNotIn("expected_people", source)
        for person in after.entities.values():
            self.assertEqual(person["mentions"][0]["source_id"], source["id"])
            self.assertIn(person["id"], source["entities"])
        self.assertEqual(sum(len(e["mentions"][0]["facts"]) for e in after.entities.values()), 1)

    def test_exclude_unsupported_names_embedded_fragments_and_repetitions(self):
        for name, text in [
            ("Lee", "Leena"),
            ("मी", "मीरा"),
            ("मीर", "मीरा"),
            ("Mia", "Mia@example.org"),
            ("Mia", "https://example.org/Mia"),
            ("Mia", "Mia+inbox@example.org"),
            ("Mia", "Mia-Lou"),
            ("Mia", "No matching name"),
            ("Team #1", "Team #1"),
            ("Name\nTwo", "Name\nTwo"),
        ]:
            with self.subTest(name=name), self.assertRaises(ReviewRequired):
                self.capture(text, expected_people=[name])
        with self.assertRaises(ReviewRequired):
            self.capture("Lin and LIN", expected_people=["Lin", "LIN"])
        with self.assertRaises(MemoryPAError):
            self.capture("Lee", expected_people=["Lee", "Lee"])
        self.assertTrue(quoted("नीला", "कहा, नीला।"))

    def test_preexisting_identity_needs_evidence_or_distinct_review(self):
        before = self.capture("We reviewed Arlo Vale’s plan.", expected_people=["Arlo Vale"])
        proposal = dict(draft("Arlo drew the lenses.", expected_people=["Arlo"]), title="Sketches")
        with self.assertRaises(ReviewRequired):
            before.prepare(proposal)
        person_id = next(iter(before.entities))
        proposal["entities"] = [
            {
                "kind": "person",
                "name": "Arlo",
                "id": person_id,
                "basis": "Same signed artist ID in both records.",
            }
        ]
        after = Workspace(before.prepare(proposal).files)
        self.assertEqual(len(after.entities), 1)
        self.assertEqual(len(after.entities[person_id]["mentions"]), 2)
        proposal["entities"] = [{"kind": "person", "name": "Arlo", "distinct": True}]
        self.assertEqual(len(Workspace(before.prepare(proposal).files).entities), 2)

    def test_owner_in_a_sentence_is_visible_without_a_person_record(self):
        memory = self.capture("Plan the review. Owners requested: Lina and Jai; no date set.")
        note = workspace_snapshot(memory, writable=True)["notes"][0]
        self.assertEqual([r["name"] for r in note["people_review"]], ["Lina", "Jai"])
        self.assertTrue(all(r["can_create"] for r in note["people_review"]))

    def test_roles_without_checklist_are_suggestions_only(self):
        memory = self.capture(
            "Participants: Mara, Jo and Tavi\nMara asked Nile and नीला to look at lenses.\n"
            "Owner: Unknown\nAttendees: Client / Team",
            actions=[{"text": "Check tools with Riko, Jo and Mara.", "owner": "Nile & Tavi"}],
        )
        self.assertFalse(memory.entities)
        report = workspace_snapshot(memory, writable=True)
        rows = report["notes"][0]["people_review"]
        self.assertEqual(
            {item["name"] for item in rows},
            {"Mara", "Jo", "Tavi", "Nile", "नीला", "Riko"},
        )
        self.assertEqual(len(rows), 6)
        self.assertFalse(next(row for row in rows if row["name"] == "Riko")["can_create"])
        self.assertTrue(
            all(
                not row["can_create"]
                for row in workspace_snapshot(memory)["notes"][0]["people_review"]
            )
        )

    def test_existing_spellings_in_raw_notes_remain_unlinked(self):
        before = self.capture("Mira discussed the orchard.", expected_people=["Mira"])
        proposal = dict(draft("Someone mentioned Mira and Miranda."), title="Discovery")
        memory = Workspace(before.prepare(proposal).files)
        board = workspace_snapshot(memory, writable=True)
        note = next(n for n in board["notes"] if n["title"] == "Discovery")
        self.assertEqual(note["entities"], [])
        (row,) = note["people_review"]
        self.assertEqual(row["name"], "Mira")
        self.assertTrue(row["possible_match"])
        self.assertFalse(row["can_create"])
        self.assertEqual(len(next(iter(memory.entities.values()))["mentions"]), 1)
        # A withdrawn note must not leave behind any inferred name list.
        board["notes"].remove(note)
        annotate_people(board)
        self.assertEqual(board["people_coverage"]["unlinked"], 0)

    def test_post_capture_profile_survives_rebuild_and_preserves_evidence(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        store = LocalStorage(root / "notes")
        before = self.capture(
            "Attendees: Mara and Jo\nNo deadline agreed.",
            entities=[{"name": "Mara", "kind": "person"}],
            actions=[{"text": "Check optics.", "owner": "Jo"}],
        )
        revision = store.publish(None, before.files)
        (source,) = before.sources
        index = Index(root / "index")
        backend = WorkspaceBackend(store)
        engine = Sync(backend, index)
        engine.sync()
        view = index.load()
        cmd = {"kind": "person", "operation": uuid.uuid4().hex, "source": source, "name": "Jo"}
        for bad in [
            {"name": "Mara"},
            {"name": "Rae"},
            {"source": "unknown"},
            {"extra": "1"},
        ]:
            with self.assertRaises(MemoryPAError):
                validate_command(view.board, {**cmd, **bad})
        with self.assertRaises(Conflict):
            backend.verify(view, cmd)
        self.assertEqual(engine.change(revision, cmd), "saved")
        after = Workspace(store.read().files)
        self.assertEqual(after.text, before.text)
        self.assertEqual(after.actions.keys(), before.actions.keys())
        self.assertEqual(after.sources[source]["actions"], before.sources[source]["actions"])
        self.assertEqual(len(after.entities), 2)
        for uid in before.entities:
            self.assertEqual(before.entities[uid], after.entities[uid])
        fresh_index = Index(root / "fresh")
        Sync(backend, fresh_index).sync()
        after_view = fresh_index.load()
        backend.verify(after_view, cmd)
        self.assertEqual(after_view.board["people_coverage"]["unlinked"], 0)
        with self.assertRaises(ReviewRequired):
            validate_command(after_view.board, cmd)
        with self.assertRaises(Conflict):
            backend.apply(view, cmd)
