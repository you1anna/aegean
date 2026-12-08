# Proposal: shape a feature through conversation

Status: **proposed, not approved.** Revised on 2 December 2026 after a review of comparable workflows.
This update authorises no implementation, installation, model calls or real runs.
On 8 December 2026 the operator approved a smaller first slice for implementation: [slice 1 plan](slice-1-plan.md). That plan owns slice 1; the rest stays proposed.

## Why

Feature definition should turn an idea into a bounded change without a form or a long document review.
Current drafts demand too much reading, and the run makes normal corrections difficult. [Design](design.md#context) records the evidence.

## What Changes

### Revised flow

1. **Describe the idea.** Use your own words. Aegean checks relevant project files and existing features before it proposes new work.
2. **Shape a short brief.** See the outcome, acceptance examples, boundaries and planned evidence. Aegean proposes proportionate engineering safeguards.
3. **Resolve the important aspects.** Aegean assesses each engineering quality, for example performance, usability, security and recovery.
   It asks one question at a time about each open aspect; accept a recommendation or use your own words.
   Confirm the remaining proposed defaults and exclusions on one screen. Approval stays blocked until you decide every quality.
4. **Change your mind or pause.** Aegean saves decisions and revisions. An exhausted allowance pauses the definition; it does not erase the work.
5. **Review the result.** Aegean derives the detailed contract, checks its structure and its link to each quality decision, and shows changes since the last review. The complete contract remains available.
6. **Approve the exact revision.** Aegean freezes that revision for an authorised execution run. Later edits need another approval; publication and merge remain separate decisions.

The brief aims for one page. Its size never justifies an omitted requirement or an automatic split.
Definition can cover any software task. Aegean states when its current delivery controls cannot support that task.

### Example

All details are synthetic.

> **You:** Show which CSV row caused an import to fail.
>
> **Aegean:** I recommend the row number and reason, with row contents excluded from logs. Should valid rows still import?
>
> **You:** No. Import the whole file or nothing.
>
> **Aegean:** The brief now covers useful errors, no partial writes and private data kept out of logs. An import redesign stays outside this change.

You can return later and change that decision without rewriting specification files or losing the earlier version.

### Smallest first slice

Prove one complete path through the existing guide: **idea → brief → clarification → correction → pause/resume → checked contract → exact approval**.

Use a local definition record, one subscription provider and existing approval controls. Test one supported CLI handoff and an unsupported task.
Check links between acceptance examples and requirements, input capacity and stale revisions. Keep invalid drafts for correction; refuse their approval.

First trial the interaction with synthetic tasks. Evaluate a fresh meaning review as advisory; measure its findings and delay before any mandatory gate.
A brief-only review screen is not the first product milestone. A full editor and broader delivery adapters come later, if evidence supports them.

## Capabilities

### New Capabilities

- `guided-specification`: resumable feature definition, proportionate briefs, contract checks and an exact handoff to execution.

### Modified Capabilities

None. The project has no main capability specifications yet.

## Impact

**BREAKING, when implemented:** the Scout output and policy identity change. Older authorised runs keep their existing compatibility restrictions.
The current one-call and one-redraft limits become proposed budget boundaries for definition; this document does not extend any existing authorisation.

The work affects the guide, Scout, local records, validation and handoff. It proposes no new framework, scheduler or external service.
The execution verifier, isolation and publication controls remain in force. The browser editor is not a prerequisite.

[Technical design](design.md) owns the architecture, evidence, evaluation and recovery details.
[Requirements](specs/guided-specification/spec.md) and [tasks](tasks.md) define the proposed behaviour and sequence.
