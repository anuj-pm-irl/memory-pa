"""People named in approved sources. Discovery never resolves an identity."""

import re
from collections import defaultdict
from unicodedata import category, normalize

from .errors import ReviewRequired


def key(name):
    return " ".join(normalize("NFC", name).casefold().split())


def _word(char):
    return char.isalnum() or char in "_@/\\" or category(char).startswith("M")


def quoted(name, text):
    """Require a complete name, including combining marks, outside contact handles."""
    if not name:
        return False
    start = 0
    while (i := text.find(name, start)) != -1:
        j = i + len(name)
        start = i + 1
        if (i and _word(text[i - 1])) or (j < len(text) and _word(text[j])):
            continue
        if j + 1 < len(text) and text[j] in ".+-‐‑" and text[j + 1].isalnum():
            continue
        if i >= 2 and text[i - 1] in ".+-‐‑" and text[i - 2].isalnum():
            continue
        return True
    return False


def valid_name(name):
    return (
        1 < len(name) <= 80
        and name[0].isalpha()
        and name == " ".join(name.split())
        and all(c.isalpha() or category(c).startswith("M") or c in " '-’.‐‑" for c in name)
    )


def spellings(person):
    yield person["name"]
    yield from person.get("aliases", [])
    for mention in person.get("mentions", []):
        if mention.get("name"):
            yield mention["name"]


def similar(left, right):
    """A shared first name can prompt review, never an automatic join."""
    a, b = (key(s).split(" (", 1)[0].split(" — ", 1)[0] for s in (left, right))
    return a == b or a.startswith(b + " ") or b.startswith(a + " ")


def proposed_people(proposal):
    """Expand an explicit, source-checked list. Ambiguity goes through normal entity review."""
    entities = list(proposal.get("entities", []))
    explicit = {key(e["name"]) for e in entities if e["kind"] == "person"}
    seen = set()
    for name in proposal.get("expected_people", []):
        if not valid_name(name) or not any(quoted(name, proposal[k]) for k in ("text", "title")):
            raise ReviewRequired("Quote each reviewed name exactly from the source or its title.")
        if key(name) in seen:
            raise ReviewRequired("List each spelling once. Use explicit entities for namesakes.")
        seen.add(key(name))
        if key(name) not in explicit:
            entities.append({"kind": "person", "name": name})
    if len(entities) > 100:
        raise ReviewRequired("Review the combined list. Each capture supports 100 entities.")
    return entities


# Narrow role patterns flag likely omissions. The complete original stays searchable.
_ROLES = re.compile(
    r"(?im)(?:^[ \t>*#-]*|[.;—][ \t]+)(participants?|attendees?|owners?(?: requested)?|assignees?)"
    r"[ \t]*:([^\n;|]{1,400})"
)
_REQUEST = re.compile(r"(?i)\b(?:asked|assigned|invited)[ \t]+([^\n.;:!?]{2,130}?)[ \t]+to\b")
_WITH = re.compile(r"\bwith ([^;:()—\n.!?]{2,150})(?=[;:()—\n.!?]|$)")
_SPLIT = re.compile(r"\s*(?:,|\band\b|&|/)\s*", re.IGNORECASE)
_SKIP = frozenset(
    [
        "unknown",
        "anonymous",
        "none",
        "everyone",
        "all",
        "speaker",
        "tbd",
        "team",
        "unassigned",
        "pending",
        "unverified",
        "me",
        "you",
        "us",
        "we",
        "owner",
        "host",
        "user",
        "client",
        "customer",
        "group",
        "participants",
        "attendees",
        "engineering",
        "sales",
        "support",
        "operations",
        "product",
        "design",
        "marketing",
        "legal",
        "finance",
        "confirmed",
        "unnamed",
        "identified",
        "needs",
        "review",
        "external",
        "internal",
        "self",
    ]
)


def _names(raw, *, owner=False):
    if not owner and "/" in raw:
        return
    for part in _SPLIT.split(raw):
        name = part.partition("(")[0].strip(" \t*\x60-.")
        if not valid_name(name) or len(name.split()) > 4:
            continue
        if any(key(w) in _SKIP or w[0].islower() for w in name.split()):
            continue
        if name.endswith(("-owned", "-led")) or (name.isupper() and len(name) <= 5):
            continue
        yield name


