# Specification checks

## Purpose

Find each fault in a drafted specification that a later stage refuses for certain, or each requirement that it omits, while the operator can still correct it.

## ADDED Requirements

### Requirement: Faults at the review

The system MUST check a drafted specification for each fault that a later stage refuses for certain, and for each requirement that a later stage omits.
The checks MUST read each file of the change folder, and not only the six documents. A fault MUST name the file, the stage and the correction. A fault in one line MUST name the line.

#### Scenario: Requirement heading at another level
- **WHEN** the contract has a `Requirement:` heading that is not at level 3
- **THEN** each such heading is a fault of the test stage, also if other headings are at level 3 and the CLI reports no error

#### Scenario: Requirement heading in another form
- **WHEN** a line has no space or two spaces after `###`, another letter case of `Requirement:`, or a requirement heading in a fenced code block
- **THEN** the line is a fault of the test stage, because OpenSpec and the test stage read it differently

#### Scenario: Same headings as OpenSpec
- **WHEN** the pinned OpenSpec CLI and the heading parser read the same set of files
- **THEN** both give the same requirement names in the same order, or the parser gives a fault

#### Scenario: Archive refuses
- **WHEN** the pinned OpenSpec CLI refuses to archive a private copy of the change with the specifications of the base commit
- **THEN** the refusal is a fault of the archive stage, with the message from the CLI

#### Scenario: Second specification file
- **WHEN** the change folder has a specification file other than `specs/contract/spec.md`, valid or not
- **THEN** the file is a fault of the test stage, because the archive applies its requirements and the test stage does not read them

#### Scenario: Link in the private copy
- **WHEN** the change folder or the `openspec/` folder of the base commit has a link, a submodule or a file of another type
- **THEN** the link is a fault, the CLI does not start, and no file outside the private copy changes

#### Scenario: Requirement that the project already has
- **WHEN** the contract adds a requirement whose name is in the present specification of the same capability
- **THEN** the fault names the requirement before the approval

#### Scenario: Allowed paths
- **WHEN** `allowed-paths.txt` has an invalid or repeated line
- **THEN** the fault names that line

#### Scenario: Input of a role too large
- **WHEN** the complete test Auditor prompt, or the Builder prompt with its required source files, is larger than the limit of that role
- **THEN** the fault gives the size and the limit

#### Scenario: Size from the stored bytes
- **WHEN** a document uses CRLF line ends and the Builder input is one byte above its limit only with the carriage returns
- **THEN** the checks give the fault; one byte below the limit, they give no fault

#### Scenario: Unreadable file
- **WHEN** a file of the change is missing, is not a regular file, is larger than 200,000 bytes or is not valid UTF-8
- **THEN** the fault names the file

#### Scenario: Control character
- **WHEN** a file of the change contains NUL or another control character except tab, line feed and carriage return
- **THEN** the fault names the file and the line, because Git can show the file as binary in the approval

#### Scenario: Complete draft
- **WHEN** a draft has no such fault
- **THEN** the test stage gets the same requirement IDs and names that the checks report

### Requirement: Approval refuses a fault

The system MUST refuse to approve a specification that has a fault, in each approval mode. It MUST check the exact recorded revision, and it MUST refuse before it asks for a confirmation.
If a check cannot run, the system MUST refuse and name the check. An approved specification MUST NOT be checked again.

#### Scenario: Local approval
- **WHEN** the operator runs `aegean approve` for a specification with a fault
- **THEN** the command lists the faults, shows no confirmation prompt, writes no decision and exits with a failure

#### Scenario: Edit during the confirmation
- **WHEN** a document changes while the operator types the confirmation
- **THEN** the approval is refused and no decision is written

#### Scenario: Comment approval
- **WHEN** the project uses `github-comments` and the recorded specification has a fault
- **THEN** `aegean resume` reports the faults, pushes no commit, changes no pull request and reads no approval comment

#### Scenario: Check unavailable
- **WHEN** the pinned OpenSpec CLI cannot run, stops with a failure or gives a result that cannot be read
- **THEN** the approval is refused and names that check

#### Scenario: Check unavailable after the approval
- **WHEN** a specification is approved and the pinned OpenSpec CLI then cannot run
- **THEN** `aegean resume` continues the run without the checks

#### Scenario: Expired pilot
- **WHEN** the pilot authorisation of the run expired before or during the typed confirmation
- **THEN** `aegean approve` writes no decision and names the expiry

### Requirement: Faults do not block work on the draft

The system MUST record an edit that has a fault, and MUST report the fault. Warnings MUST NOT block the approval.
Open questions, needs that are not covered and OpenSpec warnings are warnings.
The system MUST refuse to record unsafe input: a path outside the change folder, a link, or a file that is not regular.

#### Scenario: Record with a fault
- **WHEN** the operator records an edit and the contract has a heading fault or `allowed-paths.txt` is invalid
- **THEN** the edit is recorded and the result lists the fault

#### Scenario: Unsafe input
- **WHEN** the operator records an edit and the change folder has a link
- **THEN** nothing is recorded and the result names the file

#### Scenario: Status
- **WHEN** the operator runs `aegean status --run ID` for a drafted run of this host
- **THEN** the result lists the faults and the documents with unrecorded edits, and states that it checked the working files

#### Scenario: Open question
- **WHEN** the draft has an open question and no fault
- **THEN** the approval states the open question, as before this change, and continues to the confirmation

### Requirement: Approval view

The local approval MUST show each changed file of the specification as text. Each typed decision MUST print a control character in a visible escaped form.

#### Scenario: Escape character in the request
- **WHEN** the request contains an escape character
- **THEN** the approval prints it as a visible code and does not send it to the terminal

### Requirement: Checks have no effect

The checks MUST make no model call, change no file and write no run record.

#### Scenario: Repeated checks
- **WHEN** the checks run twice on an unchanged specification
- **THEN** both results are equal, and the worktree and the run record are unchanged
