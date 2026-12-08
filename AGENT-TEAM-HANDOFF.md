# Aegean Lead trial handoff

The operator reviews six goals twice, once as written for the Scout and once as requests from an advisory Lead.
These twelve sets test whether the Lead helps the operator approve requests before Aegean adds a Lead command.
The operator has not yet authorised any Lead call. The [project status](docs/STATUS.md) records the separate delivery evidence.

## Practice authorisation

Do not start a Lead call until the operator authorises the practice. Record the date of that authorisation.
The operator also confirms or changes the proposed tolerance below before the practice starts.

- **Time tolerance.** Proposed: one minute for the difference between the two totals across all six scored goals.
  The [result rule](#decide-the-result) explains exact ties and smaller differences.
- **Practice allowance.** Use at most three Lead attempts in total. Any replacement counts towards those three attempts.
  The [call rules](#count-calls-and-recover) describe eligible failures.
- **Stop after practice.** Give the operator the practice results before starting any scored goal. Scored calls need separate authorisation.

The operator writes the practice goal and its private review notes. Review the original wording before the first Lead draft.

## Prepare the comparison

1. Select one practice goal and six different scored goals. Use normal request wording and synthetic details.
   A past request can supply the shape. Keep worked examples out of the scored set.
2. Choose goals whose required outcomes the current verifier can observe through bounded stdin, expected stdout and an exit code.
   The proposed six cover a bounded change, independent outcomes, a dependency, a shared choice, a bug fix and a scope limit.
   For the bug fix, include behaviour to preserve. [Verifier case rules](docs/OPERATIONS.md#protected-cases)
3. The operator or a named preparer records the six scored goals. Number the goals.
   Save each original goal and the project guidance the operator would give the Scout.
   In separate private notes, record the needs, exclusions, dependencies, open choices and tests of success.
   For each open choice, record the operator’s answer. Also record whether a request must settle the choice or the Scout can settle it.
   Freeze these inputs before drafting the Lead instructions. Judge both sets and any proposed split against the same notes.
4. Use the Scout’s subscription Claude model and effort as the proposed settings. Record the model, effort, instructions and trial window.
   Use serial, tool-free calls with fresh sessions. [Scout settings](toolchain.json)
5. Give the Lead the same goal and permitted guidance, including relevant specification names.
   For a later revision call, add the latest draft from the recorded model, explicit answers and correction feedback.
   Include that draft even if the operator rejected it. A replacement call follows the [call rules](#count-calls-and-recover).
   Keep private review notes, protected cases, expected verifier output, credentials, other drafts and approval records outside the prompt.
6. For the practice, review the original first. Check the review steps, timer and recovery record.
   After practice, freeze the procedure, Lead instructions and model settings for all six scored goals.
   Exclude practice from both scores and time totals.

## Count calls and recover

The original wording uses zero drafting calls. Practice has a hard ceiling of three attempts.
For the six scored goals, the operator will decide whether a replacement can exceed three attempts per goal.

| Part | Attempts if retries count within three | Attempts if one extra retry per goal is authorised |
| --- | ---: | ---: |
| One practice goal | 3 | 3 (fixed) |
| Six scored goals | 18 | 24 |
| Maximum across seven goals if the operator authorises scoring | 21 | 27 |

Record the authorised ceiling for each stage. Keep unused calls with their original goal.
An extra retry can replace only an eligible failed call.
Record each attempt before it starts. Save its outcome, reported model, usage if available and remaining allowance.

- Check the reported model before you use a response. If the model is missing or differs from the recorded setting,
  keep the response only in the private failure record. Log the call as a failure.
- If a call from the recorded model returns content, count it even when the draft is poor or incomplete.
- If an error, timeout or empty result yields no content, log the failure.
- Allow at most one replacement for each goal within the authorised ceiling. A replacement sends the same input as the failed call.
- After interruption, check the saved output and attempt status. If the outcome remains unknown, pause that goal.
  Resume from the last confirmed state. Record unknown usage as unknown. [Recovery precedent](qualification/builder-v1/EXECUTION.md#operator-record-and-recovery)

## Review and time each pair

1. Review one goal at a time. For goals 1, 3 and 5, review the original first.
   For goals 2, 4 and 6, start with the Lead’s first interaction.
   The original is the broad goal as written, reviewed as one request before any Scout run.
2. If an open choice affects several requests, the Lead asks a focused question and recommends an answer before first review.
   The operator gives the answer from the private notes. The Lead applies it to every affected request.
   Each request states its goal, limits and observable tests of success.
   The operator can approve each request separately. The Scout owns the later detailed design. [Request guidance](docs/OPERATIONS.md#prepare-the-project-and-the-request)
   A Lead response that only asks a question is a clarification. The first response that presents one or more requests is the Lead’s first set.
   Score that set even if it omits a need or stops early.
3. Exclude preparation from both clocks. Start the clock for the original when the operator starts to read it for review.
   Start the clock for the Lead set when the operator starts to read the Lead’s first response.
   Record start and stop times in one private plain-text file. Use no timing tool.
   Include reading, clarification, review, feedback, actual edits and approval.
   Pause for model waits, breaks and work on the other set. Record the time of each first verdict, even if work continues directly after it.
   Record operator time on failed calls and recovery separately, outside both clocks. Report it beside the Lead’s total.
4. Save both first verdicts and reasons before correcting either set. Score each goal once per approach.
   A goal passes when its requests cover every agreed need and the operator can approve each one without a substantive edit.
   One request can earn full credit.
5. Class an edit as substantive if it changes a need, behaviour, exclusion, dependency, open choice or test of success.
   Keep the first verdict after later corrections. Record new scope separately.
   After review, an independent agent classifies each edit against the frozen notes without seeing the operator’s verdict.
   Report disagreements alongside that verdict. Do not override the operator’s verdict or the agent’s classification.
   Account for any model calls for this check separately from Lead calls.
6. The operator corrects a rejected original unaided from its own feedback. For a Lead draft, use a direct edit or an available revision call.
   At the ceiling, the operator may finish an existing draft by hand. Record “finished by hand”, the time and whether the edit was substantive.
   A set that needs this work to become approvable cannot earn a first-review pass.
   If no eligible attempt remains and the Lead has no first set, record “did not reach first review” as its first verdict.
   That set fails first review, and the operator can then correct the original. Retain the goal among the six.
   Report its minutes to first verdict as “none” and its total time as incomplete.
7. Stop each clock when the operator approves its last outstanding request.
   Save each draft, edit, verdict, timer segment and approval so an interruption does not erase work or count it twice.
   Keep the dossier, prompts, drafts and trial records in private storage outside the public checkout.
   Keep their names out of public ignore rules. [Repository instructions](AGENTS.md)

## Approval after an edit

After an edit, list every request that the edit might affect. If an unused attempt remains, other than an extra retry, the Lead can make this list.
Otherwise, the operator makes it.
A request needs fresh approval if the edit changes its needs, behaviour, exclusions, dependencies, open choices or tests of success.
If the impact is unclear, mark that request `re-approve: unsure`, give a one-line reason and obtain fresh approval.
A request with only editorial changes keeps its approval. Record which revision of each request the operator approved.

In a later delivery, an approved independent request could go to the Scout while other requests remain under review.
After timing, use saved copies to rehearse a change to one request and a change to a shared rule.
The rehearsal can use an unused attempt of that goal, but not an extra retry. Otherwise, the operator records the effect.
Record which approvals each change affects and which request could go to the Scout.
Do not run the Scout in this trial. Actual Scout runs belong to a later delivery pilot.

## Decide the result

Report one paired row per scored goal. For each set, show the request count, first verdict, minutes to first verdict,
correction minutes and total hands-on minutes through final approval. Report calls, failures and waits separately.
A large request count matters because this trial measures work only through request approval.

**The Lead meets the agreed numerical test if more goals pass first review and its total hands-on time is equal or lower.**
Compare the two unrounded totals across all six goals. The [tolerance](#practice-authorisation) affects only the report and the next step.
Show the measured totals in every case.

| Lead total compared with the original total | Time condition | Report | Next step if the Lead also passes more goals |
| --- | --- | --- | --- |
| Exactly equal | Met | Met | The operator decides whether to plan a command. |
| Lower by the tolerance or more | Met | Met | The operator decides whether to plan a command. |
| Lower by less than the tolerance | Met | Met, time difference inconclusive | The operator decides whether to plan a command or repeat the trial. |
| Higher by less than the tolerance | Not met | Missed, time difference inconclusive | Use the recorded causes to decide whether to revise, repeat or stop. |
| Higher by the tolerance or more | Not met | Missed | Use the recorded causes to decide whether to revise, repeat or stop. |

If the Lead does not pass more goals, the test is missed. Use the recorded causes to decide whether to revise, repeat or stop.
If any set lacks final approval, retain its verdict and time so far. The time condition is then incomplete.

Six pairs show a direction, not proof. The report states both. Alternating the order reduces how much the operator can learn from the first set, but some effect remains.
A future command needs tests for saved approvals, stale handoffs and recovery after interruption.

The Lead’s wider authority, run-status explanations and the choice of a delivery pilot remain open.
The [guided specification proposal](openspec/changes/guided-specification/proposal.md) covers one selected request.
