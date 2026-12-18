"""A data-free, versioned UI bundle. Never evaluate code from a memory store."""

from functools import lru_cache
from importlib.metadata import version
from importlib.resources import files

from packaging.version import InvalidVersion, Version

from ..errors import MemoryPAError
from ..files import digest, json_bytes, parse_json

MANIFEST = "imprint/manifest.json"
APP = "imprint/app.html"
README = "imprint/readme.md"
MANAGED = frozenset({MANIFEST, APP, README})
GUIDE = b"""# Imprint

Use the same store and branch as your agent. Run `memory-pa config --json`
to verify the selection, then `memory-pa imprint` to open your private map.
Use `memory-pa sync --status` to check the local index. The browser connects
only to a service on this computer. Never share the launcher or session.

The app template contains no notes. The installed runtime supplies the current
validated snapshot and handles writes. Keep custom workflows outside these
managed files. Preview upgrades with `memory-pa upgrade --json` before applying.
"""


@lru_cache
def template() -> str:
    package = files("memory_pa")
    html = package.joinpath("board.html").read_text(encoding="utf-8")
    for name in (
        "board.css",
        "markers.js",
        "map.js",
        "reader.js",
        "guide.js",
        "imprint.js",
        "live.css",
        "live.js",
    ):
        content = package.joinpath("atlas", name).read_text(encoding="utf-8")
        html = html.replace(f"__INLINE_{name}__", content)
    return html


def bundle() -> dict[str, bytes]:
    blank = '{"demo":false,"template":true,"notes":[],"entities":[],"action_heads":{}}'
    # Keep all app scripts inert in a file opened directly from the store.
    # The installed service supplies the live, validated version.
    intro = """<body>
  <main class="template-help">
    <h1>Imprint</h1>
    <p>Select your private workspace and run this command on your computer.</p>
    <code>memory-pa imprint</code>
    <p>This template contains no notes. The installed app connects to your workspace.</p>
  </main>
  <template id="imprint-runtime">"""
    shell = template().replace("__BOARD_DATA__", blank)
    shell = shell.replace("<title>Ember · Memory atlas</title>", "<title>Imprint</title>")
    shell = shell.replace("<body>", intro, 1).replace("</body>", "</template></body>", 1)
    assets = {APP: shell.encode(), README: GUIDE}
    return {
        **assets,
        MANIFEST: json_bytes(
            {
                "format": 1,
                "product": "memory-pa",
                "version": version("memory-pa"),
                "sha256": {name: digest(content) for name, content in assets.items()},
            }
        ),
    }


def installed(tree) -> bool:
    """Recognize existing bundles but never let their contents become server code."""
    present = MANAGED.intersection(tree)
    if not present:
        return False
    if present != MANAGED:
        raise MemoryPAError(
            "Incomplete Imprint bundle. Restore the managed files before upgrading."
        )
    manifest = parse_json(tree[MANIFEST], MANIFEST)
    if (
        not isinstance(manifest, dict)
        or manifest.get("product") != "memory-pa"
        or manifest.get("format") != 1
        or not isinstance(manifest.get("version"), str)
        or manifest.get("sha256") != {p: digest(tree[p]) for p in (APP, README)}
    ):
        raise MemoryPAError("Review modified Imprint files before continuing.")
    return True


def with_imprint(tree):
    if installed(tree):
        current = parse_json(tree[MANIFEST], MANIFEST)
        try:
            newer = Version(current["version"]) > Version(version("memory-pa"))
        except InvalidVersion as exc:
            raise MemoryPAError("Invalid Imprint version. Check the workspace manifest.") from exc
        if newer:
            raise MemoryPAError(
                "This workspace has a newer Imprint bundle. Update memory-pa first."
            )
    return {**tree, **bundle()}
