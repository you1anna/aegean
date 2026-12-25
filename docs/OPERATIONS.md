# Installation, use and recovery

[Documentation](README.md) · [Status](STATUS.md) · [Architecture](ARCHITECTURE.md)

This guide covers installation, commands and recovery for this source version.
For live work, use the operations guide reported by the installed `aegean doctor --json`.
See [source and installed versions](ENGINEERING.md#source-and-installed-versions).

> **Before a run:** read [current status](STATUS.md). Installation, live trials and release acceptance require explicit approval.

| Task | Section |
| --- | --- |
| Install and check a release | [Installation](#install-on-either-mac) · [Host commands](#host-commands) |
| Configure a host or project | [Configuration files](#configuration-files) · [Configuration procedure](#configure-and-approve-billing-policy) |
| Start with an idea or a saved request | [Describe an idea](#describe-an-idea) · [Review a saved request](#review-a-saved-request) |
| Prepare a run and review its specification | [Interactive guide](#use-the-interactive-guide) · [Specification and approval](#specification-and-approval) |
| Authorise future requests on one project revision | [Pilot windows](#pilot-windows) |
| Verify and publish | [Verification and publication](#verification-and-publication) |
| Inspect or recover a run | [Run records](#run-records-and-debugging) · [Recovery](#recovery) |
| Migrate or remove an installation | [Control migration](#control-migration) · [Uninstall and reinstall](#uninstall-and-reinstall) |

## Install on either Mac

### Before installation

1. Use the host's own GitHub, Claude and ChatGPT logins. Do not copy authentication
   files between machines.
2. Clone the `you1anna/aegean` repository and review the intended commit.
3. Read [AGENTS.md](../AGENTS.md) and [STATUS.md](STATUS.md).
4. Inspect the host configuration. Preserve unrelated instructions and excluded paths.
5. Confirm explicit approval to install that version.

The bootstrap implementation is on `main`. A merged change does not update the
installed release or establish readiness. Each Mac needs its own evidence.

[toolchain.json](../toolchain.json) owns the required versions. Claude Code must
already be installed with subscription authentication.
The Claude requirement is a stable-version range: at least the declared minimum, below the next major version.

Newer versions within that range do not require a source change or a Claude downgrade.
Old, prerelease and unrecognised versions fail the check.

Colima must match the declared version. Bootstrap downloads the pinned Docker client
from [Docker](https://download.docker.com/mac/static/stable/), verifies archive and binary SHA-256 hashes, and includes it in the release.
The installed command selects that client automatically. Homebrew Docker and shell configuration remain unchanged.

### Install the reviewed version

From a clean, committed checkout, run:

```sh
sh scripts/bootstrap.sh
~/.local/bin/aegean info --json
~/.local/bin/aegean doctor --require prerequisites
```

The bootstrap installs pinned Node through mise, installs locked packages with
lifecycle scripts disabled, checks types and script syntax, and installs a versioned release.
It does not repeat the development test suite. Run source tests during development and review; see [testing](TESTING.md).

It can install mise through Homebrew if mise is absent. It also configures the
dedicated Colima verifier through `scripts/setup-verifier.mjs`.

No backup or Docker PATH export is required. Downloads use a private staging directory and an exclusive lock.
A checksum or network failure stops installation and permits a clean retry.

If interruption leaves a `host-tools/docker-<version>-<arch>.lock` directory, confirm no installer remains before removing that lock.
If interruption leaves `.aegean/source-launcher` or `.aegean/source-task`, `scripts/dev` and the bootstrap refuse to start.
The message tells whether the recorded owner process still runs, and it gives the removal command.
The lock is never removed automatically. Remove it only when no Aegean source command runs.
If a cached client fails its integrity check, inspect and remove that client, then repeat bootstrap.

Codex and OpenSpec live inside the release. The installer copies the existing
Claude binary into the release. It leaves the ordinary Claude installation and
the desktop app unchanged.

`aegean info --json` reports the copied Claude version under `toolVersions`.
The artifact manifest covers `tool-versions.json` and the copied binary, so run evidence identifies the exact installed tool.
Ordinary Claude updates do not change that copy. Repeated installation of the same source reuses its existing release.

A compatible version passes the version check; native qualification and release acceptance remain separate requirements.

The installer exports the recorded commit and builds in an empty directory.
It rejects uncommitted source, including nonignored untracked files. Old local
`dist/` files cannot enter the release. The manifest records source, compiled
output, shipped files, links, executable modes and the external Node executable.
See [acceptance identities](ACCEPTANCE.md#identities).

Never copy changes directly into an installed release. Use the maintained
installer so the recorded identity matches its contents.

### Check the installation

Read `fullWorkflowReady` and each check from `doctor`; command completion alone
is not acceptance. Use the reported `operations` path for that release's guide.

The command lives in `~/.local/bin`. If that directory is absent from `PATH`, use
its absolute path. Skills live in `~/.agents/skills/aegean` and
`~/.claude/skills/aegean`. The installer adds managed guidance with backups.
Restart existing agent sessions if they do not discover the skill.

After approval for native qualification, run:

```sh
aegean qualify
aegean doctor --require prerequisites
```

Qualification records Builder containment and protected-verifier observations for the exact installed host and release.
It does not call models or accept the full release. Failed or unknown observations block pilot execution.
The result ends with the next steps. For a failed, unknown or uncleaned control, the steps name the control and the command to run next.
The historical host-Builder probe is retired; do not use it as an installation check.

The verifier uses a dedicated Colima profile and a pinned image. Keep the user's
other Docker context selected; Aegean names its context explicitly. Never expose
the host home or Docker socket to candidate code.

VM resources come from [toolchain.json](../toolchain.json). Candidate limits come
from [the verifier adapter](../src/adapters/verifier.ts): 1 CPU, 512 MiB of memory,
64 processes and 15 seconds per case.

## Host commands

Inspect the installed release and authentication without model calls:

```sh
aegean info --json
aegean auth status
aegean verifier status
aegean doctor --require prerequisites
```

If a subscription login is absent, authenticate in your own terminal:

```sh
aegean auth login claude
aegean auth login codex
```

Start the existing dedicated verifier when needed:

```sh
aegean verifier start
aegean doctor --require prerequisites
```

Start preserves the selected Docker context. It does not pull images or replace missing provisioning.
If provisioning is absent, use the reviewed bootstrap installer. An uncertain transition retains its host reservation.
After you confirm the owning process stopped, inspect the VM and use `aegean verifier recover --confirm-stopped`.
This command clears stopped host reservations only; it does not clear run ownership or resources.

Stop the verifier after work completes:

```sh
aegean verifier stop
```

Stop refuses active or uncertain resources and retained containers. Inspect the run records before recovery.
`doctor --require prerequisites` exits nonzero when a prerequisite fails.
`doctor --require full` also requires release acceptance. Default `doctor --json` reports state without a readiness exit check.
Use `aegean COMMAND --help` to inspect command arguments. Unknown and duplicate options fail before effects.

### Read command output

Each command except `aegean guide` selects its output format from the destination:

- At a terminal, the command writes text. Fields are labels in words: `fullWorkflowReady` shows as
  "Full workflow ready". Dates show in UTC and durations in minutes and seconds.
  Host checks show ✔ (pass), ✖ (fail) or ! (information only).
  Qualification observations show ✔, ✖ or ? (unknown) and the outcome word on the line with their name.
  A value that does not fit beside its label, such as a digest or a path, starts on the next line.
  Text breaks at spaces, and a list without spaces breaks after a comma. A word is never cut.
  An `error` or `blocked` field comes first. The `next` steps come last, with each command on its own line.
- To a pipe or a file, the command writes JSON.
- With `--json`, the command writes JSON at a terminal too.

A failure follows the same rule on standard error. At a terminal, it shows the message and the recovery advice.
Otherwise it writes one line of JSON with the `error` and `recovery` fields. The format never changes the exit code.

Use `--json` in scripts and agent instructions, and when you report a problem. A program that runs a
command under a terminal emulator otherwise gets text. The text form removes terminal control characters
from results. It shows up to 200 items of a list; the JSON form has all of them.

## Configuration files

| File | Purpose |
| --- | --- |
| Repository `toolchain.json` | Runtime pins, Claude compatibility range, VM and image pins |
| Repository `mise.toml` | Source runtime selection, checked against the Node pin |
| Root and tools `package-lock.json` | Locked dependencies; source setup preserves these files |
| Project `aegean.json` | Reviewed approver, task scope, verifier and token allowances |
| Private `~/.local/state/aegean/settings.json` | Host identity, exclusions, billing acknowledgement and control locations |
| Operator-selected `pilot-limits.json` | Reusable pilot duration and call limits; not approval |
| Installed `installation.json` | Recorded release identity; never edit this file |

Start from the [project example](../examples/aegean.json) and [pilot limits example](../examples/pilot-limits.json).
Replace the example repository, approver ID, commands and task scope with reviewed values for your project.
The sample token allowances are examples, not measured estimates for your task.
Keep credentials, prompts and run records outside Git. Keep protected suites out of project repositories.

A pilot limits file contains `schemaVersion`, `expiresInMinutes`, `maxModelCalls`, `activeMinutes`, `maxRepairs` and `maxRevisions`.
Unknown fields and mixed file/individual flags are rejected. Expiry cannot exceed 24 hours.
Authorisation freezes effective values and the file digest; later file edits do not expand a run.

`expiresInMinutes` must include your time to review the specification and the time for each later stage.
One run makes at least 4 model calls: the Scout, the test Auditor, the Builder and the review Auditor. Each repair adds 2.
The guide refuses an expiry below 120 minutes and fewer than 4 model calls, and it suggests 1440 minutes. A limits file keeps only the schema bounds.
You cannot extend an authorisation. After the expiry, you can only cancel the run, and a charged call is not refunded.

Token allowances remain in the project's `modelExecution.budget`. Strict token caps are unsupported.

## Configure and approve billing policy

### Host configuration

Use a private GitHub repository for the control ledger and protected suites.
Clone it outside candidate workspaces. Use that clone as the verifier checkout.
Use the same owner and repository name for the control remote. Replace the example paths with reviewed absolute paths.

```sh
aegean configure \
  --control-remote git@github.com:OWNER/CONTROL_REPO.git \
  --verifier-checkout /absolute/private/checkout \
  --exclude /absolute/excluded/root
```

Include every sensitive, parked, third-party and production root in the exclusions.
Repeat `--exclude PATH` for each root. Initial configuration requires at least one.
Relative paths resolve from the current directory; duplicate paths are removed.

After installation of a version with additive configuration, add exclusions with:

```sh
aegean configure --exclude /absolute/excluded/root --exclude /another/excluded/root
```

This command preserves host identity, billing acknowledgement, existing exclusions,
control remote and verifier checkout. Conflicting remote or checkout options fail.
The command never removes exclusions. Removal requires deliberate review of host
settings. Missing path policy blocks enrolment; symlink aliases resolve to real
paths. `/srv` remains excluded.

Configuration uses a short atomic lock at `~/.local/state/aegean/configuring/`.
If interruption leaves the lock, inspect `owner.json`. Confirm the process stopped
before removal of that marker and a retry. If the owner record is absent or
uncertain, stop and investigate. Never delete `settings.json` or reset the host
identity to clear a lock. Concurrent callers fail instead of losing exclusions.

### Subscription policy

Before model execution, verify that paid overflow or extra usage is disabled in
both provider accounts. Then set `billingConfirmed` to `true` in
`~/.local/state/aegean/settings.json`.

An agent answer cannot supply this acknowledgement. Aegean rejects API keys,
alternate-provider variables and paid fallbacks. Authentication checks make no
model calls.

Use `aegean auth status` for a check without model calls.
The historical host-Builder smoke script is retired. Native qualification and live pilots use the VM boundary and need separate approval.

### Project eligibility

Do not enrol further real projects while the containment requirement remains
unmet. [Status](STATUS.md) records existing enrolment and the next trial decision.

For an authorised eligible project, `aegean.json` is its reviewed contract.
It declares schema and standard versions, the GitHub repository, public check
argument arrays and a digest-pinned CLI verifier. Enrol it with:

```sh
aegean enrol --config /path/to/reviewed-config.json
```

Inspect the resulting diff before a commit. The project's verifier image must
match `toolchain.json`. The legacy host `image` field is accepted but unused;
new configuration does not write it. Unsupported images fail before a lease or
model call. Verification never pulls images or installs dependencies.

Candidate commands use the fixed VM image and restricted tool bridge. Public checks
use a read-only candidate mount. Dependencies must already exist in the accepted image or candidate.
Host Git also rejects unsafe executable configuration;
see [execution boundaries](ARCHITECTURE.md#execution-boundaries).

#### Protected cases

After the specification approval, the test Auditor writes protected cases from the contract. It does not see the code.
The Builder does not see the cases. A failed case tells the Builder only the name of the requirement.

Each case runs `verifier.command` from `aegean.json` once, in a new container:

- The command gets one stdin text and no other arguments.
- The case passes only if the exit code and the complete stdout are equal to the expected values. Only white space at the end of stdout is ignored.
- The stdin text and the expected stdout each have at most 8,192 characters. A suite has at most 100 cases.
- Each case has 15 seconds, no network and read-only project files. `/tmp` is empty and writable, with 32 MB.

[The verifier contract module](../src/domain/verifier-contract.ts) owns these limits. The Scout, the test Auditor and the Builder get the same rules.

For this reason, `verifier.command` must name one entry point that reads stdin and prints deterministic output, for example `["node", "bin/acceptance.mjs"]`.
A test runner such as `node --test` cannot be this command, because its output contains timings.
`aegean project check`, `aegean prepare` and `aegean enrol` refuse a `verifier.command` that is equal to an entry in `checks`.

If the entry point does not exist yet, the first specification must create it. The Scout must define its stdin format, each stdout text and each exit code exactly.
To test a sequence of actions, put the sequence in one stdin text, and let the entry point use new data in `/tmp`.
Tested: synthetic prompt, configuration and command tests. No real run has used these rules.

## Run lifecycle

The full workflow remains unaccepted. The commands below describe its checkpoints;
they do not grant permission for a trial or bypass readiness checks.

### Use the interactive guide

At a terminal, start the guide in the root folder of the enrolled project.

```sh
aegean guide
```

<details>
<summary>View the guide's host check</summary>

![The guide shows passing prerequisite checks and reports that this release still needs acceptance.](images/aegean-guide.png)

</details>

`aegean` without arguments at a terminal also starts the guide. The guide asks a question for each step.
Select an answer with the arrow keys or a number, then press Enter. You do not copy a command or a run ID.
If the menu does not fit on the screen, or if it contains a character with an uncertain width, the guide prints a numbered list.
The last number below the list shows the current choice, including after a resize. A menu with long rows that fits keeps its highlight.
The guide uses colour if the terminal supports it. To show plain text, set `NO_COLOR=1`.

For a new request, the guide takes you through these steps.

1. It checks the host with `doctor`. For a failed login, a stopped verifier or missing qualification evidence, it offers the command that corrects the check.
   For qualification, that command is `aegean qualify`. The guide then checks the host again.
2. It lists unfinished runs. To return to a run, select **Continue** beside its ID.
   To reach the request menu, select **Start a new request** if the guide offers that choice.
3. It checks the project and lists the committed files that the Scout reads.
4. Choose how to supply the request. You can [describe an idea](#describe-an-idea) or [review a saved request](#review-a-saved-request).
   You can also supply a file by path or write a new private request in your editor (`VISUAL` or `EDITOR`).
5. After brief approval or saved request review, choose whether to prepare a run. Preparation creates or reuses a run without a model call.
6. For a new run on a release that still needs acceptance, choose **Authorise a pilot for this run**.
   Review the [pilot limits](#configuration-files) before you confirm.
7. Choose **Draft the specification**. When the Scout finishes, the guide shows a summary of the recorded specification.
   Review it, then approve it, record edits or cancel the run. [Review a drafted specification](#review-a-drafted-specification) gives the details.

For each run, the guide shows the minutes that remain in the pilot authorisation. Below 15 minutes, this line is a warning.

#### Review a drafted specification

The summary comes from the committed specification of the recorded revision, not from files in the worktree.
Before it shows the summary, the guide checks that the committed files match the recorded specification digest.
The summary gives:

- one line that states what will be built;
- the number of requirements and the number of paths that the Builder may change;
- each open question and each `NOT COVERED` need, with the reason that the Scout gave.

Read each reason. A need that the request leaves for a later change is also listed. If you approve, you accept the specification as it is.
If the draft has no `review-notes.md`, the summary states that its open questions and uncovered needs are unknown. Read the complete specification in that case.

The guide offers four choices:

| Choice | Result |
| --- | --- |
| **Review in the browser** | Aegean writes a read-only page for the recorded revision and opens it in your browser. The guide also prints the path of the page. |
| **Approve this specification** | Aegean shows the request and the exact specification change. You type the confirmation. The approval names the revision that you reviewed. |
| **More choices** | Read a file here, open the folder in your editor, record your edits, or cancel the run. |
| **Stop here** | The guide stops. The run keeps its state. |

The page shows these sections in order: what will be built, the numbered requirements, the paths that the Builder may change,
the warnings, the usage and limits, and the stages after approval. The complete documents are folded at the end.
The page has no script and loads nothing. It cannot change the run. [Read-only review page](#read-only-review-page) gives the file location.

If a new revision is recorded after you read the summary, the guide shows the new summary before it offers **Approve this specification** again.
If the guide cannot verify the recorded revision, it shows the reason and offers only **Try again**, **More choices** and **Stop here**.
This also applies when the page cannot verify the revision.
A project with `github-comments` approval does not get **Approve this specification** in the guide. That project approves by a comment on its pull request.
The description of the draft pull request gives the exact comment. If the pilot authorisation expired, the guide offers only **Cancel this run** and **Stop here**, and the page names cancellation as the next step.

The guide opens a specification file in your pager (`PAGER`, or `less`). Press `q` to close the file.
The file list then shows the next file, and it marks each file that you opened.
If the pager cannot start, the guide prints the file and waits for your answer.

**Read a file here** shows the files in the worktree, with any edits that you have not recorded.
To read the files in another editor, select "Show the file paths for my editor" in the file list.
The guide shows the specification folder and the path of each file in the draft, with one path on each line.
It names the files that the draft does not contain. In iTerm2, VS Code, WezTerm, Ghostty and kitty, each path is also a link to the file.
Over SSH, the guide shows only the paths. If you change a file, select "Record my edits to the specification" before you approve.

To remove a warning, correct the specification, then remove the question or change the coverage entry in `review-notes.md`, and record the edit.

The guide runs the same commands as the sections below. It prints a command before it runs it, except for status reads and the review page.
It adds no permission and replaces no check. You type each authorisation and approval confirmation yourself.
After the specification approval, the first choice is **Continue to the tests and the build**. In a later stage, **Stop here** is the first choice.
The later stages use the commands in this document.

The guide keeps private requests in `~/.local/state/aegean/requests/` and your last pilot limits in `~/.local/state/aegean/pilot-limits.json`.
Press Ctrl-C to stop the guide. If you already prepared a run, open the guide again to continue it.
The guide needs an interactive terminal. An agent must not operate it; a pipe or a script gets a failure and no effect.

Synthetic checks cover menu navigation. The earlier guide reached specification review in a pilot. The [pilot notes](PILOT-NOTES.md) record subsequent trials.
No real run used the pager, the file paths, the remaining-time line, the summary of a drafted specification or the review page.
No path link was opened in a real terminal.

### Review a saved request

1. If the guide lists an unfinished run, select **Start a new request**. This opens the project check.
2. Confirm the project and file list.
3. At the request step, select **Review** beside the request title. The list shows up to five recent requests, newest first.
4. Read the complete current file. It includes any edits since you saved it.
5. Close the pager to see the choices. If the pager cannot open, read the text in the terminal.

| Choice | Result |
| --- | --- |
| **Stop here** (default) | The guide stops. The file stays saved. |
| **Prepare the run** | Aegean creates a run record with a private copy of the request, or returns the matching run. The guide shows the run state and available actions. |
| **Choose another request** | The guide returns to the request list. |

Preparation makes no model call. Pilot authorisation, if required, and the specification draft are separate steps.

Preparation checks the exact file bytes from this review and the base commit from the project check.
If preparation fails after brief approval or after a later saved-request review, the guide repeats the project check.
Confirm the project. Select the saved request to review its current text before another attempt.
If the stored run has different request bytes, inspect that run. If its state prevents reuse, revise the request or choose another one.

### Describe an idea

Use this route to turn an idea into a private Markdown request. The brief records the goal, limits, tests of success and your decisions.
Your approval saves the brief. You choose separately whether to prepare a run from it.
The route needs passing prerequisite evidence for this host and release, as a pilot run does. If `doctor` shows a failed `pilot-prerequisites` check, run `aegean qualify` first.

1. In the request step of the guide, select "Describe your idea".
2. Type the idea in one line of 1 to 1000 characters.
3. Read the authorisation. Then type the confirmation yourself.
   It allows up to 3 Claude calls for this idea, for 4 hours. It records the host, repository, base commit, project policy, idea and release.
   It also records the list of committed files that the calls can read. If the preview changes, review the project again.
4. Answer each question. The guide shows a recommended answer and the reason for each question.
   Select "Accept the recommendation", or select "Give my own answer" and type one line.
5. Read the brief. The guide shows the exact text that becomes the request.
6. Select "Approve this brief", "Correct the brief" or "Stop here". You can correct the brief one time. A correction uses the third call.
7. After the approval, select "Prepare the run" or "Stop here; the request is saved".

If Claude has no questions, the guide goes directly to the brief.
The calls use the model profile of the Scout. They read the idea, your answers and the committed files that the Scout reads, at the confirmed base commit.
The calls make no change to the project. Claude writes only the text of the brief fields.
Aegean writes the headings and the Decisions section, which lists each question with its answer and the correction.

Aegean saves the approved brief as `requests/idea-<ID>-r<N>.md`, with mode 0600. The guide then lists it with the saved requests.
If you prepare the run immediately, the guide gives `prepare` the digest of the approved brief and its base commit.
`prepare` refuses a request file with other bytes, or a project base that changed after the approval.

If a call fails, stops or returns an answer that is not usable, the idea ends. The idea also ends if the brief does not fit the Scout context.
An ended idea allows no further call, and its usage stays recorded. To start again, describe the idea again. This needs a new confirmation.
If a `define` command fails, read the error to see whether the idea ended. The guide returns to the request step unless the project preview changed.
A changed preview or a failed `prepare` after brief approval returns you to the project check.
After a failed `prepare`, confirm the project and [review the saved request](#review-a-saved-request). Ctrl-C stops the guide.
If the project policy, the base commit or the installed release changes, the next call is refused. The next call is also refused after the authorisation expires.

You can also do the steps without the guide:

```sh
aegean define start --idea FILE
aegean define questions --definition ID
aegean define brief --definition ID --answers FILE
aegean define revise --definition ID --correction FILE
aegean define accept --definition ID --revision N --digest HEX
aegean prepare --request FILE --expect-digest HEX --expect-base SHA
```

Give each input as a private file (mode 0600). Aegean refuses a file that other users can read. The idea and the correction are one line of text.
The answers file is JSON, with one answer for each saved question, in sequence: `{"schemaVersion":1,"answers":[{"answer":"ok","recommended":true}]}`.
`define start` needs an interactive terminal. Each start needs a new confirmation.
Before acceptance, you can repeat a successful question, brief or revision step with the same input to read its saved result.
After acceptance, you can repeat `define accept` with the same revision and digest to check the saved request.
Run each command in the project folder of the idea. If an earlier confirmation lacks the file list, start a new idea for further calls.

Aegean keeps each idea in `~/.local/state/aegean/definitions/def-<ID>/`.
The folder holds the idea, the confirmation, the questions, the answers, the correction, each brief and the usage records.
For each call, `contexts/` records the project files that the call read and the files that it left out, without the prompt text.
The guide writes its input files in `~/.local/state/aegean/ideas/` and deletes each file after the command.

One live trial reached brief approval. The synthetic suite also covers corrections, failed calls and preparation from an approved brief.
The [pilot note](PILOT-NOTES.md#idea-pass-01--pilot-project--8-december-2026) records the final menu observed in that trial.

### Prepare the project and the request

Aegean works in an existing GitHub repository that you enrolled. It does not create a repository.
A run exists only after `aegean prepare`. Before that command, `resume`, `approve` and `status --run` have no run to use.

The Scout reads only these inputs:

- the request file;
- the check commands and the verifier command from `aegean.json`;
- the committed `README.md`, `.gitignore` and each `AGENTS.md` and `CLAUDE.md`;
- each committed path in `modelExecution.task.paths` and `modelExecution.task.dependencies`;
- for task class `unknown`, committed source files while space remains.

The agents cannot read other folders on your computer. If the agents need background, commit it as a project document.
Add its path to `modelExecution.task.paths`. Do not commit private data; commit a description of the data.

A rule in the project `AGENTS.md` limits the Scout. Remove rules that are no longer correct before a run.
Write the goal, the limits and the tests of success in the request. The Scout proposes the design.

### Specification and approval

The [interactive guide](#use-the-interactive-guide) does the steps in this section for you. The commands are:

From the prepared project's clean, reviewed main revision, check the configuration:

```sh
aegean project check --json
```

This reads configuration and Git identity without executing project commands or allocating a run.
It rejects old schemas and missing budgets. Image compatibility does not prove that project executables or dependencies exist in the verifier.

The `agentContext` field lists each committed file that the Scout will read, with its size. Check this list before you prepare a run.
A missing or oversized required file fails this command before a run exists.

A project keeps the `standardVersion` that you reviewed. A release accepts each version from `minProjectStandard` to `policy` in `toolchain.json`.
You edit `standardVersion` only when a release raises `minProjectStandard`; the command then names the accepted versions.
Review configuration changes through the project's own workflow before a run.

Prepare the request without a model call:

```sh
aegean prepare --request /absolute/path/to/request.md
```

The result contains the run ID. Repeated preparation can return the matching run, including one in `human-merge-review` or `merged`.
The `archived`, `cancelled` and `escalated` states prevent reuse. An ownership or integrity conflict also stops preparation.
An older preparation can still hold a repository permit. If Aegean reports this conflict, inspect the run and its processes.
After the owner stops, follow the [recovery procedure](#recovery).
For several requests with local approval, you can [open a pilot window](#pilot-windows).
For one specific request, use that ID and your reviewed limits file.

```sh
aegean authorize-pilot --run RUN_ID --limits /absolute/path/to/pilot-limits.json
aegean resume --run RUN_ID
```

Answer the exact authorisation prompt yourself. The prompt shows the effective limits, the project token allowances and the time when the authorisation ends.
One run has one authorisation. If you repeat the command with the same limits, it reports the saved authorisation and asks nothing.
Different limits, or an expired authorisation, need a new run.

Native prerequisites must pass. Without full release acceptance, scoped pilot authorisation is required before the first model call.
`prepare` and `authorize-pilot` do not call models. `resume` executes the authorised stage.
The existing `start --request FILE` remains available; it prepares a run and immediately attempts resume.

Console diagnostics are captured automatically. Read the printed run and log paths; do not add a tee pipeline around human decisions.

The default approval mode is `local`. It stops after the specification draft without a GitHub push.
The result gives the `specification` folder, a `review` summary and the `next` commands.

Read `review-notes.md` in that folder first. It contains:

- each project rule that limited the request;
- the open questions that you must answer;
- the request coverage, where `NOT COVERED` marks a need that the draft omits;
- how the project checks prove the deliverable.

The Scout writes these notes. They are not verification evidence. If a project rule or the request is wrong, cancel the run.
Then correct the project on main and prepare a new run.

Also read `allowed-paths.txt` in the same folder. It lists each path that the Builder may create, change or delete.
An entry that ends with `/` allows each file below that directory. Lines that start with `#` are comments.

Verification fails if the candidate changes a path that the file does not allow. The Scout sees only a few project files,
so check that the list includes the test files and the files that the project checks read or write. Edit the file before approval if the list is wrong.

While the run is `spec-drafted`, `aegean status --run ID` gives a `review` field. It reads the open questions and the `NOT COVERED` entries from `review-notes.md` as the file is now.
The `aegean approve` prompt reads the same entries from the recorded commit and states their counts after the specification change.
Aegean does not refuse the approval; the decision stays with you.

#### Read-only review page

To read the recorded specification as one page, run:

```sh
aegean review-page --run ID --open
```

The command reads the committed files of the change folder at the recorded commit. It checks their digest against the recorded specification.
If they differ, it writes no page and fails. It records nothing and makes no model call.
It writes the page to `~/Library/Caches/aegean/review/` on macOS, or to `~/.cache/aegean/review/` on Linux, with access for your account only.
Each recorded revision gets its own file. Without `--open`, the command writes the page and does not open it.
`--open` uses the default browser on macOS only; on other systems, open the `path` from the result.
The result also gives the `summary` that the guide shows. If only the page write fails, the result gives the summary and a `writeError` field.

The limits on the page come from the pilot authorisation only if its record matches the run, its decision and the installed release.
Otherwise the page shows the limits as unavailable. The page always shows the model calls and the active time that the run used.
At a terminal, the command shows its result as text. To get the JSON result, add `--json` or send the output to a pipe.

If a model answer does not have the required format, the run pauses and the call stays charged.
The pause reason names the fault and the fields, for example `invalid response (fields: coverage)`. It never contains model text.

Before approval, edit only `openspec/changes/RUN_ID/` in the isolated worktree.
Run `aegean resume --run ID` to record a revised draft.
The human then runs:

```sh
aegean approve --run ID
aegean resume --run ID
```

To make sure that the approval covers the revision that you reviewed, add `--expect-commit` with the full commit. The review page shows the complete command.
`aegean status --run ID` also gives the commit in the `specCommit` field.
The approval then refuses another revision before the prompt and again before it records the decision. The guide adds this option for you.

The terminal decision binds the exact specification and configured human identity.
The specification change in the prompt shows each document as text, also if a `.gitattributes` rule marks it as binary.
Aegean shows a control or direction-changing character in the prompt as a visible marker, for example `⟨U+202E⟩`.
Agents must not answer the confirmation prompt.
Explicit `github-comments` policy retains exact published specification approval comments.
Do not switch modes within a run.

The reviewed project configuration also needs an explicit model budget and task scope.
See [model use and token allowances](MODEL-USAGE.md) for fields, enforcement limits and recovery.

### Pilot windows

**Open a window only if you trust the source of future requests.**
The coordinator can start requests you have never seen without another pilot prompt.
You still approve each specification, publication and merge separately.

1. Use the CLI with a project in `local` approval mode. Check the [host prerequisites](#check-the-installation).
2. [Prepare a request](#specification-and-approval). Choose a run at `requested` with no prior authorisation or usage.
   This initial run is the anchor. Its ID becomes `WINDOW_ID`.
3. Review the [limits file](#configuration-files). Choose one to four slots. Each slot reserves the full budget for one run.
4. Open the window in your terminal. This example allows two runs.

   ```sh
   aegean authorize-window --run WINDOW_ID --limits FILE --max-runs 2
   ```

5. Check the request, project revision, deadline and totals. Type the confirmation yourself.

With 12 calls per run, two slots allow at most 24 calls. Monitored token allowances can overrun within a call.
All runs share one deadline, at most 24 hours away. The clock includes human review.
Only one run can execute in the repository at a time. The deadline can arrive before you use the total budget.

#### Claim a slot

To claim a slot for the anchor, use its ID for both arguments.
For another request, run `aegean prepare --request FILE --json` after you open the window.
Use the new run ID. If preparation returns an older run, use individual authorisation or revise the request.

Keep the same host, release, account, control remote, project folder, repository, base commit and policy.
Keep the host clock correct. Aegean compares local creation and decision times to identify new requests.
A clock change can affect this order or the deadline. If a decision appears in the future, check the clock before a retry.
If `main` changes, Aegean refuses new claims. A new window needs a new anchor and a separate decision.

The coordinator can run these commands without a terminal. A claim makes no model call.
After a successful claim, `resume` starts the Scout and stops for [specification review](#specification-and-approval).

```sh
aegean claim-pilot --window WINDOW_ID --run RUN_ID --json &&
  aegean resume --run RUN_ID --json
```

#### Inspect, close or recover a window

To check the deadline, limits, reservations and slots left, run `aegean window-status --window WINDOW_ID`.
To stop new reservations, run `aegean close-window --window WINDOW_ID`.
A claim can still finish if it passed the final closure check just before Aegean records the reservation.
Existing reservations remain valid until expiry. To stop one run, use `aegean cancel --run RUN_ID`.
Cancellation never restores a slot. Cancellation or archive of the anchor does not close the window.

If a claim stops after reservation, check `aegean window-status --window WINDOW_ID` and `aegean status --run RUN_ID`.
If necessary, follow [recovery](#recovery). Before expiry, repeat the exact claim, even after closure.
Use the original window. A different window can cost another slot.
The retry keeps the same slot and deadline, even if `main` changed after the reservation.
Keep the anchor records until all dependent runs end.
If a record is corrupt, stop for operator review. Never edit the records to free a slot.
Aegean refuses to start work with an invalid grant.
If a grant check fails during archive, correct the fault and use `resume` to retry.
If the check fails during recovery, Aegean records unknown evidence and can release the permit.
A missing or expired grant produces unknown evidence.

### Private suite destination

Keep the [control repository](#host-configuration) private. Aegean checks its name against the host configuration.
It does not check GitHub visibility or detect a replacement repository with the same name.

Use a clean verifier checkout on `main`. Give `origin` a single fetch URL and the same push URL.
Use the exact owner and repository name from the control remote, including letter case.
Aegean accepts `git@github.com:OWNER/REPO.git`, `https://github.com/OWNER/REPO.git` or `https://github.com/OWNER/REPO`.
Remove any Git rewrite that changes this destination. Do not use the project repository as the verifier.

Aegean repeats the check before it writes the suite and before it pushes the commit to `main`.
If a check fails, follow [suite recovery](#recover-a-suite-push). The Builder cannot start until Aegean confirms the push.

### Verification and publication

The Auditor creates protected tests before the Builder writes code. Verification
and a fresh independent review must pass before publication approval.

Before the test Auditor starts, Aegean checks the [suite destination](#private-suite-destination).
Before the first build, the verifier runs the protected tests once on the unchanged base commit.
The run folder records the result in `baseline.json`. `aegean status --run ID` shows it in the `baseline` field,
and the publication summary repeats it. A requirement whose tests already passed on the base commit has no evidence that the change works.

If every protected test passes on the base commit, the run stops before the Builder starts.

An inconclusive check uses the same infrastructure retry budget as candidate verification.
If a retry remains, the run pauses; correct the verifier, then resume. The Auditor is not called again.
If no retry remains, the run stops with `infrastructure retries exhausted`.

Verification first compares the changed paths with `allowed-paths.txt`. A change to another path fails
verification before the protected tests run. The Builder then gets a repair that names those paths.

Repair feedback contains public requirement identifiers and their approved text, the paths outside
`allowed-paths.txt`, and the review findings that the reviewer assigns to the Builder. Suite schema 2 refers to
public `### Requirement:` headings. Hidden inputs, expected results, actual outputs and test Auditor text stay private.

The independent reviewer gives each finding one owner. The owner decides what happens next:

| Owner | Meaning | Result |
| --- | --- | --- |
| `builder` | A defect in the code that the Builder can correct within the contract. | A repair, until the repair limit. |
| `spec` | The approved contract is wrong, incomplete or contradicts itself. | The run stops: `independent review found a specification fault`. |
| `factory` | A fault in Aegean, for example a protected test or the verifier. | The run stops: `independent review found an Aegean fault`. |

A stopped run uses no repair. `aegean status --run ID` names the review file with the findings.
The finding owner takes precedence over the review outcome, including `pass`. Publication review requires no findings.
For a specification fault, correct the request or the project guidance, then prepare a new run.
For an Aegean fault, record it in [pilot notes](PILOT-NOTES.md) and correct Aegean through a reviewed pull request before a new run.

Required context that exceeds its limit pauses the run. Optional Scout source has an explicit omission record.
A diff over 200,000 bytes pauses the run; partial review cannot produce a pass.

For local approval, inspect the terminal summary and private candidate patch.
Review the repository's CI, runners and deployment exposure. The human then runs:

```sh
aegean publish --run ID
```

This command confirms the exact verified and reviewed candidate, then attempts publication.
The human still decides whether to merge.
Explicit `github-comments` policy retains its separate publication comment.

For an edited candidate at human review, use the appropriate revision command:

```sh
aegean revise --run ID --scope implementation
aegean revise --run ID --scope contract
```

Choose one scope for the actual revision. Implementation changes require fresh verification and review.
An implementation revision can change only the paths in `allowed-paths.txt`; Aegean refuses another path.
To change another path, add it to `allowed-paths.txt` and use `--scope contract`.
Contract changes also require new specification approval and a new protected suite.
Revisions retain all consumed time, calls and tokens.

### Status, interruption and completion

Use `aegean status` or `aegean status --run ID` to inspect state without a model
call. Status preserves durable run state if local accounting is unavailable.
The `next` field gives the commands for the current state. It is guidance; it grants no permission.

For a pilot run, the `pilot` field shows the expiry time and the limits. After the expiry, `next` tells you to cancel the run.
A failed command prints a `recovery` line that names the missing step where Aegean can identify it.
Use Ctrl-C to interrupt the call. Follow [recovery](#recovery) before further action.

Use `aegean cancel --run ID` only when the local run is not executing.
Cancellation must confirm resource cleanup before it releases ownership.
Cancellation also works for a run that an older policy created. Every other command for that run fails.

After independent confirmation of the human merge, Aegean archives OpenSpec in a
separate worktree. Only `openspec/` documentation changes can use that direct-main
path. Non-fast-forward pushes or server protection stop the step for review.
The coordinator never force-pushes or bypasses protection. Successful archival
releases the lease. Live archival recovery remains unverified.

Runs retain their complete policy identity. An incompatible resume fails before
execution; status and deliberate cancellation remain available. Old suite, run
and acceptance formats are not promoted automatically. See the
[release acceptance contract](ACCEPTANCE.md).

## Run records and debugging

Keep three records for every real run. Each has one owner and one location.

| Record | Owner and location |
| --- | --- |
| Coordinator records | Aegean writes `~/.local/state/aegean/runs/<run-id>/`. |
| Operator diagnostics | Aegean writes private files under `~/Library/Logs/aegean/`. |
| Run note | The session adds a reviewed entry to [PILOT-NOTES.md](PILOT-NOTES.md). |

Start, prepare, resume, cancel, recover and publish create diagnostic logs automatically.
The terminal prints the log path and a concise note summary. Add the observed result to the pilot notes through the repository workflow.
Logs contain structured command, stage, release, run, elapsed-time and failure-category records.
They deliberately exclude raw error text, prompts, authentication output and protected values; use private coordinator records for deeper diagnosis.

Each invocation retains at most four 5 MiB segments. Capacity exhaustion prints an omission notice.
Log creation failure blocks execution. A log write failure stops further model calls and preserves recovery state.
Directories use mode 0700 and files use mode 0600. Symlink destinations are rejected.
Human confirmation retains the terminal, and interruption retains the command's failure status.

Coordinator records include `run.json`, `request.md`, `pr-body.md`, per-role usage, effects, receipts, reviews, the patch and worktree.
Read these files; never edit them. Raw logs, prompts and run files stay outside Git.
Diagnostic logs are not acceptance evidence. Older releases still need the manual console capture described in their installed guide.

Completed role output is stored in private `effects/` records. The model CLIs still disable their own session persistence.
Usage records have stable effect identifiers. `model-budget.json` owns reservations and settlement.
`contexts/` records supplied byte counts, hashes and source omissions. It does not claim complete provider input counts.
All these records stay outside Git and outside Builder access.

## Recovery

Inspect status and private records before a retry. Never delete ownership or
resource records to force progress.

| Problem | Action |
| --- | --- |
| Authentication or quota | Restore subscription access. If usage is unknown, reconcile the effect before another call. Never substitute API credentials. |
| Oversized review | Split the request or use a reviewed adapter. Repeated resume cannot turn an incomplete review into a pass. |
| Uncertain push result | Read the remote revision and event IDs before a retry. A lost response does not prove the action failed. |
| Another host owns the run | Stop. Recovery or transfer requires an operator decision; no timeout permits takeover. |
| Dependency drift | Reinstall from the reviewed manifest and repeat acceptance. |

### Recover a suite push

1. If the verifier checkout is locked, wait for the other writer to finish.
   If the writer stopped, inspect `suite-lock/owner.json` in the verifier's Git common directory.
   Confirm that the owner and its Git and SSH children stopped before you remove that lock.
   If the owner is uncertain, stop for manual inspection. Run recovery does not clear this lock.
2. Check the [private suite destination](#private-suite-destination) and the checkout for unrelated changes.
   Preserve the saved suite and local commits. Never force a push.
3. After you verify the destination, run `git fetch origin` in the verifier checkout before you compare `main` with `origin/main`.
   The suite push uses a temporary remote name, so `origin/main` can be stale.
   A later push from the same checkout can include an earlier unconfirmed commit.
   If the branches diverge, stop for manual review.
4. Inspect the run status. If the run remains at `spec-approved`, correct the fault and resume.
   A retry without a pause reuses the saved Auditor result. A separate pause during a model call can require cancellation.

### Process crash or retained lock

Inspect the owning host and prove that its child processes stopped. Then run:

```sh
aegean recover --run ID --confirm-stopped
```

Recovery rejects a live coordinator. It also rejects a lock with no owner record,
which can mean that a process has just started. An absent owner record needs a
separate process audit. Never race a new process by deleting its marker.
Read status before an explicit resume.

### Stopped idea

If a process stops during a `define` call, the idea keeps its lock. The next command for that idea is refused.
Start a new idea. The stopped idea stays charged for its call.
A provider process can continue after Aegean stops. Before host recovery, make sure that the stopped command has no `claude` process that is still active.
The stopped command can also keep a host activity record, which blocks an upgrade. To remove the record, run `aegean verifier recover --confirm-stopped`.

### Verifier cleanup

Aegean records container and export intentions before execution. Failed cleanup
retains the record and pauses the run. Resume, recovery and cancellation must
resolve it before further execution or ownership release.

Restore Docker, inspect the private receipt and retry. Do not discard the resource
record. Deliberate cancellation releases the lease only after confirmed cleanup.

### Upgrade or rollback

After explicit approval, upgrade from the reviewed checkout:

```sh
aegean upgrade --source /path/to/reviewed/checkout
```

Inspect the new `doctor` output before a run. `aegean rollback` selects the prior
release and regenerates its managed guidance. It preserves unrelated instructions.
A different release needs evidence for its exact installed identity.

Keep raw run files private and outside Git. Delete only a named completed run
after review of its evidence retention needs. Never automatically delete active runs.

Keep unrelated project records and instructions outside this checkout.

## Control migration

The human can inspect and confirm legacy control migration with `aegean migrate-control --approver LOGIN`.
Migration rejects active legacy ownership and preserves run records. Repeated migration leaves the migrated ledger unchanged.
Policy changes do not migrate an existing run automatically. Use its compatible release or cancel it.

## Uninstall and reinstall

Uninstall removes the managed command and skill links, removes only Aegean's managed instruction blocks, and archives the installation.
It preserves private state, host exclusions, run records, evidence, provider authentication, external runtimes and the Colima disk.
It does not reset a run, enable readiness or delete unrelated configuration.
An older ledger must have no owner and only terminal runs; uninstall checks this without migration.

After you finish or recover all active work, run:

```sh
aegean uninstall --confirm
```

For an older release without this command, build the reviewed source and run:

```sh
./scripts/dev build
mise exec -- node scripts/uninstall.mjs --confirm
```

The command prints the backup path under `~/.local/share/aegean-backups/`.
A private journal at `~/.local/share/aegean-uninstall.json` supports interrupted retries and blocks installation while uninstall is incomplete.
If the managed command is absent after interruption, repeat the source command above.
Do not edit the journal or delete an owner marker to force progress.

To install again from a clean, committed and reviewed source checkout:

```sh
sh scripts/bootstrap.sh
aegean info --json
aegean auth status
aegean doctor --require prerequisites
```

If `aegean status` reports a legacy ledger, run `aegean migrate-control --approver YOUR_GITHUB_LOGIN` and review its terminal prompt.
This migration is a separate human decision and preserves control history.
The retained state does not qualify a different release. After approval, run `aegean qualify` for its native prerequisites.
A real pilot and full acceptance remain separate steps. Preserve the uninstall backup until the new installation passes your checks.
