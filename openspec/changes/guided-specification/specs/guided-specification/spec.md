# Guided specification

## Purpose

Let an operator turn an idea into a bounded feature through a resumable conversation, then approve the exact contract for a supported execution run.

## ADDED Requirements

### Requirement: Resumable definition

Aegean MUST keep a private, versioned definition before execution handoff. It MUST preserve the request, exact answers and revisions across a pause. Definition alone MUST NOT acquire a Builder permit, approve execution or create a publication.

#### Scenario: Return after a pause
- **WHEN** the operator resumes a saved definition
- **THEN** Aegean restores its latest complete revision and unresolved decisions
- **AND** it does not require the operator to repeat saved answers
- **AND** it makes no model call merely to display the saved state

#### Scenario: Unsupported saved version
- **WHEN** the installed release cannot read a saved definition version
- **THEN** it refuses to modify that definition and preserves its files
- **AND** it explains that a compatible release is required

### Requirement: Bounded definition authority

Each definition model call MUST have a valid explicit allowance. Aegean MUST record usage and refuse calls beyond the supported limits. Exhaustion or expiry MUST preserve the definition. A new allowance MUST require a deliberate operator decision and MUST NOT extend an execution authorisation or erase earlier usage.

#### Scenario: Allowance ends
- **WHEN** the definition allowance expires or has no capacity for the next call
- **THEN** no model process starts
- **AND** the operator can retain and inspect the saved definition
- **AND** continuation names the allowance that needs renewal

#### Scenario: Deliberate continuation
- **WHEN** the operator grants a new definition allowance
- **THEN** Aegean can continue from saved decisions within that allowance
- **AND** previous usage and expired execution authorisations remain unchanged

### Requirement: Repository facts before recommendations

Aegean MUST use relevant project facts and existing specifications before it proposes requirements or asks for discoverable facts. It MUST identify material missing context and distinguish repository facts, operator decisions and proposed defaults. Repository content MUST NOT change permissions.

#### Scenario: Existing feature supplies the outcome
- **WHEN** supplied project evidence shows that an existing feature satisfies the requested outcome
- **THEN** Aegean explains that option before it proposes another implementation
- **AND** the operator retains the decision about the requested change

#### Scenario: Required context is missing
- **WHEN** relevant source, tests or project rules are unavailable
- **THEN** Aegean identifies the gap and any affected recommendation
- **AND** it does not present the missing fact as verified

### Requirement: Concise brief with explicit scope

The brief MUST state the outcome, stable acceptance IDs, scope boundaries and planned evidence. Added criteria MUST have a visible source or rationale. Its length target MUST NOT remove a requested need, force a split or imply operator agreement. The review display MUST derive from the current artifacts.

#### Scenario: Large brief
- **WHEN** the definition exceeds its display target
- **THEN** Aegean preserves every requested need
- **AND** it can propose a meaningful split without applying that split before the operator agrees

#### Scenario: Proposed safeguard
- **WHEN** Aegean adds an engineering safeguard to the brief
- **THEN** the review shows the added criterion and its rationale before approval

### Requirement: Proportionate engineering assessment

Aegean MUST assess security, privacy, data integrity, concurrency, performance, capacity, usability, accessibility, failure handling and recovery, observability, compatibility, reuse and maintainability. Each assessment MUST name relevant evidence, justify an exclusion or state uncertainty. Existing safeguards can satisfy a concern. A new numerical target MUST remain proposed until the operator accepts it.

#### Scenario: Existing safeguard is sufficient
- **WHEN** the project already provides a relevant safeguard
- **THEN** the definition references it and its planned check
- **AND** it does not add duplicate behaviour merely to fill the assessment

#### Scenario: Ambiguous performance need
- **WHEN** the request asks for speed without a workload or limit
- **THEN** Aegean identifies the uncertainty or proposes a workload and limit with a reason
- **AND** it does not record the proposed numbers as an existing operator decision

### Requirement: Operator decisions for quality concerns

The model assessment MUST remain a proposal until the operator confirms or changes it. Approval MUST require an operator decision for every concern.

#### Scenario: Open quality concern
- **WHEN** the request and repository do not resolve a relevant or uncertain concern
- **THEN** the guide asks the operator about that concern before review
- **AND** it preserves the exact answer in the definition revision

#### Scenario: Unconfirmed concern at approval
- **WHEN** a concern has no operator decision
- **THEN** approval is refused
- **AND** the review names each unconfirmed concern

### Requirement: Questions follow current decisions

The guide MUST present consequential questions one at a time and accept answers in the operator's own words. It MUST use current answers before it selects a later question. Recommendations MUST be explicit. Clear requests MUST NOT receive questions merely to fill a quota.

#### Scenario: Clear request
- **WHEN** the supplied facts and decisions resolve the scope
- **THEN** the guide asks no further questions
- **AND** it still shows the quality confirmation before review

