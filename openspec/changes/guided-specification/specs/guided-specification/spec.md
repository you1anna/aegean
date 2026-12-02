# Guided specification

## Purpose

Let the operator review and correct a specification draft from one page and guided questions, without less detail in the contract.

## ADDED Requirements

### Requirement: Summary page

The summary page MUST give the scope, each requirement name and its first sentence, each allowed path, the open questions, the needs that the draft does not cover and the verification.
Code MUST build the requirement names, the first sentences and the allowed paths from the present contract and `allowed-paths.txt` each time it shows the page.
The review notes MUST store only the Scout fields and the answers. Parsing the review notes MUST give the same stored fields that the draft gave.

#### Scenario: Page agrees with the contract
- **WHEN** the Scout returns a valid draft
- **THEN** the summary page lists each `Requirement:` heading of the contract, in the same order
- **AND** each heading has the first sentence of its requirement text
- **AND** the summary page lists each allowed path of the draft

#### Scenario: Page after an edit
- **WHEN** the operator changes a requirement heading or an allowed path
- **THEN** the next summary page shows the new text, and the review notes file does not change

#### Scenario: Requirement without a statement
- **WHEN** a `Requirement:` heading has no text before its first scenario
- **THEN** the draft is refused with the fault `fields: requirements`

#### Scenario: Scope too long
- **WHEN** the Scout returns a scope of more than 600 characters
- **THEN** the draft is refused with the fault `fields: scope`

### Requirement: Questions before the draft

Before the draft, a terminal command MUST be able to get 0 to 5 questions from the Scout in one model call.
Each question MUST have 2 to 4 options and one recommended option. The question call and the draft MUST have different effect identities.
The operator MUST be able to skip the questions; a skip MUST make no model call.

#### Scenario: Clear request
- **WHEN** the clarify call returns no questions
- **THEN** the guide continues to the draft without a question, and `aegean resume` seals an empty set of answers

#### Scenario: Retry after the question call
- **WHEN** the question call completed and the command stopped before it recorded the questions
- **THEN** a later command records the saved result and makes no new model call

#### Scenario: Separate calls
- **WHEN** the questions are answered and the draft starts
- **THEN** the draft is a new model call, and it does not get the saved result of the question call

#### Scenario: Questions over SSH
- **WHEN** the terminal is an SSH session
- **THEN** the guide asks the same questions in the terminal

#### Scenario: No admission
- **WHEN** the pilot limits have no model call left
- **THEN** no clarify process starts and the guide offers to skip the questions or cancel the run

### Requirement: Answers bound to the draft

The run MUST keep the state of the questions in its own directory, with no new ledger field. The system MUST NOT start the draft call while a question has no answer.
Before the draft call, the system MUST seal the answers or the skip once for each run, without a change to the request. A partial answer MUST NOT write the ledger.
An answer MUST NOT change after the seal.

#### Scenario: Pending questions
- **WHEN** a question has no answer and the operator runs `aegean resume`
- **THEN** no draft call starts, and the result names the questions and the ways to answer or skip them

#### Scenario: Complete answers
- **WHEN** each question has an answer and the operator runs `aegean resume`
- **THEN** the run seals the answers once, and the draft starts

#### Scenario: Skip
- **WHEN** the operator skips the questions
- **THEN** `aegean resume` seals the skip before the draft, and no question call occurs

#### Scenario: No question call
- **WHEN** no question call started for the run and the operator runs `aegean resume`
- **THEN** `aegean resume` seals the state "not asked" with no model call, and drafts as before this change

#### Scenario: Question call with an unknown outcome
- **WHEN** a question call started and its outcome is unknown
- **THEN** `aegean resume` seals nothing, starts no draft and names `aegean recover`

#### Scenario: Interrupted answers
- **WHEN** the session stops after the clarify call and before the last answer
- **THEN** a later `aegean guide` shows the questions and the saved answers without a new model call

#### Scenario: Answer after the seal
- **WHEN** the answers are sealed and the operator saves an answer
- **THEN** the answer function refuses it, and the seal does not change

#### Scenario: Request stays bound
- **WHEN** the operator answers the questions of an authorised pilot run
- **THEN** the request keeps its digest and the authorisation stays valid

#### Scenario: Private answers
- **WHEN** the project uses `github-comments`
- **THEN** the pull request contains no answer text and no digest of the answers, and the guide shows the sealed answers in the terminal

#### Scenario: Ledger fields
- **WHEN** a run uses the questions
- **THEN** the ledger record of the run has the same fields as a run from before this change

#### Scenario: Expiry before the draft
- **WHEN** the pilot authorisation expires after the questions and before the draft
- **THEN** no draft call starts, and the run can only be cancelled

### Requirement: Seal bound to each draft call

The draft input, the identity of each draft call and both approval modes MUST bind the seal.
Each draft call MUST have the seal digest of the earlier draft calls of its run, also after a pause and a resume.

#### Scenario: Retry after the draft call
- **WHEN** the draft call completed and the command stopped before it recorded the draft
- **THEN** a retry uses the same seal and the saved result, and no new model call occurs

#### Scenario: Changed seal before a retry
- **WHEN** the seal file changed after the draft call and before the retry
- **THEN** the retry is refused, and the saved result is not used

#### Scenario: Changed seal after a pause
- **WHEN** a retry was refused for a changed seal, and the operator then runs `aegean resume` on the paused run
- **THEN** no draft call starts, also with a new effect key

#### Scenario: Changed seal after the draft
- **WHEN** the seal file changes after the draft
- **THEN** the approval is refused in each approval mode, also for a comment that names the exact specification

### Requirement: Answers at the review

At the review, the guide MUST show each open question with the Scout recommendation first.
The guide MUST write each answer to the review notes.
A run MUST get at most one redraft. A redraft MUST clear later evidence and MUST need a new approval.

#### Scenario: All recommendations accepted
- **WHEN** the operator accepts each recommendation
- **THEN** the guide records the answers and offers the approval without a redraft

#### Scenario: Different answer
- **WHEN** the operator gives an answer that differs from the recommendation
- **THEN** the guide offers one redraft with the answers

#### Scenario: Second redraft
- **WHEN** the run already had one redraft
- **THEN** the guide offers no redraft and tells the operator to edit the files or cancel the run

### Requirement: Approval scope

Before the approval, the guide MUST tell the operator that the approval binds all files in the specification folder.

#### Scenario: Approval from the summary
- **WHEN** the operator selects the approval
- **THEN** the guide states that the approval covers the full contract and gives the path of the contract file
