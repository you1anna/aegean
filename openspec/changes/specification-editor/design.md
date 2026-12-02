# Design: specification editor

## Context

See [Why](proposal.md#why) for the evidence. These facts shape the design:

- The documents are files in the run worktree. `aegean resume` records an edit as a commit, and the approval refuses an unrecorded edit.
- No lock or permit spans a human wait. The approval checks the exact revision before and after the typed confirmation.
- Each command that changes a run on this host holds the run lock, a folder in the run directory. A ledger read clones the control branch from GitHub.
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
| Test stage | 1 to 100 requirement headings. Each line that the test stage or OpenSpec can read as a requirement heading is exactly `### Requirement: name`, outside a code block | One heading parser in the domain. `publicRequirements` uses it |
| Test stage | No specification file other than `specs/contract/spec.md`. The archive applies each `specs/*/spec.md`, and the test stage reads only the contract | The fault function |
| Test Auditor call | Complete prompt of 60,000 bytes or less | `testAuditorPrompt` |
| First Builder call | Prompt, required source files and margin of 60,000 bytes or less | `builderPrefix`, `sourceContext` |
| Verifier | Valid `allowed-paths.txt` | `parseAllowedPaths` |
| Archive | `openspec archive RUN --yes --json` exits with success and a valid result on a private copy | The pinned CLI, telemetry off |
| Each stage and the approval view | Each file of the change is a regular UTF-8 file of 200,000 bytes or less, without NUL or another control character except tab, line feed and carriage return | `readBoundedEvidenceFile` and the fault function |

A pure domain function takes the bytes or the read error of each file, the sizes and the CLI report. `resume`, `status`, `approve` and the editor use it.

**Headings.** OpenSpec 2.0.0 reads `/^###\s*Requirement:\s*(.+)\s*$/i`, so it accepts any letter case and any number of spaces.
It skips a heading in a fenced code block. `publicRequirements` reads only `### Requirement: ` with one space, and it reads fenced lines too.
So `###  Requirement: Two` goes into the archive and not into the tests, without a message.
The parser marks each line that either reader can take as a requirement heading. Each such line that is not exact, or that is in a fenced block, is a fault.
An example of a heading goes in a block that is indented by four spaces, which neither reader reads.
A CI test runs the pinned CLI and the parser on the same files, so an OpenSpec update that reads headings differently fails the test.

**Archive.** `openspec validate` is not sufficient. In a synthetic second run that adds a requirement with a present name, `validate` gives only a warning and the archive refuses.
Strict mode is too strong: it refuses all five real drafts, three of them for warnings only. So the check does the archive itself, on a private copy.
The archive refused two real drafts and four synthetic cases, and it accepted three real drafts.
With one heading at level 3 and one at level 2, the archive accepts the change, and the test stage and the archive omit the second requirement.

**Private copy.** The copy holds each Git blob of the change folder at the checked commit, and the `openspec/` folder of the base commit.
It accepts only modes 100644 and 100755, with the size limit for each file and a limit on the number of files.
A link, a submodule or another type is a fault, and the CLI does not start. The pinned CLI follows links and creates them in its archive code.
The base commit is reviewed and frozen, so candidate files cannot select the configuration. The worktree does not change.
The CLI must exit with success and give a valid result. A crash, a timeout or output that the check cannot read makes the check unavailable.
The approval checks the recorded commit. `status` and the page check the working files with the same rules, and the result names the files that it checked.
The CLI took 70 ms on the largest draft (three runs). The required source files took about 250 ms (two drafts); a session reads them once.

**Sizes.** The sizes come from the stored bytes, with the run ID, the frozen project commands, the prompt builders and the framing of the required source files.
A carriage return counts. A review fixture with CRLF line ends measured 59,990 bytes from the editor text and 60,990 bytes from the stored bytes.
Tests check one byte below and one byte above each limit.

The Scout gate does not change. It keeps a draft with a heading fault, because the operator can correct it without another model call.

#### Where the checks run

| Step | Rule |
| --- | --- |
| Record, `resume` at `spec-drafted` | Before it stages a file, it refuses unsafe input: a path outside the change folder, a link or a file that is not regular. It records content faults and reports them. This includes invalid allowed paths, which `resume` refuses today; that refusal then stays only at the approval, where `buildSpecArtifact` already makes it. |
| Local approval | `approve` checks the recorded commit before the prompt. After the typed confirmation, it proves that the artifact did not change, as today. |
| Comment approval | `resume` checks the recorded commit before it pushes the specification and reads an approval comment. With a fault, it pushes nothing and reads no comment. |
| After the approval | No check. `buildSpecArtifact` runs at each later resume and at publication, so the checks stay out of it. An unavailable CLI cannot stop an approved run. |
| Pilot expiry | `approve` refuses an expired pilot authorisation before the prompt and after it. The guide already offers only Cancel and Stop. |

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
This handoff is not tested on the host yet (task 2.4). While it waits, the terminal shows the address without the code.
Key `o` opens the page again with a new start code, which replaces the older page. If the browser does not open, key `a` prints one address with a start code, which expires after 60 seconds. Key `q` stops.
The result is `{ run, outcome, changed, faults, warnings }`. Finish and Stop exit with 0, and Ctrl-C exits with 130.
The command needs no verifier VM, no subscription login and no model. It reserves nothing, and it reads the page files once at the start.

### 5. Access

| Threat | Control |
| --- | --- |
| A web page in the same browser, or DNS rebinding | Exact `Host`; exact `Origin` on each write and no other `Origin` on a read; session key in a request header; JSON only; no CORS answer; no cookie |
| Another account on the Mac | Loopback is shared, so each read needs the session key |
| A start code in the process list, the output or the history | Not in a process argument or the normal output (decision 4). Single use, 60 seconds, in the address fragment, which the page then removes. A used code is refused visibly |
| A lost or reloaded tab | The key stays in the session storage of that tab and origin; a new start replaces it |
| Text from a model | DOM text nodes only; a policy of `default-src 'none'` with own script, style and connection, a nonce for the library styles, and Trusted Types; no frame |
| A request for another file | Fixed document IDs; no path in a request. One file adapter for each read and write: documents, staging files, the request and the answers. Each folder from the run directory to the file is a real folder, not a link, and the file is regular with one link |
| Load | One session, 8 connections, 10 seconds for a request, 500,000 bytes for a body |

A same-origin read without an `Origin` header is accepted, because a browser does not always send one; it still needs the session key.
A process of the same account can already edit the files. The page gives it no approval, command or model call. A browser extension can read the page.
The terminal approval prints the complete change and does not depend on the page. It escapes control characters, and the checks refuse a file that Git would show as binary.
Basis: GitHub guidance on [localhost](https://github.blog/security/application-security/localhost-dangers-cors-and-dns-rebinding/)
and [DNS rebinding](https://github.blog/security/application-security/dns-rebinding-attacks-explained-the-lookup-is-coming-from-inside-the-house/).

### 6. A short lock for each save

A save holds the run lock only for its check and its write, a few milliseconds. The lock never spans human time.

1. The saves of one session wait in a queue, so two requests cannot pass the same check.
2. The save takes the run lock. If another command holds the lock, the save is refused, and the page tries again later.
3. Each command that takes the lock increments a counter in the run directory. Under the lock, the save compares the counter with its value before the last ledger read.
   If the counter changed, the save releases the lock, reads the ledger again and starts again. A ledger read at each save would need the network and take too long.
4. With the counter unchanged, the save checks the state, the owner generation, the pilot expiry and the digest of the file on disk.
   It writes a staging file in the run directory, syncs it, renames it into the change folder, syncs that folder and releases the lock.
5. The staging files belong to the editor. Under the lock, a save removes each staging file that an earlier stopped save left.

The prototype read the modification time of the run directory. With the lock, its own lock folder changes that time, so the counter replaces it.

**Other commands.** A save before an approval makes the folder differ from the recorded revision, so `approve` refuses, as today.
A save after an approval sees a changed counter, reads the ledger and is refused. The digest check of each later resume stays as a second control.
`resume` and `approve` wait up to two seconds for a lock that the editor holds, so a save does not refuse them.

**A stopped editor.** The lock folder records its owner. If the editor stops while it holds the lock, the folder stays.
A command that finds a lock of the editor whose process no longer runs removes it. Each other lock keeps the present rule: the operator inspects it.

**Outside editors.** An outside editor does not take the lock. If it writes after the check and before the rename of a save, the save replaces its text.
The outside editor still has its buffer. The page cannot prevent this, so it is a stated limit.

**Durability.** The file is synced before the rename, and the folder after it, as the pilot record already does. So a completed save survives a process stop and a power loss.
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
5. The terminal runs `aegean resume`, which drafts only when each question has an answer or the operator skipped them. `aegean edit` then shows the documents.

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
| Capacity | One operator, one run, six documents. Limits: 200,000 bytes for a document, one save in flight, a lock of a few milliseconds for each save. A ledger read only after another command took the lock. Measured typing cost above. |
| Concurrency | A queue for the saves of a session, the run lock for each check and write, and a lock counter for the ledger state. Tests force the order of two saves, a save during the typed approval and an approval between two saves. No lock during human time. |
| Data integrity | Exact-text tests for each character class and line ending. A stop at each step of a save leaves the complete old or new text, and the next save removes the staging file. The file and its folder are synced. |
| Code quality | One parser for each rule and one file adapter for each read and write. Layer tests cover the new modules. The server has no framework. CodeMirror is the only new dependency, with exact pins. |
| Verification | Domain, HTTP and guide tests in CI, and a parity test with the pinned OpenSpec CLI. One script drives Chrome on the host through the DevTools protocol, with the WebSocket of Node and no new package. The prototype passes 26 of 26 tests. They do not cover a save in progress, a linked parent folder, read errors in the checks, a file other than the six documents, or the heading forms that only OpenSpec accepts. In one manual run, each of 10 removed controls made a test fail; CI does not repeat that run. Gaps: no browser in CI, because the runner's version changes; Safari by hand; no power-loss test. |
| Observability | The private log records times and counts. The pilot note records review minutes, faults found and conflicts. |
| Recovery | Saved text is on disk. `aegean edit` continues; the first draft can be restored; a lock that a stopped editor left goes when its process no longer runs; `aegean rollback` gives the present guide. |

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
  a heading in a fenced block, invalid UTF-8 (a stage would replace it), a control character, a missing review notes file and the 200,000-byte limit.
- **A stopped editor holds the run lock** → the lock records its process, and the next command removes it when that process no longer runs.
- **An outside editor writes at the same moment as a save** → the save can replace that text, and the outside editor keeps its buffer (decision 6).
- **The main branch changes before the merge** → the archive can then differ from the check. The archive keeps its own refusal.
- **A repair needs more bytes than the check reserved** → the page shows the bytes that remain for the Builder.
- **A browser differs from Chrome** → the manual check covers Safari before the pilot.
- **The operator edits the contract and forgets the review notes** → the page shows open questions until the notes change.

## Migration Plan

Install between runs, then run `aegean qualify`. A pilot authorisation binds the installed release, so a run with an open authorisation cannot continue after an installation.
`aegean rollback` to the same release makes that authorisation valid again until it expires. There is no data migration.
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
