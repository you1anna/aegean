# Proposal: specification editor

Status: **proposed, not approved.** This proposal does not authorise implementation, installation or model calls.
On 1 December 2026 the operator selected a local browser page for this step and answered the [decisions](design.md#decisions-of-the-operator).
Those answers do not approve this text. A [throwaway prototype](../../../spikes/specification-editor/README.md) tests it.

## Why

The operator must correct the specification documents before the approval. Today the guide opens the folder in a terminal editor,
and a separate command records the edit. The operator reports that the terminal makes these documents hard to edit.

Five real drafts on the primary host, 14 November to 1 December 2026:

- Each draft stopped at the specification review. No draft has an edit, recorded or not.
- A draft has 1,904 to 7,574 words in four to six files.
- The largest draft would give the Builder 56,015 of 60,000 bytes. An edit of 4 KB could pass the approval and then stop the build.

The approval does not check the requirement headings, the delta section or the size of a role input.
An edit can introduce each fault, and a later stage then refuses the approved text. Two drafts from earlier releases have the first two faults:
the test stage refuses their heading level, and `openspec archive` finds no delta section. The present approval refuses these two drafts
for another reason, because they have no `allowed-paths.txt`. The other three drafts, with the two newest, have neither fault.

Basis: the source functions and the pinned OpenSpec CLI, on copies of the drafts. An editor without checks would make these faults easier to introduce.

## What Changes

1. **Checks at the review.** One set of checks finds each fault that a later stage refuses for certain.
   This includes a conflict with the present specifications of the project, which today stops the archive after the merge.
   `aegean status` shows the faults and `aegean approve` refuses them. The checks apply to an edit from any editor.
2. **A browser editor.** `aegean edit --run ID` opens a local page with the six specification documents.
   The operator edits the exact text. The page saves by itself and shows what each stage reads from the document.
3. **One step to the approval.** "Finish" returns to the guide. The guide records the edits and starts the typed approval.
   The pager, the file paths and the operator's own editor stay available.
4. **The request in the same editor.** "Write the request now" opens the same page with one field for an idea.
5. **The question screen.** The page shows the questions of the guided specification before the draft and saves the answers.
   A terminal command makes the call. The page never starts a model call.

## Capabilities

### New Capabilities

- `specification-checks`: the faults in a drafted specification that a later stage refuses, shown at the review and refused at the approval.
- `specification-editor`: a local browser editor for the documents that the operator writes or corrects for a run, and for the answers to its questions.

### Modified Capabilities

None. `openspec/specs/` contains no capability.

## Out of scope

- Approval in the page. The approval stays a typed terminal confirmation that prints the complete change.
- Model calls, comments to the Scout and redrafts. [Guided specification](../guided-specification/proposal.md) owns them.
- Access from another device, and edits after the approval.
- The contract format, the role prompts and the policy limits.

## Effect on guided specification

This change is separate because its groups 1 to 5 need no policy change and can ship first. The guided specification keeps the question call, its limits and the answer file.
The text of its task groups 2 and 3 already includes the operator's answers of 1 December. If the operator approves this change, these other parts change:

| Part | Change |
| --- | --- |
| Task 1.5, summary page first | The editor shows the review notes as the first document. |
| Task group 4, answers at the review | The editor page hosts the answers. The redraft stays a command. |
| Task 1.4, writing rules for the Scout | The rules also give the heading levels and the `## ADDED Requirements` line, so that the fault stops at its source. |
| Measure "edits no specification file by hand" | Becomes "opens no specification file outside the editor". |

## Impact

- Source: one domain module for the checks, a local server adapter, the `edit` command, the guide, the build script, and a small page under `web/`.
- Dependencies: CodeMirror 6 for the text, with its Markdown grammar and compare view: 8 direct packages, 16 in total, all MIT, with exact pins.
  No framework, no bundler and no agent library.
- Policy: `0.8.0` stays for groups 1 to 5. The policy identity uses `toolchain.json` values only, and they edit none of them.
  The question screen (group 6) needs the question call, which changes the policy to `0.9.0`.
- Size: about 500 lines for the checks, 1,800 for the editor and the guide, 150 for the request and 200 for the question screen, with tests.
  This is an estimate, not a measurement. The present guide is 1,064 lines with tests.
- Hosts: each host needs a new installation and `aegean qualify`. An installation ends an open pilot authorisation,
  because the authorisation binds the installed release. Install between runs.
- Documentation: README, WORKFLOW, OPERATIONS, ARCHITECTURE, TESTING, SECURITY, STATUS and the agent skill.

A later proposal gives a run a readable OpenSpec change name and capability, and gives the Scout the present specifications.

[Design](design.md) gives the decisions. The requirements are in [checks](specs/specification-checks/spec.md) and
[editor](specs/specification-editor/spec.md). [Tasks](tasks.md) gives the steps.
