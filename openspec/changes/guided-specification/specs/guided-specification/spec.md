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
- **THEN** the guide continues to the draft without a question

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

The run MUST record whether the questions are pending, answered or skipped. The system MUST NOT start the draft call while a question has no answer.
The answers MUST be recorded before the draft call, without a change to the request. A partial answer MUST NOT write the ledger.
The draft input and both approval modes MUST bind the questions and the answers.

#### Scenario: Pending questions
- **WHEN** a question has no answer and the operator runs `aegean resume`
- **THEN** no draft call starts, and the result names the questions and the ways to answer or skip them

#### Scenario: Complete answers
- **WHEN** each question has an answer and the operator runs `aegean resume`
- **THEN** the run records the digest of the answers once, and the draft starts

#### Scenario: Interrupted answers
- **WHEN** the session stops after the clarify call and before the last answer
- **THEN** a later `aegean guide` shows the questions and the saved answers without a new model call

#### Scenario: Request stays bound
- **WHEN** the operator answers the questions of an authorised pilot run
- **THEN** the request keeps its digest and the authorisation stays valid

#### Scenario: Changed answers after the draft
- **WHEN** the answer file changes after the draft
- **THEN** the approval is refused in each approval mode, because the draft is stale

#### Scenario: Private answers
- **WHEN** the project uses `github-comments`
- **THEN** the pull request contains no answer text, and the guide shows the bound answers in the terminal

#### Scenario: Expiry before the draft
- **WHEN** the pilot authorisation expires after the questions and before the draft
- **THEN** no draft call starts, and the run can only be cancelled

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
