# Commands

Use `memory-pa --help` and `memory-pa COMMAND --help` for the full options.

## Explore the Avengers archive

Run `memory-pa demo` to load all 18 fictional notes, open the evidence for Happy Hogan’s menu-card task, and preview JARVIS’s reminder. The demo uses its bundled workspace. [Browse all six topics](../examples/workspace/index.md)

## Open Imprint

Run `memory-pa imprint --demo` for a temporary, read-only tour or `memory-pa imprint` to open a validated private workspace. Use `memory-pa sync --status` for cached status, `memory-pa sync --read-only` to check the store without publishing the queue, and `memory-pa service start` or `stop` for an optional local process. See [Imprint](imprint.md) for how changes arrive, what is saved and how to handle conflicts.

## Update memory-pa

Install the tool on each computer, then upgrade the shared workspace once. v0.2.1 keeps the existing Markdown, JSON and workspace ID. Coordinate with other agents and importers before applying the managed files. Readers through v0.1.6 cannot open an Imprint workspace.

### Find out when a release is available

From v0.2.1, the installed skill and stock workspace guides tell agents to check during an interactive memory request. The agent answers the user first and asks once per stable version. Imprint checks while open. When both are closed, nothing runs. A new private repo needs no public upstream remote, webhook or access token. Workspaces created with v0.1.x or v0.2.0 need the [one-time upgrade](#1-check-and-back-up-the-current-workspace) below, including updated agent guidance.

| Command | Result |
| --- | --- |
| `memory-pa update check --json` | Show the current status. Leave the agent reminder available. |
| `memory-pa update check --notify --json` | Claim a reminder once for an interactive agent. Only prompt when `should_notify` is true. |
| `memory-pa update check --refresh --json` | Request fresh release metadata. |
| `memory-pa update snooze VERSION --days 7 --json` | Ask again after seven days of elapsed time, on the next interactive check. |
| `memory-pa update dismiss VERSION --json` | Skip only this release. A newer version is eligible immediately on discovery. |

Use the numeric `latest` value for `VERSION`. Refresh and preview can still inspect a skipped release. Release discovery checks the public GitHub Releases API and reads `release.json` from the public version tag for a newer release. GitHub receives a normal public web request, including your IP address. The checker never opens your memory or sends workspace details. No analytics or account sign-in are required. Release highlights are for display only.

The installed version, public release metadata and reminder choices live in `~/.memory-pa/updates.json`. A regular private file selected with `MEMORY_PA_UPDATE_STATE` overrides this path. The agent and portal should use the same path. Successful and failed checks are cached for 24 hours per installed version. Set `MEMORY_PA_NO_UPDATE_CHECK=1` in the agent and service environments to disable checks, including explicit refreshes. Restart an existing portal after changing its environment. Offline or disabled checks never block memory work.

### Review and install a future release

Use the same environment, location, profile and branch throughout. Check `memory-pa config --json`, `memory-pa validate --json` and `memory-pa sync --status --json`. Resolve pending edits. Note a source to reopen and the current workspace ID and counts. Stop the local portal before applying.

```sh
memory-pa update preview --json
```

Review the highlights, version, minimum reader, installer, selected workspace revision and backup directory with the user. A preview contacts the provider but does not change the workspace. A `blocked` result means the service or pending edits need attention. For `manual`, resolve incompatible adapters, unsupported Python, a migration or missing release metadata with the release maintainer before using the original installer. Never substitute another workspace. For a `ready` result, use the exact `approval` value only with explicit installation approval.

```sh
memory-pa update apply --approve TOKEN --json
```

On Windows, use `python -m memory_pa update apply --approve TOKEN --json` with the interpreter from the previewed environment so the console launcher can be replaced. The updater supports a standalone `uv tool` installation, including the S3 extra, and a dedicated pip virtual environment. Use the manual procedure for editable installs, system packages, customized tool environments or adapters without verified backup support.

Apply refreshes the release and rechecks the selected workspace. A changed release, digest or revision invalidates approval. Both the target and previous wheels are checked against GitHub release SHA-256 digests. Backups live under `backups` beside the preferences file. Each folder holds the two wheels, the selected revision and a verified export under `workspace` or a private adapter backup. Keep these folders private. They can contain full copies of your notes. Verify the reported version, store, counts and revision. Read `memory-pa skill` from the new installation. Follow [step 3](#3-review-and-apply-the-workspace-change) for the separate workspace review.

If installation or verification fails, the updater attempts to reinstall and verify the prior package. It never resets a shared branch. Review the result before retrying. An interrupted process or failed rollback may require manual recovery. Retain custom settings, credentials and extra dependencies separately.

### One-time or manual upgrade

### 1. Check and back up the current workspace

Read the [latest stable release notes](https://github.com/anuj-pm-irl/memory-pa/releases/latest). Use the same account, store flags, Git branch and AWS profile as the existing agent throughout. A new empty store is a different workspace.

```sh
memory-pa --version
memory-pa config --json
memory-pa validate --json
```

On v0.1.0, omit `config` and record the existing flags or environment instead. Keep the workspace ID, revision, note and entity counts, and the path to one known note on the user's computer. If the installed version already supports Imprint, check `memory-pa sync --status --json` for pending edits. Resolve them, stop the running service with `memory-pa service stop` if needed, and close any foreground session.

For a standard workspace, run `memory-pa export NEW_PRIVATE_FOLDER --json` with the working CLI. Choose a new private folder outside the code checkout. Confirm the exported revision matches the validated one. Keep custom instructions, local settings and plugin configuration private. For an adapter with its own format, follow its backup procedure instead.

### 2. Install the release

Use the original environment and installer. For a folder or private Git, repeat the `uv` install with the new tag.

```sh
uv tool install --python 3.11 "git+https://github.com/anuj-pm-irl/memory-pa.git@v0.2.1"
```

For S3, keep the extra.

```sh
uv tool install --python 3.11 "memory-pa[s3] @ git+https://github.com/anuj-pm-irl/memory-pa.git@v0.2.1"
```

For a `pip` installation, use the existing virtual environment and `python -m pip install --upgrade "git+https://github.com/anuj-pm-irl/memory-pa.git@v0.2.1"`. Use the named `memory-pa[s3] @ git+…` form above for S3. Keep adapter dependencies compatible. Use `uv tool dir --bin` to locate the executable if the shell still finds another version.

Run `memory-pa --version`, `memory-pa config --json` and `memory-pa validate --json` again. Check the installed version, store, branch, profile, workspace ID, note count and entity count. Stop on an unexpected change. An agent can now read `memory-pa skill`, or `memory-pa skill --json` for the version and complete guide. If the agent loads a separate copy of `SKILL.md`, compare it with the new guide and preserve local edits.

### 3. Review and apply the workspace change

```sh
memory-pa upgrade --json
```

For `ready`, review the proposed files with the user. For any `custom_guides`, compare the reminder section of `memory-pa skill` and ask before merging it by hand. A custom file is never overwritten by a managed upgrade. The upgrade adds the managed `imprint/` bundle and updates missing or known stock guides. It preserves custom guides. A private Git workspace receives a commit on the selected branch. With authorization, replace `REVISION` with the exact revision from that preview and apply it. Skip the apply command when the preview reports `current`.

```sh
memory-pa upgrade --apply --if-revision REVISION --json
memory-pa validate --json
memory-pa upgrade --json
memory-pa sync --rebuild --read-only --json
```

If the store changes during review, inspect the new revision and repeat the preview. Refresh private Git checkouts without overwriting local changes. Confirm the same workspace ID and counts, `current` status, and a live index on the validated revision. Use `memory-pa show NOTE_PATH --section source-text` to reopen the known note. Reopen `memory-pa imprint` on the user's machine.

**Recovery.** If verification fails before applying changes, reinstall the earlier tag in the same environment and verify the original store. After applying, use the working release to inspect the current revision. To use an older reader, restore the pre-upgrade export into a separate empty destination with the old version and `memory-pa --store NEW_DESTINATION init --from BACKUP_FOLDER`. Keep later edits available for reconciliation. Never reset a shared branch or discard pending edits to recover. [Imprint upgrade details](imprint.md#upgrade-a-private-workspace)

## Save a note from a file

1. Run `memory-pa --store "~/Memory PA" init --remember` once to use that folder. Run `memory-pa config` any time to check where your notes go. See [storage setup](storage.md) for private GitHub and S3.
2. Put some text you want to save in `my-note.txt`. To follow the Avengers example, use the [original breakfast note](../benchmarks/stark-archive/notes/field-kitchen/breakfast-in-a-blackout.md). Run the command below to preview the note. Use a short topic with lowercase letters and hyphens. Add `--date YYYY-MM-DD` when you know the date the note is about.

   ```sh
   memory-pa add --file my-note.txt --title "Breakfast in a blackout" --topic field-kitchen --date 2032-06-07
   ```

3. Check the note and the paths shown in the preview. Copy the `--apply` option and its token from the output, then add them to the same command. The token ties the save to the same input and workspace revision.
4. Search for a word you remember and open a result.

   ```sh
   memory-pa search "menu cards"
   memory-pa show topics/field-kitchen/breakfast-in-a-blackout-2032-06-07.md --section source-text
   memory-pa show topics/field-kitchen/_summary.md
   ```

Use `--file -` to read pasted text from standard input. Use `--proposal path.json` or `--proposal -` for a structured note with decisions, actions, and entities. Pass the same input to both the preview and the save.

## Work with an agent or script

Open the workspace folder or private Git checkout in your agent and use its root `AGENTS.md`. It describes the workflow shared by agents and scripts.

Use `memory-pa add --proposal - --json` for a preview, then repeat with `--apply APPLY_TOKEN`. A `ready` response contains the token, the note path, and the paths that will change. A `saved` or `duplicate` response gives the note path and source ID. Search returns records with `note`, `section`, `source_id`, `date`, `title`, and `text`.

`memory-pa show` accepts a workspace-relative file, note path, source ID, or entity ID. Use `--section` for a portion of a note or `--json` for a JSON wrapper. `memory-pa validate` checks the current workspace. `memory-pa export NEW_DIRECTORY` copies it as Markdown and JSON.

Run `memory-pa schema proposal` to read the exact installed proposal format. `memory-pa schema workspace` prints the workspace schema.

Use `memory-pa connect pocket --check --json` or `memory-pa connect granola --check --json` to check API access after entering a key or setting a job secret. It returns the provider and `verified` on success. To enter a new key, run `memory-pa connect pocket` or `memory-pa connect granola` in your own terminal. [Connection setup](note-takers.md)

Exit code `0` means the command succeeded, including an already-saved note. `1` means invalid input, access trouble, or another operation error. `2` means a command syntax error. `3` means a stale revision or a note or identity that needs review. `4` means the adapter could not confirm the write. Run another preview after a `3` or a `4`. It will show an existing note if the write already landed.

## Explore a memory board

Run `memory-pa board --output ~/memory-board.html` and open the file in a browser. The map groups entities that appear in the same memories. Drag or scroll to pan, then pinch or use the zoom controls to change scale. Hover over a marker to preview a fact. Select it to see its dated facts and cited notes. Each marker you explore earns 10 XP for the session. People and companies use initials with visual cues from recorded projects or topics when available. The fictional demo has individual illustrated emblems.

Select a fact’s source title to read its saved summary, decisions, and action items. **Raw text** opens the complete source text saved in the workspace. The reader’s **Facts** tab groups recorded facts by entity. Select a trail, or use an entity’s **Links** tab, to read the memories shared by two markers.

Use **Field guide → Memories** to browse every note, including notes with no entities. Search includes names, facts, summaries, decisions, actions, and raw text.

The HTML contains a local snapshot of the selected workspace, including its source notes. Choose a new filename for each export. Add `--demo` to explore the fictional Avengers archive.

For a reviewed snapshot from an existing adapter, use
`memory-pa board --snapshot PRIVATE_SNAPSHOT.json --output PRIVATE_BOARD.html`.
The input must provide notes, entities and action heads. Keep both files private.
For automatic refresh and task writeback, use [Imprint](imprint.md).
