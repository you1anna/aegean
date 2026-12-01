# Specification checks

## Purpose

Find each fault in a drafted specification that a later stage refuses for certain, or each requirement that it omits, while the operator can still correct it.

## ADDED Requirements

### Requirement: Faults at the review

The system MUST check a drafted specification for each fault that a later stage refuses for certain, and for each requirement that a later stage omits.
A fault MUST name the document, the stage and the correction. A fault in one line MUST name the line.

#### Scenario: Requirement heading at another level
- **WHEN** the contract has a `Requirement:` heading that is not at level 3
- **THEN** each such heading is a fault of the test stage, also if other headings are at level 3 and the CLI reports no error

#### Scenario: Archive refuses
- **WHEN** the pinned OpenSpec CLI refuses to archive a private copy of the change with the specifications of the base commit
- **THEN** the refusal is a fault of the archive stage, with the message from the CLI

#### Scenario: Requirement that the project already has
- **WHEN** the contract adds a requirement whose name is in the present specification of the same capability
- **THEN** the fault names the requirement before the approval

#### Scenario: Allowed paths
- **WHEN** `allowed-paths.txt` has an invalid or repeated line
- **THEN** the fault names that line

#### Scenario: Input of a role too large
- **WHEN** the complete test Auditor prompt, or the Builder prompt with its required source files, is larger than the limit of that role
- **THEN** the fault gives the size and the limit

#### Scenario: Unreadable document
- **WHEN** one of the six documents is missing, is not a regular file or is not valid UTF-8
- **THEN** the fault names the document

#### Scenario: Complete draft
- **WHEN** a draft has no such fault
- **THEN** the test stage gets the same requirement IDs and names that the checks report

### Requirement: Approval refuses a fault

The system MUST refuse to approve a specification that has a fault, in each approval mode. It MUST refuse before it asks for a confirmation.
If a check cannot run, the system MUST refuse and name the check. An approved specification MUST NOT be checked again.

#### Scenario: Local approval
- **WHEN** the operator runs `aegean approve` for a specification with a fault
- **THEN** the command lists the faults, shows no confirmation prompt, writes no decision and exits with a failure

#### Scenario: Comment approval
- **WHEN** the project uses `github-comments` and the specification has a fault
- **THEN** `aegean resume` reports the faults, publishes no specification and accepts no approval comment

#### Scenario: Check unavailable
- **WHEN** the pinned OpenSpec CLI cannot run
- **THEN** the approval is refused and names that check

### Requirement: Faults do not block work on the draft

The system MUST record an edit that has a fault, and MUST report the fault. Warnings MUST NOT block the approval.
Open questions, needs that are not covered and OpenSpec warnings are warnings.

#### Scenario: Record with a fault
- **WHEN** the operator records an edit and the contract has a heading fault
- **THEN** the edit is recorded and the result lists the fault

#### Scenario: Status
- **WHEN** the operator runs `aegean status --run ID` for a drafted run of this host
- **THEN** the result lists the faults and the documents with unrecorded edits

#### Scenario: Open question
- **WHEN** the draft has an open question and no fault
- **THEN** the approval states the open question, as before this change, and continues to the confirmation

### Requirement: Checks have no effect

The checks MUST make no model call, change no file and write no run record.

#### Scenario: Repeated checks
- **WHEN** the checks run twice on an unchanged specification
- **THEN** both results are equal, and the worktree and the run record are unchanged
