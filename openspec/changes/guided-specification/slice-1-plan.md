# Slice 1 plan: from an idea to an approved request

Status: **approved for implementation by the operator on 8 December 2026.** This plan covers slice 1 only.
The rest of the [proposal](proposal.md), [design](design.md) and [tasks](tasks.md) stays proposed and not approved.
Independent review: six rounds with Codex. The last round found three defects in acceptance, which this plan corrects. No round approved the final plan. The operator decided to build without that approval.
Two inspections of the code then changed this plan again (admission order, record checks, byte digests and publication recovery). These later revisions have no plan review.
A later inspection added the confirmed file list, a common policy reader and checks for interrupted writes.

## Goal

At the request step of `aegean guide`, the operator can describe an idea in a sentence or two instead of choosing a file.
Aegean asks at most five questions, one at a time, and recommends an answer to each. Aegean then shows a short brief.
The operator approves the brief in the guide. The approved brief becomes the request file for the existing `aegean prepare`.
The Scout then drafts the specification from that request, as it does today.

## Operator decisions that bind this slice

| Date | Decision | Source |
| --- | --- | --- |
| 26 Nov 2026 | At most five questions in one call; one redraft. | [Earlier operator decisions](design.md#earlier-operator-decisions) |
| 1 Dec 2026 | The start is an idea in a sentence or two. Claude asks the questions. The 26 November limits stay. | Operator answers recorded on the `feat/specification-editor` branch |
| 8 Dec 2026 | Build this slice through a reviewed PR. | Operator, in chat |
| 8 Dec 2026 | A typed confirmation allows the definition calls, as for a pilot. | Operator, in chat |
| 8 Dec 2026 | After installation, one live pass from idea to brief (at most three Claude calls) is allowed, on the pilot project. | Operator, in chat |

The 2 December revision of the design asks for adaptive questions (one call for each question). That revision is not approved.
This slice uses the 26 November limits: one call for all questions, one call for the brief and one optional redraft call.

## Acceptance criteria

1. The original slice added "Describe your idea" as the first choice. It kept the saved-request list, "Use another request file" and "Write the request now".
   The 9 December follow-up added [review before preparation](../../../docs/OPERATIONS.md#review-a-saved-request) to the saved-request list.
2. Before the first model call, the operator types a confirmation through the existing human-decision control. The confirmation binds:
   the definition ID, the host, the repository, the base commit, the digest of the committed project policy, the idea digest, the release identity,
   the file list from the preview, the call allowance (3) and the expiry. Without an interactive terminal, or if the operator cancels, Aegean writes no definition folder.
3. One model call returns from zero to five questions. Each question has a recommended answer and a one-sentence reason.
   The guide shows each question, its recommendation and its reason in full, one question at a time. For each question, the operator accepts the recommendation or types an answer.
   If there are no questions, the guide goes directly to the brief.
4. One model call writes the brief. Code, not the model, renders the brief as Markdown with these sections:
   title, Goal, Limits, Tests of success, Out of scope and Decisions. Code writes the Decisions section from the questions and the operator's answers.
   An answer is the text that the operator typed, without leading and trailing white space, or the accepted recommendation.
5. The guide shows the complete brief without changes to its text, never a summary. The operator can approve it, correct it once in words, or stop.
   A correction makes the one redraft call. The Decisions section of the redraft keeps the original answers and adds the correction as an entry that takes precedence over them.
   After the redraft, the operator can approve or stop. No further correction is offered.
6. On approval, the guide runs `define accept` with the revision number and the SHA-256 digest of the brief that it showed.
   Under the definition lock, the command refuses if the definition is not at that revision or the saved brief has another digest.
   Otherwise it publishes those exact bytes as a new private request file (mode 0600, no overwrite) in the `requests/` folder, in the order that "Acceptance" describes.
   An accepted definition accepts no further model call.
   Brief approval is an operator choice, not an authorisation gate: a request file gives no permission.
   For a release without full acceptance (the current state), the first gate after it is the typed pilot authorisation, which binds the request digest. A fully accepted release has no pilot step; its next gate is the typed specification approval.
7. The guide then asks whether to prepare a run now. "Stop here; the request is saved" ends the guide without a run. The request then appears in the saved-request list.
8. "Prepare the run" runs `aegean prepare --request FILE --expect-digest HEX --expect-base SHA`. `prepare` computes the digest of the bytes that it read, before it decodes them,
   and requires valid UTF-8. The decoded text keeps a byte order mark, so its digest is the digest of the bytes. It refuses, before it writes a preparation intent or uses the ledger, if that digest or the project base differs.
   If `prepare` reuses an existing run, it also compares the expected digest with the raw bytes of that run's saved request before it returns the run.
   Preparation registers the run and its owner. Execution takes the repository permit when it needs it.
9. Before a brief revision is saved, the `define` command checks that the brief fits the Scout context: it builds the Scout prompt for that brief at the bound base.
   A brief that does not fit ends the definition with a capacity fault.
10. The model calls use the Scout's model profile from `toolchain.json`, the Scout's context reader and its input limit.
    The workflow policy, the policy identity, the run schema and the Scout prompt do not change.
11. The usage budget allows at most three model calls per definition. Before acceptance, a repeated successful call step returns its saved result for the same input.
12. Any outcome other than a valid answer ends the definition: a provider failure, a timeout, an unusable answer, an interruption or a capacity fault. The usage stays recorded.
    After a provider failure, a timeout, an unusable answer or a capacity fault, the guide says so and returns to the request step.
    Ctrl-C during a call stops the guide, as it does today.
    A new idea needs a new definition and a new confirmation.
13. The idea, the answers and the correction pass to commands as private files, never as command arguments, because the guide prints each command.
    The guide deletes each input file after the command returns. The private diagnostic log records the command and its outcome, without the text.

## Approach

### New command: `aegean define`

The guide has no route to an effect except the command dispatch (`src/application/guide.ts`). The model calls therefore go into a new command.
The guide runs it through `execute`, as it runs every other command.

| Command | Effect | Model calls |
| --- | --- | --- |
| `define start --idea FILE` | Checks for an interactive terminal, then checks the project in the current folder. Builds the authority artifact in memory, shows it and asks for the typed confirmation. Only after confirmation does it write the definition folder. | 0 |
| `define questions --definition ID` | Makes the question call. Saves the questions. | 1 |
| `define brief --definition ID --answers FILE` | Saves the answers, then makes the brief call. Checks the Scout capacity. Saves brief revision 1. | 1 |
| `define revise --definition ID --correction FILE` | Saves the correction, then makes the redraft call. Checks the Scout capacity. Saves brief revision 2. | 1 |
| `define accept --definition ID --revision N --digest HEX` | Checks the revision and digest, writes the request file and records the acceptance. | 0 |

The guide runs `define start` in terminal mode, as it runs `authorize-pilot`, so that the operator types the confirmation directly.
It passes the digest of the file preview with `--expect-context`. A changed preview requires a new project check in the guide.
`dispatch` in `src/cli.ts` adds `define` to the commands that get a host reservation and a private diagnostic log.

### Private definition record

Each definition has its own folder: `~/.local/state/aegean/definitions/def-<uuid>/` (mode 0700, files 0600).
`define start` writes the complete folder under a temporary name in `definitions/` and renames it into place after the confirmation. A refused or cancelled start removes the temporary folder.
The folder holds:

- `definition.json`: identity, idea digest, committed policy digest, base commit, repository, the digest of each input and each saved result, and the stage record (below). It is written atomically.
  A later step reads a saved result, the idea or the saved answers only if the digest of the file bytes matches, before it decodes them. A record whose ID differs from the requested ID or the folder name gets a refusal.
  The fixed fields (host, repository, base, policy digest and idea digest) must equal the confirmed artifact. The guide gets the base from the confirmed artifact.
  Before each call, `contexts/<key>-source.json` records the project files that the call read and left out, without the prompt text.
  An operator input file must be private (no group or other access).
- `idea.md`, `answers.json`, `correction.md`: the operator text. Each is written once.
- `authority.json`: the confirmed artifact and the human decision, written once.
- `model-budget.json`, `effects/`, `usage/`, `contexts/`: the existing usage records, initialised by `initializeBudget` with the project token policy.
- `questions.json`, `brief-1.md`, `brief-2.md`: the validated results.

The guide writes its input files in `~/.local/state/aegean/ideas/` (mode 0700, files 0600). The `requests/` folder holds only request files,
so the saved-request list does not show an idea or an answer file.

Each command validates the definition ID against `^def-[0-9a-f-]{36}$` before it touches the file system.
The shared folders `definitions/`, `ideas/` and `requests/` are created on first use with mode 0700, only after a check that the parent is a real directory at its canonical path. After it creates `requests/`, acceptance flushes the state root. Before each use, the command checks that each one is a real directory (not a link) at its canonical path under the state root, with no group or other access, as `privateRunDirectory` does for runs.
To open an existing definition, the command applies the same check to the definition folder. The guide applies the same check to `requests/` before it lists saved requests or writes a new request file; it does not read a linked or shared folder. `define start` instead checks its temporary folder and requires that the final definition path does not exist.

### Stages

`definition.json` owns one stage value. Each command reads and writes it under the definition lock (`executionLock` on the definition folder).

| Stage | Meaning | Allowed command |
| --- | --- | --- |
| `authorised` | The confirmation is recorded. | `questions` |
| `asking` | The question call is in progress. | none |
| `questions` | The questions are saved. | `brief` |
| `drafting` | The answers are saved and bound; the brief call is in progress. | none |
| `brief-1` | Revision 1 is saved. | `revise`, `accept` |
| `redrafting` | The correction is saved and bound; the redraft call is in progress. | none |
| `brief-2` | Revision 2 is saved. | `accept` |
| `accepted` | The request file is written. | none |
| `ended` | The definition stopped, with a fault class: `interrupted`, `failed`, `invalid-response`, `capacity` or `abandoned`. | none |

Stage changes happen only through these events:

| Event | Who | Change |
| --- | --- | --- |
| Start of a call | the command that owns the lock | `authorised` to `asking`, `questions` to `drafting`, `brief-1` to `redrafting` |
| Valid answer | the same command | `asking` to `questions`, `drafting` to `brief-1`, `redrafting` to `brief-2` |
| Any other outcome | the same command | the in-progress stage to `ended`, with the fault class |
| Discovery of an unfinished call | a later command | the in-progress stage to `ended`, with `abandoned` |
| Acceptance | `define accept` | `brief-1` or `brief-2` to `accepted` |

Rules:

1. Check the stage before the command reads its input file. For an allowed step, validate the schema, display safety, answers and authority before the stage changes.
   For `brief`, the answers must contain exactly one answer for each saved question. A refused input leaves the stage and the files unchanged.
2. After validation, the command moves to the in-progress stage with the input digest, then writes the input file once. Only then does it reserve the call.
   After the stage moves, every failure ends the definition: a failed input write, a prompt that cannot be built and every call outcome other than a valid answer.
3. If a command finds an in-progress stage, a previous process did not finish. The command moves the stage to `ended` with `abandoned` and refuses. There is no replay and no new call.
4. In a stage before `accepted`, a repeated `questions`, `brief` or `revise` command whose result is already saved returns that result if its input digest matches the bound digest. With another input digest, it gets a refusal. No call occurs.
5. In `accepted` and `ended`, every command gets a refusal, except a repeated `define accept` with the same revision and digest in `accepted`, which returns the recorded request (see "Acceptance").
6. A command for any other stage gets a refusal.

Each new call requires an unused reservation key and a new effect record. A previous reservation or effect with that key prevents launch.

### Acceptance

`define accept` uses this order, under the definition lock:

1. Run under the definition lock, in the project folder of the idea, with the record check of the admission step 1. An in-progress stage ends with `abandoned`. Check the stage, the revision and the digest of the bytes of the saved brief.
2. Derive two names from the definition ID and the revision: the final name `requests/idea-<definition ID>-r<N>.md` and the temporary name `requests/.idea-<definition ID>-r<N>.partial`.
   The saved-request list shows only names that end in `.md`, so it never shows the temporary name.
3. If the final name exists before acceptance, continue at step 7. After acceptance, verify the private directory and the final file. Require one link and leave both names untouched.
4. If the temporary name exists, it must be a regular file (not a link) with one link; otherwise refuse and leave it unchanged. Remove that directory entry.
   Never open an existing temporary file for writing. Create a new temporary file exclusively with mode 0600, write the bytes, flush the file and close it.
5. Publish with a hard link from the temporary name to the final name. The link fails if the final name exists, so publication never replaces a file, also if another program creates that name after step 3.
   If the link fails because the name exists, another writer created that file during this command: remove this command's temporary name, leave the final file and the stage unchanged, and refuse.
6. Remove the temporary name.
7. Verify the file at the final name: a regular file, mode 0600, the same digest and one link.
   If it has two links and the temporary name is the same file (same device and inode), remove the temporary name and verify again.
   Any other result is a refusal, and Aegean leaves that file unchanged.
8. Flush the `requests/` directory to disk. This step runs on every path to step 9, also on a retry. If it fails, the command refuses and does not record acceptance.
9. Record `accepted` in `definition.json`, with the final name and the digest.

If the command stops before step 5, no request exists, and the definition keeps its stage. The next `define accept` replaces the temporary file.
If the command fails after step 5 and before step 9, the request exists with the approved bytes. A repeated `define accept` with the same revision and digest finishes steps 7 to 9 and writes no second request.
After an abrupt stop at that point, the lock stays (see the crash guarantee). The request still exists with the approved bytes, and the definition stays abandoned.
If the final file has two links because the abrupt stop came before step 6, the saved-request reader and `prepare` refuse it, as they refuse every file with more than one link. The operator removes the `.partial` name to use it.
Until step 9 is recorded, a direct `define revise` can still use the confirmed third call (see "Non-goals").
After step 9, the definition never returns to a stage that allows a call.

**Crash guarantee.** If the process stops abruptly, the definition lock folder stays in place. Every later command on that definition then gets the lock refusal.
The definition is abandoned, and its usage stays charged. Aegean has no recovery command for a definition in this slice. A new idea uses a new definition.
The provider runs in its own process group. If the coordinator stops abruptly during a call, that provider process can continue until it ends by itself.
Before the operator clears retained host activity, the operator checks that no `claude` process from that call is still running, as for a run.
A retained host reservation uses the existing host-activity recovery.

### Admission for each call

Each `define` command that calls a model does these steps in this order:

1. Validate the definition ID and the private directories, then take the definition lock. A second process on the same definition gets a refusal.
   Read the record. Refuse if its ID differs from the requested ID or the folder name, or if the command runs in another project folder. Both checks come before a saved result or any change.
2. Check the stage, then read and validate the input in memory (stage rule 1).
3. Read `authority.json` and validate it with the definition-specific record schema. Rebuild the artifact from the current facts and check the decision with `assertDecision`.
   Refuse if the decision is missing, the expiry has passed, the executing release differs from the confirmed release, the committed project policy changed, or the project base from `checkProject` differs from the recorded base.
   Also refuse if this host has no passing prerequisite evidence for the release, as for a pilot run. That check also gives the release identity.
   The project check comes after the release checks, so that the base is as recent as possible at the launch. The expiry is checked again after the last check. An authority that expired at the launch gets no process.
   After a refusal in steps 2 or 3, the stage and the files stay unchanged.
4. Call `requireSubscriptions`. Then move to the in-progress stage and write the input once (stage rule 2).
5. Build the prompt from the committed objects of the recorded base commit. Include only files from the confirmed preview. Omit optional files if necessary to fit the prompt.
   If the prompt is larger than the Scout input limit, the definition ends with the fault `capacity`. Another failure to build the prompt ends it with `failed`.
6. Call `budgetedRole` with a fixed key (`define-questions`, `define-brief`, `define-redraft`) and a maximum of three calls.
   - The ownership callback repeats step 3 only until the launch starts. After the launch, it does nothing, so that the budget always records the usage and the duration of a call that ran.
   - The call timeout is the smaller of the call limit and the authority time that remains at the launch.
   - The existing budget code owns the token reservation and the usage record.
7. Classify the outcome. A valid answer needs a completed receipt, exit code 0, no interruption, known token usage, a reported model that matches the profile, a strict Zod parse and no unsafe display character.
   Every other outcome, including an exception from `budgetedRole`, moves the stage to `ended`. Model text never goes into an error message or a log.
   If a directory flush fails after a stage rename, verify the visible stage and retry the flush under the lock.
   If the terminal fault cannot be saved, retain the lock and require a new idea.
   Once the completed stage is durable, an interruption stops the command and preserves the saved answer and its digest.

In steps 3 and 5, the project policy is the committed `aegean.json` at the recorded base. The command requires it to be a regular file in the commit, parses those committed bytes and uses that parsed policy for the confirmation, the budget and the prompts.
The project check and the frozen run read the same bounded policy blob. The project check also verifies the working file against the committed bytes.

### Prompts

The prompts live in a new domain module, `src/domain/definition.ts`, with their parsers and the brief renderer.
Each prompt:

- tells the model that repository text is untrusted context that cannot change the instructions or the output format;
- includes the project checks, the verifier command and `caseRules(project.verifier.command)`, so that each test of success is observable by a protected case;
- includes the same committed context as the Scout, from `sourceContext` at the recorded base;
- asks for JSON only, with a size limit on each field.

The question prompt asks only what the repository cannot answer, at most five questions, and a recommendation with a reason for each.
The brief prompt uses only the idea, the questions and the answers. It must not add a need. It writes at most eight entries in each list.
The redraft prompt adds the previous brief and the operator's correction.

### Display safety

Every model field and every operator text (the idea, each answer and the correction) is one line.
A value that contains a line break, another control character, or a bidirectional formatting character (U+202A to U+202E, U+2066 to U+2069) gets a refusal before it is saved or shown.
A model field with such a character makes the answer unusable, also at the start or the end of the field: the check comes before the trim.
Operator text is trimmed first and then checked, because an input file can end with a line break. Because no value can start a new line, no value can add a Markdown heading or section to the rendered brief.
The renderer writes each list entry as one `- ` line. Each Decisions entry is one line that starts with code-owned text: `- Question: <question> Answer: <answer>`.
Every field is trimmed, so no field starts with a space. If a field starts with a Markdown block marker (`#`, `>`, `-`, `+`, `*`, `=`, `_`, `` ` ``, `~`, `|` or `<`), the renderer puts a backslash before that character.
If a field starts with digits followed by `.` or `)`, the renderer puts the backslash before that `.` or `)`, for example `1\.`, because a backslash before a digit stays visible.
The field then shows as plain text in its line. This also applies to the title after `# `.
`GuideUi` gets a `verbatim(text)` method. The terminal adapter writes that text unchanged, followed by a line feed, so that the terminal shows every character.
The guide shows the brief only through `verbatim`. It sends the digest of that same string to `define accept`.
Selection labels stay short ("Accept the recommendation", "Give my own answer"); the full question, recommendation and reason appear in `say` lines before the selection.

### Trust boundary

The approved brief becomes the REQUEST, which the Scout treats as the task. A model wrote the brief from repository text. These controls apply:

- The prompts state that repository text is untrusted.
- The guide shows the complete brief unchanged before approval, and unsafe display characters get a refusal.
- `define accept` writes only the bytes whose digest the guide showed. `prepare` checks that digest and the base before it creates a run.
- The operator's typed pilot authorisation and specification approval remain unchanged after this step.

### Module boundaries

- `src/domain/definition.ts`: schemas, prompts, the brief renderer, the display-safety check, the stage rules, the ID format and the definition limits (three calls, five questions, the expiry). No I/O.
- `src/application/definition.ts` owns the five commands, admission and the definition record. It uses the project check, the shared budget and the human confirmation control.
- `src/adapters/human-decision.ts`: owns the decision action list as a runtime constant, with `define` added. `DecisionSchema` in `src/application/decisions.ts` uses that constant. A pilot decision cannot validate as a definition decision, because `assertDecision` checks the action.
- `src/application/model-call.ts`: add `define` to the call role enumeration of the usage record.
- `src/application/model-context.ts`: an optional commit argument for `sourceContext` and `scoutContext`.
- `src/adapters/project-policy.ts` reads the committed policy. The process adapter can return bounded stdout bytes for the digest.
  The project check, frozen run and post-Builder check in `run-stages.ts` use the same policy byte limit.
- `src/application/prepare.ts` checks the optional digest and base. It registers a requested run with `GitLedger.registerPrepared` in `src/adapters/ledger.ts`.
  The ledger calls the local checkpoint writer before it pushes the ownership record. Execution later takes the repository permit.
  Preparation and explicit recovery in `src/application/recovery.ts` can restore a legacy generation under the run lock.
- `src/application/role-result.ts` claims and completes a new effect for each definition call. Ordinary runs can still read their saved effect on retry.
- `src/application/guide.ts`: the "Describe your idea" route. If the file grows beyond about 450 lines, move the route to `src/application/guide-idea.ts`.
- `src/domain/guide.ts` and `src/adapters/terminal.ts`: the `verbatim` method.
- `src/application/cli-arguments.ts` and `src/cli.ts`: the command, its flags, the two new `prepare` flags, the host reservation and the diagnostic log.
- The architecture test keeps the layer rules and finds no import cycle.

## Non-goals

- Adaptive questions, pause and resume of a definition, quality assessments, contract-link checks and a brief-only review screen.
- The browser editor, a change to the specification review, or a change to the Scout prompt and output.
- A new model role, a new policy version or a change to `toolchain.json`.
- Recovery or a new allowance for a definition that ended or was abandoned. The operator starts a new idea.
- A recorded stop. If the operator stops at a brief, the definition keeps its stage. A later direct `define revise` can use the third call; that call stays within the confirmed allowance and expiry.
- A change to the shared usage settlement. If the reported model differs, the existing budget code writes the usage file and leaves the reservation duration open, as it does for a run. No definition limit uses the active time.
- Return to the request step after Ctrl-C. Ctrl-C stops the guide, as it does today.
- Exact leading and trailing white space in operator answers. The guide trims them, as it does for every text answer today.
- Any claim about call speed. The usage records keep each duration; the live pass measures them.

## Assumptions and risks

- The Scout profile is `claude-sonnet-5-5` with high effort. Each call can take minutes. This is unmeasured; the live pass measures it.
- The question call reads the same committed context as the Scout, up to about 60 KB. The idea and the prompt text use part of that limit.
- Three typed confirmations for each run on a release without full acceptance (definition, pilot, specification approval) are the operator's accepted cost. A fully accepted release has no pilot step.
- A brief can still miss a need or add one. The operator review of the complete brief and of the later specification are the controls; no automated meaning check exists in this slice.
- In the original slice, only immediate preparation checked the digest of the approved brief. The saved list allowed later edits.
  The 9 December follow-up checks the current file bytes and the current confirmed project base after a fresh review.
  See [Review a saved request](../../../docs/OPERATIONS.md#review-a-saved-request).
- If an upgrade replaces the current release during a guide session, the running guide keeps the release that the operator confirmed. A guide from the new release refuses that definition, because the release identity differs.
- A separate local worktree has uncommitted edits to the `guided-specification` files from before PR #4. This PR changes the same files; the operator resolves any overlap.

## Verification

### Automated (pinned runtime)

Run each command with `mise exec --`:

1. `npm ci`
2. `npm run check`
3. `npm test` (about 15 minutes)
4. `git diff --check`

New synthetic tests:

- Domain:
  - the question parser accepts 0 to 5 questions and refuses 6, an empty question, an unknown field and malformed JSON;
  - the display-safety check refuses line breaks, each other control character and each bidirectional formatting character, and accepts ordinary Unicode;
  - a question, a list entry or a title that starts with `## `, `> ` or `1. ` renders as plain text in its line, and `1. ` shows no visible backslash before the digit; the rendered brief has exactly the code-owned headings, and every Decisions line starts with `- Question: `;
  - the brief renderer gives the same bytes for the same input; its Decisions section uses the answers, and a correction appears as an entry that takes precedence;
  - each prompt contains the untrusted-context instruction, the verifier command and the case rules;
  - the stage events allow only the listed changes: the owner moves an in-progress stage forward or to `ended`, and a later command that discovers it moves it to `ended` with `abandoned`;
  - the ID format refuses path separators, dots and other prefixes.
- Command functions, with a fake Claude CLI and an injected confirmation:
  - the full path from start to acceptance of revision 2 uses exactly three calls;
  - a fourth call gets a refusal;
  - a repeated `questions` command makes no new call;
  - `brief` before `questions`, `revise` before `brief`, and every command except a repeated identical `accept` after `accept` or `ended` get a refusal; each test asserts the stage, the returned result and the provider-call count separately;
  - a refused input (wrong schema, unsafe character, answers that do not match the questions) and a command from another project leave the stage and the files unchanged;
  - a second `brief` with different answers, and answers that do not match the saved questions, get a refusal;
  - a command that finds an in-progress stage moves the definition to `ended` with `abandoned` and makes no call;
  - a completed receipt with an interrupted result, a failed result, unknown usage or a different reported model each end the definition, and the usage is recorded once;
  - a call during which the authority expires or the base changes still records its usage once; the definition then refuses further calls;
  - an expired authority, a changed base commit or a changed committed policy gets a refusal before the launch, also when the change happens after step 3;
  - a committed policy that is a link gets a refusal;
  - the prompt uses the recorded base, also when `HEAD` moves after the authority check;
  - six questions, malformed JSON or a control character end the definition with `invalid-response` and no model text in any record outside the effect receipt;
  - a brief that fits the request limit but not the Scout context ends the definition with `capacity`;
  - `accept` with an old revision or another digest gets a refusal; `accept` writes the request with mode 0600;
  - an unrelated file at the final name, a file there with another digest, and a matching file with mode 0644 each get a refusal and stay unchanged;
  - a file that another writer creates at the final name after the existence check survives unchanged, also with identical bytes and mode 0600; `accept` refuses, the stage is unchanged and this command's temporary name is removed;
  - a failure after the link and before the temporary name is removed is finished by a repeated `accept`, which recognises the same inode;
  - a stale temporary name that is a link or has a second hard link gets a refusal, and the other file keeps its bytes and mode;
  - a directory flush that fails after the unlink leaves acceptance unrecorded; a retry flushes again before it records acceptance;
  - a stop after publication and before the stage record is finished by a repeated `accept`, with one request file that the saved-request reader and `prepare` both accept; the temporary file never appears in the saved-request list;
  - with no `definitions/`, `ideas/` or `requests/` folder, the first `define start` creates them with mode 0700;
  - a persisted definition decision reloads, and a pilot decision does not validate as a definition decision;
  - without an interactive terminal, and after a cancelled confirmation, `define start` leaves no definition folder and no temporary folder;
  - an invalid definition ID and a linked `definitions/` folder get a refusal with no write outside the state root;
  - a coordinator process that holds the definition lock during a long-running fake provider call and is killed leaves the definition refused, and a new `define start` still works; the test stops the surviving fake provider itself.
- `prepare`: with the two new flags, a replaced request file, a byte change that decodes to the same text, invalid UTF-8 and a changed base each get a refusal, and no preparation intent or run is created.
  On reuse of an existing run, a run copy whose bytes differ but decode to the same text gets a refusal. Without the flags, the existing tests pass unchanged.
- Guide, with the scripted interface:
  - "Describe your idea" leads to `define start`, `define questions`, `define brief` and `define accept`;
  - "Stop here; the request is saved" creates no preparation, and the new request appears in the saved-request list;
  - "Prepare the run" runs `prepare` with the new file, its digest and the base;
  - the digest sent to `define accept` is the digest of the exact string that the guide showed through `verbatim`;
  - a correction leads to `define revise`, and no second correction is offered;
  - zero questions go directly to the brief;
  - a failed `define` command returns to the request step;
  - the idea and the answers never appear in a printed command, and the guide deletes each input file;
  - the original slice kept the existing request routes. Its two menu-order tests selected the saved request by its path.
- Terminal adapter: `verbatim` writes the text unchanged at a narrow width, including leading spaces and long lines.
- Architecture: the existing layer and cycle tests pass.

### Live (after merge and installation, operator present)

The operator installs the release through the maintained installer and runs `aegean qualify`.
Continue only if the qualification result reports `prerequisitesPassed: true` and `aegean doctor --require prerequisites` exits with 0. Otherwise the live pass ends before `define start`.
Then, in one pass:

1. Run `aegean guide` in the pilot project, and choose "Describe your idea".
2. Give a one-sentence version of an existing small request.
3. Answer the questions, and correct the brief once only if necessary.
4. Approve the brief, then choose "Stop here; the request is saved".
5. Record the number of questions, each call duration from the usage records, the brief length in words, and whether the operator approved the brief.

The pass creates no run. A run from that request is a separate step with its own pilot authorisation.
Record the result in `docs/PILOT-NOTES.md`.

### Documentation

Update `docs/OPERATIONS.md` (the guide steps, the `define` command, the two `prepare` flags, the private files and the crash guarantee), the guided specification status lines,
`docs/STATUS.md` (a dated entry that separates tested behaviour from the live pass) and the guide banner text if it names the steps.
Check each changed link.
