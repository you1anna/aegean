# Status

[Documentation](README.md) · [Operations](OPERATIONS.md) · [Acceptance](ACCEPTANCE.md)

**Experimental. The full workflow is not accepted for ordinary use.**

## At a glance

This summary separates source behaviour from live evidence. Dated entries below retain the facts known at the time.

| Area | Recorded position | Evidence |
| --- | --- | --- |
| Request from an idea | An operator approved a brief and saved it as a private request in one live trial. | [Pilot note](PILOT-NOTES.md#idea-pass-01--pilot-project--8-december-2026). |
| Review of a saved request | Synthetic terminal checks covered both stopping after review and preparing a run. A live trial of these choices remains open. | [Recorded checks](#saved-request-review-at-7274dd9) and [operations](OPERATIONS.md#review-a-saved-request). |
| Pilot windows | This source adds a time limit and a fixed number of slots for new requests. A live trial remains open. | [Window procedure](OPERATIONS.md#pilot-windows) and [synthetic tests](../test/pilot-window.test.ts). |
| Specification review | Real drafts reached human review on the primary host. A read-only review page and a new summary screen have synthetic checks only. | [Pilot notes](PILOT-NOTES.md) and [recorded checks](#specification-review-page-pr-7). |
| Run recovery | Synthetic tests cover a provider error with a complete final report and an interruption after merge. A missing model name still blocks a failed call. Live recovery remains unverified. | [Recovery procedure](OPERATIONS.md#recovery) and [synthetic tests](../test/run-recovery.test.ts). |
| Build, verification and review | Synthetic tests exercise these stages. A complete live run through merge and archive remains outstanding. | [Test coverage](TESTING.md#what-the-tests-cover) and dated source results below. |
| Isolation | The VM design replaces a host process boundary that failed containment. Each release needs native qualification. | [Execution boundaries](ARCHITECTURE.md#execution-boundaries) and [acceptance](ACCEPTANCE.md). |
| Installed release | A source merge does not update either host. Inspect the installed identity before use. | [Source and installed versions](ENGINEERING.md#source-and-installed-versions). |
| Secondary Mac | Installation and acceptance remain unverified in these records. | [Acceptance contract](ACCEPTANCE.md). |

For a design walkthrough, read [architecture](ARCHITECTURE.md). For live work, use [operations](OPERATIONS.md) and the installed host checks.

## Dated evidence

Expand the record for the result under review. Older installation and branch notes describe their date, not the current host.

<details>
<summary>Source checks, host observations and trial history</summary>

## 10 December 2026: One owner for shared limits, and parallel test files

A code review of the coordinator looked for duplicate facts, slow checks and scalability risks. It changed no workflow, approval, verifier or containment behaviour.

Merged as `ded094a` on 10 December 2026 (PR #9). It is not installed. The primary host keeps the `327f94d` release until the next pilot ends; then install the release and run `aegean qualify`.

- The 60,000-byte request limit was written at 14 places in 8 files and in one error text. `REQUEST_MAX_BYTES` in [`run.ts`](../src/domain/run.ts) now owns it.
- The verifier and the Builder session each wrote the same eight container isolation flags. The Builder volume also repeated the candidate user ID. The [verifier adapter](../src/adapters/verifier.ts) now owns both.
- [Source checks](../test/single-owner.test.ts) fail if one of these values is copied back. Each check failed when its rule was broken on purpose.
- [Pin tests](../test/behaviour-pins.test.ts) hold the complete container arguments, the volume creation call and the request size refusals. They passed on the commit before the change and pass unchanged after it.
- `npm test` now runs four TypeScript test files at a time. On one 10-core development machine, the complete command took 1,001 s with one file at a time and 456 s with four (one measurement each, no other heavy work).
- Test faults that could appear under parallel load are corrected:
  - A fixture could be removed while its CLI still ran. A synthetic provider can still outlive a CLI that a test kills on purpose. The test stops the providers whose process IDs it recorded.
  - The `auth status` and `project check` output tests read the operator's real login state or host settings.
  - Five test files ran Git with the operator's global configuration, so a signing rule, a hooks path or an excludes file could change their result. An inherited `GIT_INDEX_FILE` could also point their commands at another index.

The review found these risks and did not change them:

- `RUN_ID` accepts more than a grouped UUID, and five modules write their own UUID pattern. A stricter pattern changes the result of `status --run` for identifiers that the ledger accepts.
- `start --request` reads the whole file before it checks the size, and the specification draft reads the saved request without a size limit.
- The verifier classifies a stopped case against a fixed 15-second value, separate from the case time limit. The two values agree today.
- The control ledger is one JSON file on a Git branch. Each change reads and rewrites the whole file, and `aegean status` takes 1.5 to 1.8 s on the primary host. The time grows with the number of runs.
- The largest modules are `definition.ts`, `guide.ts` and `run-stages.ts` (30 to 33 KB each). They stay whole until a change needs a split.

## 10 December 2026: Builder input limit (policy 0.8.1)

Before the next pilot, a read-only Codex review checked the stages after specification approval. It used the installed code and synthetic captures of each operator screen.
A measurement with the installed prompt functions confirmed one fault that stops a run. A real pilot draft had a 19 KB contract, and its project requires 32 KB of guidance files.
The Builder input limit was 60,000 bytes. The first Builder call had 690 bytes to spare, and a repair with three review findings did not fit. The run would pause, and the frozen contract could not become shorter.
Policy 0.8.1 raises the Builder input limit to 120,000 bytes. For that draft, the first Builder call then has about 60,000 bytes to spare.
A new test fails if the shipped limit cannot hold a 30 KB contract, 32 KB of required guidance and a repair of 20 review findings in printable ASCII text, with quotes and backslashes that JSON escapes.
The limit does not hold every valid repair. Longer contracts, findings in multibyte text or many failed requirements can still exceed it, and the run then pauses before the Builder starts.
A change to context limits needs a new policy version and fresh qualification. Install the release, then run `aegean qualify`.

Merged as `327f94d` (PR #8). The primary host installed and qualified that release on 10 December 2026, and `aegean doctor --require prerequisites` passed.

The review found other faults. They remain open, and the next pilot accepts these risks:

- A provider failure with unknown token use pauses a run, and **Continue** cannot clear that pause. The run then needs cancellation and a new run.
- An interruption during the archive can leave a merged run that recovery cannot finish.
- The protected suite can omit approved requirements, and the publication summary then omits them.
- A role reads the contract from the worktree after approval, not from the approved commit.
- The publication decision and the push do not check the pilot expiry.
- Runs of different projects share one checkout of the private suite repository. Aegean pushes the suite to `origin/main` without a check that `origin` is the intended private suite repository.
- The active-time total omits some automated work, for example context preparation and the suite push.
- The review diff and the publication summary can show a changed file only by name, for example when Git treats it as binary.
- Recovery of a pull request saves and edits a pull request that it found by branch name before it checks the repository, base and commit.
- The archive accepts the contract on the newest `main`, and it does not compare that contract with the approved digest.
- After a policy change, `prepare` of a request that an older policy prepared at the same project revision returns the old run. That run cannot continue on the new release.
- After the build, the guide gives no menu. Publication, merge and archive need commands, and the guide still says that it ends at specification approval.

The review also asked whether branch rules can refuse the archive push to `main`. The pilot project has no branch rules that can refuse that push.

## Specification review page (PR #7)

Merged as `eb9a922` on 10 December 2026. The primary host installed and qualified that release on the same day.

On 10 December 2026 the operator found the specification review screen of the guide unclear.
A branch adds a read-only review page and a new summary screen. The summary and the page read the committed files of the recorded revision,
and each checks the recorded specification digest first. The approval names the commit that the operator reviewed.
[Review a drafted specification](OPERATIONS.md#review-a-drafted-specification) describes the result.

Two independent code inspections gave the verdict REVISE. The first found 20 faults, and the branch corrects 17 of them in full or in part.
The second found 14. The branch corrects the small items in scope; those corrections have tests but no independent inspection.
The pull request lists the faults that exist on `main` and are not corrected here.

After the corrections, all 378 tests passed: 352 TypeScript tests and 26 script tests. The new tests use hostile synthetic documents, synthetic Git worktrees and a scripted guide.
Each of 39 new guards was removed in turn. A test failed for 38 of them. The remaining guard makes sure that the renderer consumes one line in each pass, and no input reaches it after the renderer marks unsafe characters.
No test covers an edit and restore of `review-notes.md` while the approval prompt is built, or a Git read failure of the notes after a successful listing.

A render of a private copy of one real draft matched its proposal and contract. No live run has used the page or the new screen.
Only an operator review of a live draft can show whether the page is clear.

## Saved request review at `7274dd9`

In a 40-column terminal check, the default **Stop here** choice kept the saved request and made no preparation call.
In an 80-column check, **Prepare the run** passed the reviewed digest and project revision once. Both checks used a synthetic request.

All 332 tests passed. Claude approved the runtime changes after independent inspection.
The final edits clarified two documents and made the failure checks more specific. All 37 guide tests then passed again.

The next step is human review. After installation, an operator trial should check whether the choices and their effects are clear.

## 8 December 2026: Describe an idea (slice 1 of the guided specification)

The operator approved [slice 1](../openspec/changes/guided-specification/slice-1-plan.md) on 8 December 2026. The source is on a branch for a human-reviewed PR.
The guide request step has a new first choice, "Describe your idea". The operator types an idea and confirms up to 3 Claude calls.
Claude asks at most five questions, each with a recommended answer. Aegean shows a brief, and the operator approves it or corrects it one time.
The approved brief becomes a saved request. `prepare` checks its exact bytes and the base commit. The Scout and its policy did not change.
Independent plan review: six rounds with Codex. The sixth round found three defects in acceptance, and the plan corrects them. No round approved the final plan.
Checks with the pinned Node runtime: `npm run check` and `npm test` passed, with 280 TypeScript tests and 26 script tests. `npm ci` did not run, because the dependencies did not change.
In each of the three fix rounds, each new guard was removed in turn, and a test failed each time. Some guards changed in a later round; the final suite tests them.
Two initial Codex inspections found faults in the code. The branch includes fixes and regression tests from both rounds.
The operator installed and qualified the branch release on the primary host. The [pilot note](PILOT-NOTES.md#idea-pass-01--pilot-project--8-december-2026) records the live result.
The trial covered questions, the first brief and approval. Corrections, failed calls and preparation from that brief have only synthetic coverage.
The branch also fixes clipped menus and elapsed time on narrow terminals. A 40-column terminal check passed for the menu fix.
On Node 26.12.1, `npm ci`, `npm run check` and `npm test` passed on the pilot follow-up. The suite passed all 310 tests.
All 42 tests in the two affected files also passed with the final assertions. The documentation link check and `git diff --check` passed.
Claude later approved the pilot follow-up and suggested clearer choice text, tests for keyboard navigation and narrower spinner output.
A fresh Codex inspection of the feature found faults in call admission, private records, interruption, preparation and command arguments.
Claude inspected those fixes and requested a change to cancellation after a successful save, plus guide, CLI and documentation corrections.
The final fixes and their test results are in [PR #6](https://github.com/you1anna/aegean/pull/6).
The installed pilot release predates these fixes. The branch still needs human review before merge.

## 5 December 2026: Next step is one complete run

No source changed. No real run has passed the specification approval, so the build, verification and review stages have no live evidence.
The open plans (guided specification, specification editor) improve the review step. Neither has approval, and neither is a prerequisite for a run.
On 5 December 2026, `doctor` reported "dedicated Colima VM unavailable": the `aegean` Colima profile was stopped.
The spinner fix (`297c737`) is not installed. The installed release is still `0.1.0-7074dec71684`.

Next step (a recommendation, not an operator decision): pause new planning and take one very small request through all stages.

1. Start the verifier VM: `colima start -p aegean`. Then run `doctor --require prerequisites`.
2. Run `aegean guide` on the pilot project with a one-sentence request and limits of 1440 minutes, 12 calls and 60 active minutes.
3. If the draft is adequate, approve it. Fix only the fault that stops the run, then run again.
4. Capture the console output and write a pilot note for each run.

## 1 December 2026: Guide spinner without flicker

The spinner left the cursor visible and erased its line before each frame, in three writes. Each frame is now one write over the old text, with the cursor hidden.
The cursor shows again after success, failure, Ctrl-C and a process exit. A signal that ends the process without a handler leaves it hidden; `tput cnorm` shows it.
The operator asked for a direct push to `main` without a PR or CI. This is an exception to the rule in `AGENTS.md` for code changes.
Checks with the pinned Node runtime: `npm ci`, `npm run check` and `npm test` passed, with 266 TypeScript tests and 26 script tests.
The new test failed on the old code. A pseudo-terminal check showed the cursor again after Ctrl-C and after a process exit.
Not established: the visual result in a live terminal. CI did not run on this commit, and no installed release has the change.

Next step: the operator installs this source and runs `aegean qualify`. The canary in the next entry then runs on the new release.

## 1 December 2026: Saved-request fix installed and qualified

This entry replaces the next step of the 26 November entry.
The primary host has `0.1.0-7074dec71684` (source `90ec041`, policy 0.8.0), installed on 27 November 2026. It includes PR #3.
The qualification reports of 27 November match the installed artifact hash. They record 12 of 12 passes for builder isolation and 4 of 4 for the protected verifier.
On 1 December 2026, `doctor --require prerequisites` and `project check` on the pilot project passed. No run was active.

Not established: no canary has run on this release. No live guide used the fix. No real run has passed the specification approval.

Finding from the source, not from a live run: the guide keeps each saved limit that is not refused as the suggested value.
Saved limits of 30 minutes, 6 calls and 20 active minutes thus give 1440, 6 and 20. The operator must enter 12 calls and 60 active minutes.

Next step: the operator runs the canary through `aegean guide`, with limits of 1440 minutes, 12 calls and 60 active minutes.
Capture the console output and write a pilot note. Task 1.3 of the guided specification compares its trial with this baseline.

## 26 November 2026: Canary stopped at the request step

The canary did not create a run. [Pilot notes](PILOT-NOTES.md) record it as `canary-01`.
The guide asked for a typed path to the request. A relative path resolved against the project folder, and `prepare` failed with ENOENT.
PR #3 (merged as `2ba7a2d`) lists the five newest saved requests by their first heading. "Use another request file" keeps the path prompt.
Checks: CI passed on PR #3.
Not established: the installed release is still `0.1.0-d89f10e1d2a2` (source `edb8bac`). No live guide used the fix.

Next step: with the operator's approval, run `aegean upgrade --source PATH` from the source checkout, then `aegean qualify`.
Then the operator runs the canary again, with the limits of the 25 November entry. The baseline in task 0.2 is still open.

## 25 November 2026: Guided specification proposal

The [guided specification proposal](../openspec/changes/guided-specification/proposal.md) is a plan only. It is not approved, and no source changed.
It plans a one-page review, plain technical English in the Scout prompt, a guided request, Scout questions before the draft and answers at the review.
Basis: the `trial-05` contract had 5,024 words, and the authorisation expired 19 minutes into the review.
On 26 November 2026 the operator answered the [open decisions](../openspec/changes/guided-specification/design.md#earlier-operator-decisions).
The canary below runs first, to give a baseline. The summary page will give the first sentence of each requirement.

## 25 November 2026: Protected-case rules, Builder file writes and pilot limits

No real run has passed the specification approval. `trial-05` expired during the review; [pilot notes](PILOT-NOTES.md) record it.
A review of the run records and the code found faults that stop a run before or after the approval. PRs #1 and #2 correct them:

- The Scout, the test Auditor and the Builder get the exact protected-case rules and `verifier.command`. [Operations](OPERATIONS.md#protected-cases) owns the rules.
- `project check`, `prepare` and `enrol` refuse a `verifier.command` that is equal to a project check, because its output cannot match exactly.
- The Builder prompt shows how to write a file through its only tool.
- The guide refuses an expiry below 120 minutes and fewer than 4 model calls, and suggests 1440 minutes. The pilot prompt shows the end time.
- At the specification review, the guide can show each file path for an editor.

The policy version is `0.8.0`, because the role contexts changed. `minProjectStandard` stays `0.4.0`.
Checks: CI passed on both PRs. Locally, `npm test` passed 262 TypeScript tests and 26 script tests on `0d489e5`.
Installed on the primary host as `0.1.0-d89f10e1d2a2` (source `edb8bac`). `aegean qualify` recorded 18 passing observations, and `doctor --require prerequisites` passed.

Not established: no live model call used the new prompts. A real Codex session has not written files through the bridge.
Builder token use, active time and tool output are unmeasured.
Separate fix: GitHub refuses a push that contains the private commit email. The pilot project now sets the no-reply address locally, and its run worktrees share it.

Next step: the operator runs a small canary request on the pilot project through `aegean guide`, with limits of 1440 minutes, 12 calls and 60 active minutes.
Capture the console output and write a pilot note. The stage where the canary stops is the next work item.

## 18 November 2026: Readable qualification output

PR #21 (merged as `89564ab`) changes only the text form of command results; the JSON form is unchanged.
At a terminal, `aegean qualify` printed digests, the receipt path and comma lists past the terminal edge. Each observation used four rows.
Now a value that does not fit beside its label starts on the next line, and a long comma list breaks after a comma.
Each observation shows one line: the mark, the name and the outcome word. [Operations](OPERATIONS.md#read-command-output) describes the layout.

Checks with the pinned Node 26.12.1: `npm ci` and `npm run check` passed. `npm test` passed 246 TypeScript tests and 26 script tests. CI passed.
A synthetic report rendered at 92 columns had no line wider than the terminal. Before the change, four lines were 95 to 144 columns wide.
Limit: a word without a comma that is wider than the space below its label still overflows, so that a copy of a path or a digest stays complete.
Not established: no installed release or live `aegean qualify` run used this change.

The development shell here does not activate mise. Under Homebrew Node 26.13.1, `npm test` fails 68 tests with "Node runtime differs from the pinned version".
Use `mise exec -- npm test`. The runtime pin is intended. A fail-fast pre-test guard or mise shims on `PATH` were offered and not chosen.

Next step at session close: with explicit approval, run `aegean upgrade --source ~/Projects/aegean`, then `aegean qualify`. A new release needs new qualification evidence.

## 17 November 2026: Checks before the first real build

Three checks apply before a real run reaches the Builder. All three are in source, with synthetic tests only.
[Architecture](ARCHITECTURE.md#checks-around-the-build) owns the design; [operations](OPERATIONS.md#verification-and-publication) owns the procedure.

- **Base commit check.** Before the first build, the verifier runs the protected tests on the base commit. If every test passes, the run stops.
  The verifier receipt now records a result for each protected test case.
- **Allowed paths.** The Scout writes `allowed-paths.txt` in the specification. A candidate that changes another path fails verification and gets a repair that names the paths.
  `aegean revise --scope implementation` refuses a human edit to another path. Approval and contract revision refuse a missing or invalid file.
- **Finding owners.** The reviewer gives each finding the owner `builder`, `spec` or `factory`. A `spec` or `factory` finding stops the run with no repair.
  The reviewer now gets the public verification feedback. The Builder gets only `builder` findings.

The policy version is `0.7.0`: the Scout output, the review output and the verification rules changed.
`minProjectStandard` stays `0.4.0`; `aegean.json` has the same meaning. A run from policy `0.6.0` is cancel-only on a release with this change.
The control ledger schema did not change, so an older release can still read the ledger after a rollback.

These policy choices remain subject to human review: a suite that passes completely on the base commit stops the run;
a specification fault stops the run instead of a contract revision in the same run; a scope breach uses one Builder repair.

`aegean guide` offers `allowed-paths.txt` with the other specification files at review.

The PR review found two gate defects. Finding owners now take precedence over a `pass` review outcome;
a finding prevents publication review. Inconclusive base commit checks now use the existing infrastructure retry budget.
Regression tests cover repeated failure, recovery, stale suite evidence and repeated events. The control ledger schema is unchanged.
After these fixes, `npm ci`, `./scripts/dev check` and `./scripts/dev test` passed with the pinned Node runtime.
The full suite passed 230 TypeScript tests and 22 script tests in 821 seconds. Documentation links and `git diff --check` passed.
The test suite required local Unix sockets outside the tool sandbox. These checks use synthetic services; native release acceptance remains unverified.

CI now permits 25 minutes, not 15. The first CI run of this change stopped at the 15-minute limit; each test that ran had passed.
The last `main` run needed 11 minutes 12 seconds for the tests. This branch reached the same test 1.5 times later, so the projected need is about 17 minutes.

Not established: no live model call and no installation used these changes. The effect on real drafts and runs is unmeasured.
Host qualification is necessary again after installation.
The Scout sees only a few project files and no file tree, so its allowed paths can be too narrow. Each breach then uses a repair; the human must check the list at approval.
A model can give a finding the wrong owner. A wrong `spec` or `factory` owner stops a run that a repair could have completed.
The check results are in the pull request.

## 17 November 2026: Scout model

The Scout policy now requests `claude-sonnet-5-5` at high effort. Before this change it used `claude-sonnet-5` at medium effort.
The Scout makes one call for each run, and its draft is the contract for each later stage. Both Auditor tasks and the Builder are unchanged.

- [toolchain.json](../toolchain.json) owns the setting. The policy version is `0.6.0`, so that a run from the earlier model setting has a different policy name.
- `minProjectStandard` stays `0.4.0`. A project with standard `0.5.0` needs no edit.
- A run that policy `0.5.0` created is cancel-only on a release with this change.

Not established: no live call used this model identifier or effort. The Claude CLI must accept `claude-sonnet-5-5` and report the same model;
a different reported model stops the run. The effect on draft quality, duration and token use is unmeasured.
Compare the next pilot project draft with `trial-03` (67 seconds, 16,171 tokens). Host qualification is necessary again after installation.

## 17 November 2026: Specification review in the guide

The operator used the guide on pilot project run `trial-03` to the specification review. [Pilot notes](PILOT-NOTES.md) record the run.
A reviewer found that the draft was not complete, and the guide did not let the operator read the files. Source changes:

- The guide printed a file, then read the status and drew the run menu below the text. The file left the screen after 1 to 2 seconds.
  The guide now opens each file in the pager and returns to the file list.
- The draft had four open questions and three `NOT COVERED` needs, but the guide showed them once and offered the approval as usual.
  `status`, the guide and the `aegean approve` prompt now read these items from `review-notes.md` and state their counts.
  The guide asks one more question before the approval of such a draft. No gate refuses; the human decides.
- The saved limits gave 30 minutes, and the guide did not show the expiry during the review. The guide now shows the minutes that remain.
- The Scout prompt now asks for exact names, fields, types and identifier formats, for a recommendation with each open question,
  and for Markdown structure. It tells the Scout not to move a need of the request to a later change.
- Long lines in the guide break at spaces.

Not established: no live model call used the new prompt, so its effect on a draft is unknown. No real run used the new guide.
The release on the primary host does not contain these changes until a reviewed installation. The policy version did not change:
context selection and the verification rules are the same. The check results are in the pull request.

Open items, not started: `trial-03` and `trial-04` are unfinished in the control ledger; cancel both before new work.
The section above records the later change of the Scout model. Both Auditor tasks keep `claude-sonnet-5` at medium effort.
The first `prepare` on 16 November at 23:42 failed in 24 ms; the diagnostic log has no message text, so the cause is unknown.

## 16 November 2026: Cancel a run from an older policy

`aegean cancel` refused `trial-02`, which policy 0.4.0 created. The installed release has policy 0.5.0.
The error told the operator to cancel, but the ownership check applied the policy check to cancellation too.

- The ledger now checks ownership separately from policy. Permit acquisition and release use the ownership check only.
- `cancelOwned` accepts a run from any policy, but the change must end in `cancelled`. The run identity cannot change.
- Each other change and effect still requires the installed policy. A ledger test shows both results on a synthetic run.

Not established: this fix was not installed, and no real run was cancelled with it.

## 16 November 2026: Interactive guide

Two pilot runs exposed the need for a guided command line. `aegean guide` is in source.
[Operations](OPERATIONS.md#use-the-interactive-guide) owns the procedure.

- The guide covers the host check, the unfinished runs, the project check, the request, the pilot limits and authorisation,
  the Scout draft and the specification review. After the approval, its first choice stops.
- The guide calls the same dispatch function as the command line. The diagnostic log, the host reservation and each gate are unchanged.
  `confirmHumanDecision` is unchanged: the human types each confirmation.
- `aegean` without arguments starts the guide at a terminal only. A pipe still gets the command list.
- The prompts use the Node standard library. No dependency was added.

Not established: no real project and no live model call used the guide. The guide was not installed; the release on the primary host does not contain it.
Ctrl-C at a typed confirmation prompt was not tested. Tab completion and an external editor were tested only as functions, not at a real keyboard.
The check results are in the pull request.

Next step at session close: the operator merged PR #8. The next trial requires a fresh baseline.
With explicit approval for the installation: install with the bootstrap installer, run `aegean qualify`, cancel `trial-02`, then start a new pilot project request through the guide.
Treat a run from an older release as cancel-only. Keep the old run records, logs and host settings.
Not started: a guide message for a run whose policy differs from the installed policy.

## 16 November 2026: Review of the specification and guidance code

A review of the code from PR #6 and the project standard fix found these weak points. All are corrected in source:

- The `project check` preview and the run built the Scout prompt separately, with different size limits. One function now builds both.
- Length limits on draft entries could fail a charged Scout call. The limits are wider, and the prompt states the wanted length.
- A pause after a bad model answer did not say what was wrong. The reason now names the fault and the fields, never model text.
- `status` sent the operator to `resume` after a pilot authorisation expired. It now shows the expiry and tells the operator to cancel.
- A first `authorize-pilot` made two control ledger round trips. It makes one again.
- Version order had two implementations. `scripts/cli-version.mjs` owns it.
- `doctor` printed a raw `ENOENT` for an absent acceptance record. It prints a plain sentence.

The tests are split by concern: `scout.test.ts` and `operator-guidance.test.ts`. No behaviour of an approval gate changed.
No live model call or installation occurred. The check results are in the pull request.

Next step at session close: the operator reviews this pull request. Run `trial-02` is still `spec-drafted` in the control ledger;
cancel it before the next `aegean prepare`.

## 16 November 2026: Project standard range

PR #6 made each enrolled project edit `standardVersion` after the policy change. The manual step was removed.
The approval covers this fix directly on `main`, without a pull request or a pipeline run.

A release now accepts each project standard from `minProjectStandard` to `policy` in `toolchain.json`; both are `0.4.0` to `0.5.0` now.
A version outside that range, or a malformed version, fails `project check` with the accepted versions in the message.
New enrolment text no longer names a version. The type check and the operator command tests passed; the full suite did not run.
The release `0.1.0-312da915da1d` on the primary host does not contain this fix and still requires `0.5.0` exactly.

## 16 November 2026: Specification inputs and operator guidance

The second pilot project run reached `spec-drafted` with a draft that the operator could not approve.
[Pilot notes](PILOT-NOTES.md) record the run. The causes were in Aegean and in the project guidance.

Source changes, tested with synthetic fixtures only:

- The Scout now receives the committed `.gitignore` and the project check and verifier commands.
- The draft must contain a verification statement, request coverage, the project rules that limited the request and open questions.
  A draft without them, or without Requirement and Scenario headings, pauses the run. Aegean writes them to `review-notes.md`.
- `project check` lists the files that the Scout will read. A missing or oversized required file fails before a run exists.
- A repeated `authorize-pilot` with the same limits reports the saved authorisation without a prompt. It replaces nothing.
- `status`, the draft stop and failed commands name the next step.
- The policy version is `0.5.0` because context selection changed.

Not established: no live model call used the new prompt. The stricter draft format can pause a run after one charged Scout call;
the rate is unmeasured. Aegean does not check that the draft obeys the ignore rules or the check commands; the human reads the notes.
The installed release on the primary host is unchanged until a reviewed installation. Host qualification is necessary again after installation.

Checks on the final source with the pinned Node runtime: the type and script checks passed. The full suite ran 198 tests in 592 seconds;
197 passed. The one failure was a test that used `0.5.0` as its example of a changed policy version. That test now uses a version
that cannot equal the shipped one; its file was run again and passed. The 22 script tests passed. No live run or installation occurred.

Open items from the same session, not started: a managed method for private local context, a check for stale
enrolment text in a project `AGENTS.md`, and a plain message for the absent release acceptance file in `doctor`.

## 16 November 2026: Installation test reliability

This source fix used manual approval. No additional full pipeline run was performed.
Forced terminal colour reproduced the stopped-owner fixture failure: `console.log(number)` decorated the PID with ANSI codes.
The fixture now writes plain text and forces colour during its check. PID validation and live-owner rejection remain intact.
The source-task fixture now waits for a child readiness message instead of a fixed startup delay.

Bootstrap no longer repeats the development suite on each installation. Source provenance, type, script and artifact checks remain required.
Development and CI retain the full suite. See [testing](TESTING.md) for focused checks.

All 18 installation tests passed under forced colour in 25.52 seconds. All six source-script tests passed in 1.37 seconds.
The build, type check, bootstrap syntax check and diff check passed. No full-suite rerun or live installation occurred.

## 16 November 2026: Claude compatibility fix

The source accepts stable Claude versions within the range in `toolchain.json`.
Installation, authentication and doctor use the same rule. The copied version remains bound to the release artifact identity.
See [installation requirements](OPERATIONS.md#install-on-either-mac) for operation and reporting.

The regression reproduced rejection of Claude 2.1.323 before the fix.
After the fix, synthetic installation accepts that version and rejects old, prerelease and next-major versions.
Repeated installation preserves the existing release. The host's Claude 2.1.325 output also passes the compatibility rule.

Locked dependency installation, type checks, changed-script syntax checks, documentation links and `git diff --check` passed.
The full suite passed **212 tests, with no failures or skips**: 191 TypeScript tests and 21 script tests.
Durations were 613.41 seconds and 1.14 seconds. An earlier sandbox-blocked attempt was stopped and is not passing evidence.
These results cover synthetic behaviour. This change has no live installation, native qualification or release-acceptance evidence.
Publication and human PR review remain pending.

## 15 November 2026: Local operator commands

The operator approved the manual source-work exception used for PR #2, tests, independent review and removal of the current installation.
Installation and live qualification remain separate operator actions.
The [review record](OPERATOR-COMMANDS-REVIEW.md) describes the implementation, findings and corrections.
The [operations guide](OPERATIONS.md) owns the installation, configuration, recovery and pilot commands.

The source adds repeatable development commands, host checks, verifier lifecycle commands and preparation without model calls.
The uninstall command archives the installation and preserves private state, authentication and the verifier disk.
The approved compatibility fix preserves original terminal records without an invented policy identity.
Active legacy records and malformed records still fail validation.
Explicit control migration remains necessary after installation.

The live inspection found no owner, active execution or verifier containers.
It did not change control commit `8b5cc8c3744568a79910e225a1cfe9e88d51c004` or its two cancelled records.
No live model call, control migration, publication, merge or new release installation formed part of this work.

### Verification and uninstall result

- Locked dependencies, type checks and script syntax checks passed.
- The final suite passed **204 tests, with no failures or skips**: 191 TypeScript tests and 13 script tests.
- The suite durations were 623.19 seconds and 1.12 seconds, respectively.
- Strict OpenSpec validation, local documentation links, shell examples and `git diff --check` passed.
- Independent review found no remaining blocking source issue, including the approved compatibility fix.
- The maintained uninstall removed the managed command, skill links and routing blocks. The dedicated verifier is stopped.
- Post-uninstall checks confirmed the backup, unchanged host settings and unchanged control history.

The maintained uninstall retained a local recovery backup.

The first stop attempt rejected Homebrew Docker 29.9.3 before any VM change.
The successful stop used the existing pinned Docker 29.9.1 binary.
The follow-up passed 35 affected tests after correction of a stale compiled fixture in the full run.
See the [review record](OPERATOR-COMMANDS-REVIEW.md#fresh-install-docker-correction) for exact results.
The corrected bootstrap now downloads and verifies that client independently; the backup is only for recovery.
Run this single install command from the checkout:

```sh
sh scripts/bootstrap.sh
```

After installation, inspect authentication, migrate the historical control ledger explicitly and qualify the host:

```sh
~/.local/bin/aegean info --json
~/.local/bin/aegean auth status
~/.local/bin/aegean migrate-control --approver LOGIN
~/.local/bin/aegean qualify
~/.local/bin/aegean doctor --require prerequisites
```

The explicit migration preserves the cancelled history; uninstall did not migrate it.
Qualification and the bounded pilot remain unverified on the new release.
Use the [operations guide](OPERATIONS.md) for project checks, preparation, limits and authorisation before a feature run.

For PR #2 source evidence, read [bounded CLI progress](BOUNDED-CLI-PROGRESS.md).
The dated records below describe earlier installations and do not override this current record.

## Evidence and history

The records below preserve observations from 12 and 14 November. References to
unmerged work describe the state at that time. PR #1 is now merged into `main`;
merge does not mean installation or acceptance.

## 14 November 2026: pilot project enrolment and the path to a usable host

Read-only assessment on the primary host against installed release `0.1.0-6a00b329342a`
(source `cc71eeb`). `main` is four commits ahead (`e834132` to `81c7eb8`) and
remains uninstalled; installing it needs the operator's explicit approval. No Aegean
source, installation, host configuration or readiness state was changed, and
the test suite was not rerun.

### Observed

- `OWNER/PROJECT` is enrolled (`aegean enrol --check`), contrary to blocker 1
  below. It is the only enrolled real project.
- `aegean doctor --json` reports `fullWorkflowReady: false`. Two checks fail:
  `verifier-vm` (the Colima profile `aegean` is stopped; it passed on
  12 November) and `release-acceptance`.
- Specification drafting works on this host. Everything after specification
  approval is refused while readiness is false: see the readiness guard in
  `src/application/engine.ts` ("Full workflow acceptance is pending").
- Run `trial-01` (a Python CLI adapter) reached
  `spec-drafted`. Its Scout stage took 123 seconds and reported 17,191 output
  tokens; the reported input count of 2 is not credible, so input usage is
  unknown. Sample size is one run.
- That run held the single global lease while waiting for approval, blocking
  any other run on any repository or host. The operator had it cancelled and
  pilot project PR #1 closed on 14 November; `aegean status` now shows
  `owner: null`. The branch and the run's local worktree are retained.
- The pilot project's `aegean.json` still names the cancelled parser
  (`python3 -m unittest`, `python3 parse_linkedin_alert.py`) with the Node
  image. This release accepts only the toolchain's Node image. Whether that
  image contains `python3` was not tested.

### Verifier contract as implemented

Facts a project must design for (`src/domain/config.ts`,
`src/adapters/verifier.ts`): one fixed `verifier.command` for every protected
case; each case is stdin of at most 8,192 characters, an expected stdout of at
most 8,192 characters and an exit code; no per-case arguments; no network; a
read-only candidate mount; a 15-second limit per case. Output must therefore be
deterministic, and a project with several commands needs one entry point that
dispatches on its input. There is no route to revise an approved
specification; the run is cancelled and restarted.

### Proposed minimum for "stable" (awaiting the operator's explicit approval)

Of the seven requirement groups in [BOUNDED-CLI-SPEC](BOUNDED-CLI-SPEC.md),
three are needed before one pilot slice can run end to end on the primary host:

1. **R2, contained Builder execution.** The `detached-writer-contained` check
   cannot be waived, and the VM-backed fix is unproven.
2. **R1, acceptance for the executing host alone.** `src/adapters/acceptance.ts`
   requires distinct primary host and secondary host identities; the secondary host has no access route.
3. **R3, one authorised pilot with real receipt writers.** Acceptance requires
   evidence that only a run can create.

R4 to R7 are proposed for deferral: the pilot project is the only enrolled project,
comment approvals work, and cancel-and-restart is tolerable for small slices.

The operator asked on 14 November for any of the three to be fixed where the fix was
highly certain. None met that bar, and nothing was changed:

- R2 has no established fix. Its first step is the negative-control probe in
  step 1 of the specification's delivery sequence.
- R1 alone unblocks nothing. Acceptance also demands at least eleven receipts
  including a passing `detached-writer-contained`, so relaxing the host rule
  first would weaken a gate without making any run possible.
- R3 depends on both.

### Next actions

1. Obtain the operator's explicit approval of the three-item cut as the definition of
   "stable", or an alternative scope.
2. On a branch, prove or disprove the VM/tool boundary for R2 with bounded
   synthetic negative controls before building R1 or R3 on top of it. A failed
   control is a result to report, not to work around.
3. Ask the operator whether to install `main`. Regenerate evidence for the exact new
   artifact identity; old receipts do not transfer.
4. Repoint the pilot project's `aegean.json` once its first slice names an entry point.
5. Before the first build run, decide whether to persist role diagnostics; see
   the known limit under
   [run records and debugging](OPERATIONS.md#run-records-and-debugging). Until
   then, capture console output and write a [pilot note](PILOT-NOTES.md) for
   every real run.

## PR #1 remediation (merged; not installed at the last assessment)

The `bootstrap-v1` changes integrate the existing coordinator recovery work and
the [review remediation](PR-1-REVIEW.md). The operator selected explicit approval before
each candidate push; approval binds the commit, spec, suite and verification
receipt. Spec approval separately binds the published spec commit and digest.

The [later usability review](PR-1-FOLLOWUP-REVIEW.md) separately assesses global
leases, revisions, project compatibility, activation, approvers, pilot bootstrap
and host-specific acceptance. Its proposed policy changes are not implemented by
the original twelve-item remediation.

### Follow-up configuration fix and selected next milestone

The follow-up patch adds repeatable `configure --exclude PATH` and additive
migration of existing hosts. It preserves host identity, billing acknowledgement,
control/verifier locations and all existing exclusions. Short atomic locking
prevents concurrent writers losing exclusions; retained locks require inspection.
An additional regression fixes `/` so it excludes every descendant.

Final local verification: clean offline dependency installation, type checking,
**47/47 tests passed with no skips** (454.7 seconds), relative links in ten
README/docs Markdown files, and `git diff --check`. The new guards were first
observed failing. Independent review found no further actionable defect after
the root-exclusion correction. Hosted results for this new candidate require its
separately approved publication; the earlier green run below covers `a8f3e38`.

The next milestone is a bounded CLI pilot with independent host qualification.
[BOUNDED-CLI-SPEC](BOUNDED-CLI-SPEC.md) is the concrete draft for human review.
Its host/pilot acceptance, containment, local approval, revision, lease and routing
changes are **not implemented by this configuration patch**. example-project support is
a later milestone. No installation, host configuration, global instructions or
readiness state was changed on either Mac by this follow-up.

### Previous review remediation

- Candidate Git operations now share a fail-closed host-execution boundary:
  hooks, executable filters/diff helpers, candidate config includes, environment
  overrides and nested Git metadata cannot select host code for execution.
- Repairs receive public requirement identifiers and approved public text.
  Context is bounded, oversized reviews pause, policy is frozen per run, and
  verifier outcomes distinguish candidate failures, cancellation and unavailable
  infrastructure. The toolchain owns the supported verifier image.
- Recovery reconciles uncertain pushes and retained verifier resources, fences
  stale owners, serializes cancel/resume and retains ownership until cleanup is
  confirmed. Already-aborted commands never spawn; verifier preparation is
  cancellable. Same-process-group descendants are terminated before completion.
- Installation builds from a clean recorded commit. Release acceptance validates
  typed reports, host identities and all shipped artifacts, including the Node
  executable; see [the acceptance contract](ACCEPTANCE.md). Synthetic fixtures
  never write acceptance into the operator's real state.
- Host-specific exclusions move to required host configuration. The existing
  installation/configuration has not been migrated or modified by this work.

Previous combined verification on 12 November 2026:

| Check | Observed result |
| --- | --- |
| Dependencies | `npm ci --offline --ignore-scripts --no-audit --no-fund` passed |
| Types and scripts | `npm run check`; `node --check` for installer, source provenance and verifier setup passed |
| Automated tests | Mac full run at `e834132`: **45 passed, 0 failed, 0 skipped**, 440.5 seconds; subsequent fixture-only correction passed both verifier tests and type checking |
| Documentation | Relative links in all eight README/docs Markdown files and `git diff --check` passed |
| Independent review | Reported Git, approval, evidence, recovery and cancellation gaps fixed; focused checks passed; no further blocking implementation defect found |
| Native containment | **Failed** for detached/session-separated writers; release remains unaccepted |
| Hosted CI | `a8f3e38`: type checking and **45 passed, 0 failed/skipped** in run 43231027305 (archived CI record), after correcting the fixture's macOS-specific export path |

The first combined run exposed a fixture's ten-second Builder-start deadline.
Its setup allowance is now thirty seconds within the existing forty-second
fixture process budget, with early-exit diagnostics and cleanup. Production
timeouts and interruption/ownership assertions were not weakened. A subsequent
interrupted run took 58.5 minutes and failed three timing-sensitive fixtures;
it is not passing evidence. The final uninterrupted run used process-scoped idle
sleep prevention and passed all 45 tests. These deterministic fixtures are not
native or two-host acceptance. Publication requires the operator's candidate approval.

The Linux fixture correction changes only the test's in-memory shared-directory
setting and restores it afterwards; production configuration and verifier code
are unchanged. It retains all outcome/cleanup assertions and adds an assertion
that retained exports stay inside the fixture. The other 44 tests passed in the
same hosted run, so local revalidation targets this fixture; CI reruns the suite.

**New confirmed release blocker:** a bounded native probe using the installed
Codex sandbox profile and the revised process adapter returned parent exit 0,
then observed a detached/session-separated descendant write after parent exit.
This bypasses process-group cleanup. Ordinary use must remain gated until a
supported containment adapter passes `detached-writer-contained` on both hosts.
The exact unsatisfied check is required by acceptance validation. The npm entry
point is also outside the current Builder sandbox allowance; general npm/build
support is not claimed.

The alleged installed-source hash mismatch was disproved: clean `cc71eeb` and
the installed source both hash to `6a00b329342a459adb434c037fd4a6cb8ac67ea62d083b3166b3d16d2d952e08`
when symlink inputs use the installer's representation. The broader provenance
weakness is addressed by the new clean-build and artifact manifests.

## Original installed bootstrap

- Clean private repositories exist for `you1anna/aegean` and
  `OWNER/CONTROL_REPO`. The latter keeps protected suites and control
  metadata outside Builder access. Its ledger currently has no active owner.
- A versioned installation, managed command, Codex/Claude skill links and
  additive global guidance are installed on the primary host. Existing instructions are
  backed up. Repository-local OpenSpec integration is generated.
- Dependencies are locked; managed Node and release-local CLIs avoid changing
  the desktop app. The dedicated Colima verifier has explicit resource limits,
  a digest-pinned image and no candidate access to the host home or Docker socket.

## Historical bootstrap evidence (before remediation)

| Gate | Observed result | Remaining limit |
| --- | --- | --- |
| Type checking | `npm run check` passed | Hosted CI recorded separately in the PR |
| Automated checks | `npm test`: 20 passed, 0 failed/skipped | No claim of full coordinator fault-injection coverage |
| Dependency audit | Root and tools `npm audit`: 0 reported vulnerabilities | Point-in-time advisory check, not a security proof |
| Ownership | Concurrent local Git remotes reject a second owner and stale generation | Real two-host race and interrupted push recovery pending |
| Approval/integrity | Exact human receipt, stale hashes, immutable suite, bounded repairs and active time checked | Live human approval/merge path pending |
| Installation | Repeated primary host install selected the same release; rollback fixture preserves unrelated guidance | Secondary host installation pending |
| Native Builder sandbox | Managed Node probe rejects outside/symlink reads; live model uses restricted tools successfully | Later detached-writer probe failed; see the current release blocker above |
| Protected verifier | Manual isolation probes pass; independent Auditor's 12-case suite rejects broken fixture and accepts Builder repair unchanged | Real-project test strength and adapters remain unverified |
| Subscription authentication | Both live subscription smoke tests passed | Full lifecycle acceptance remains separate |
| Role loop and review | Live independent test generation, Builder repair and fresh candidate review pass | Scout/human approval/merge integration, coordinator audit and quota/interruption exercises pending |
| Post-merge archive | Documentation-only guard checked | Live merge/archival/recovery pending |
| secondary Mac | Bootstrap and runbook prepared | No access route established; installation unverified |
| Real pilot | Pending | Select one compatible bounded CLI change after synthetic acceptance |

The native probe must use `mise exec -- node scripts/probe-builder.mjs`, matching
the installed runtime. Running it with Homebrew Node failed because its external
dynamic library was correctly denied by the sandbox; the managed-runtime probe
passed without broadening access.

Private verifier evidence is committed as `evidence/synthetic-pilot.json` in
`OWNER/CONTROL_REPO`. It explicitly identifies the suite as manually authored.
The suite and expected values are not copied into this source repository.

The subsequent `evidence/live-pilot.json` records the separate subscription-backed
integration exercise: Claude generated 12 protected cases from the public
contract without implementation context; the negative control failed; Codex's
first repair passed the unchanged suite; a fresh Claude candidate review passed.
This used the installed adapters and a real Git-backed ownership lease, which
was released afterwards. Its receipt explicitly does not claim ordinary workflow
acceptance. No human approval or merge was fabricated. Raw transcripts and the
generated suite remain in private local acceptance evidence, outside Builder access.

Installed `aegean doctor --json` passed Node, all three CLIs, both subscription
logins, verifier VM and host configuration. It correctly reports
`fullWorkflowReady: false` because release acceptance is missing. Subscription smoke checks passed. Provider billing policy remains a host prerequisite. Both global
instruction files contain exactly one managed block;
both skill links resolve to the active release. Docker's selected context remains
`default`, and the synthetic pilot left no containers behind.

## Release blockers and next acceptance work

1. Resolve native detached-writer containment. Same-group process termination,
   model review and synthetic acceptance reports cannot satisfy this control.
   Keep ordinary runs disabled. Pilot project was enrolled on 14 November; see
   the addendum above. Enrol no further real project.
2. Review the combined bootstrap PR and explicitly approve any installation.
   Preserve host exclusions during configuration migration. Regenerate evidence
   for the exact new source/artifact identity; old receipts do not transfer.
3. Complete live Scout, commit-bound spec approval, publication approval and
   human merge/archive integration. Deterministic CLI recovery fixtures now cover
   races, uncertain pushes, interruptions, malformed results and quota responses;
   real two-host ownership and provider-failure exercises remain outstanding.
4. Run installation, isolation, lifecycle and recovery acceptance on the secondary host
   using its own authentication. No credentials are copied between Macs.
5. After synthetic/native acceptance and manual bootstrap review, authorize one
   compatible bounded real pilot and its human publication/merge/archive cycle.
   Full readiness requires that evidence as described in ACCEPTANCE.md.

The first adapter supports CLI stdin/stdout contracts whose dependencies are
already in the pinned image or candidate. UI, HTTP, native macOS and infrastructure
verification need additional reviewed adapters. This cannot yet replace delivery
checks for every existing system.

On 24 November 2026, `you1anna/aegean` became public with the rewritten branch history.
The [pull-request archive](history/pull-requests/README.md) keeps the record of the earlier
private repository. A ruleset on `main` requires a PR and the `deterministic` check.
Administrators can bypass it only as [AGENTS.md](../AGENTS.md) permits. The coordinator
does not merge PRs. Nothing has been deployed.

</details>
