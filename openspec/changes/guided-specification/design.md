# Design: guided specification

## Context

Measured on `trial-05` (local run records, outside Git). The contract file was 32,923 bytes and 5,024 words.
At a normal reading speed of about 250 words each minute, the contract alone needs about 20 minutes.
The full draft was 49 KB. The six files repeat some content; the amount of repetition is not measured.

The guide already reads the review notes, lists the open questions and lets the operator read each file.
The `draft` event already accepts a new draft in the `spec-drafted` state, and it clears later evidence.
So a redraft needs no new run state.

The ledger stores each run with a strict list of fields, and it stores the events of a run only as IDs.
A release that adds a run field makes the shared ledger unreadable to each older release, also after `aegean rollback`.
So this change keeps the state of the questions in the run directory, as the pilot authorisation is kept.

## Decisions

### 1. Two readers, two forms

The contract stays exact for the machine roles. The summary page is for the human.
The page uses the same facts as the contract; it does not hold new facts.

| Page section | Source | Owner |
| --- | --- | --- |
| Scope | Scout field `scope`, at most 600 characters | Scout |
| Requirements | The `Requirement:` headings in the present contract | Code, each time it shows the page |
| Requirement statements | The first sentence under each `Requirement:` heading | Code, each time it shows the page |
| Allowed paths | The present `allowed-paths.txt` | Code, each time it shows the page |
| Open questions, not covered, project rules, verification | Existing Scout fields | Scout |
| Answers | The operator answers in the guide | Human |

