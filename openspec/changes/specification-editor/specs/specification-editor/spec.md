# Specification editor

## Purpose

Let the operator correct the documents that Aegean consumes, and answer the questions before a draft, in a local browser page with exact text, immediate checks and no new authority.

## ADDED Requirements

### Requirement: Open the editor

`aegean edit --run ID` MUST open a drafted run of this host, or a requested run whose questions are pending, in the operator's browser and wait for the result.
It MUST refuse a run in another state, a run of another host and a run whose local generation is 0. It MUST also refuse an expired authorisation and a terminal that is not interactive.

#### Scenario: Drafted run
- **WHEN** the operator runs the command for a run in `spec-drafted`
- **THEN** the browser shows the documents of that run and the terminal shows that it waits

#### Scenario: Refused run
- **WHEN** the run is approved, ended, expired, owned by another host, requested without pending questions, or has local generation 0
- **THEN** the command names the reason and starts no server

#### Scenario: Pipe or script
- **WHEN** the input or the output is not a terminal
- **THEN** the command fails and starts no server

#### Scenario: Closed tab
- **WHEN** the operator closes the tab and opens the page again from the terminal
- **THEN** the new page continues from the saved text, and an older page can no longer save

### Requirement: Documents and their readers

For a drafted run the editor MUST offer the review notes, the proposal, the contract, the allowed paths, the design and the tasks, and no other file.
For each document it MUST show which stages read it and what they read from its present text.

#### Scenario: Contract
- **WHEN** the operator adds a requirement and the text is saved
- **THEN** the page shows the new requirement ID, its name and its scenarios, as the test stage gets them

#### Scenario: Review notes
- **WHEN** the operator opens the review notes
- **THEN** the page shows the open questions and the needs that are not covered
- **AND** it states that the test writer and the Builder prompt do not get this document

### Requirement: Exact text

A save MUST write exactly the text in the editor. A document that the operator did not change MUST keep each byte.

#### Scenario: Special characters
- **WHEN** a document has tabs, spaces at line ends, a byte order mark or decomposed characters
- **THEN** an edit in another line keeps each of them

#### Scenario: Line endings
- **WHEN** a document uses CRLF in each line
- **THEN** the saved document uses CRLF in each line

#### Scenario: Text that the editor cannot keep
- **WHEN** a document has mixed line endings or is not valid UTF-8
- **THEN** it is read-only, and the page shows the reason

### Requirement: Visible text

The page MUST show document text as plain text, in the stored order of its characters. It MUST NOT render HTML, load an address from a document or follow a link in it.
It MUST warn of each invisible character and each character that changes the text direction.

#### Scenario: Text in angle brackets
- **WHEN** a document contains `<item>` or an HTML comment
- **THEN** the page shows those characters

#### Scenario: Hidden character
- **WHEN** a document contains a zero-width character or a direction override
- **THEN** the page shows a warning with the line and the character code

### Requirement: Automatic save

The page MUST save a change not later than two seconds after the operator stops typing. It MUST always show if the text is saved.

#### Scenario: Failed save
- **WHEN** a save fails
- **THEN** the page keeps the text, shows the reason and refuses Finish

#### Scenario: Closed page
- **WHEN** the operator closes the page with text that is not saved
- **THEN** the browser asks for a confirmation

### Requirement: No lost edit

Each save MUST name the version that it started from. If the document on disk differs, the system MUST refuse the save and change nothing.
The page MUST keep both versions and let the operator compare them and select one. A completed save MUST stay after a process stop.

#### Scenario: Edit in another program
- **WHEN** another program changes the document and the operator then types in the page
- **THEN** the save is refused and the page shows both versions

#### Scenario: Two saves at once
- **WHEN** two saves start from the same version of a document
- **THEN** one save succeeds, the other is refused as a conflict, and the document has the text of the successful save

#### Scenario: Interrupted save
- **WHEN** the process stops during a save
- **THEN** the document has the complete old text or the complete new text, and the specification folder has no other file
- **AND** the next save removes the staging file of the stopped save