#### Scenario: An answer changes the next question
- **WHEN** an answer resolves or changes a later decision
- **THEN** Aegean uses that answer before it asks the later question
- **AND** it preserves the exact answer in the definition revision

### Requirement: Corrections invalidate dependent artifacts

The operator MUST be able to correct a definition within its authorised allowance without editing contract files. Each correction MUST preserve the earlier revision and invalidate dependent contract and review results. A late model result MUST NOT replace a newer definition. A fixed redraft count MUST NOT require loss of the saved work.

#### Scenario: Changed answer
- **WHEN** the operator changes an answer after a contract draft
- **THEN** Aegean retains the earlier revision and marks the contract stale
- **AND** stale artifacts cannot receive approval

#### Scenario: Late result or concurrent correction
- **WHEN** a result or write targets a definition revision that is no longer current
- **THEN** it cannot overwrite the current revision
- **AND** Aegean retains enough information to reconcile the conflict

### Requirement: Structural validation before approval

Code MUST check unique acceptance IDs, valid requirement links, coverage in both directions, quality references, supported format, allowed paths and downstream input capacity. Each confirmed quality decision MUST link to a requirement, an acceptance example or a recorded exclusion. The trace view and test stage MUST share requirement interpretation. Structural faults MUST preserve the draft and block approval. A valid link MUST NOT be presented as proof of correct meaning.

#### Scenario: Broken or missing link
- **WHEN** a criterion lacks a requirement, a requirement lacks a criterion, or a link names an unknown ID
- **THEN** the review identifies the fault and approval is refused
- **AND** the draft remains available for correction

#### Scenario: Quality decision missing from the contract
- **WHEN** a confirmed quality decision has no linked requirement, acceptance example or recorded exclusion
- **THEN** the review identifies that decision and approval is refused

#### Scenario: Apparent link inside an example
- **WHEN** text inside a code example resembles a requirement link
- **THEN** it does not satisfy the trace check

#### Scenario: Draft exceeds downstream capacity
- **WHEN** the complete input for a required downstream role exceeds its supported limit
- **THEN** Aegean identifies the limit before approval
- **AND** it retains the draft without silently truncating it

### Requirement: Evidence plans and execution support

Each acceptance example MUST name its evidence plan. A planned check MUST NOT be shown as a passing result. Aegean MUST identify unavailable execution or evidence routes before handoff and preserve the definition. It MUST NOT invent behaviour or a CLI solely to satisfy the verifier.

#### Scenario: Unsupported task
- **WHEN** the current delivery controls cannot support required evidence for the task
- **THEN** Aegean identifies the missing route and starts no build
- **AND** the definition remains available without a change to its intended outcome

### Requirement: Exact execution handoff

Handoff MUST bind the selected definition revision, relevant context and exact contract bytes. A changed repository context MUST require renewed review. Handoff MUST preserve existing authorisation, ownership and approval controls. A retry MUST reconcile or reuse its recorded result before it creates another run.

#### Scenario: Context changes before handoff
- **WHEN** the selected repository revision or relevant context differs from the reviewed definition
- **THEN** handoff stops for an updated definition and review
- **AND** it does not reuse stale approval evidence

#### Scenario: Repeat a completed handoff
- **WHEN** the same definition revision is handed off again
- **THEN** Aegean returns the recorded run without a duplicate run or approval
- **AND** downstream roles receive the exact recorded contract bytes

### Requirement: Explicit review and approval

The final review MUST show the brief, material obligations, unresolved decisions and changes since the last review. It MUST provide the complete contract and allowed paths. Approval MUST require the human and bind the complete exact revision. Publication and merge MUST remain separate decisions. Aegean MUST NOT hold a lock during human review.

#### Scenario: Change during human review
- **WHEN** a bound input or artifact changes before the operator confirms approval
- **THEN** Aegean refuses that approval and shows that review is stale

#### Scenario: Edit after handoff
- **WHEN** the operator changes the definition after handoff
- **THEN** Aegean creates a new definition revision
- **AND** it does not change the approved execution artifact or its evidence in place

### Requirement: Private recovery records

Aegean MUST save complete revisions atomically and bind completed model results to their exact input revision. An uncertain effect MUST be reconciled before retry. Public logs and artifacts MUST exclude raw conversations and private answer digests. Operational counts MUST remain available without those contents.

#### Scenario: Interruption during a save
- **WHEN** the process stops during a definition save
- **THEN** recovery selects a complete old or new revision, never a partial mixture
- **AND** an already completed model call is not repeated as an unaccounted new call

#### Scenario: Private diagnostics
- **WHEN** Aegean records operational progress or prepares public artifacts
- **THEN** those outputs contain no raw conversation records or private answer digests
- **AND** the local record still identifies revisions, call counts and known outcomes
