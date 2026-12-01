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
| Archive | `openspec validate RUN --json` reports no error | The pinned CLI, telemetry off |
| Each stage | Six regular UTF-8 files of 200,000 bytes or less | `readBoundedEvidenceFile` |

A pure domain function takes the documents, the sizes and the CLI report. `resume`, `status`, `approve` and the editor use it.
The gate is the approval. It does not run again later, so it cannot stop a run that is already approved.
The gate does not use `--strict`: strict mode refuses all five real drafts, three of them for warnings only.
The archive refused each contract for which `validate` reported an error: two real drafts and three synthetic cases. It accepted the others.
The heading rule stays separate. With one heading at level 3 and one at level 2, `validate` gives only a warning.
The test stage and the archive then omit the second requirement without a message.
The CLI runs on a private copy of the change and of the `openspec/` folder at the base commit, so it uses the configuration and the specifications of the project.
The base commit is reviewed and frozen, so candidate files cannot select that configuration. The worktree does not change.
The CLI took 70 ms on the largest draft (three runs). The required source files took about 250 ms (two drafts); a session reads them once.

The Scout gate does not change. It keeps a draft with a heading fault, because the operator can correct it without another model call.

### 2. A plain text field for each complete document

Each document is one native text field with a highlight layer. The outline moves to a heading. Undo, selection, spelling and assistive technology stay native.

| Alternative | Why not |
| --- | --- |
| Rich text | It rewrites Markdown, and the contract is exact. |
| One field for each requirement | It cannot correct a heading level or a missing section, which are the real faults. |
| CodeMirror 6 with Markdown | 24 packages (npm, 1 December 2026, all MIT). It adds search and line numbers. PR #8 declined a library to keep exact pins. |

Measured with synthetic text, 200 edits for each size, in headless Chrome 158 on the primary host:

| Document | Median for one key | Maximum |
| --- | --- | --- |
| 13 KB | 1.2 ms | 4.9 ms |
| 49 KB (largest real draft, all files) | 4.2 ms | 7.5 ms |
| 200 KB (limit) | 18.1 ms | 29 ms |

The layer and the field wrapped equally at 98 widths. The field changed only carriage returns, so line endings have their own rule. Safari is not measured.
Both show characters in stored order, so a direction override cannot reorder the text. A warning lists each invisible character.
The field sits behind a small interface, so a library can replace it later.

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
| Text from a model | DOM text nodes only; a policy of `default-src 'none'` with own script, style and connection; no frame |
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
A clickable mock-up with synthetic text comes first; the operator accepts the look before the page code.

### 8. Packaging

The page is TypeScript, HTML and CSS under `web/`, with its own compiler settings for browser types. The build writes it to `dist/web`,
so the release hash covers it and the installer does not change. The build script compiles `web/` and copies the HTML and the CSS.
A guard test keeps `src/` independent of `web/`.

## Plan checks

| Area | Plan |
| --- | --- |
| Capacity | One operator, one run, six documents. Limits: 200,000 bytes for a document, one save in flight. Measured typing cost above. |
| Concurrency | Digest comparison for each save. Tests: two pages, an outside edit, `resume` and `approve` during a session. No lock during human time. |
| Data integrity | Exact-text tests for each character class and line ending. A stop at each step of a save leaves old or new text and no extra file. |
| Code quality | One parser for each rule. Layer tests cover the new modules. The server has no framework and no new dependency. |
| Verification | Domain, HTTP and guide tests in CI. One script drives Chrome on the host through the DevTools protocol, with the WebSocket of Node and no new package. Gaps: no browser in CI, because the runner's version changes; Safari by hand. |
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
- **The checks refuse a draft that works today** → each rule is an existing refusal, moved earlier. These rules are new: a requirement that the test stage would omit, invalid UTF-8 (a stage would replace it), a missing review notes file and the 200,000-byte limit.
- **The main branch changes before the merge** → the archive can then differ from the check. The archive keeps its own refusal.
- **A repair needs more bytes than the check reserved** → the page shows the bytes that remain for the Builder.
- **A browser differs from Chrome** → the manual check covers Safari before the pilot.
- **The operator edits the contract and forgets the review notes** → the page shows open questions until the notes change.

## Migration Plan

Install between runs, then run `aegean qualify`. An installation ends each open pilot authorisation, and such a run can then only be cancelled.
There is no data migration. For a rollback, use `aegean rollback`; saved edits are ordinary files.

## Decisions for the operator

Each has a recommendation. Approval of this change accepts the recommendation unless the operator gives another answer.

1. **Text field.** A native field, or CodeMirror with 24 packages. *Recommended: the native field.*
2. **Order.** The checks first, as their own pull request, because they also protect edits from another editor. *Recommended: yes.*
3. **Request document.** Include it, because the guide opens the same terminal editor there. *Recommended: yes, last.*
