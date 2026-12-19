# Imprint

Imprint opens your selected memory-pa workspace as a map, a reading view and a task list. It runs on your computer. The public package supplies the app, and your chosen store holds your notes and current task state.

## Try the demo

With v0.2.0 or later installed, run `memory-pa imprint --demo`. This opens the fictional archive in a temporary read-only workspace without using saved store settings or credentials. Try **People → Happy Hogan → Facts**, then open a cited note. Stop the demo with Ctrl+C.

## Open your own memory

For a new workspace, follow [storage setup](storage.md). The `init` command installs the app alongside the workspace guidance. For an existing store, [preview the upgrade](#upgrade-a-private-workspace) first.

Run these commands in the same environment as the agent that saves your notes.

```sh
memory-pa config --json
memory-pa validate --json
memory-pa imprint
```

Check the destination, branch and workspace ID. If using explicit settings, put the same flags before each command, as in `memory-pa --store git+ssh://git@example.org/team/notes.git --git-branch review imprint --read-only`.

The browser opens through a private launcher on this device. `--no-browser` prints its path. Keep the terminal running while using the portal. Ctrl+C stops a foreground session. To use an existing session, run `memory-pa imprint` again.

If the portal offers **Unlock with Mac**, match the number on the page to the number in the system prompt before approving. If you see a sign-in command instead, run it from the environment you used to select the workspace. The managed app template in the repository contains no notes.

## Explore your memory

Start on **Topics**. Select a topic to see the people, projects and meetings that appear there. Select the note count to read the topic’s notes. Choose **Connections** from the overview to explore the full archive. The center marker opens that view too.

- Drag or scroll to pan. Pinch, use the zoom controls or press **+** and **−** to change scale. The frame button resets the view.
- Overview lines group topics and references. In Connections, solid lines show recorded links and dotted lines show shared notes. Open a line for sources. A mention or an introduction request alone doesn’t establish an affiliation.
- When a marker has many neighbors, page through them or choose **Show all**. Each page mixes kinds of markers. Notes without a verified connection remain accessible in search.
- Use **Command/Ctrl+K** or **/** for search. Choose a scope or search across names, facts, notes and tasks. The arrow keys and Enter open a result. Press Escape to step back.

[See the connections map](media/imprint-map.png) · [Open a person’s facts](media/imprint-person.png) · [Read the original passage](media/imprint-source.png)

The tools on the right open one view at a time. On narrow screens, close the sheet to return to your place on the map.

- **Latest** starts with up to five recent notes. Mark each as read, open a decision or linked task, or try quick recall. Use **All notes** for the full feed, date range and topic filters. The reader includes summaries, facts, current tasks, actions as recorded and raw text where available.
- **People** and **Projects** show matching profiles first, then passages from notes. Projects includes companies. Search in either view also reads the saved summary, facts and original text. Open a passage to see the matching words. A profile can show other name matches separately from its linked history.
- Try either order for two-part names. Search tolerates punctuation, repeated spaces and Latin accents. It can follow a recorded spelling in another script. A partial title or an unresolved identity question is labelled separately. Neither creates a link.
- A private adapter can supply a **Mentions** list of names quoted in reviewed notes. A name there can belong to more than one person. Where the adapter reports incomplete coverage, check **Synced** to see how many notes and profiles are available. An empty result offers the same coverage check.
- **To-dos** keeps possible commitments in **Review** separate from accepted tasks. Select a circle to complete a task or reopen it. Expand a row for other actions and source notes. Confirm each change. Undo records another update and retains history.
- **Capture** or **Command/Ctrl+Enter** opens a draft. A workspace can support tasks, notes or both. Agents can add structured proposals through [the normal capture workflow](commands.md#work-with-an-agent-or-script).
- **Timeline** steps through dated memories. **Discover** tracks visited markers and finds paths between them. Unresolved questions and commitments in this view refer to the original notes.
- The **sync indicator** opens current status, coverage, recent changes and pending edits. A backend can report excluded records without sending their contents to the browser.

Read-only sessions disable workspace edits, queue publication and dismissal. Stars, discovery progress and reading position stay on this computer. Changing a task never sends messages, edits an external recording or executes the task itself.

### Find a missing person

Open **People → Review**. New names appear first. Expand a name to inspect its source. If the name is clear, choose **Create profile**, check the note and confirm. The profile cites just that note. The original text stays intact. **Compare profiles** shows existing candidates when a name could refer to someone already saved. Use your agent to confirm identity before connecting records.

Run `memory-pa people --json` for the same source-by-source list and the revision it describes. A reference counts one spelling per note. An unlinked reference can be another mention of an existing person. The checks cover structured roles, known spellings in the original and approved inventories supplied by adapters. They cannot discover every new name in free speech. Full-text search remains available independently of people coverage.

## How a change arrives

| Source | What triggers a refresh |
| --- | --- |
| Local memory-pa folder | Its committed head changes. The default check interval is one second. |
| Private Git | A commit reaches the selected remote branch. Local uncommitted edits are invisible. The default check interval is 20 seconds. |
| Private S3 | The workspace head changes. The default check interval is 20 seconds. |
| Note taker, email, chat or another agent | Your authorized importer or agent saves a validated record into the same store. Imprint then follows that store's rules. |
| Installed adapter | Its revision probe changes, or a full read runs when it has no probe. |

A local CLI save also signals a running session that shares its cache. An idle browser checks the local service about every 1.5 seconds. Network and validation time add to these intervals. Use **Sync now** to check immediately. The app has no independent inbox subscriptions, recording credentials or provider schedules.

An unchanged revision requires only a head check after initial validation. A new revision is read and validated as a whole. The local index updates changed records and drops removed ones. A tab one revision behind receives the changes and ordering. Older tabs receive a fresh copy. The portal keeps the camera position, filters and capture draft in the current tab.

Each device has its own index and runs its own session. Two computers pointed at the same private store see published changes through that store. The server listens on the loopback interface only. It does not expose a site for a phone or other devices to access over the network.

## How an edit is saved

The portal validates the requested action and the revision you saw. In a standard workspace a status change appends a source record with the same action ID and a link to the previous source. The topic summary and action history are saved together through the store's conditional write. The app checks the returned revision and the recorded operation before reporting success. Original source text remains unchanged.

| What you see | What to do |
| --- | --- |
| Offline | Browse the last validated copy. Confirm **Queue edit** to store a request locally. Reconnection applies it only if its base revision still matches. |
| Disconnected | The local browser session is unreachable. Reopen the portal. New edits require the local service. |
| Changed elsewhere | Review the current task, dismiss the old request and submit a new edit if still needed. |
| Save unconfirmed | Inspect the store and task history before dismissing. A possibly committed operation is never automatically replayed. |
| Check store | Verify the workspace identity, validation result, version and source permissions. A blocked workspace requires fresh validation. |

Discarding a queued request removes that request from this device. It cannot reverse a committed change. The local queue survives a restart and an index rebuild. A normal sync can send queued changes. Use `--read-only` to inspect without publishing.

## Optional background session

```sh
memory-pa service start
memory-pa service status
memory-pa imprint
memory-pa sync --status --json
memory-pa service stop
```

This starts a local process for the selected store. There is no login item or automatic restart. Use `--interval 30` on startup to change the provider check interval. Stop the existing service before changing its port, mode or interval. Git and S3 checks use your normal local credentials and can incur provider requests.

`memory-pa sync --status` reads cached information only. `memory-pa sync` checks the provider once. `memory-pa sync --rebuild --read-only` validates and recreates the indexed records while keeping device preferences and pending requests. Stop the service before maintenance.

## Release reminders

While you use an authenticated portal, a small update icon appears on the right when a newer stable release is available. Open **What’s new** there or through **Memory sync**. Choose **Copy request for agent** and paste it into your agent chat to review compatibility and the proposed changes. Copying sends nothing and leaves the app and workspace unchanged.

**Remind me in a week** and **Skip this version** also apply to your agent on this computer. Opening Imprint never consumes your agent’s first reminder. The demo and exported boards do not check for releases. If GitHub is unavailable, the portal keeps working. See [release checks and opt-out](commands.md#update-memory-pa).

## Upgrade a private workspace

1. Check the current store, branch, version and workspace ID. Resolve pending edits, stop the service and make a private backup using the working version. If testing on Git, use a branch created from the intended workspace revision. An empty branch creates a separate workspace.
2. Install the chosen Imprint-enabled build on each runner using the same storage extras. The v0.1.6 release cannot read the new bundle. See [update instructions](commands.md#update-memory-pa).
3. Run `memory-pa upgrade --json` and review its file list and revision. For the standard store, the managed files are `imprint/app.html`, `imprint/manifest.json` and `imprint/readme.md`. The upgrade can add missing guidance or update the exact previous stock guide. User-authored guidance is preserved.
4. After approval, run `memory-pa upgrade --apply --if-revision REVISION --json` with the preview revision. A Git upgrade writes one commit to the selected branch when changes are needed. If the store changed, repeat the preview.
5. Check `memory-pa validate --json` for the same workspace ID. Repeat the preview to confirm it reports `current`. Run `memory-pa sync --rebuild --read-only`, then reopen Imprint. Pull the updated branch into any agent checkouts.

An incomplete or modified bundle requires review. The CLI rejects a downgrade to an older bundle. Restore a pre-upgrade backup into a separate destination if you need the previous reader. Keep later edits available for reconciliation.

## Private files and trust

The versioned app template contains no workspace records. Opening it directly shows launch instructions. The service runs code from the installed package and checks the workspace manifest. The manifest detects file changes. Its digests cannot establish who authored a file. Install code and adapters only from sources you trust.

The default cache under `~/.memory-pa/imprint` is separated by store, branch and profile. Set `MEMORY_PA_CACHE` to choose another private directory. The index contains readable note text, pending changes, preferences and counts. The launcher and service control file grant session access. Keep them outside shared folders and Git. Stop the service, account for unsent edits and remove the matching local cache when retiring a device.

An exported [standalone board](commands.md#explore-a-memory-board) contains private snapshot data. It cannot refresh the workspace or write back changes.

## Integrate another source

In a projected snapshot, include all permitted name variants in each entity’s `aliases` string array. Use `mentions[].source_id` to identify the actual note. Optional `name_mentions` on a note are literal spellings in that note. A reviewed `supplements` entry has a unique source `id`, a short `label`, and permitted `text` for the reader. Keep these out of the original transcription. Omit withheld sources and any aliases, facts or connections that depend on them. Imprint rebuilds the in-memory search index on each new snapshot.

For a new input, prefer a normal [proposal](format.md#proposals) with stable provider, account and record IDs. The importer controls authorization, privacy review, deduplication and when to fetch. Keep unsupported or ambiguous evidence out of the published view.

A store that uses the standard format can implement the [storage adapter](storage.md) interface. An optional `tip()` returns the current revision cheaply. Without it Imprint reads on every check.

A workspace with an existing schema can install a separate Python package registered under the `memory_pa.imprint_backends` entry point group. The entry point name is a distinct URL scheme. It receives the selected store, branch and profile. The built-in schemes are reserved. The portal never installs an adapter out of a data repository.

Implement the [backend protocol](../src/memory_pa/imprint/backend.py). Return a validated projection with stable workspace and document IDs, a revision that changes with the view, approved source links and the supported capture types. Apply changes conditionally against that revision, verify the affected records and return the written revision. Raise `Conflict` on a concurrent change, `Unavailable` on a temporary read failure and `UncertainWrite` when a commit might have succeeded. Optional hooks include `verify(view, command)`, `validate()` and `upgrade(apply=..., if_revision=...)`. A private adapter owns its format, workflow checks and privacy policy.

## Optional Mac sign-in

A Mac with Apple’s command line developer tools can authenticate you directly from the portal. From the trusted [v0.2.1 checkout](https://github.com/anuj-pm-irl/memory-pa/tree/v0.2.1), compile the included helper. This example uses the active Command Line Tools SDK when available and otherwise lets Xcode select its SDK. It leaves your system-wide developer settings unchanged.

```sh
(
  set -eu
  umask 077
  mkdir -p "$HOME/.memory-pa"
  sdk="$(xcode-select --print-path)/SDKs/MacOSX.sdk"
  if [ -d "$sdk" ]; then
    export SDKROOT="$sdk"
  fi
  clang -fobjc-arc -framework Foundation -framework LocalAuthentication \
    src/memory_pa/imprint/unlock.m -o "$HOME/.memory-pa/Unlock"
  "$HOME/.memory-pa/Unlock" check
)
```

After the check succeeds, set the helper path in the environment that starts Imprint. If a service is already running, resolve pending edits and stop it before restarting.

```sh
export MEMORY_PA_MAC_UNLOCK="$HOME/.memory-pa/Unlock"
memory-pa service start --json
```

If the linker reports an unknown architecture, verify the selected compiler and SDK are compatible. You can still open the portal through `memory-pa imprint` without the optional helper.

Open the displayed loopback URL and choose **Unlock with Mac**. Approve the system prompt only when the six digits match the page. macOS handles authentication. The portal receives the result. A cancelled or expired request requires a fresh attempt. Stop the service to end the session. Keep the helper in a directory only you can modify.
