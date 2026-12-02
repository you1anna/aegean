# Tasks

This checklist does not grant implementation, release or pilot approval. Each phase is one pull request.
Run `npm ci`, `npm run check` and `npm test` with the pinned Node runtime before each pull request.

## 0. Approval and baseline

- [x] 0.1 Record the operator decisions in [design](design.md#open-decisions-for-the-operator).
- [ ] 0.2 If the operator chooses the canary first, run it and record the baseline measures in `docs/PILOT-NOTES.md`.

## 1. One page to review

- [ ] 1.1 Add the `scope` field to the draft schema, with a limit of 600 characters. Test a missing field and a long field.
- [ ] 1.2 Build the requirement names, their first sentences and the allowed paths from the present files each time the page is shown,
  with the heading parser of the [specification checks](../specification-editor/tasks.md) (its task 1.1). Store only the Scout fields and the answers in `review-notes.md`.
  Test that the page agrees with the contract, also after an edit. Test a requirement without a statement.
- [ ] 1.3 Keep `parseReviewNotes` the exact inverse of `reviewNotes` for the stored fields. Extend the round-trip tests for each new section.
- [ ] 1.4 Add the writing rules to the Scout prompt. Test that the prompt holds each rule and no private path.
- [ ] 1.5 Show the summary page first at `spec-drafted`. Say what the approval covers. Test the guide text with a scripted UI.
- [ ] 1.6 Change the policy version to `0.9.0`. Test that a `0.8.0` run is cancel-only.

## 2. Guided request

The [specification editor](../specification-editor/tasks.md) owns the request form, in its task group 5. The warning for skipped questions is task 3.5.

## 3. Questions before the draft

The page of the specification editor shows the questions later, in its task group 6. It uses the answer function of task 3.3.

- [ ] 3.1 Add the clarify prompt and its output schema in `src/domain/scout.ts`. Start from the corrected prompt of the prototype. Test valid, empty, too many and malformed outputs.
- [ ] 3.2 Add `aegean clarify` after `prepare` and the authorisation, through the existing admission control and role adapter, with its own role name and a reader for `structured_output`.
  Save the questions as the result of the call; the questions are then pending, with no ledger event. Test that a refused admission makes no process start,
  that the effect key differs from the key of the draft, and that a retry after a completed call makes no new call.
  The command opens the run session before the call, so the local generation is set before a question exists; the editor refuses a run with generation 0.
  Test that the local generation is not 0 when the questions are pending.
- [ ] 3.3 Add the answer function: it writes `clarifications.md` atomically under the run lock only (`executionLock`, not the decision wrapper), writes no ledger and refuses each change after the seal.
  It takes the owner kind and the session ID from its caller, so the page of the specification editor keeps its edit lease.
  Ask the questions in the terminal with `select`. Make `resume` seal the answers, no questions or the skip once, with exclusive creation and a sync,
  and draft with no ledger event between the seal and the call. Refuse to draft before.
  Test an interruption after the call, after each answer and after the seal, partial answers with no ledger write, an answer after the seal, and that the request digest does not change.
  Test a run without a question call (a seal of "not asked", no model call, a draft as today), and a question call with an unknown outcome (no seal, and `aegean recover` named).
- [ ] 3.4 Bind the seal. The draft prompt takes the answers from the seal only. The identity of each draft call records the seal digest, computed from the bytes of the seal file, and the replay compares it; keep the present rule for the context digest.
  Before admission, under the budget lock, compare the seal digest of a new draft reservation with each earlier one of the run. If they differ, start no process.
  Put the seal digest in the local approval artifact. Compute it again and compare it with the draft reservations in `approve`, before the prompt and after the confirmation.
  Do the same in `resume` directly before it accepts a comment.
  Show the sealed answers in the terminal only. Add a guard test that the run fields of the ledger schema do not change.
  Test with the real budget adapter: a stop after the model result and before the `draft` event (the retry uses the saved result), a changed seal before the retry (refused),
  and then a pause and `aegean resume` (no process starts at the new key).
  Test a changed seal in each approval mode, an uncertain acknowledgement of the `draft` event, zero questions, a skip, and that the pull request has no answer text and no answer digest.
- [ ] 3.5 Let the operator skip the questions, and warn when the operator skips them and gives no test of success. Test that a skip makes no model call, and the warning.
- [ ] 3.6 Change the minimum model calls in the guide limits from 4 to 5. Test the limits questions.
- [ ] 3.7 Test a pilot expiry between the questions and the draft: no draft call starts, and the run can only be cancelled.

## 4. Answers at the review

- [ ] 4.1 Ask each open question with the recommendation first. Write the answers to `review-notes.md`. Test each choice.
- [ ] 4.2 Offer one redraft when an answer differs or a need is not covered. Test the limit of one redraft for each run.
- [ ] 4.3 Test that a redraft clears later evidence and needs a new approval.

## 5. Documentation and pilot

- [ ] 5.1 Update `docs/WORKFLOW.md`, `docs/OPERATIONS.md` and the guide help. Check the links.
- [ ] 5.2 Record source checks in `docs/STATUS.md`. Do not claim live behaviour from synthetic tests.
- [ ] 5.3 With the operator's approval, install the release and run `aegean qualify`.
- [ ] 5.4 Run one pilot request. Record the measures from [design](design.md#measures-of-success) in `docs/PILOT-NOTES.md`.
