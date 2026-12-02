# Tasks

This checklist does not grant implementation, release or pilot approval. Groups 1, 2 to 4, 5 and 6 are one pull request each.
Before each pull request, run `npm ci`, `npm run check` and `npm test` with the pinned Node runtime.

Order, from [decisions 7 and 8](design.md#decisions-of-the-operator) of the operator:

1. Group 1, then its installation with the operator's approval.
2. Groups 2 to 4, the document editor.
3. Task groups 1 to 4 of the [guided specification](../guided-specification/tasks.md): the summary page, the question call and the answers in the terminal, and the answers at the review.
4. Groups 5 and 6, the request form and the question screen.
5. Group 7 and task group 5 of the guided specification: the documentation, and one pilot that records the measures of both changes.

## 0. Approval

- [ ] 0.1 Record the operator decisions in [design](design.md#decisions-of-the-operator). Verify that each decision has a date.
- [ ] 0.2 Apply the [effect on guided specification](proposal.md#effect-on-guided-specification), and add the proposal to `docs/ENGINEERING.md` and `docs/STATUS.md`. Verify the links.

## 1. Checks at the review

- [ ] 1.1 Give the requirement-heading rule one domain parser, and let `publicRequirements` use it. Verify each heading form of [decision 1](design.md#1-one-owner-for-the-checks):
  level 2, mixed levels, 101 headings, no space, two spaces, another letter case, a fenced heading, an indented example, a closing `#` sequence, and names of 200 and 201 characters.
  Show that the two-space, mixed-level and closing-sequence tests fail on the present source.
- [ ] 1.2 Add a parity test that runs the pinned OpenSpec CLI from `tools/` and the parser on the same files. Install `tools/` in CI for it, and record the added CI time.
  Verify the final names and IDs of both readers on each heading fixture of task 1.1, and that a changed parser rule makes the test fail.
- [ ] 1.3 Add the pure fault function. It takes the bytes or the read error of each file of the change and the result of the Git byte check. Verify one test for each row of decision 1,
  a file other than the six documents (a valid nested specification file, a `.gitattributes` file, a `.DS_Store` file, an editor swap file and a path that differs only in letter case),
  a complete draft and a repeated call. Verify that the correction of a left file tells the operator to delete it.
  Record the time of the Git byte check on the largest draft, with one worktree check and two `git hash-object --stdin-paths` calls.
- [ ] 1.4 Add a byte mode to the process adapter for Git output, and use it for `committedSpecDigest`, the record comparison and the private copy.
  Build the private copy from the six blobs of the change at the checked commit and, from the base commit, `openspec/config.yaml`, `openspec/schemas/` and `openspec/specs/contract/spec.md` only.
  Accept modes 100644 and 100755 only. Apply the limits of [decision 1](design.md#1-one-owner-for-the-checks), the path rules of the Builder snapshot and exclusive file creation.
  Run the archive with telemetry off and an empty home folder, and require a successful exit and a valid result. Verify with the fixture CLI for pass, refusal, crash, malformed output and absence.
  Verify with the real CLI for a present requirement name, an extra capability with a fault, a project configuration, a project schema, an unrelated archived file of 200,001 bytes and a store declaration.
  Verify that a link, a submodule, a linked base folder and two paths that differ only in letter case start no CLI, and leave an outside sentinel file and the worktree unchanged.
- [ ] 1.5 Measure the role inputs from the stored bytes, with the run ID, the frozen project commands, the prompt builders and the source framing.
  Verify one byte below and one byte above each limit, with LF and with CRLF line ends.
- [ ] 1.6 Put the checks where [decision 1](design.md#where-the-checks-run) says. Record content faults, invalid allowed paths included, and refuse unsafe input before staging,
  also a file whose bytes Git would change. After `git add`, compare the staged blobs with the files before the commit, and restore the index on a difference.
  Check in `approve` before the prompt, and in comment mode before the push. Keep the checks out of `buildSpecArtifact`. Refuse an expired pilot in `approve` before and after the prompt,
  and in comment mode directly before the approval is recorded. Verify that a refusal shows no prompt and writes no decision.
  Verify a fixture with `* text=auto` and CRLF (no commit and the index as before), and a fixture with an invalid byte (the run record gets the commit once, and the approval refuses the fault).
  Verify an edit during the confirmation, a recorded fault in comment mode with no push, no pull request change and no comment read, an unavailable checker after the approval,
  an expired pilot before and after the prompt, and an expiry during the comment lookup with a fake clock.
- [ ] 1.7 Escape control characters in the text of each typed decision. In the specification approval, call `git diff --text` and refuse a view that names a binary file.
  Verify an escape character in the request and in a candidate diff, a `-diff` and a `binary` attribute in the project, a deleted document, and the limit of the view.
- [ ] 1.8 Report faults and unrecorded edits in `resume` and `status`. Verify that `status` names each working file that it checked, and the files that are new, changed or deleted against the recorded commit.
- [ ] 1.9 Update OPERATIONS, ARCHITECTURE and the control map in TESTING. Verify the links and the documented output.
- [ ] 1.10 With the operator's approval, install between runs and run `aegean qualify`. Verify `aegean doctor --require prerequisites`, and record the installation in `docs/STATUS.md`.

## 2. Session and server

- [ ] 2.1 Show the prototype. Verify that the operator accepts the look before group 3 starts, and remove `spikes/specification-editor` before the product code merges.
- [ ] 2.2 Add one confined file adapter for the documents, the staging files, the request and the answers, with one trusted root for each mode: the run directory, or the private request folder.
  Check the device and inode numbers of the target folder directly before a rename.
  Verify a linked folder at each level from each root down, a symbolic link and a hard link at the file, a folder or a special file in place of the file,
  and a folder that a test hook replaces between the check and the use, for reads and for saves.
- [ ] 2.3 Add the document store of [decision 6](design.md#6-a-short-lock-for-each-save): the queue, the short run lock, the edit lease, the owner kind in the lock record,
  the deletion of the lease in `executionLock` and in `recover`, the wait of `resume` and `approve`, the stop on Ctrl-C after a save, the syncs and the removal of staging files.
  Add a guard test that lists each call site that writes the ledger record of a run, and fails when one is added or moved, so a reviewer checks its lock.
  Verify with a forced order: two saves from one version, a command during the ledger read of the open, a save during the typed approval, an approval between two saves,
  `recover` during a session, and a save that reads no ledger. Verify a stop with the lock held, then `resume` (it waits, refuses and names `aegean recover`), then `aegean recover`.
  Verify a stop at each step of a save, a failed sync before and after the rename, an outside edit, and each character class.
- [ ] 2.4 Add the server adapter. Verify one refusal test for each control in [decision 5](design.md#5-access), a foreign Origin on a read, a same-origin read without Origin,
  and that no listener remains after each end.
- [ ] 2.5 Add `aegean edit` with its state checks, its keys, its browser start and the clipboard fallback, and add count fields to the private log schema.
  Verify on the host that the start code is in no process argument and in no printed line, also after key `a`, and that the clipboard address works once and for 60 seconds.
  Verify wrong state, foreign host, expiry, pipe, SSH, a browser that does not start, Ctrl-C and a log without text.

## 3. Page

- [ ] 3.1 Add `web/` with its compiler settings, add the pinned CodeMirror packages to `dependencies` (the installer omits development packages), extend the build script and copy `dist/web` in the test fixture.
  Find the source of the blocked data image under the content policy. Verify `npm run check`, the import guard, the installed file list and no policy report in the browser script.
- [ ] 3.2 Add the documents, the outline, the CodeMirror text and the automatic save. Verify with the browser script (DevTools protocol, no new package): exact text, saved state, a failed save and one key below 50 ms at 49 KB.
- [ ] 3.3 Add the reader panel, faults and warnings. Verify a fault that appears, leads to its line and goes.
- [ ] 3.4 Add comparison, restore and the conflict choice. Verify each choice with the browser script.
  Verify the comparison after a record and in a new session, against the first draft and the last recorded revision in Git.
- [ ] 3.5 Check the keyboard, both themes, contrast and VoiceOver in Safari and Chrome. Verify with a dated record of each result.

## 4. Guide and documentation

- [ ] 4.1 Offer the editor first at the review, in terminal mode because the command reads its own keys. After Finish, record and start the approval of the project. Verify with the scripted guide: both approval modes, no changes, a failed record, a fault, a stop and SSH.
- [ ] 4.2 Update README, WORKFLOW, OPERATIONS, ARCHITECTURE, SECURITY, TESTING and the agent skill, with a screenshot. Verify the links, and state that agents do not operate the editor.

## 5. Request form

This group comes after task group 3 of the guided specification (order step 3).

- [ ] 5.1 Open a new request in the editor, with one field for an idea and optional fields for the limits and the tests of success. Verify exact text, private mode, the unchanged template and the 60,000-byte limit.
- [ ] 5.2 Update the request section in OPERATIONS. Verify the described steps against the guide.

## 6. Question screen

This group needs policy `0.9.0` and the question call, its state and the answer function of the [guided specification](../guided-specification/tasks.md), task group 3.

- [ ] 6.1 Show the pending questions of a requested run, and save the answers through the answer function of the guided specification.
  Verify recommended answers, own text with line breaks, a stop, sealed answers, an answer from the terminal during the session (it closes the page for edits), and that the request keeps its digest.
- [ ] 6.2 Open the question screen from the guide after `aegean clarify`. Verify with the scripted guide: no questions, a skip, a refused admission, an interruption and SSH.

## 7. Pilot

- [ ] 7.1 With the operator's approval, install between runs and run `aegean qualify`. Verify `aegean doctor --require prerequisites`.
- [ ] 7.2 Run one pilot and record the [measures](design.md#measures-of-success) in `docs/PILOT-NOTES.md`. Verify that the entry states what one run does not establish.