#### Scenario: Failed file sync
- **WHEN** the sync of the staging file fails before the rename
- **THEN** the save fails and the document keeps the old text

#### Scenario: Failed folder sync
- **WHEN** the sync of the folder fails after the rename
- **THEN** the document has the new text, and the page shows the save as complete with a warning

### Requirement: Closed for edits

The system MUST refuse a save when another command holds the run lock, or when another command took the run lock after the page opened.
A save MUST hold the run lock only for its check and its write, and MUST NOT read the ledger. The system MUST NOT hold a lock while the operator edits.
A command MUST NOT remove the lock of another process, except `aegean recover` after it checks that the process stopped. `aegean recover` MUST check the owner record again after its exclusive claim.

#### Scenario: Approved in another terminal
- **WHEN** the specification is approved in another terminal, in either approval mode, and the operator then types in the page
- **THEN** the save is refused and the approved text stays unchanged

#### Scenario: Other command
- **WHEN** the page is open and the operator runs `aegean resume` in another terminal
- **THEN** the command gets the run lock after at most one save, and it never waits for the operator
- **AND** the page refuses each later save and tells the operator to open it again

#### Scenario: Command during the open
- **WHEN** another command, or a second `aegean edit` for the same run, takes the run lock while `aegean edit` reads the ledger
- **THEN** the first page does not open for edits, and the command names the reason

#### Scenario: Stopped editor
- **WHEN** the editor process stops in another way than Ctrl-C or a stop signal while it holds the run lock
- **THEN** the next command waits two seconds, refuses and names `aegean recover`, and `aegean recover` removes the lock only after it checks that the process stopped

#### Scenario: Lock without an owner record
- **WHEN** the lock folder still has no owner record after two seconds
- **THEN** the command refuses and names the process audit, because `aegean recover` refuses such a lock

#### Scenario: Two recoveries
- **WHEN** two `aegean recover` commands check the same stopped lock, and a new command takes the lock after the first recovery
- **THEN** the second recovery refuses after its claim, and the new lock stays

### Requirement: Checks, comparison and restore

After each save the page MUST show the faults and warnings of the specification checks. A fault with a line MUST lead to that line.
The page MUST show the changes from the first draft and from the last recorded revision, and restore a document to either as a normal edit.

#### Scenario: Fault appears and goes
- **WHEN** the operator changes a requirement heading to another level and then corrects it
- **THEN** the page shows the fault after the first save and removes it after the second save

#### Scenario: Restore
- **WHEN** the operator restores a document to the first draft
- **THEN** the page saves that text, and one action brings the earlier text back

### Requirement: Finish and stop

Finish MUST return the changed documents, or the answers, to the command only if each change is saved and no fault exists. Stop MUST return without that condition.
The page MUST NOT record, approve, cancel or call a model.

#### Scenario: Finish with a fault
- **WHEN** the operator selects Finish and a fault exists
- **THEN** the page shows the fault and the session continues

#### Scenario: Stop
- **WHEN** the operator selects Stop, or presses Ctrl-C in the terminal
- **THEN** the saved text stays on disk, and a later `aegean edit` continues from it

### Requirement: Local access only

The server MUST listen on the IPv4 loopback address only. It MUST answer only the page that the command opened.
It MUST offer only the reads, saves, checks, comparisons and results in this specification, and it MUST NOT accept a file path.

#### Scenario: Wrong origin
- **WHEN** a read or a save has another Host, another Origin, no session key or a used start code
- **THEN** the server refuses it, and the answer contains no document text

#### Scenario: Start code
- **WHEN** the command opens the page
- **THEN** no process argument and no printed line contain the start code

#### Scenario: Address on the clipboard
- **WHEN** the browser does not open and the operator presses `a`
- **THEN** the address with a new start code goes to the clipboard, the terminal prints no code, and the code works once and for 60 seconds

#### Scenario: Linked folder
- **WHEN** a folder between the run directory and a document or the answer file, or between the private request folder and the request, is a link
- **THEN** the read or the save is refused, and no file outside that root changes

