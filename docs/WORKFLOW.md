# Workflow

[Overview](../README.md) · [Architecture](ARCHITECTURE.md) · [Guides](README.md)

A request says what you need. The specification turns it into a contract for the Builder and the test Auditor.
You decide when to prepare a run, approve its scope and publish its result.

| Stage | Who acts | Result |
| --- | --- | --- |
| Define the request | You, with optional help from Claude Code | A request with a goal, limits and tests of success. |
| Prepare the run | You and the coordinator | A run record for the request and project revision. |
| Specify | Scout, then you | An approved OpenSpec contract and allowed paths. |
| Prepare tests | Test Auditor, then verifier | A protected suite and its results on the unchanged base commit. |
| Implement | Builder | A candidate commit within the approved scope. |
| Verify and review | Verifier, then a fresh Auditor call | Test evidence and findings against that candidate. |
| Publish | You, then the coordinator | Approval for the exact candidate, then a pull request. |
| Merge | You | A separate decision to accept the change. |

## Define the request

Start with the task someone needs to complete. Check what the project already does.
Describe the smallest change that meets the need and give an example of success.

- **Start with an idea.** Claude uses the project files you confirm to ask about open decisions. You review its brief and can request one correction.
  When you approve the brief, Aegean saves it as a private request. [Describe an idea](OPERATIONS.md#describe-an-idea)
- **Use a saved request.** Read the current text in full. You can stop with the file saved or choose **Prepare the run**.
  Preparation checks the file you reviewed and the project revision you confirmed. [Review a saved request](OPERATIONS.md#review-a-saved-request)
- **Bring a written request.** Select your file in the guide or write one in your editor.
  Include the goal, limits and tests of success. [Prepare the project and the request](OPERATIONS.md#prepare-the-project-and-the-request)

Preparation creates a run or returns the matching run. It makes no model call.
If the release still needs acceptance, authorise a pilot before the Scout drafts the specification.
With local approval, the coordinator can also claim a slot in a [pilot window](OPERATIONS.md#pilot-windows) that you opened.

## 1. Draft the specification

The Scout uses the prepared request and selected committed project files to draft the requirements, design and tasks.
The draft lists the files the Builder may change and the questions that still need your decision.

Read `review-notes.md` first. Resolve open questions and omitted requirements before approval.
Check that `allowed-paths.txt` includes each file the change needs.

## 2. Approve the scope

Your approval binds the exact specification revision you reviewed. The Builder and the test Auditor use that same contract.
If the contract changes, the new revision needs your approval and new protected tests.

## 3. Build and check the code

This stage requires release acceptance or an authorised pilot with passing native prerequisites.
See [supported use](README.md#supported-use).

1. The test Auditor writes protected cases from the contract. It cannot see the implementation.
2. The verifier runs them on the base commit. If every case passes, the run stops before implementation.
3. The Builder changes the candidate through a restricted tool bridge.
4. The verifier checks allowed paths, public checks and protected cases.
5. A fresh Auditor call reviews the contract, candidate diff and public verification feedback.

| Finding owner | Next step |
| --- | --- |
| Builder | Repair within the contract, subject to the repair limit. |
| Specification | Stop for a corrected request and a new run. |
| Aegean | Stop for a fix to Aegean before a new run. |

The [isolation diagram](ARCHITECTURE.md#protected-verification) shows what stays private during these checks.

## 4. Review and publish

Inspect the diff, test results and findings. Your publication approval binds the exact candidate and its evidence.
Aegean then pushes the candidate for a pull request. If the code changes, the new candidate needs fresh verification and review.
You decide whether to merge. After Aegean confirms the merge, it archives the specification and releases ownership of the run.
If the archive stops, [recover the same run](OPERATIONS.md#recover-an-archive-after-the-merge).

## Run the workflow

Use [the interactive guide](OPERATIONS.md#use-the-interactive-guide) through specification approval.
Use [the operating instructions](OPERATIONS.md#verification-and-publication) for verification, publication and revisions.
