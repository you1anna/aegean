# Specification checks

## Purpose

Find each fault in a drafted specification that a later stage refuses for certain, or each requirement that it omits, while the operator can still correct it.

## ADDED Requirements

### Requirement: Faults at the review

The system MUST check a drafted specification for each fault that a later stage refuses for certain, and for each requirement that a later stage omits.
The checks MUST read each file of the change folder, and not only the six documents. A file other than the six documents at their fixed paths MUST be a fault.
A fault MUST name the file, the stage and the correction. A fault in one line MUST name the line.

#### Scenario: Requirement heading at another level
- **WHEN** the contract has a `Requirement:` heading that is not at level 3
- **THEN** each such heading is a fault of the test stage, also if other headings are at level 3 and the CLI reports no error

#### Scenario: Requirement heading in another form
- **WHEN** a line has no space or two spaces after `###`, another letter case of `Requirement:`, or a requirement heading in a fenced code block
- **THEN** the line is a fault of the test stage, because OpenSpec and the test stage read it differently

#### Scenario: Closing sequence or long name
- **WHEN** a requirement heading ends with a closing `#` sequence, or its name has more than 200 characters
- **THEN** the heading is a fault of the test stage, because OpenSpec and the test stage give different names

#### Scenario: Same headings as OpenSpec
- **WHEN** the pinned OpenSpec CLI and the heading parser read the same set of files
- **THEN** both give the same requirement names and IDs in the same order, or the parser gives a fault

#### Scenario: Archive refuses
- **WHEN** the pinned OpenSpec CLI refuses to archive a private copy of the change with the specifications of the base commit
- **THEN** the refusal is a fault of the archive stage, with the message from the CLI

#### Scenario: Other file in the change folder
- **WHEN** the change folder has a file other than the six documents, valid or not, such as a specification file at any depth under `specs/` or a `.gitattributes` file
- **THEN** the file is a fault, because the archive applies each specification file and the stages read only the six documents
- **AND** the correction tells the operator to delete the file

#### Scenario: Archive path of the project
- **WHEN** the base commit has a file or a link at `openspec/changes/archive`, or an archive lock file in that folder
- **THEN** the check gives a fault of the archive stage that names the path, and the CLI does not start

#### Scenario: Unused schema file
- **WHEN** a schema folder of the base commit has a file of more than 2,000,000 bytes that the archive does not read
- **THEN** the check gives the same result as without that file

#### Scenario: Store declaration
- **WHEN** the configuration file of the base commit declares an OpenSpec store
- **THEN** the check gives the same result as without the declaration, and it requires that the CLI used the private copy as its root

#### Scenario: Link in the private copy
- **WHEN** a file of the change folder, or a base file that the private copy needs, is a link, a submodule or a file of another type
- **THEN** the link is a fault, the CLI does not start, and no file outside the private copy changes

#### Scenario: Unrelated base file
- **WHEN** the base commit has an archived change with a file of more than 200,000 bytes
- **THEN** the check gives the same result as without that file, because the private copy does not hold it

#### Scenario: Paths that differ only in case
- **WHEN** two paths of the private copy differ only in letter case or Unicode form
- **THEN** the paths are a fault, and the CLI does not start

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
- **THEN** the fault names the file and the line, because such a character can change or hide text in the terminal of the approval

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

#### Scenario: Expiry during the comment lookup
- **WHEN** the project uses `github-comments` and the pilot authorisation expires after `aegean resume` opens the run and before it reads the approval comment
- **THEN** `aegean resume` records no approval and names the expiry

### Requirement: Faults do not block work on the draft

The system MUST record an edit that has a fault, and MUST report the fault. Warnings MUST NOT block the approval.
Open questions, needs that are not covered and OpenSpec warnings are warnings.

#### Scenario: Record with a fault
- **WHEN** the operator records an edit and the contract has a heading fault or `allowed-paths.txt` is invalid
- **THEN** the edit is recorded and the result lists the fault

#### Scenario: Invalid byte
- **WHEN** the operator records a document that contains a byte that is not valid UTF-8
- **THEN** the run record gets the commit once, the committed digest equals the digest of the files, and the approval refuses the fault

#### Scenario: Status
- **WHEN** the operator runs `aegean status --run ID` for a drafted run of this host
- **THEN** the result lists the faults, each file that it checked on disk, and the files that are new, changed or deleted against the recorded commit

#### Scenario: Open question
- **WHEN** the draft has an open question and no fault
- **THEN** the approval states the open question, as before this change, and continues to the confirmation

### Requirement: Record without a partial commit

The system MUST record the first draft and each edit through one record function. It MUST build the commit from the bytes that it checked, and MUST NOT read a file again for the commit.
Before a commit, it MUST refuse unsafe input: a path outside the change folder, a file other than the six documents, a link, a file that is not regular, or a file whose bytes Git would change.
A refusal MUST leave no commit, no change to the branch and no change to the index of the worktree.

#### Scenario: Unsafe input
- **WHEN** the operator records an edit and the change folder has a link
- **THEN** nothing is recorded and the result names the file

#### Scenario: File left by another program
- **WHEN** the change folder has a `.DS_Store` file or the swap file of an editor, in the first draft or in an edit
- **THEN** nothing is recorded, the result names the file and tells the operator to delete it, and no commit holds the file

#### Scenario: Git would change the bytes
- **WHEN** a document has CRLF line ends and the attributes of the project make Git store LF
- **THEN** the record is refused before a commit, the index is as before, and the result names the file and the attribute

#### Scenario: First draft with CRLF
- **WHEN** the Scout returns text with CRLF line ends and the project has `* text=auto`
- **THEN** the draft writer writes LF line ends, and the first draft is recorded

#### Scenario: Edit during the record
- **WHEN** another program changes a document after the record read it and before the commit
- **THEN** the commit holds the text that the record checked, and `status` shows the document as changed

#### Scenario: Staged change of another file
- **WHEN** the index of the worktree has a staged change of a file outside the change folder
- **THEN** no commit holds that change, and `status` still shows it

#### Scenario: Retry after a lost ledger write
- **WHEN** the record made its commit and the ledger write did not complete
- **THEN** the next record makes no new commit, and the run record gets that commit and its digest

### Requirement: Approval view

The local approval MUST show each changed file of the specification as text, also when a Git attribute marks the file as binary. It MUST show each other file as Git shows it. It MUST refuse a view that is not complete.
Each typed decision MUST print the bytes of the patch without a trim, and MUST print a control character in a visible escaped form.

#### Scenario: Escape character in the request
- **WHEN** the request contains an escape character
- **THEN** the approval prints it as a visible code and does not send it to the terminal

#### Scenario: Attribute that hides text
- **WHEN** the `.gitattributes` file of the project marks Markdown files as `-diff` or `binary`
- **THEN** the approval shows each line of each changed document

#### Scenario: Binary file of a contract revision
- **WHEN** the operator approves a contract revision and the candidate has a changed binary file outside the change folder
- **THEN** the approval shows that file as a binary file, and each changed document as text

#### Scenario: Spaces at a line end
- **WHEN** the last changed line of a document ends with two spaces
- **THEN** the approval prints the two spaces

#### Scenario: View too large
- **WHEN** the changes are larger than the limit of the approval view
- **THEN** the approval is refused, names the limit and shows no confirmation prompt

### Requirement: Checks have no effect

The checks MUST make no model call, change no file and write no run record.

#### Scenario: Repeated checks
- **WHEN** the checks run twice on an unchanged specification
- **THEN** both results are equal, and the worktree and the run record are unchanged
