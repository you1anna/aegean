# Aegean Lead trial handoff

**Start here.** The operator chose to test whether a Lead can turn a broad goal into requests they can approve.
The first milestone compares real drafts before Aegean adds a Lead command. The trial procedure is ready for review.
Case selection and the live comparison remain outstanding.

A private research dossier, kept outside this repository, records the research and its original proposals.
This handoff records the operator’s later decisions about the first milestone. [Repository instructions](AGENTS.md) apply.

## Decisions agreed

The operator accepted these on 8 December 2026. Live trial calls still require separate operator authorisation.

### Comparison
- **First review of the original.** The operator reviews the raw goal as a single request before any Scout run.
  Neither approach uses the Scout before first review. The Lead receives the same guidance the operator would give the Scout.
- **Writing the goals.** Write each goal as a normal request would be written, ideally modelled on a real past request with synthetic details.
  Freeze the goals and reviewer notes before any Lead instructions are written or tuned.
- **Substantive edits.** An edit is substantive if it changes anything recorded in the reviewer notes
  (needs, exclusions, dependencies, open choices) or a test of success.
  Afterwards, an agent classifies each recorded edit against the notes without seeing the operator's verdict.
  Report disagreements. Do not override them.
- **Request count.** Report the number of requests in each set. A large count is a finding, because the trial does not measure later Scout runs.
- **Ties.** Before the pilot, the operator sets a time tolerance below which differences in total minutes are reported as inconclusive.

### Calls
- **Limit.** Three Lead calls per goal, up to 18 overall.
- **Failures.** A call that returns no usable output (error, timeout, empty) may use one replacement slot per goal.
  Log it as an infrastructure failure. A call that returns content uses its slot, whatever the quality.
  This replaces the step 5 rule that an uncertain attempt uses its reserved slot.
- **Pilot.** One unscored practice goal, run original-first, before the six scored goals. Its three calls are in addition to the 18, so 21 in total.
  The practice goal cannot be reused as a scored goal. Freeze the procedure and Lead instructions after the pilot.
  Record the model on every call.

### Review
- **Finishing by hand.** The operator may finish a Lead draft by hand after its allowance runs out.
  Count the time, mark the set "finished by hand" and record whether the edit was substantive. That set cannot pass first review.
- **Unclear edit effects.** The Lead lists every request an edit might affect.
  It marks each uncertain one "re-approve: unsure" with a one-line reason. Unsure requires fresh approval.
- **Timing.** Keep start and stop lines in one plain file. No tooling.

### Limits of the evidence
- Write reviewer notes before any draft exists.
- Alternating the order reduces but does not remove learning from the first set.
- Six pairs show a direction, not proof. The report states both.

### Privacy
- Keep the research dossier, raw prompts, drafts and all trial records outside the public checkout. Do not add a `.gitignore` entry that names them.

## Next decision

1. The operator sets the time tolerance for ties.
2. The operator writes the practice goal and its reviewer notes, then decides whether to authorise its three Lead calls.

## Agreed comparison

Use **six goals and twelve sets of requests**. Every required outcome must fit the current command-line verifier.
Each expected result must be observable through bounded input, expected output and an exit code. [Verifier case rules](docs/OPERATIONS.md#protected-cases)

For each goal, the original wording is the entire comparison set. The operator normally sends it straight to the Scout.
Give the Lead the same goal and agreed project guidance. A single request can earn full credit.

- If an unresolved choice affects several requests, the Lead asks a focused question and recommends an answer before first review.
  It applies the answer to every affected request.
- At first review, present every request for separate approval. Give each a goal, limits and observable tests of success.
  The Scout proposes the detailed design. [Request guidance](docs/OPERATIONS.md#prepare-the-project-and-the-request)
- After an edit, only requests whose behaviour or dependencies change need fresh approval.
  The operator may send an approved, independent request to the Scout while other requests remain under review.

**Success requires more goals to pass first review and equal or lower total operator time through final approval.**
Count each original goal once per approach. A pass requires coverage of every agreed need and approval of every request without a substantive edit.
An edit is substantive if it changes promised behaviour, limits, dependencies or tests of success.
Keep the first verdict even if a correction later earns approval.

## Proposed trial procedure

1. **Freeze the six inputs.** Select fresh goals with synthetic details. Include one bounded change, independent outcomes, a dependency,
   a shared choice, a bug fix with behaviour to preserve, and an explicit scope limit.
   Save the exact wording and guidance. Record the intended needs, exclusions, dependencies and open choices in separate reviewer notes.
2. **Set the live trial conditions.** Record the model, effort, Lead instructions, trial window and chosen allowance.
   The proposed model and effort are the Scout’s subscription Claude settings in [toolchain.json](toolchain.json).
   Use serial, tool-free calls with no saved model session. Supply the goal, permitted context and relevant specification names.
   For later calls, include the Lead’s own draft, explicit answers and correction feedback.
   Keep reviewer notes, protected tests, verifier output, other drafts and approval records outside the model input.
3. **Review one pair at a time.** For goals 1, 3 and 5, review the original first.
   For goals 2, 4 and 6, start with the Lead’s first interaction. Save both first sets and verdicts before correcting either.
   Record the reason for each verdict and any genuinely new scope separately.
4. **Time actual work.** Start once the written goal is available. Count operator reading, clarification, review, feedback, edits and approval.
   Pause for model waits, breaks and work on the other set.
   The operator corrects a rejected original unaided, using its own review notes. Count this as trial work.
   For a Lead correction, the procedure proposes a direct edit or a revision call within the agreed allowance. Record which route the operator uses.
   Record minutes to first verdict and correction minutes separately. Stop when the last outstanding request in that set receives approval.
   Rehearse any additional approval or handoff examples on copies after timing.
5. **Preserve the evidence.** Keep a private record of each draft, verdict, reason, correction, timer segment and approval.
   Reserve one call slot per attempt, including retries. Keep unused slots with their original goal.
   Record the reported model, usage when available, result and remaining allowance.
   After interruption, check the saved output before retrying. An uncertain attempt uses its reserved slot.
   If a complete first set never arrives, record that it did not reach first review. Retain unfinished cases among the six.
   Keep raw prompts and drafts outside the public checkout. [Recovery precedent](qualification/builder-v1/EXECUTION.md#operator-record-and-recovery)
6. **Report six paired results.** Show both first verdicts and both sets of minutes for each goal.
   Compare the pass counts and the total hands-on minutes across all six pairs. Report model calls and waits separately.
   If a set lacks final approval, report the observed verdicts and minutes so far. The total-time comparison remains incomplete.

## Later decisions

The operator will use the trial evidence to decide whether to pursue a working command.
Command tests would cover saved approvals, stale handoffs and recovery after interruption.
The Lead’s wider authority, explanations of run status and the choice of a later delivery pilot remain open.
The [guided specification proposal](openspec/changes/guided-specification/proposal.md) covers one selected request.
