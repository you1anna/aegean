# Aegean development

This repository contains the Aegean software-delivery coordinator.
Keep unrelated projects and their records outside this checkout.

Read [README.md](README.md) and [the plan](docs/PLAN.md).
In [status](docs/STATUS.md), read the introduction up to **Dated evidence** and
[Release blockers and next acceptance work](docs/STATUS.md#release-blockers-and-next-acceptance-work).
Search the dated records for the task and read the relevant entries.

Code changes use a branch and a human-reviewed PR.
A documentation-only change, for example a close note or a status
record, can go directly to `main` if the user asks for it in the current chat. Add
`[skip ci]` to the message of that commit. A ruleset on `main` requires a PR and the
`deterministic` check; the administrator bypass exists only for these documentation
pushes. Never merge, publish, deploy, change billing, or bypass the verifier without
the user's explicit instruction. The initial documentation commit on main is the
recorded bootstrap exception.

Keep workflow rules pure; CLI/process/network/filesystem code belongs in
adapters. One owner per fact. Do not add an orchestration framework, background
model polling, or general scheduler. Use subscription CLI authentication only.
Agent success text is not verification evidence. Unsupported controls fail closed.

During development, [run selected test files](docs/TESTING.md#fast-local-feedback) for concise results.
Before a PR, run `npm ci`, `npm run check` and `npm test` with the pinned Node version.
Test rejection, concurrent ownership, stale evidence, interruption and idempotence.
Keep fixtures synthetic. Do not
commit credentials, private suites, run databases, raw prompts or old project
records. Docs must distinguish tested behaviour from outstanding release gates.

## Plan a significant change

Use this sequence for a code change to Aegean. A documentation-only change does not need it.

1. Settle the decisions. If the `grill-me` skill is available, use it. Otherwise, ask the
   operator each open question with a recommended answer. Look up facts in the code.
2. Write the plan file outside the checkout. Do not commit plans or review logs.
3. If the `claudex` skill is available, run it with `mode=review`. Then the other model reviews
   the plan, and a fresh session of that model inspects the build.
4. Build on a branch and open a human-reviewed PR. Review approval does not replace the
   `deterministic` check or the operator's merge.

A request for a project that Aegean builds follows its own route. Settle the decisions first,
then supply the result to `aegean guide` as a written request. Do not use `claudex` to build
that project's code.

When a real run uses a request settled this way, record it in its pilot note. Also record the
number of corrections at specification review. Propose more question rounds for the guide in
the [guided specification](openspec/changes/guided-specification/proposal.md) only if these
notes show fewer corrections.

For every PR, apply the documentation standard in
[CONTRIBUTING.md](CONTRIBUTING.md#documentation).

For every real run, capture console output and add an entry to
docs/PILOT-NOTES.md, as "Run records and debugging" in docs/OPERATIONS.md
describes. Raw logs stay outside Git.

Release changes are installed by the maintained installer, never hand-copied.
Use versioned releases and preserve unrelated user configuration. Existing
projects retain their own dependency managers and deployment boundaries.

## Public repository

This repository is public. Each commit, commit message, branch and author address is published.

- Do not commit personal data or private intent, for example career, legal, health or money matters.
- Do not add host paths, machine names, network addresses, credentials, session URLs or names of
  private repositories.
- Use the GitHub noreply address as the commit author. Use synthetic data in examples and tests.
- If you are not sure that content is safe to publish, stop and ask Robin.
