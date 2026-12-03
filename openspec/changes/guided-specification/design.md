# Technical design: guided specification

Status: **proposed, not approved.** This revision explains the [proposal](proposal.md); it grants no execution authority.
The [requirements](specs/guided-specification/spec.md) own observable behaviour. The [tasks](tasks.md) own delivery order.

## Context

The existing evidence establishes review friction, not the effectiveness of this design:

- `trial-05` produced a 5,024-word contract with 16 requirements and 41 scenarios (local run records, outside Git). Its authorisation expired during review.
- `trial-03` left four questions and three uncovered needs. [Pilot notes](../../../docs/PILOT-NOTES.md) own these observations.
- The Scout reports its own coverage. Code currently identifies only its explicit `NOT COVERED` entries.
- Preparation binds the request, base commit and policy. An expired pilot requires cancellation; a changed request cannot silently reuse its authority.
- The approval view prints the complete diff. A shorter guide screen alone does not remove the final review burden.
- Protected verification currently checks CLI behaviour. If every protected case passes on the base, the workflow stops before a build.
  A refactor whose only oracle is preserved CLI behaviour can therefore stop. This does not mean every refactor is unsupported.

## Goals and boundaries

Prove that a person can define, correct, pause, resume and approve a small change without editing contract files.
Keep each accepted outcome traceable and each execution approval exact. Scale the process to the change.

The first slice supports one local operator and one provider through the existing guide.
It introduces no browser server, editor, orchestration framework, scheduler, remote collaboration or verification adapter.
Terminal use is an experiment, not a claim that the terminal is the best interface.

Use the existing stack: Node.js and TypeScript, Zod for structured data, Claude Code CLI for the Scout, OpenSpec for contracts and Git for recorded revisions.
The definition record uses local files through adapters. No new library is required by this design; Codex remains the downstream Builder.

## Decisions

### 1. Separate definition from execution

Store the editable definition privately, outside the target checkout and execution ledger. Give it a stable identifier and numbered revisions.
It holds the original request, exact answers, decisions, relevant context identity, brief and derived contract.
A session does not acquire a Builder permit while the operator considers the scope.

Definition model calls still need explicit, bounded authority. Reuse the existing subscription adapters and admission controls.
The definition allowance is separate from an execution authorisation. Its expiry stops calls but preserves the saved work.
A deliberate new allowance can continue that definition. It cannot revive an expired execution pilot or reset earlier usage records.

The alternative, conversation inside the current immutable run, retains the cancellation trap. Simply extending its timeout does not solve the lifecycle problem.
A durable local record is enough for the first slice; a general session service has no demonstrated need.

### 2. Give each fact one owner

| Fact | Owner |
| --- | --- |
| Original intent and exact answers | Private definition revisions |
| Outcomes, acceptance examples, boundaries and evidence plan | One structured brief |
| Detailed behaviour required by machine roles | Contract requirements linked to brief IDs |
| Displayed summary, link status and completion checklist | Code-generated views of the current artifacts |
| Permission to execute or publish | Existing human approval controls |

An acceptance example has a stable ID, a source or rationale, and a planned evidence method.
A source can be an explicit request, an applicable project rule or a proposed engineering safeguard.
Show added safeguards and their reasons before approval. Do not let a summary introduce promises absent from the contract.

The canonical brief belongs to the frozen specification artifact. Do not hand-maintain another copy inside review notes.
The record and validation paths must accept the same artifact set; a new brief file requires an explicit allow-list update.
Raw conversations and model diagnostics remain private. Public artifacts contain only the reviewed contract content, not answer text or answer digests.

### 3. Ask consequential questions and allow revision

Read relevant committed source, tests, project instructions and existing specifications before asking for facts the repository can supply.
Show material context omissions. Check whether an existing feature satisfies the request before proposing another implementation.
Repository text remains untrusted context and cannot grant permissions.

