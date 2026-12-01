# Design: specification editor

## Context

See [Why](proposal.md#why) for the evidence. These facts shape the design:

- The documents are files in the run worktree. `aegean resume` records an edit as a commit, and the approval refuses an unrecorded edit.
- No lock or permit spans a human wait. The approval checks the exact revision before and after the typed confirmation.
- The test Auditor gets only the contract. The Builder prompt gets five documents and not the review notes.
- The contract defines exact output text, so an editor must not rewrite text.
- Two of five real drafts have `<…>` text outside code. An HTML view can hide it.
- The Builder and verifier containers have no network, so candidate code cannot reach a local server.

## Goals / Non-Goals

**Goals:** no terminal editor for the six documents and the request; no late fault that the review could show; less authority than any text editor has.

**Non-Goals:** rich text, a general file editor, shared editing, another device.

## Decisions

### 1. One owner for the checks

| Stage that refuses | Rule | Present owner |
| --- | --- | --- |
| Test stage | 1 to 100 `Requirement:` headings, each at level 3 | `publicRequirements` |
| Test Auditor call | Complete prompt of 60,000 bytes or less | `testAuditorPrompt` |
| First Builder call | Prompt, required source files and margin of 60,000 bytes or less | `builderPrefix`, `sourceContext` |
| Verifier | Valid `allowed-paths.txt` | `parseAllowedPaths` |
| Archive | `openspec archive RUN --yes --json` accepts a private copy | The pinned CLI, telemetry off |
| Each stage | Six regular UTF-8 files of 200,000 bytes or less | `readBoundedEvidenceFile` |

A pure domain function takes the documents, the sizes and the CLI report. `resume`, `status`, `approve` and the editor use it.
The gate is the approval. It does not run again later, so it cannot stop a run that is already approved.
`openspec validate` is not sufficient. In a synthetic second run that adds a requirement with a present name, `validate` gives only a warning and the archive refuses.
Strict mode is too strong: it refuses all five real drafts, three of them for warnings only. So the check does the archive itself, on a private copy.
The archive refused two real drafts and four synthetic cases, and it accepted three real drafts.
The heading rule stays separate. With one heading at level 3 and one at level 2, the archive accepts the change.
The test stage and the archive then omit the second requirement without a message.
The private copy holds the change and the `openspec/` folder of the base commit, so the CLI uses the configuration and the specifications of the project.
The base commit is reviewed and frozen, so candidate files cannot select that configuration. The worktree does not change.
The CLI took 70 ms on the largest draft (three runs). The required source files took about 250 ms (two drafts); a session reads them once.

The Scout gate does not change. It keeps a draft with a heading fault, because the operator can correct it without another model call.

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

The text changes only at carriage returns, so line endings have their own rule. The library does not mark each direction and joining character by default; the page extends its list.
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

While it waits, the terminal shows the address. Key `o` opens the page again with a new start code, which replaces the older page; key `q` stops.
The result is `{ run, outcome, changed, faults, warnings }`. Finish and Stop exit with 0, and Ctrl-C exits with 130.
The command needs no verifier VM, no subscription login and no model. It reserves nothing, and it reads the page files once at the start.

### 5. Access

| Threat | Control |
| --- | --- |
| A web page in the same browser, or DNS rebinding | Exact `Host`; exact `Origin` on each write; session key in a request header; JSON only; no CORS answer; no cookie |
| Another account on the Mac | Loopback is shared, so each read needs the session key |
| A start code in the process list or the history | Single use, 60 seconds, in the address fragment, which the page then removes. A used code is refused visibly |
| A lost or reloaded tab | The key stays in the session storage of that tab and origin; a new start replaces it |
| Text from a model | DOM text nodes only; a policy of `default-src 'none'` with own script, style and connection, a nonce for the library styles, and Trusted Types; no frame |
| A request for another file | Fixed document IDs; no path in a request; regular files with one link; no symbolic link |
| Load | One session, 8 connections, 10 seconds for a request, 500,000 bytes for a body |

A process of the same account can already edit the files. The page gives it no approval, command or model call.
A browser extension can read the page. The terminal approval prints the complete change, so it is an independent view.
Basis: GitHub guidance on [localhost](https://github.blog/security/application-security/localhost-dangers-cors-and-dns-rebinding/)
and [DNS rebinding](https://github.blog/security/application-security/dns-rebinding-attacks-explained-the-lookup-is-coming-from-inside-the-house/).

### 6. Saves without a lock

A save compares the digest on disk with its base digest. It then writes a temporary file in the run directory, syncs it and renames it into the specification folder.
A command that executes the run creates its marker in the run directory, which changes the modification time of that directory.
Before a save, the store looks for the marker. If the modification time changed, it reads the run state again. Temporary files use a subfolder, so a save does not cause that read.
A race with a record or an approval fails closed through the present digest checks. A new lock could block `resume` after a crash, so there is none.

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

The guided specification owns the call, its limits and the answer file. The page never starts a model call:

1. The page saves the idea. The terminal runs `aegean prepare`, which binds the request.
2. The operator types the pilot authorisation in the terminal, if one is necessary.
3. The terminal runs `aegean clarify`, with the admission, limits and records of the other model calls.
4. `aegean edit` shows the questions and saves the answers to their own file. The request does not change: a changed request would make the authorisation invalid.
5. The terminal runs `aegean resume`, which drafts. `aegean edit` then shows the documents.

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
| Capacity | One operator, one run, six documents. Limits: 200,000 bytes for a document, one save in flight. Measured typing cost above. |
| Concurrency | Digest comparison for each save. Tests: two pages, an outside edit, `resume` and `approve` during a session. No lock during human time. |
| Data integrity | Exact-text tests for each character class and line ending. A stop at each step of a save leaves old or new text and no extra file. |
| Code quality | One parser for each rule. Layer tests cover the new modules. The server has no framework. CodeMirror is the only new dependency, with exact pins. |
| Verification | Domain, HTTP and guide tests in CI. One script drives Chrome on the host through the DevTools protocol, with the WebSocket of Node and no new package. The prototype passes 26 of 26 tests, and each of 10 removed controls made a test fail in a manual run. Gaps: no browser in CI, because the runner's version changes; Safari by hand. |
| Observability | The private log records times and counts. The pilot note records review minutes, faults found and conflicts. |
| Recovery | Saved text is on disk. `aegean edit` continues; the first draft can be restored; `aegean rollback` gives the present guide. |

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
- **The checks refuse a draft that works today** → each rule is an existing refusal, moved earlier. These rules are new: a requirement that the test stage would omit, invalid UTF-8 (a stage would replace it), a missing review notes file and the 200,000-byte limit.
- **The main branch changes before the merge** → the archive can then differ from the check. The archive keeps its own refusal.
- **A repair needs more bytes than the check reserved** → the page shows the bytes that remain for the Builder.
- **A browser differs from Chrome** → the manual check covers Safari before the pilot.
- **The operator edits the contract and forgets the review notes** → the page shows open questions until the notes change.

## Migration Plan

Install between runs, then run `aegean qualify`. An installation ends each open pilot authorisation, and such a run can then only be cancelled.
There is no data migration. For a rollback, use `aegean rollback`; saved edits are ordinary files.

## Decisions of the operator

Answered on 1 December 2026. The answers do not approve implementation.

1. **Library.** CodeMirror 6.
2. **Place of the questions.** In the browser page.
3. **Who asks.** Claude first. Codex later, because the policy fixes the role to Claude and a Codex questioner needs containment evidence.
4. **Limits.** The limits of 26 November stay: one call with at most 5 questions before the draft, and one redraft.
5. **OpenSpec.** The archive check now. Readable names and the present specifications for the Scout in a later proposal, with the question step.
6. **Start.** An idea in a sentence or two.

Recommended and not yet answered: the checks first, as their own pull request; the request document last.