#### Scenario: Replaced folder
- **WHEN** a folder of the path is replaced after the adapter checked it and before the rename
- **THEN** the save is refused, the staging file is removed and the document is unchanged

#### Scenario: Another request
- **WHEN** a request names an unknown document, an unknown route or a body above the limit
- **THEN** the server refuses it and changes nothing

#### Scenario: End of the session
- **WHEN** the session ends by Finish, Stop, Ctrl-C or the end of the authorisation
- **THEN** no listener remains, and a late save changes nothing

### Requirement: Route to the approval

At the specification review the guide MUST offer the editor first and show the faults. After Finish with changes it MUST record the edits and start the approval of that project.
Over SSH, or when the browser does not open, it MUST keep the present ways to read and edit.

#### Scenario: Finish with changes
- **WHEN** the editor returns changed documents and the project uses local approval
- **THEN** the guide runs `aegean resume`, names the changed documents and starts the typed `aegean approve`

#### Scenario: Comment approval
- **WHEN** the editor returns changed documents and the project uses `github-comments`
- **THEN** the guide runs `aegean resume` and shows the comment that the operator must post

#### Scenario: Finish without changes
- **WHEN** the editor returns no changed document and no edit is unrecorded
- **THEN** the guide runs no record command and offers the approval

#### Scenario: SSH session
- **WHEN** the terminal is an SSH session
- **THEN** the guide starts no server and shows the file paths

### Requirement: Question screen

For a requested run whose questions are pending, the page MUST show each question with its reason and its options, and select the recommended option.
It MUST save one answer for each question through the answer function of the guided specification, which the terminal also uses:
an option, the operator's own text, or a decision for the Scout. It MUST NOT change the request, and it MUST NOT start the question call.

#### Scenario: Recommended answers
- **WHEN** the operator selects Finish without a change
- **THEN** each recommended option is saved as the answer

#### Scenario: Own text
- **WHEN** the operator writes an answer with line breaks or Markdown
- **THEN** it is saved as one line of data, and it adds no heading and no other question

#### Scenario: Stop before the last answer
- **WHEN** the operator stops and later opens the run again before the draft
- **THEN** the page shows the questions and the saved answers, and no model call occurs

#### Scenario: Sealed answers
- **WHEN** `aegean resume` sealed the answers in another terminal and the operator then changes an answer
- **THEN** the change is refused

#### Scenario: Answer from the page
- **WHEN** the page saves an answer
- **THEN** the answer function takes the run lock as the editor, and the page keeps its edit lease for the next answer

#### Scenario: Answer from the terminal
- **WHEN** the operator saves an answer in the terminal while the page is open
- **THEN** the page refuses each later save and tells the operator to open it again

### Requirement: Request document

The guide MUST open the same editor for a new request, through `aegean edit --request FILE`. `aegean prepare` MUST get exactly the saved text.
The form MUST have one field for an idea and optional fields for the limits and the tests of success. This change owns the form.
The command MUST refuse a file outside the private request folder.

#### Scenario: Written request
- **WHEN** the operator writes a request and selects Finish
- **THEN** `aegean prepare` gets the saved file, and the file stays private

#### Scenario: Unchanged template
- **WHEN** the operator selects Finish without a change to the template
- **THEN** no run is prepared

#### Scenario: Another file
- **WHEN** FILE is outside the private request folder, or is a link
- **THEN** the command names the reason and starts no server

### Requirement: Keyboard, display and records

Each action MUST work from the keyboard, in a light and a dark theme, with WCAG 2.2 AA contrast.
The private log MUST record times and counts only, without document text or paths.

#### Scenario: Keyboard only
- **WHEN** the operator uses only the keyboard
- **THEN** the operator can change a document, go to a fault, compare, restore and finish

#### Scenario: Log content
- **WHEN** a session ends
- **THEN** the log has the duration and the numbers of saves, conflicts, refusals and changed documents, and no text from a document
