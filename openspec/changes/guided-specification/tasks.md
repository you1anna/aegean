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
  Record the `pending` event with the digest of the questions. Test that a refused admission makes no process start, that the effect key differs from the key of the draft,
  and that a retry after a completed call makes no new call.
- [ ] 3.3 Add the answer function: it writes `clarifications.md` atomically under the run lock, and it writes no ledger event. Ask the questions in the terminal with `select`.
  Make `resume` record the `answered` event when each question has an answer, and refuse to draft before.
  Test an interruption after the call and after each answer, partial answers with no ledger write, and that the request digest does not change.
- [ ] 3.4 Bind the question and answer digests to the draft event and to both approval modes, and show the bound answers in the terminal only.
  Test a changed answer file in each approval mode, and that the pull request has no answer text.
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
