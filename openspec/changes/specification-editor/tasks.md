# Tasks

This checklist does not grant implementation, release or pilot approval. Groups 1, 2 to 4, 5 and 6 are one pull request each.
Before each pull request, run `npm ci`, `npm run check` and `npm test` with the pinned Node runtime.

## 0. Approval

- [ ] 0.1 Record the operator decisions in [design](design.md#decisions-of-the-operator). Verify that each decision has a date.
- [ ] 0.2 Apply the [effect on guided specification](proposal.md#effect-on-guided-specification), and add the proposal to `docs/ENGINEERING.md` and `docs/STATUS.md`. Verify the links.

## 1. Checks at the review

- [ ] 1.1 Give the requirement-heading rule one domain owner that the test stage uses. Verify with synthetic contracts at level 2, at mixed levels and with 101 headings, and show that the mixed-level test fails on the present source.
- [ ] 1.2 Add the pure fault function. Verify one test for each row of [decision 1](design.md#1-one-owner-for-the-checks), a complete draft and a repeated call.
- [ ] 1.3 Collect the inputs: six bounded reads, required source bytes and the archive of a private copy by the pinned OpenSpec CLI, with telemetry off. Verify with the fixture CLI for pass, refusal, malformed output and absence, with the real CLI for a present requirement name, and that the worktree does not change.
- [ ] 1.4 Refuse a fault in both approval modes, and report faults and unrecorded edits in `resume` and `status`. Verify that a refusal shows no prompt, writes no decision and makes no push.
- [ ] 1.5 Update OPERATIONS, ARCHITECTURE and the control map in TESTING. Verify the links and the documented output.

## 2. Session and server

- [ ] 2.1 Show the prototype. Verify that the operator accepts the look before group 3 starts, and remove `spikes/specification-editor` before the product code merges.
- [ ] 2.2 Add the document store: exact reads, saves from a base digest, line endings and closed runs. Verify an outside edit, a stop at each step, an approval and a `resume` during a session, and each character class.
- [ ] 2.3 Add the server adapter. Verify one refusal test for each control in [decision 5](design.md#5-access) and that no listener remains after each end.
- [ ] 2.4 Add `aegean edit` with its state checks, its keys and its browser start, and add count fields to the private log schema. Verify wrong state, foreign host, expiry, pipe, SSH, a browser that does not start, Ctrl-C and a log without text.

## 3. Page

- [ ] 3.1 Add `web/` with its compiler settings, add the pinned CodeMirror packages to `dependencies` (the installer omits development packages), extend the build script and copy `dist/web` in the test fixture. Verify `npm run check`, the import guard and the installed file list.
- [ ] 3.2 Add the documents, the outline, the CodeMirror text and the automatic save. Verify with the browser script (DevTools protocol, no new package): exact text, saved state, a failed save and one key below 50 ms at 49 KB.
- [ ] 3.3 Add the reader panel, faults and warnings. Verify a fault that appears, leads to its line and goes.
- [ ] 3.4 Add comparison, restore and the conflict choice. Verify each choice with the browser script.
- [ ] 3.5 Check the keyboard, both themes, contrast and VoiceOver in Safari and Chrome. Verify with a dated record of each result.

## 4. Guide and documentation

- [ ] 4.1 Offer the editor first at the review, in terminal mode because the command reads its own keys. After Finish, record and start the approval of the project. Verify with the scripted guide: both approval modes, no changes, a failed record, a fault, a stop and SSH.
- [ ] 4.2 Update README, WORKFLOW, OPERATIONS, ARCHITECTURE, SECURITY, TESTING and the agent skill, with a screenshot. Verify the links, and state that agents do not operate the editor.

## 5. Request document

- [ ] 5.1 Open a new request in the editor. Verify exact text, private mode, the unchanged template and the 60,000-byte limit.
- [ ] 5.2 Update the request section in OPERATIONS. Verify the described steps against the guide.

## 6. Question screen

This group needs policy `0.9.0` and the question call of the [guided specification](../guided-specification/tasks.md), task group 3.

- [ ] 6.1 Show the questions of a requested run, and save the answers to their own file from a base digest. Verify recommended answers, own text with line breaks, a stop, a drafted run, and that the request keeps its digest.
- [ ] 6.2 Open the question screen from the guide after `aegean clarify`. Verify with the scripted guide: no questions, a skip, a refused admission, an interruption and SSH.

## 7. Pilot

- [ ] 7.1 With the operator's approval, install between runs and run `aegean qualify`. Verify `aegean doctor --require prerequisites`.
- [ ] 7.2 Run one pilot and record the [measures](design.md#measures-of-success) in `docs/PILOT-NOTES.md`. Verify that the entry states what one run does not establish.
