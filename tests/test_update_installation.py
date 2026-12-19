"""Build two disposable releases and exercise the real installers on each CI platform."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENABLED = (
    os.getenv("GITHUB_ACTIONS") == "true" or os.getenv("MEMORY_PA_TEST_INSTALL") == "1"
)
SCRIPTS = "Scripts" if os.name == "nt" else "bin"
EXE = ".exe" if os.name == "nt" else ""

# The real command, release parsing, hashing, backup, install and verification paths run.
# Only the public endpoints and one verification failure are simulated.
DRIVER = """
import hashlib, json, os, sys
from pathlib import Path
from memory_pa import updates, update_install
from memory_pa.cli import main
dist = Path.cwd() / 'dist'
def wheel(version):
    return dist / updates.wheel_name(version)
def get(url):
    if url.endswith('/release.json'):
        return json.loads((dist / 'release.json').read_text('utf-8'))
    version = '5.1.1' if url.endswith('/latest') else '5.1.0'
    file = wheel(version)
    sha = hashlib.sha256(file.read_bytes()).hexdigest()
    return dict(tag_name='v'+version, draft=False, prerelease=False,
                html_url=updates.PUBLIC_REPO_URL+'/releases/tag/v'+version,
                assets=[dict(name=file.name, state='uploaded', digest='sha256:'+sha,
                             browser_download_url=file.as_uri())])
updates._get = get
updates.wheel_url = lambda v: wheel(v).as_uri()
verify = update_install._verify
def check(installer, selection, info, expected):
    result = verify(installer, selection, info, expected)
    if expected == '5.1.1' and os.environ.get('INJECT_FAILURE'):
        raise ValueError("Simulated failure after installation")
    return result
update_install._verify = check
sys.exit(main(sys.argv[1:]))
"""


@unittest.skipUnless(
    ENABLED, "Set MEMORY_PA_TEST_INSTALL=1 to build and install test wheels"
)
class InstalledUpdates(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(cls.enterClassContext(tempfile.TemporaryDirectory())).resolve()
        cls.uv = shutil.which("uv")
        if not cls.uv:
            raise RuntimeError(
                "Install the test extra to enable uv installation tests."
            )
        code = cls.root / "code"
        dist = cls.root / "dist"
        code.mkdir()
        for folder in ("src/memory_pa", "skills", "schemas", "examples"):
            shutil.copytree(
                ROOT / folder,
                code / folder,
                ignore=shutil.ignore_patterns("__pycache__", "*.pyc"),
            )
        for name in ("README.md", "LICENSE"):
            shutil.copyfile(ROOT / name, code / name)
        manifest = json.loads((ROOT / "release.json").read_text("utf-8"))
        project = (ROOT / "pyproject.toml").read_text("utf-8")
        for tag in ("5.1.0", "5.1.1"):
            (code / "pyproject.toml").write_text(
                project.replace(
                    f'version = "{manifest["version"]}"', f'version = "{tag}"'
                ),
                encoding="utf-8",
            )
            subprocess.run(
                [cls.uv, "build", "--quiet", "--wheel", "--out-dir", dist],
                cwd=code,
                check=True,
                timeout=150,
            )
        manifest.update(
            version="5.1.1", minimum_reader="5.1.1", workspace_change="managed"
        )
        (dist / "release.json").write_text(json.dumps(manifest), encoding="utf-8")

    def exercise(self, installer):
        folder = self.root / installer
        folder.mkdir()
        env = {
            k: v
            for k, v in os.environ.items()
            if not k.upper().startswith(
                (
                    "MEMORY_PA_",
                    "UV_TOOL_",
                    "VIRTUAL_ENV",
                    "PYTHONPATH",
                    "INJECT_FAILURE",
                )
            )
        }
        env.update(
            MEMORY_PA_STORE=str(folder / "my notes"),
            MEMORY_PA_CACHE=str(folder / "cache"),
            MEMORY_PA_CONFIG=str(folder / "config.json"),
            MEMORY_PA_UPDATE_STATE=str(folder / "updates.json"),
            UV_TOOL_DIR=str(folder / "tools"),
            UV_TOOL_BIN_DIR=str(folder / "commands"),
            GIT_ALLOW_PROTOCOL="file",
        )

        def call(*cmd, status=0, **extra):
            run = subprocess.run(
                cmd,
                cwd=self.root,
                capture_output=True,
                text=True,
                env={**env, **extra},
                check=False,
                timeout=200,
            )
            self.assertEqual(run.returncode, status, run.stdout + run.stderr)
            return run.stdout.strip()

        wheel = self.root / "dist/memory_pa-5.1.0-py3-none-any.whl"
        if installer == "uv":
            call(
                self.uv,
                "tool",
                "install",
                "--python",
                sys.executable,
                "memory-pa[s3] @ " + wheel.as_uri(),
            )
            python = folder / "tools/memory-pa" / SCRIPTS / ("python" + EXE)
            cli = folder / "commands" / ("memory-pa" + EXE)
        else:
            call(self.uv, "venv", "--seed", "--python", sys.executable, folder / "env")
            python = folder / "env" / SCRIPTS / ("python" + EXE)
            cli = python.parent / ("memory-pa" + EXE)
            call(self.uv, "pip", "install", "--python", python, wheel)

        def update(*args, **kw):
            return json.loads(
                call(python, "-I", "-c", DRIVER, "update", *args, "--json", **kw)
            )

        def command(*args):
            return json.loads(call(cli, *args, "--json"))

        command("init", "--from", ROOT / "examples/workspace")
        before = command("validate")
        self.assertEqual(before["notes"], 18)
        self.assertTrue(update("check", "--notify")["should_notify"])
        plan = update("preview")
        self.assertEqual(plan["status"], "ready", plan)
        self.assertEqual(plan["installer"], installer)
        failed = update(
            "apply", "--approve", plan["approval"], INJECT_FAILURE="1", status=1
        )
        self.assertIn("Verified the previous", failed["message"])
        self.assertEqual(call(cli, "--version"), "memory-pa 5.1.0")
        self.assertEqual(command("validate"), before)
        approved = update("preview")["approval"]
        result = update("apply", "--approve", approved)
        self.assertEqual(result["status"], "installed")
        self.assertEqual(call(cli, "--version"), "memory-pa 5.1.1")
        self.assertEqual(command("validate"), before)
        self.assertTrue((Path(result["backup"]) / "workspace/AGENTS.md").is_file())
        if installer == "uv":
            call(python, "-I", "-c", "import boto3")
        self.assertEqual(result["upgrade"]["status"], "ready")
        command("upgrade", "--apply", "--if-revision", before["revision"])
        self.assertEqual(command("upgrade")["status"], "current")
        after = command("validate")
        for key in ("workspace_id", "notes", "entities"):
            self.assertEqual(before[key], after[key])
        self.assertNotEqual(before["revision"], after["revision"])
        sync = command("sync", "--read-only", "--rebuild")
        self.assertEqual(sync["revision"], after["revision"])

    def test_uv_tool_with_s3(self):
        self.exercise("uv")

    def test_pip_virtual_environment(self):
        self.exercise("pip")
