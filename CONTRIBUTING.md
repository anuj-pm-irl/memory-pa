# Contributing

After installing this checkout, try `memory-pa demo`. It opens the [complete fictional Avengers workspace](examples/workspace/index.md) without using your configured store. If you're reporting a bug, describe the behavior using made-up notes and test credentials. This project uses fictional fixtures for examples, tests, screenshots, and release artifacts.

For development, use Python 3.11 or newer and Git.

```sh
python -m pip install -e '.[test]'
python -m unittest discover -s tests -v
```

Try the [Imprint portal](docs/imprint.md) with `memory-pa imprint --demo`. The optional browser test needs Node.js and Playwright with Chromium. Install these in an isolated tools directory and make the Playwright module available to Node, then run `node tests/imprint_browser.cjs` with the development `memory-pa` executable on PATH. It creates a disposable Git remote, cache and browser profile. No saved store is used. With the corresponding Playwright browsers installed, set `IMPRINT_TEST_BROWSER=webkit` or `IMPRINT_TEST_BROWSER=firefox` to check a second engine.

Run `node tests/imprint_updates.cjs` for a fictional future release. An optional output directory captures screenshots. Run `MEMORY_PA_TEST_INSTALL=1 python -m unittest discover -s tests -p test_update_installation.py -v` to exercise isolated pip and uv installs, rollback and workspace upgrades. This downloads build dependencies and runs automatically in the existing GitHub Actions test job. The simulated release service uses only local wheel files.

For each release, update `release.json` alongside `pyproject.toml`. Use a stable numeric version and plain-language highlights, identify the minimum Python and reader versions, and classify the workspace change as `none`, `managed` or `migration`. Publish the matching universal wheel with the stable GitHub release. The checker accepts only the canonical release asset with a SHA-256 digest. A migration needs manual review.

The test extra enables S3 tests using the AWS SDK and an emulator. To run the same tests against an AWS test prefix, set `MEMORY_PA_TEST_S3` to a private `s3://bucket/prefix` and use credentials that can read and write under it. Tests create unique subprefixes containing fictional data. The bucket owner controls their cleanup.

Build and test both the wheel and source distribution before a release. Review the exact tracked tree, history, and release files using synthetic demo output. Check that personal workspaces and credentials live outside the code checkout.