Present one consequential question at a time, with a recommendation where justified and a free-text answer route.
Later questions must use the latest answers. A fixed batch generated before those answers is not adaptive dialogue.
Do not ask merely to fill a question quota. Clearly identify unresolved decisions and proposed defaults.
A clear request skips open questions, not the quality confirmation in [decision 4](#4-assess-engineering-qualities-proportionately).

The guide saves each answer before the next model call. A correction creates a revision and invalidates dependent contract or review results.
When the allowance ends, offer a saved pause and a deliberate continuation. There is no fixed one-redraft dead end.
This changes the earlier proposed limits; it does not increase any allowance already granted.

### 4. Assess engineering qualities proportionately

Code owns the concern list and validates complete assessments. The Scout proposes an assessment for each concern; the operator decides it.
Cover security and privacy, data integrity and concurrency, performance and capacity, usability and accessibility,
failure handling and recovery, observability, compatibility, reuse and maintainability.

For each concern, record relevance, a justified exclusion or unresolved uncertainty.
A relevant concern links to an acceptance example or an existing safeguard with a planned check.
Ask about each relevant or uncertain concern that the request and repository do not resolve.
Show the remaining proposals on one confirmation screen; the operator accepts or changes each one.
Approval needs an operator decision for every concern. Each decision links to a requirement, an acceptance example or a recorded exclusion.
Testability comes from a defined evidence method for each example.

A numerical target needs a workload, environment and rationale. Do not silently turn “fast” into an approved time limit.
A brief near 300 words is an evaluation target, not a truncation rule. Suggest a split only for a meaningful scope boundary.
The operator decides whether to split or exclude a requested outcome.

### 5. Keep structural checks distinct from meaning review

Use one requirement parser for the contract, trace view and test stage. Ignore apparent links inside examples or fenced code.
Check unique IDs, valid links, criteria without requirements, requirements without criteria and relevant qualities without a check.
An unlinked requirement is possible extra scope; a valid link does not establish correct meaning.

Keep format, allowed-path, input-capacity and exact-byte checks at the handoff and approval boundaries.
These checks also protect generated drafts. Preserve defective drafts for correction, but refuse approval until structural faults are corrected.
Do not copy all editor machinery into this feature; reuse shared validators and retain existing safeguards.

Evaluate a fresh meaning reviewer as advisory during the experiment. It receives the original request, exact answers, brief, contract and relevant project facts.
Each finding must identify evidence and the affected criterion. Allow an unknown result and a recorded human resolution.
Compare missed defects, false alarms, correction effort and delay against the same cases without that reviewer.
A mandatory gate or call on every revision needs a later, evidence-backed policy decision.
Fresh context is not proof of independent judgement and is not a permission boundary.

### 6. Freeze the reviewed artifact at the execution handoff

Recheck the selected repository revision and relevant context before handoff. If they changed, update the definition and require review of the resulting revision.
Generate and validate the exact contract before approval. The handoff records those bytes through the shared specification record path.
It must not ask another model to regenerate a contract after the operator reviewed it.

The new handoff uses the existing execution states, authorisation checks and exact specification approval.
It creates no implicit approval and performs no build before that approval. A repeated handoff of the same revision reuses its recorded result.
An uncertain effect requires reconciliation before retry; it must not create duplicate runs or approvals.

The final approval view shows the brief, material obligations, unresolved decisions and changes since the last review.
Keep the complete contract and allowed paths accessible. State that approval binds every file of the exact specification revision.
Retain checks before and after human confirmation, without holding a lock while the person reads.
An edit after handoff creates a new definition revision. It never changes an approved execution artifact or its evidence in place.

### 7. State verification limits early

Each acceptance example names a protected test, project check or human check as its evidence plan.
A planned check is not a passing result. A human-check label does not create a supported evidence route.

Assess current execution support before handoff. An unsupported task keeps its definition and names the missing route; no build starts.
Do not reshape it into an artificial CLI or add behaviour merely to make baseline tests fail.
General feature definition and universal software delivery remain separate claims.

## Plan checks

| Area | Controls and measurable checks |
| --- | --- |
| Capacity | One active writer per definition. Explicit call, active-time and input/output limits. Reuse existing token accounting; report unavailable enforcement honestly. Measure complete prompts against downstream limits before approval. |
| Concurrency | Short local locks and expected-revision checks. Test two answers from one revision and a correction during handoff. No lock spans a model call or human wait. |
| Data integrity | Atomic saved revisions and exact context/artifact digests. Bind model results to their input revision. Test stale replies, changed answers, moved context and repeated handoffs. |
| Code quality | Pure schemas, concern rules and trace checks in the domain; sequencing in application code; filesystem, CLI and process work in adapters. Extend architecture guards and share parsers. |
| Verification | Synthetic faults and scripted guide tests; interruption at each durable boundary. Compare the operator experience and model-review outcomes separately from deterministic checks. |
| Observability | Record revisions, useful questions, model calls, active time, tokens where available, brief/contract size and review minutes. Keep raw text out of public logs. |
| Recovery | Resume saved decisions and completed results without duplicate calls. An unknown call outcome needs reconciliation. Expired authority preserves the definition but permits no further call or execution. |

Existing ownership, budget reservations, uncertain-effect recovery, verifier isolation and publication controls remain required.
Longer lock timeouts are not a replacement for short transactions.

## Evaluation and smallest slice

Start with a small synthetic set: clear and ambiguous requests, conflicting answers, a bug fix, a UI change, a migration and a refactor.
Keep reference intent independent of generated briefs. Include correct artifacts and deliberate omissions, false links and extra scope.

Trial the complete conversation before product implementation. Observe a changed answer and a return after a pause.
Then implement one path through the existing guide, including persistence, structural checks and exact approval.
Exercise a supported CLI handoff and an unsupported task without adding an adapter.

| Acceptance check | Required observation |
| --- | --- |
| Correction and resume | The operator completes the synthetic flow without manual file edits or lost decisions. |
| Quality coverage | Every concern has an operator decision; each decision appears in the contract or as a recorded exclusion. |
| Scope fidelity | Every reference need is retained or explicitly excluded by the operator; material additions are visible. |
| Structural integrity | All seeded structural faults block approval; valid fixtures pass with the shared heading and format rules. |
| Handoff identity | The approved bytes are the bytes downstream roles receive; stale and duplicate effects are rejected or reconciled. |
| Human effort | Record avoidable questions, correction effort and review time. A 300-word brief and five-minute small-task review are hypotheses. |
| Meaning review | Report missed defects, false alarms and latency with and without the reviewer. Do not promote it from a single successful example. |

A supported live pilot follows explicit approval, a maintained installation and the existing qualification gates.
Record real runs in [PILOT-NOTES](../../../docs/PILOT-NOTES.md). Keep raw logs outside Git.
One pilot does not establish release acceptance. The full document editor and interface expansion require evidence from this path.

## Risks and trade-offs

- More adaptive calls can add delay. Bound their allowance, reuse current facts and measure whether each question changes a decision.
- A brief can hide unwanted detail. Show all material obligations, derived links and revision differences; retain the full contract.
- A second model can miss errors or invent findings. Evaluate it against reference cases and retain human authority.
- A new local lifecycle can add recovery faults. Keep it small, use existing accounting patterns and test interruption before a real handoff.
- The terminal can remain unpleasant. Test the actual interaction; do not equate passing guide tests with usability.
- Contract validation can become the project. Keep the first milestone a complete user path and add only the controls that path requires.

## Migration and recovery

This revision changes no runtime or policy value. Implementation needs a new policy identity because role contexts and artifacts change.
Select its exact version against the source that implements it; do not assume the earlier proposed version is still free.
Keep definition state outside the strict shared run ledger. An older release must refuse an unsupported definition version without deleting it.

Install only through the maintained installer and qualify the exact artifact. Existing authorisations remain bound to their releases and requests.
Rollback restores the earlier release; it does not make new definitions readable or revive expired runs. Retain the saved definition for a compatible release.
The earlier two-to-three-week estimate is provisional until the interaction trial and handoff design establish the implementation scope.

## Evidence from comparable workflows

These sources describe designs or instructions, not measured proof that Aegean will be easier to use.

- [Spec Kit clarification](https://github.com/github/spec-kit/blob/3d9842e879af5fd0ecc7fca373cb963dab0834a6/templates/commands/clarify.md): prioritise consequential uncertainty and integrate answers.
- [OpenSpec schema](https://github.com/Fission-AI/OpenSpec/blob/5ef1c351f2e66fff6a15a39d61b352746afd57b0/schemas/spec-driven/schema.yaml): use proportional artifacts and avoid invented requirements for validation.
- [BMAD plan step](https://github.com/bmad-code-org/BMAD-METHOD/blob/6f79ae327c59d65be3ee502c0fd0fd625caa7978/skills/method/bmad-build/step-02-plan.md): preserve intent and allow further review.
- [Kiro analysis](https://kiro.dev/docs/specs/analyze-requirements/): deep analysis has a cost and can be skipped for small, familiar changes.
- [Anthropic workflow guidance](https://www.anthropic.com/research/building-effective-agents) and [evaluation guidance](https://www.anthropic.com/research/demystifying-evals-for-ai-agents): prefer simple workflows and evaluate added review.

<a id="open-decisions-for-the-operator"></a>

## Earlier operator decisions

The following decisions were recorded on 26 November 2026. They remain history; they did not approve implementation.

1. Run the planned canary first to establish a baseline.
2. Limit clarification to five questions and one call.
3. Allow one redraft per run.
4. Permit summary-only review if it includes each requirement's first sentence.

The present proposal replaces the fixed interview and redraft limits with bounded, resumable definition, and tests the complete approval experience.
It proposes synthetic interaction evidence before implementation. A real canary still requires its own authority and can supply a baseline when approved.
No previous allowance, release gate or approval changes until the revised design is accepted and implemented through review.