def _vocabulary(people):
    """Search known spellings in originals, including notes without an inventory."""
    terms = set()
    for person in people:
        for spelling in spellings(person):
            name = spelling.split(" (", 1)[0].split(" — ", 1)[0]
            if valid_name(name):
                terms.add(name)
                first = name.partition(" ")[0]
                if len(first) >= 4 and first.istitle():
                    terms.add(first)
    if not terms:
        return None
    # Prefer the full name. An occurrence of the first word in a longer
    # matched name must not independently create a second suggestion.
    choices = "|".join(re.escape(s) for s in sorted(terms, key=lambda t: (-len(t), t)))
    return re.compile(r"(?<![\w@/])(?:" + choices + r")(?![\w@/])")


def candidates(note, vocabulary=None):
    for action in note.get("actions", []):
        if action.get("previous_source"):
            continue
        for name in _names(action.get("owner") or "", owner=True):
            yield name, "Task owner"
        for match in _WITH.finditer(action["text"]):
            for name in _names(match[1]):
                yield name, "Named in a task"
    for text in (note.get("note_prefix", ""), note["text"]):
        for match in _ROLES.finditer(text):
            role = "Participant list" if match[1].lower().startswith(("p", "at")) else "Owner list"
            for name in _names(match[2], owner=role == "Owner list"):
                yield name, role
        for match in _REQUEST.finditer(text):
            for name in _names(match[1]):
                yield name, "Named in a request"
    for name in note.get("name_mentions", []):
        if valid_name(name):
            yield name, "Name in notes"
    if vocabulary:
        for text in (note.get("note_prefix", ""), note["text"]):
            for match in vocabulary.finditer(text):
                if match.end() < len(text) and _word(text[match.end()]):
                    continue
                if match.start() and _word(text[match.start() - 1]):
                    continue
                yield match.group(), "Same spelling"


def annotate_people(board, *, writable=False, deferred=None):
    """Operate only on the caller's approved projection, never withheld source material."""
    names = defaultdict(set)
    people = set()
    for person in board["entities"]:
        if person["kind"] != "person":
            continue
        people.add(person["id"])
        for spelling in spellings(person):
            names[key(spelling)].add(person["id"])
        display = person["name"].split(" (", 1)[0].split(" — ", 1)[0]
        names[key(display)].add(person["id"])
    vocabulary = _vocabulary(p for p in board["entities"] if p["kind"] == "person")
    count = linked = covered = set_aside = 0
    deferred = deferred or {}
    for note in board["notes"]:
        attached = set(note["entities"])
        covered += bool(attached & people)
        review = []
        seen = set()
        original = note.get("note_prefix", "") + note["text"]
        labels = list(note.get("name_mentions", []))
        for name, role in candidates(note, vocabulary):
            label = key(name)
            if label in seen:
                continue
            seen.add(label)
            literal = quoted(name, original) or quoted(name, note["title"])
            if role == "Same spelling" and not literal:
                continue
            if literal and name not in labels:
                labels.append(name)
            if names.get(label, set()) & attached:
                linked += 1
                continue
            if label in deferred.get(note["id"], set()):
                set_aside += 1
                continue
            hint = note.get("name_spellings", {}).get(name)
            possible = any(
                similar(label, candidate) or (hint and similar(hint, candidate))
                for candidate in names
            )
            review.append(
                dict(
                    name=name,
                    role=role,
                    possible_match=possible,
                    can_create=writable and literal and not possible,
                    **({"spelling": hint} if hint else {}),
                )
            )
        note["name_mentions"] = labels
        note["people_review"] = review
        count += len(review)
    references = [item for note in board["notes"] for item in note["people_review"]]
    board["people_coverage"] = {
        "notes": len(board["notes"]),
        "notes_with_people": covered,
        "people": len(people),
        "linked": linked,
        "unlinked": count,
        "unlinked_names": len({key(r["name"]) for r in references}),
        "new_names": len({key(r["name"]) for r in references if not r["possible_match"]}),
        "possible_matches": sum(r["possible_match"] for r in references),
        "deferred": set_aside,
        "notes_for_review": sum(bool(n["people_review"]) for n in board["notes"]),
    }


def pending_person(board, command):
    for note in board["notes"]:
        if note["id"] == command["source"]:
            for item in note.get("people_review", []):
                if item["name"] == command["name"] and item["can_create"]:
                    return note
    raise ReviewRequired("Review the latest name and its source before creating a profile.")


def verify_person(board, command, *, expected_id=None):
    return any(
        person["kind"] == "person"
        and (expected_id is None or person["id"] == expected_id)
        and person["name"] == command["name"]
        and any(m["source_id"] == command["source"] for m in person["mentions"])
        for person in board["entities"]
    )
