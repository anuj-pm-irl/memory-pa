# memory-pa

**Give your agents a shared memory you can open, check and edit.** Save a meeting once. In a new chat, ask who took an action, open the original passage and mark the task done. The next agent sees the update in the same workspace.

[Set up in chat](#start-in-chat) · [Upgrade an existing workspace](#update-in-chat) · [Explore Imprint](docs/imprint.md) · [Release notes](https://github.com/anuj-pm-irl/memory-pa/releases/tag/v0.2.1)

<img src="docs/media/imprint-person.png" width="900" alt="Imprint shows Happy Hogan connected to Sam Wilson and the Field Kitchen. His profile lists three dated facts, each linked to its original note.">

*The fictional Stark Archive in Imprint. Choose a fact to open the [original text](docs/media/imprint-source.png) or follow a line to see why two records are connected.*

## What’s new in v0.2.1

**Your agent can ask when an update is available.** Keep using your own private repo, local folder or S3 workspace. On the first memory request of a chat, an agent following the new guide checks for a stable release. It answers your question first, then offers a review, a reminder in a week, or a way to skip that version.

**Already using v0.1.x or v0.2.0?** [Send this one-time upgrade request](#update-in-chat) on each computer and refresh the shared guidance once. Older installations have no release checker. If you customized your instructions, the agent can merge just the reminder with your approval.

<img src="docs/media/imprint-updates.png" width="760" alt="Imprint’s What’s new sheet shows a version comparison, highlights and controls to copy a review request, snooze or skip.">

*Illustrative future release using fictional data. Open the small update icon on the right of Imprint for a summary and a request you can paste into your agent chat.*

- **You decide twice.** Review the tool update first. Review the exact workspace files before a private Git commit or any other store write. The installer verifies a private backup and rechecks the selected workspace.
- **Checks stay quiet.** One automatic check per day on this device while in use. The public release request contains no notes, repository address or workspace ID. No background job is required. [Controls, privacy and recovery](docs/commands.md#update-memory-pa)

## Imprint in v0.2.0

| In Imprint | What you can do |
| --- | --- |
| [Interactive map](docs/media/imprint-map.png) | Zoom from topics into people and projects. Open a link to distinguish a recorded relationship from two names in the same note. |
| [Latest](docs/media/imprint-latest.png) | Catch up on five recent notes, expand decisions and tasks, or try a short recall exercise. Open **All notes** for the full history. |
| [To-dos](docs/media/imprint-tasks.png) | Open the source, review a change and [save it to memory](docs/media/imprint-confirm.png). Your agent sees the updated status. The original passage stays intact. |
| [People](docs/imprint.md#explore-your-memory) | Search names, saved spellings and original text, even when a profile is missing. Check **People → Review** before creating a cited profile. |
| [Live updates](docs/imprint.md) | Imprint checks your local folder, private Git branch or S3 store while it runs. Review pending edits and sync issues from the status button. |

**For agents** · `memory-pa skill` prints the instructions for the installed version. `memory-pa people --json` lists name coverage and unresolved mentions. Use `expected_people` on import to check the names you found in the source. [Capture workflow](docs/note-takers.md) · [Upgrade instructions](docs/commands.md#update-memory-pa)

Agents through v0.1.6 cannot read the Imprint bundle. Coordinate the update on every computer that shares the workspace.

## Start in chat

Open Codex, Claude Code, or Google Antigravity. **Copy this one message into chat.**

```text
Set up memory-pa with me. Start by asking where I want my notes to live.
Guide me one step at a time and do the setup I approve.
Follow the setup skill in https://github.com/anuj-pm-irl/memory-pa
```

1. **Choose where to keep your notes.** Pick a folder on your computer, private GitHub, or private S3. A folder on your computer is the easiest place to start.
2. **Let your assistant set it up.** Say yes to the steps you want it to do.
3. **Try the Avengers example.** Say **“Run the demo with me.”** It finds Happy’s assignment in the archive and previews the message JARVIS would send.

If you need to sign in, your assistant will pause so you can do it yourself. If you need an API key, it will guide you to a hidden prompt in your own terminal. Close the screen showing the key and say **“Done.”**

## Save your first note

Say **“Remember this”** and tell your assistant what to save. It will show you what it plans to keep. Say **“Yes, save it”** if it looks right. When you ask about it later, you can say **“Show me the note you used.”**

Already use a note taker? Say **“Help me connect Pocket and try one note.”** You can do the same with Granola or Plaud. [Note taker setup](docs/note-takers.md) · [Set up a routine](docs/note-takers.md#make-it-a-routine)

## Open Imprint

Try the fictional archive in a read-only session, then open your own workspace.

```sh
memory-pa imprint --demo
# Stop the demo with Ctrl+C.
memory-pa imprint
```

Imprint opens in your browser through a private service on your computer. On a Mac you can also [enable device sign-in](docs/imprint.md#optional-mac-sign-in). The app comes with each new workspace. Keep notes in a local folder, a private Git repository or S3. Connected note takers need an authorized importer to bring in new material.

| Catch up on a decision | Follow through on a task |
| --- | --- |
| [![Latest shows the Field Kitchen decision and its linked task.](docs/media/imprint-latest.png)](docs/media/imprint-latest.png) | [![To-dos shows the owner, source, date and available actions for the juice delivery.](docs/media/imprint-tasks.png)](docs/media/imprint-tasks.png) |

*Screenshots use a writable, isolated copy of the 18 fictional notes. The read-only demo hides write controls.*

## From memory to action

On June 19, Tony asks who is bringing the menu cards. The agent can cite [Happy’s June 7 assignment](examples/workspace/topics/field-kitchen/breakfast-in-a-blackout-2032-06-07.md#source-text). A [June 20 note](examples/workspace/topics/field-kitchen/the-card-in-the-red-sleeve-2032-06-20.md#action-items) closes the same task. Both records stay available.

Completing a task updates memory. Sending a reminder takes separate authorization and a connected messaging tool. The [fictional demo](examples/workspace/index.md) previews the reminder.

[See the example comic](docs/media/README.md) · [How the map is built](docs/format.md#how-the-memory-map-is-built) · [Browse the source notes](examples/workspace/index.md)

## Recall benchmarks

- **88.4% answer accuracy (442/500)** in a model-graded LongMemEval-S run with Codex and memory-pa. The agent opened and cited at least one expected source on **99.1% of answerable questions (466/470)**. [Method and results](docs/benchmarks.md)
- **80.6% top-five hit rate (29/36)** for local search on answerable Stark Archive queries. A hit means a supporting note appeared among the first five results. [Stark Archive benchmark](benchmarks/stark-archive/README.md#benchmark-results)

## Update in chat

Paste this into the agent that already works with your memory.

```text
Review the latest stable memory-pa release for my existing workspace.
Check the store, branch and ID. Ask before installing, back up my memory,
then show me any workspace changes and ask before writing them.
Keep my notes and workflows. Check that my agent will offer future updates.
Verify a known note, check sync and reopen Imprint when done.
Follow https://github.com/anuj-pm-irl/memory-pa/blob/main/skills/memory-pa/SKILL.md#update-memory-pa
```

The agent updates the installed tool, then previews the change to your existing workspace. For Git, applying that change adds a commit to the selected private branch. [Update in Terminal](docs/commands.md#update-memory-pa) · [Recovery](docs/imprint.md#upgrade-a-private-workspace)

<details>
<summary>Set up in Terminal</summary>

Install [uv](https://docs.astral.sh/uv/getting-started/installation/) and [Git](https://git-scm.com/install), then run these in Terminal or PowerShell.

```sh
uv tool install --python 3.11 "git+https://github.com/anuj-pm-irl/memory-pa.git@v0.2.1"
memory-pa demo
memory-pa --store "~/Memory PA" init --remember
```

Replace `~/Memory PA` with the folder you want. If your terminal can’t find `memory-pa`, run `uv tool update-shell`, reopen the terminal, and try again. [Command guide](docs/commands.md) · [Private GitHub and S3 setup](docs/storage.md)

</details>

## Open your memory in another agent

Open the managed memory folder or a checkout of its private Git branch as the agent's workspace. The root `AGENTS.md` explains how to find evidence and save notes. Claude Code loads it through `CLAUDE.md`. If your agent needs an explicit entry point, point it to `AGENTS.md`. Agents use the memory-pa CLI for consistent writes and can read a Git checkout or private export directly. [Storage guide](docs/storage.md)

[Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
