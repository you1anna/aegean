# Proposal: guided specification

Status: **proposed, not approved.** This proposal does not authorise implementation, installation or model calls.
On 2 December 2026, after an independent review, the operator set the order: the questions work in the terminal before the page shows them.

## Why

The specification review is the slowest human step, and it is too much work. Pilot evidence:

- `trial-05`: the draft had 49 KB in six files. The contract had 5,024 words, 16 requirements and 41 scenarios.
  The review notes had 26 list items. The authorisation expired 19 minutes into the review.
- `trial-03`: the draft had 4 open questions and 3 needs that it did not cover. The operator had to correct the files by hand.

Two causes are clear. The human must read the full contract, and the human must resolve unclear scope by editing files.
The contract must stay exact, because the hidden test writer and the Builder use it. So the change must reduce what the
human reads, not the detail that the machine roles need.

## What changes

1. **One page to review.** `review-notes.md` becomes the summary page. It gives a short scope, each requirement name with its first sentence,
   the allowed paths, the open questions, the needs that the draft does not cover and the verification. Code builds
   the requirement statements and the allowed paths from the present files each time it shows the page,
   so the page cannot disagree with the contract, also after an edit.
2. **Plain technical English.** The Scout prompt gets a short set of writing rules. The Scout must not repeat the
   requirements in `proposal.md`, `design.md` or `tasks.md`.
3. **A guided request.** The [specification editor](../specification-editor/proposal.md) owns the request form: one field for an idea.
   Limits and tests of success are optional. The operator can still use an editor or a request file.
   This change warns when the operator skips the questions and gives no test of success.
4. **Questions before the draft.** If the scope is not clear, the Scout asks up to five questions before it drafts.
   Each question has options and one recommendation. A terminal command makes the call and records the questions.
   The operator answers in the terminal, and later also in the page of the specification editor; both use one answer function.
   The draft waits until each question has an answer or the operator skips them. Then `resume` seals the answers in one private file that does not change after that.
   This uses one more model call.
5. **Answers at the review.** The guide shows each open question with the Scout recommendation. The operator accepts
   it or gives another answer. If an answer changes the scope, the guide offers one redraft with the answers.

## Out of scope

- No change to the contract format that the test writer and the Builder read.
- No change to the approval rule: an approval binds the full specification revision.
- No automatic approval, no background model calls and no new scheduler.
- No change to the stages after the specification approval.

## Impact

- Source: `src/domain/scout.ts`, `src/domain/guide.ts`, `src/application/guide.ts`, the run stages, the identity of a model call in the budget adapter, and tests.
- Ledger: no new field and no new event. The state of the questions and the seal stay in the run directory.
  The call identity in the budget file of the run gets the seal digest. That file is bound to the policy of its run.
- Policy: the Scout context changes, so the policy version changes from `0.8.0` to `0.9.0`.
  A run from policy `0.8.0` can then only be cancelled. Each host needs a new installation and `aegean qualify`.
- Model calls: a run with clarification uses one more Scout call. A redraft uses one more Scout call.
- Documentation: `docs/WORKFLOW.md`, `docs/OPERATIONS.md`, `docs/STATUS.md` and the guide text.

[Design](design.md) gives the decisions. [Tasks](tasks.md) gives the steps. The [requirements](specs/guided-specification/spec.md) give the testable behaviour.