`review-notes.md` stores only the Scout fields and the answers. So an edit of the contract or the allowed paths cannot leave a stale summary.
Code reads the headings with the heading parser of the [specification checks](../specification-editor/design.md#1-one-owner-for-the-checks).
`parseReviewNotes` stays the exact inverse of `reviewNotes` for the stored fields. The tests check both directions.

### 2. Writing rules in the prompt

The repository is public, so the prompt cannot refer to a private rule file. The Scout prompt gets these rules:

1. Write sentences of 20 words or fewer.
2. Use the active voice.
3. Use one term for one thing.
4. Do not use more than three nouns in a row.
5. Use a list for steps.
6. Do not repeat a requirement in `proposal`, `design` or `tasks`. Give its name.

The rules apply to human prose. They do not change the exact stdout text, field names or codes in the contract.

### 3. A guided request without a model call

The [specification editor](../specification-editor/specs/specification-editor/spec.md) owns the request form: one field for an idea,
and optional fields for the limits and the tests of success. The request file stays the owner of the text; `prepare` binds it as today.
In the terminal, the guide keeps the present request template. If the operator skips the questions and gives no test of success,
the guide gives a warning, because the Scout then has no check to plan.

### 4. Questions before the draft

The command `aegean clarify --run ID` makes one call before the draft, after `prepare` and the pilot authorisation.
The call uses the same model, effort, restrictions and context as the draft. Claude is the only provider.
The output is JSON: `questions`, with 0 to 5 entries. Each entry has a question, a reason, 2 to 4 options and the recommended option.
The Claude CLI gets the JSON schema and returns the value in `structured_output`. The present reader reads `result` only, so the role needs a reader for that field.

**State.** The state of the questions is in the run directory. The ledger gets no new field and no new event.

- The questions are pending when the saved result of the question call exists and the seal does not.
- While a question has no answer, `resume` does not draft. It names the questions and the ways to answer or skip them.
- The operator can skip the questions. Then no model call occurs.

**Two calls, two identities.** The question call has its own role name, so its effect key differs from the key of the draft.
Today the key is the role, the repair count and the event count, and an existing key gives back its saved result. A shared key would give the draft the saved questions.
A retry after a completed question call reads the saved result and makes no new call.

**Answers.** One answer function writes `clarifications.md` in the run directory, atomically. It takes only the run lock (`executionLock`).
It does not use the wrapper of the typed decisions, which reads the ledger and can write it for a repository permit. So a partial save needs no network and writes no ledger.
The caller gives the owner kind. The terminal takes the lock as an ordinary command. The page of the specification editor takes it as the editor, with its session ID. So a save from the page keeps its own edit lease.
The function refuses each change after the seal exists.
The guide asks the questions with `select` in the terminal, with the recommended options first. The operator can write another answer or select "Let the Scout decide".
Later, the page of the [specification editor](../specification-editor/design.md#9-the-question-step) calls the same function.
The request does not change, because `prepare` and the authorisation bind it. The draft input is the request, then the sealed answers.

**Seal.** `resume` seals the answers when each question has an answer, when there are no questions, or when the operator skipped them.
It writes `clarifications.sealed.json` once: the questions, the answers or the skip, and their digest. It creates the file only if it does not exist, syncs it and then drafts.
A run has at most one seal. No ledger event falls between the seal and the draft call, so a retry keeps the key of the draft.

A run without a question call gets a seal of the state "not asked", with no model call. An example is a script that runs `prepare`, the authorisation and `resume`.
So such a run drafts as today. The guide gives the warning for a skip (decision 3); `resume` gives no warning for this state.
If a question call started and its outcome is unknown, `resume` seals nothing, starts no draft and names `aegean recover`.

**Binding.**

- The draft prompt takes the answers from the seal only.
- The identity of each draft call records the digest of the seal, computed from the bytes of the seal file. Today a replay of a completed call keeps the original context digest, so it accepts a changed prompt.
  In the review of 2 December, a second call of the same key with other answers gave the saved result of the first call. The replay compares the seal digest and refuses another seal.
  The rule for the context digest stays.
- The key alone does not bind the seal. A refused replay pauses the run, and `resume` then adds an event, so the next key is new. In the [third review](../specification-editor/design.md#third-review-2-december-2026), a refused key `scout-0-0` was followed by an admitted call at `scout-0-2`.
  So the budget adapter compares the seal digest with that of each earlier draft reservation of the run. It does this under the budget lock, before it admits a draft call.
  A difference starts no process. The run stays paused until the seal file is restored or the run is cancelled.
- `approve` computes the seal digest again before the prompt and after the confirmation, and compares it with the draft reservations. The local approval artifact holds the digest.
- In comment mode, a run has one seal, so each revision of the run comes from the answers of that seal. `resume` does the same comparison directly before it accepts the exact-specification comment.
- The guide and `approve` show the sealed answers in the terminal. The pull request contains no answer text and no digest of the answers: an answer is often one of a few options, so a digest could show it.
- A changed seal file makes the approval fail in each mode.

The approval artifact and the budget file are local files, so the binding adds no ledger field. The call identity in the budget file of the run gets the seal digest, and the question call gets its own role.
The schema of that file is strict, but a release reads the file only for a run of its own policy identity (`usage-budget.ts`). So this is a local format change for runs of policy `0.9.0`; a run of an older policy can only be cancelled (task 1.6).

Admission control counts the call like any other role call. The minimum model calls in the guide limits change from 4 to 5.
If the pilot authorisation expires between the questions and the draft, no draft call starts, and the run can only be cancelled, as today.

### 5. Answers at the review

At `spec-drafted`, the guide shows the summary page first. For each open question, the operator selects one:

- Accept the recommendation.
- Give another answer.
- Leave it to the files: the operator edits the specification files as today.

The guide writes the answers into the "Answers" section of `review-notes.md`. If an answer differs from the recommendation,
or a need is not covered, the guide offers "Redraft with my answers". The redraft is a Scout call with the request,
the clarifications, the previous draft and the answers. A run gets at most one redraft. After that, the operator edits the files or cancels the run.

### 6. What the approval covers

An approval binds the full specification revision, as today. The guide says this before the approval:
"You approve all files in the specification folder. The summary page gives the first sentence of each requirement; open the contract to read the scenarios."

The page gives each requirement name and its first sentence, so the operator reads what each requirement demands.
The risk: an operator who reads only the summary trusts the Scout to turn it into exact scenarios. The test writer and
the review Auditor still check the contract, but they cannot find a requirement that the operator did not want.
The operator accepted this risk on 26 November 2026, on the condition that the page gives the requirement statements.

## Plan checks

| Area | Plan |
| --- | --- |
| Capacity | One extra Scout call for clarification and at most one for a redraft. Admission control limits both. Each call records its tokens. |
| Concurrency | One answer function writes the answers, only under the run lock, and never after the seal. The guide and the page of the specification editor use it, each with its owner kind. A second writer on the same run is refused, as today, and a command that takes the run lock closes the page for edits. The seal digest of a new draft reservation is compared under the budget lock, so two resumes cannot both pass the check. |
| Data integrity | The question call and the draft have different effect keys. One seal for each run: each draft reservation, the local approval artifact and the comment acceptance check its digest, also after a pause and a resume. A guard test keeps the run fields of the ledger unchanged. |
| Code quality | Prompt text and parsers stay in `src/domain/scout.ts`. The summary uses the heading parser of the specification checks. Guide steps stay in `src/application/guide.ts`. Effects stay in commands. |
| Verification | Unit tests for the parsers and the page. Guide tests with a scripted UI. Interruption tests for each new write, a retry after a completed question call, partial answers, an answer after the seal, a changed seal in each approval mode and an expiry before the draft. With the real budget adapter: a retry after the draft call, a changed seal before that retry, and a pause and a resume after that refusal. Zero questions and a skip. One live pilot run. |
| Observability | Each pilot note records the question count, the answers that differ from the recommendation, the redraft count, the page size and the review time. |
| Recovery | An interrupted clarification keeps the questions; `resume` shows them again without a new call. A retry after the draft call uses the same seal and the saved result. An expired run can only be cancelled, as today. |

## Measures of success

Measure these on the first pilot run after installation, and compare them with `trial-05`:

- The summary page has 600 words or fewer, excluding the allowed paths and the requirement statements.
  Record the word count of the requirement statements separately. Its size is not measured yet.
- The review, from the draft to the approval or the cancellation, takes less than 15 minutes.
- The operator edits no specification file by hand.
- The draft has no `NOT COVERED` entry for a need that the request names.

One run is not enough evidence to accept the change. Record each result in `docs/PILOT-NOTES.md`.

## Open decisions for the operator

The operator answered these decisions on 26 November 2026. The answers do not approve implementation.

1. **Sequence.** Run the planned canary on the installed release first. It gives a baseline for these measures. *Accepted.*
2. **Clarification budget.** At most 5 questions and one call. More questions slow the operator more than an edit does. *Accepted.*
3. **Redraft limit.** One redraft for each run. A second redraft suggests that the request needs a new run. *Accepted.*
4. **Summary-only review.** *Accepted, with a condition:* the page gives the first sentence of each requirement (decision 6).

On 1 December 2026 the operator added these answers. They do not approve implementation. Design sections 3 and 4 above include answers 5 to 8.

5. **Place of the questions.** In the browser page of the [specification editor](../specification-editor/design.md#9-the-question-step).
6. **Who asks.** Claude first, Codex later.
7. **Limits.** Decisions 2 and 3 stay.
8. **Start.** An idea in a sentence or two. Limits and tests of success are optional.
9. **OpenSpec names.** Readable change and capability names, and the present specifications in the Scout input, come in a later proposal.

On 2 December 2026, after an independent review, the operator added this answer. It does not approve implementation.

10. **Order.** The questions work in the terminal first. The page of the specification editor shows them later, with the request form (its task groups 5 and 6).
