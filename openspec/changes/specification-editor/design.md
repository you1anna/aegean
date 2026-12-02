# Design: specification editor

## Context

See [Why](proposal.md#why) for the evidence. These facts shape the design:

- The documents are files in the run worktree. `aegean resume` records an edit as a commit, and the approval refuses an unrecorded edit.
- No lock or permit spans a human wait. The approval checks the exact revision before and after the typed confirmation.
- Each command that changes a run on this host holds the run lock, a folder in the run directory. Each write to the ledger record of a run happens under that lock. A ledger read clones the control branch from GitHub.
- The record step commits the folder before it compares the commit with the files. It reads Git output through a UTF-8 decoder, so an invalid byte gives another digest, and the run record does not get the commit.
- After the approval, each resume compares the specification folder with the approved digest. A later edit stops the run before a model reads it.
- The test Auditor gets only the contract. The Builder prompt gets five documents and not the review notes.
- The contract defines exact output text, so an editor must not rewrite text.
- Two of five real drafts have `<…>` text outside code. An HTML view can hide it.
- The Builder and verifier containers have no network, so candidate code cannot reach a local server.

## Goals / Non-Goals

**Goals:** no terminal editor for the six documents and the request; no late fault that the review could show; less authority than any text editor has.

**Non-Goals:** rich text, a general file editor, shared editing, another device.

## Decisions

### 1. One owner for the checks

| Stage that refuses | Rule | Owner after this change |
| --- | --- | --- |
| Test stage | 1 to 100 requirement headings. Each line that the test stage or OpenSpec can read as a requirement heading is exactly `### Requirement: name`, outside a code block, with no closing `#` sequence and a name of 200 characters or fewer | One heading parser in the domain. `publicRequirements` uses it |
| Each stage | The change folder holds only the six documents, at their fixed paths. The archive applies each `spec.md` under `specs/` at any depth, and the stages read only the six documents | The fault function |
| Test Auditor call | Complete prompt of 60,000 bytes or less | `testAuditorPrompt` |
| First Builder call | Prompt, required source files and margin of 60,000 bytes or less | `builderPrefix`, `sourceContext` |
| Verifier | Valid `allowed-paths.txt` | `parseAllowedPaths` |
| Archive | `openspec archive RUN --yes --json` exits with success and a valid result on a private copy | The pinned CLI, telemetry off |
| Each stage and the approval view | Each file of the change is a regular UTF-8 file of 200,000 bytes or less, without NUL or another control character except tab, line feed and carriage return | `readBoundedEvidenceFile` and the fault function |
| Record | Git stores the bytes of each file unchanged: no attribute converts the line ends, an `ident` keyword or the encoding | The record step, with `git hash-object` with and without `--no-filters` |

A pure domain function takes the bytes or the read error of each file, the result of the Git byte check, the sizes and the CLI report. `resume`, `status`, `approve` and the editor use it.
In a project with `* text=auto`, Git stored a file with CRLF line ends as 20 bytes, and the file had 22. Today the record step then commits and refuses, as for an invalid byte.
The byte check makes one worktree check and two `git hash-object --stdin-paths` calls, with and without `--no-filters`, for each check. Task 1.3 records its time.

The record step stages the change folder with `git add --force`, so it also stages a file that `.gitignore` names. So a `.DS_Store` file from Finder, or the swap file of an outside editor, is a fault.
Its correction tells the operator to delete the file. `status` and the page show it before Finish.

**Headings.** OpenSpec 2.0.0 reads `/^###\s*Requirement:\s*(.+)\s*$/i`, so it accepts any letter case and any number of spaces.
It skips a heading in a fenced code block. `publicRequirements` reads only `### Requirement: ` with one space, and it reads fenced lines too.
So `###  Requirement: Two` goes into the archive and not into the tests, without a message.
OpenSpec also removes a closing `#` sequence, so `### Requirement: Read actions ###` gives `Read actions`, and it has no limit for a name.
`publicRequirements` keeps the sequence and cuts a name at 200 characters. So a closing sequence and a name of more than 200 characters are faults.
The parser marks each line that either reader can take as a requirement heading. Each such line that is not exact, or that is in a fenced block, is a fault.
Then both readers give the same names and IDs for each heading that the checks accept.
An example of a heading goes in a block that is indented by four spaces, which neither reader reads.
A CI test runs the pinned CLI and the parser on the same files, so an OpenSpec update that reads headings differently fails the test.

**Archive.** `openspec validate` is not sufficient. In a synthetic second run that adds a requirement with a present name, `validate` gives only a warning and the archive refuses.
Strict mode is too strong: it refuses all five real drafts, three of them for warnings only. So the check does the archive itself, on a private copy.
The archive refused two real drafts and four synthetic cases, and it accepted three real drafts.
With one heading at level 3 and one at level 2, the archive accepts the change, and the test stage and the archive omit the second requirement.

**Private copy.** A trace of the file calls of the pinned CLI on a synthetic change showed what the archive reads: `openspec/config.yaml`, a project schema in `openspec/schemas/` if one exists,
the change folder, the main specification of each capability in the change, and the name of the archive target. It read no archived change, no other open change and no other capability.
The archive passed on a copy with only these files, with an empty home folder.
So the copy holds the six blobs of the change folder at the checked commit and, from the base commit, `openspec/config.yaml` (or `config.yml`), `openspec/schemas/` and `openspec/specs/contract/spec.md`.
It holds no other base file, so a large unrelated file in the base cannot stop the check.
Limits: 200,000 bytes for a file of the change, 2,000,000 bytes for a base file (the limit of `committedSpecDigest`), and 256 files and 4,000,000 bytes in total.
Each blob must have mode 100644 or 100755. A link, a submodule or another type is a fault, and the CLI does not start. The pinned CLI follows links and creates them in its archive code.
The copy reads each blob as bytes. It uses the path rules of the Builder snapshot: two paths that differ only in letter case or Unicode form are a fault, and each file is created only if it does not exist.
A macOS volume usually treats such paths as one file.
The CLI runs with telemetry off and an empty home folder, so no OpenSpec configuration of the host applies. If the project declares an OpenSpec store, the check is unavailable.
The copy has no archive folder. A run ID is unique, so the archive target cannot exist; the real archive keeps its own refusal.
The base commit is reviewed and frozen, so candidate files cannot select the configuration. The worktree does not change.
The CLI must exit with success and give a valid result. A crash, a timeout or output that the check cannot read makes the check unavailable.

**Two inputs.** The approval checks the recorded commit. `status` and the page check a working snapshot: the files of the change folder on disk, read once as bytes through the confined file adapter.
The result lists each file that it checked, and the files that are new, changed or deleted against the recorded commit.
The CLI took 70 ms on the largest draft (three runs). The required source files took about 250 ms (two drafts); a session reads them once.

**Sizes.** The sizes come from the stored bytes, with the run ID, the frozen project commands, the prompt builders and the framing of the required source files.
A carriage return counts. A review fixture with CRLF line ends measured 59,990 bytes from the editor text and 60,990 bytes from the stored bytes.
Tests check one byte below and one byte above each limit.

The Scout gate does not change. It keeps a draft with a heading fault, because the operator can correct it without another model call.

#### Where the checks run

| Step | Rule |
| --- | --- |
| Record, `resume` at `spec-drafted` | Before it stages a file, it refuses unsafe input: a path outside the change folder, a link, a file that is not regular, or a file whose bytes Git would change. After `git add`, it compares the staged blobs with the files byte for byte, before the commit. If they differ, it restores the index and refuses, so Git gets no commit that the run record does not get. Each digest reads Git output as bytes. It records content faults and reports them. This includes invalid allowed paths, which `resume` refuses today; that refusal then stays only at the approval, where `buildSpecArtifact` already makes it. |
| Local approval | `approve` checks the recorded commit before the prompt. After the typed confirmation, it proves that the artifact did not change, as today. |
| Comment approval | `resume` checks the recorded commit before it pushes the specification and reads an approval comment. With a fault, it pushes nothing and reads no comment. |
| After the approval | No check. `buildSpecArtifact` runs at each later resume and at publication, so the checks stay out of it. An unavailable CLI cannot stop an approved run. |
| Pilot expiry | `approve` refuses an expired pilot authorisation before the prompt and after it. In comment mode, `resume` checks the deadline again directly before it records the approval, because the push, the pull request calls and the comment lookup take time. The guide already offers only Cancel and Stop. |

### 2. CodeMirror 6 for each complete document

Each document is one CodeMirror text. The outline moves to a heading. Search, faults on the line, undo, line numbers and the compare view come from the library.

| Candidate | Packages | Real files unchanged after open and read back | One edit at 49 KB, median | Decision |
| --- | --- | --- | --- | --- |
| CodeMirror 6, Markdown grammar, compare view | 16, MIT | 25 of 25 | 0.2 ms | Selected |
| Native field with a highlight layer | 0 | 25 of 25 | 6 ms | Own code for search, inline faults, hidden characters and compare |
| Milkdown 7.23 kit, rich text | 144 | 4 of 25 | Not measured | Rewrites tables, list marks and spaces |
| TipTap 3.35 with Markdown, no table extension | 44, MIT | 0 of 25 | Not measured | Lost a table and changed `<name>` to `&lt;name&gt;` |

Headless Chrome 158 with a strict content policy, 25 files from five real drafts. The [lab scripts](../../../spikes/specification-editor/lab/compare.mjs) reproduce it.
The rich-text editors gave the same counts without the strict policy. One field for each requirement was rejected:
it cannot correct a heading level or a missing section, which are the real faults.
An earlier draft of this design recommended the native field. The measurements changed that.
Both editors met the typing target, so speed alone does not justify the library. The inline faults, the search and the compare view do.

The text changes only at carriage returns, so line endings have their own rule. The library does not mark each direction and joining character by default; the page extends its list.
With the style nonce, the content policy still reported a blocked data image in the lab. Task 3.1 finds its source before the page code.
The library sits behind a small interface.

### 3. Show what each stage reads

A panel shows the result of the source parsers for the present text: requirement IDs and scenarios, allowed paths, open questions, sizes and headings.
There is no Markdown preview. The operator edits for Aegean, and a preview can hide text.

### 4. A command and a thin page

`aegean edit` is a command, so the guide keeps one route to each effect. The server holds each rule. The page shows data and sends complete texts.

| Route | Effect |
| --- | --- |
| `GET /` and its two assets | Page code, without document text |
| `POST /api/open` | Exchanges the start code for a session key; returns the documents |
| `PUT /api/documents/ID` | Saves one document from its base digest and complete text |
| `GET /api/changes` | Shows the Git comparison with the first draft or the last recorded revision |
| `POST /api/finish`, `POST /api/stop` | Ends the session |

The comparison and the restored text come from `candidateGit`. The page contains no difference algorithm.
The first draft is the first commit after the run base that contains the specification folder.

The start code never goes into a process argument or into the printed output. On macOS the command gives the address with the code to `osascript` on standard input.
This handoff is not tested on the host yet (task 2.5). While it waits, the terminal shows the address without the code.
Key `o` opens the page again with a new start code, which replaces the older page. If the browser does not open, key `a` gives one address with a new start code to `pbcopy` on standard input,
and the terminal says that the address is on the clipboard. The code works once and for 60 seconds, and the server listens only on the loopback address.
So a copy in a clipboard history, or on another device through Universal Clipboard, gives no access after that. Key `q` stops.
The result is `{ run, outcome, changed, faults, warnings }`. Finish and Stop exit with 0, and Ctrl-C exits with 130.
The command needs no verifier VM, no subscription login and no model. It reserves nothing, and it reads the page files once at the start.

### 5. Access

| Threat | Control |
| --- | --- |
| A web page in the same browser, or DNS rebinding | Exact `Host`; exact `Origin` on each write and no other `Origin` on a read; session key in a request header; JSON only; no CORS answer; no cookie |
| Another account on the Mac | Loopback is shared, so each read needs the session key |
| A start code in the process list, the output or the history | Not in a process argument or the printed output; the fallback uses the clipboard (decision 4). Single use, 60 seconds, in the address fragment, which the page then removes. A used code is refused visibly |
| A lost or reloaded tab | The key stays in the session storage of that tab and origin; a new start replaces it |
| Text from a model | DOM text nodes only; a policy of `default-src 'none'` with own script, style and connection, a nonce for the library styles, and Trusted Types; no frame |
| A request for another file | Fixed document IDs; no path in a request. One file adapter for each read and write: documents, staging files, the request and the answers. Each mode has one trusted root: the run directory for a run, and the private request folder for a new request. Each folder from that root to the file is a real folder, not a link, and the file is regular with one link. Directly before a rename, the adapter checks that the target folder still has the device and inode numbers that it checked |
| Load | One session, 8 connections, 10 seconds for a request, 500,000 bytes for a body |

A same-origin read without an `Origin` header is accepted, because a browser does not always send one; it still needs the session key.
A process of the same account can already edit the files. The page gives it no approval, command or model call. A browser extension can read the page.
Node has no rename relative to an open folder, so a short window stays between the folder check and the rename. Only a process of the same account can use it.
The terminal approval prints the complete change and does not depend on the page. It escapes control characters.
For the specification approval it calls `git diff --text`, so a Git attribute such as `*.md -diff` cannot show a document as a binary file. A test showed that the present call hides two sentences.
It refuses a view that still names a binary file. The views of `revise` and `publish` do not change, because a candidate can contain real binary files.
Basis: GitHub guidance on [localhost](https://github.blog/security/application-security/localhost-dangers-cors-and-dns-rebinding/)
and [DNS rebinding](https://github.blog/security/application-security/dns-rebinding-attacks-explained-the-lookup-is-coming-from-inside-the-house/).

### 6. A short lock for each save

A save holds the run lock only for its check and its write, a few milliseconds. The lock never spans human time, and a save never reads the ledger.

**Edit lease.** The page can save only while its lease file is in the run directory.

1. When the session opens, the command takes the run lock as the editor, writes the lease with a random session ID and releases the lock.
2. It reads the ledger: the state, the owner, the generation and the pilot authorisation of the run.
3. It takes the lock again. If the lease is gone, another command ran during the read. The command then stops and tells the operator to open the page again.
4. Each other command deletes the lease when it takes the run lock, before it reads or writes anything. `executionLock` does this for each lock that is not the editor's, so a new command cannot omit it.
   `recover` makes its lock folder with its own `mkdir`, so it calls the same function. The budget lock and the host configuration lock do not delete the lease.

So while the lease exists, no other command of this host held the run lock after the ledger read. This depends on a rule of the present source: each write to the ledger record of a run happens under the lock of that run.
The writers are `resume`, the typed decisions, `cancel` and `recover`. `prepare` creates the run before an editor can open it.
A guard test lists the call sites that write the ledger record of a run. It fails when a call site is added or moved, so a reviewer must check the lock of that call. It cannot prove the lock itself.

**A save.**

1. The saves of one session wait in a queue, so two requests cannot pass the same check.
2. The save takes the run lock as the editor. If another command holds the lock, the save is refused, and the page tries again later.
3. Under the lock, the save checks that the lease has its session ID, that the pilot authorisation has not expired, and that the file on disk has the digest that the page started from.
4. It writes a staging file in the run directory, syncs it, renames it into the change folder, syncs that folder and releases the lock.
5. The staging files belong to the editor. Under the lock, a save removes each staging file that an earlier stopped save left.

A save needs no network, no ledger read and no retry. The editor never uses the wrapper of the typed decisions, which reads the ledger and can write it for a repository permit.

**Other commands.** An approval deletes the lease when it takes the lock to build its view, so no save follows it. A save before an approval makes the folder differ from the recorded revision, so `approve` refuses, as today.
The digest check of each later resume stays as a second control.
`resume` and `approve` wait up to two seconds for a lock of the editor, so a save does not refuse them. They also wait for a lock folder without an owner record, because its owner can still write that record.

**A stopped editor.** The lock folder records the process and the kind of its owner. On Ctrl-C or a stop signal, the editor completes a save in progress and then releases the lock.
If the process stops in another way while it holds the lock, the folder stays. No command removes a lock by itself: two commands that each removed an abandoned lock could each remove the new lock of the other.
After two seconds the command refuses, as today, and the operator runs `aegean recover --run ID --confirm-stopped`, which checks that the process stopped.

**Outside editors.** An outside editor does not take the lock. If it writes after the check and before the rename of a save, the save replaces its text.
The outside editor still has its buffer. The page cannot prevent this, so it is a stated limit.

**Durability.** The file is synced before the rename, and the folder after it, as the pilot record already does. So a completed save survives a process stop.
The plan makes no claim for a power loss: Apple documents that `fsync` can leave data in the cache of the drive, and no test covers a power loss.
If the sync before the rename fails, the save fails and the old text stays. If the folder sync after the rename fails, the new text is in place, and the page shows the save as complete with a warning.
A stop before the rename leaves the old text and a staging file, which the next save removes.

### 7. Page

```text
Specification   run …4f2a9              Saved 21:40   5 h left   [Stop] [Finish]
--------------------------------------------------------------------------------
Review notes  2 ?  | ## ADDED Requirements              | Read by
Contract      1 !  |                                    |  Test writer, Builder,
  R001 …           | ### Requirement: Reject a repeat   |  reviewer, archive
  R002 …           | The command MUST print …           | 8 requirements
Allowed paths      |                                    |  R001 …  2 scenarios
Proposal           | #### Scenario: Repeat              | Test writer 12 of 60 KB
Design             | - **WHEN** …                       | Builder 29 of 60 KB
Tasks              |                                    | ! Line 41: use level 3
[Compare]          |                                    |
```

Navy, pale blue and peach from the documentation, system fonts, one accent, a light and a dark theme, few controls.
The prototype shows this page. The operator accepts the look before the page code.

### 8. Packaging

The page is TypeScript, HTML and CSS under `web/`, with its own compiler settings for browser types. The build writes it to `dist/web`,
so the release hash covers it and the installer does not change. The build script compiles `web/` and copies the HTML and the CSS.
A guard test keeps `src/` independent of `web/`.
The browser loads the library as 16 modules (1.3 MB, uncompressed) from the local server through an import map. The server reads them once from the release, so a bundler is not necessary.

### 9. The question step

The [guided specification](../guided-specification/design.md#4-questions-before-the-draft) owns the question call, the state of the questions,
the answer file and the answers in the terminal. The page is a client: it shows the questions and saves the answers through the same function as the terminal.
The page never starts a model call:

1. The page saves the idea. The terminal runs `aegean prepare`, which binds the request.
2. The operator types the pilot authorisation in the terminal, if one is necessary.
3. The terminal runs `aegean clarify`. The questions are then pending.
4. `aegean edit` shows the questions and saves the answers to their own file. The request does not change: a changed request would make the authorisation invalid.
5. The terminal runs `aegean resume`. When each question has an answer, there are no questions, or the operator skipped them, it seals the answers in one file that does not change after that.
   Then it drafts. `aegean edit` then shows the documents.

Both pinned CLIs accept a JSON schema (`--json-schema`, `--output-schema`), so no agent library is necessary. One parser checks each answer.
Claude returned the value in `structured_output`, and the schema worked with `--tools ""` and `--restricted`.

Measured on 1 December 2026 with the operator's approval: eight calls, made-up requests, no tools, no project data.

| Prompt and provider | Calls | Questions in each answer | Seconds | Input tokens | Output tokens |
| --- | --- | --- | --- | --- | --- |
| First prompt, Claude Sonnet 5.5, medium | 1 | 0 | 1.4 | 2,887 | 53 |
| First prompt, Codex gpt-6.1-sol, low | 1 | 0 | Not recorded | 8,765 | 37 |
| Corrected prompt, Claude | 3 | 5 | 5.1 to 6.7 | 2,968 to 3,199 | 587 to 811 |
| Corrected prompt, Codex | 3 | 5 | 11.2 to 13.9 | 8,818 to 8,964 | 406 to 551 |

The first prompt told the model to decide each other matter itself, and an unclear request got no question. All six answers of the corrected prompt had the agreed form.
Limits: the author of the prompt judged [the questions](../../../spikes/specification-editor/lab/live-2026-12-01.md). The calls had no project files, and they used a lower effort than the Scout.
So the time and the tokens in the product are not measured, and they will be higher. Each model asked five questions even for a request that was almost exact, so the recommended answers are selected and one action accepts them.
For the same request the two models recommended different answers, so the operator must read them.

A pilot needs two typed confirmations in the terminal: the authorisation before the questions, and the approval at the end. The page waits for each one.

## Plan checks

| Area | Plan |
| --- | --- |
| Capacity | One operator, one run, six documents. Limits: 200,000 bytes for a document, one save in flight, a lock of a few milliseconds for each save. One ledger read when the page opens, and none for a save. The archive copy: 256 files and 4,000,000 bytes. Measured typing cost above. Not measured yet: the time of the Git byte check after a save (task 1.3). |
| Concurrency | A queue for the saves of a session, the run lock for each check and write, and an edit lease that each other command deletes. A guard test fails when a call site that writes the ledger record of a run changes, so a reviewer checks its lock. Tests force the order of two saves, a command during the ledger read of the open, a save during the typed approval, an approval between two saves and `recover` during a session. No lock during human time, and no automatic lock removal. |
| Data integrity | Exact-text tests for each character class and line ending. A stop at each step of a save leaves the complete old or new text, and the next save removes the staging file. The file and its folder are synced. Git gets no commit unless the staged bytes equal the files, and each digest reads bytes. |
| Code quality | One parser for each rule and one file adapter for each read and write. Layer tests cover the new modules. The server has no framework. CodeMirror is the only new dependency, with exact pins. |
| Verification | Domain, HTTP and guide tests in CI, and a parity test with the pinned OpenSpec CLI. One script drives Chrome on the host through the DevTools protocol, with the WebSocket of Node and no new package. The prototype passes 26 of 26 tests. They do not cover a save in progress, a linked parent folder, read errors in the checks, a file other than the six documents, or the heading forms that only OpenSpec accepts. In one manual run, each of 10 removed controls made a test fail; CI does not repeat that run. Gaps: no browser in CI, because the runner's version changes; Safari by hand; no power-loss test, so the plan claims durability only for a process stop. |
| Observability | The private log records times and counts. The pilot note records review minutes, faults found and conflicts. |
| Recovery | Saved text is on disk. `aegean edit` continues; the first draft can be restored; a lock that a stopped editor left needs `aegean recover`, as each other abandoned lock; `aegean rollback` gives the present guide, and the ledger has no new field, so the older release can read it. |

## Measures of success

Measure on the first pilot after installation:

- The operator edits, records and starts the approval without a terminal editor.
- No later stage refuses the approved specification for a reason in decision 1. A repair is not included, because it adds findings to the Builder prompt.
- No edit is lost, and the private log has no document text.
- The review takes less than 15 minutes, the target of the guided specification.

One run is not enough evidence to accept the change.

## Risks / Trade-offs

- **A small front end to maintain** → no framework, one page, rules on the server side.
- **A library can change the text of the page** → exact pins and the release hash; the typed approval prints the complete change without the page.
- **The checks refuse a draft that works today** → each rule is an existing refusal, moved earlier. These rules are new: a heading form that only OpenSpec reads,
  a heading in a fenced block, a closing `#` sequence, a name of more than 200 characters, a file other than the six documents, invalid UTF-8 (a stage would replace it),
  a control character, a missing review notes file and the 200,000-byte limit.
- **A stopped editor holds the run lock** → the editor completes a save before it stops on Ctrl-C. After another stop, `aegean recover` removes the lock, as for each other command.
- **A Git attribute hides text in the view of `revise` or `publish`** → this change forces text only in the specification approval, where each file must be text. A candidate can contain real binary files, so those views need their own change.
- **An outside editor writes at the same moment as a save** → the save can replace that text, and the outside editor keeps its buffer (decision 6).
- **The main branch changes before the merge** → the archive can then differ from the check. The archive keeps its own refusal.
- **A repair needs more bytes than the check reserved** → the page shows the bytes that remain for the Builder.
- **A browser differs from Chrome** → the manual check covers Safari before the pilot.
- **The operator edits the contract and forgets the review notes** → the page shows open questions until the notes change.

## Migration Plan

Install between runs, then run `aegean qualify`. A pilot authorisation binds the installed release, so a run with an open authorisation cannot continue after an installation.
`aegean rollback` to the same release makes that authorisation valid again until it expires. There is no data migration.
This change adds no field to the ledger, so an older release can read the ledger after a rollback.
For a rollback, use `aegean rollback`; saved edits are ordinary files.

## Decisions of the operator

Answered on 1 December 2026. The answers do not approve implementation.

1. **Library.** CodeMirror 6.
2. **Place of the questions.** In the browser page.
3. **Who asks.** Claude first. Codex later, because the policy fixes the role to Claude and a Codex questioner needs containment evidence.
4. **Limits.** The limits of 26 November stay: one call with at most 5 questions before the draft, and one redraft.
5. **OpenSpec.** The archive check now. Readable names and the present specifications for the Scout in a later proposal, with the question step.
6. **Start.** An idea in a sentence or two.

Answered on 2 December 2026, after the review. The answers do not approve implementation.

7. **Checks first.** Task group 1 is its own pull request. It is installed before the editor work starts.
8. **Request form and question screen.** Both stay in this change. They come last, after the terminal question path of the guided specification and after the document editor.

## Review of 1 December 2026

An independent review of the first version (commit `a64279a`) found eleven faults. This version corrects them in decisions 1, 2, 4, 5, 6 and 9,
the plan checks, the risks and the migration plan, and in the specifications and tasks of both changes.

## Review of 2 December 2026

A second review, of commit `80d71e5`, found eleven more faults. Each one was confirmed against the source, the pinned CLI or a synthetic Git test, and this version corrects them.
Four corrections differ from the proposals of the review:

| Fault | Correction | Reason |
| --- | --- | --- |
| The lock counter can retry for ever, or accept an old state of the run | An edit lease that each other command deletes ([decision 6](#6-a-short-lock-for-each-save)) | A save then reads no ledger, so it needs no counter, no network and no retry |
| A retry can give the draft of other answers | One sealed answer file for each run, with its digest in the identity of the draft call, and no new ledger field ([guided decision 4](../guided-specification/design.md#4-questions-before-the-draft)) | The ledger schema is strict, so a new run field makes the shared ledger unreadable to an older release. A digest in the pull request could show answers that are one of a few options |
| Git can show a document as binary in the approval | `git diff --text` in the specification approval, and a refusal of a view that names a binary file ([decision 5](#5-access)) | One flag is sufficient, so a view built from the blobs is not necessary |
| The fallback prints the start code | The fallback gives the address to the clipboard ([decision 4](#4-a-command-and-a-thin-page)) | The operator types no pairing code |

The other seven corrections follow the review:

1. Each Git read for a digest or the copy uses bytes, and the record step compares the staged bytes with the files before the commit.
2. The change folder holds only the six documents, and the archive copy holds exact base files, with limits.
3. A closing `#` sequence and a name of more than 200 characters are faults.
4. Each mode of the file adapter has a trusted root.
5. No command removes a lock by itself.
6. The durability claim covers a process stop only.
7. In comment mode, `resume` checks the pilot deadline directly before it records the approval.

While it confirmed the first fault, this revision found a related one. With `* text=auto`, Git stores CRLF line ends as LF, so the record step also committed and then refused.
Decision 1 now refuses such a file before the commit.
