# Testing

[Contribute](../CONTRIBUTING.md) · [Architecture](ARCHITECTURE.md) · [Status](STATUS.md)

Aegean has two distinct test concerns:

| Concern | Purpose | Evidence limit |
| --- | --- | --- |
| Source tests in this repository | Check coordinator rules, adapters, races and recovery with synthetic fixtures. | Do not establish live model quality or native VM containment. |
| Protected acceptance tests for a change | Check a candidate against its approved contract. | A passing suite proves only the cases it contains. |

[Architecture](ARCHITECTURE.md#protected-verification) explains how protected cases stay outside the Builder and candidate container.
[Release acceptance](ACCEPTANCE.md) defines the separate host and live-run evidence.

## Check a change

Use the pinned Node runtime from [toolchain.json](../toolchain.json).
The [source commands](../CONTRIBUTING.md#check-the-source) install and select it through mise.

Before a PR, run:

```sh
npm ci
npm run check
npm test
```

The full suite runs four TypeScript test files at a time, then the script tests.
Each test file runs in its own process, and the tests in one file run in order.
Each TypeScript test has a five-minute limit. [CI](../.github/workflows/checks.yml) owns the job deadline; local runs have no aggregate deadline.
Fixtures have their own subprocess limits and cleanup. Before the coordinator fixture removes its folder, cleanup stops each interactive CLI that it started.
A test must not share a fixed path, a port or the operator's HOME with another test file.
If a test fails only in the full suite, run its file alone with `--test-concurrency=1` (see [fast local feedback](#fast-local-feedback)) before you change the test.

Record the commands, exit status and duration. If a test fails, inspect and repeat the affected check before another full run.
Do not repeat a passing full suite against unchanged source without a reason.

For a usability check, reopen a synthetic saved request in the terminal guide. Ask the operator to find its final decision.
Before the operator chooses an action, ask what preparation will do. Record the answer and the action in the trial notes.

## What the tests cover

| Control | Test evidence |
| --- | --- |
| Approval, stale evidence, repair budgets and repeated events; the states that accept each event and the evidence that each event clears | [Workflow](../test/workflow.test.ts). |
| Base commit results, allowed paths and finding owners | [Build checks](../test/build-checks.test.ts) and [coordinator](../test/coordinator.test.ts). |
| Protected values stay out of receipts and repair feedback | [Verifier](../test/verifier.test.ts). |
| Candidate mounts exclude tests and host credentials | [Adapter arguments](../test/adapters.test.ts); native enforcement needs host qualification. |
| Fresh role calls, exact role prompts and bounded context | [Model context](../test/model-context.test.ts), [prompts](../test/prompts.test.ts) and [coordinator](../test/coordinator.test.ts). |
| Concurrent ownership and stale owner rejection | [Ledger permits](../test/ledger-permits.test.ts) and [ownership recovery](../test/ownership.test.ts). |
| New requests, slot limits, concurrent claims, interruption and closure | [Pilot windows](../test/pilot-window.test.ts) and [window limits](../test/window-rules.test.ts). |
| Interrupted effects, imports and publication | [Coordinator](../test/coordinator.test.ts), [Builder import](../test/builder-import.test.ts) and [process recovery](../test/process-recovery.test.ts). |
| Private suite destination, concurrent writers and recovery after a push | [Suite push](../test/suite-push.test.ts) uses local Git repositories and synthetic roles. It does not test GitHub access or visibility. |
| Git hooks, filters and configuration isolation | [Git safety](../test/git-safety.test.ts). |
| Saved requests | [Guide tests](../test/guide.test.ts) check the full file display, the explicit choices, the digest and base passed to preparation, and a fresh review after failure. |
| Request from an idea: the typed confirmation, the call limit, stage refusals, display-safe fields, exact request bytes and file publication without replacement | [Definition](../test/definition.test.ts) and [guide](../test/guide.test.ts). |
| Layer import rules and import cycles | [Architecture](../test/architecture.test.ts). |
| Release installation | [Installation](../test/installation.test.ts). |
| Host, release and policy identities invalidate old evidence | [Acceptance](../test/acceptance.test.ts). |

## Fast local feedback

Run only the pure workflow tests after a small rule change:

```sh
npm run test:quick
```

This command builds the source and applies a ten-second limit per test. Compilation sits outside that limit.
It uses no model CLI, Docker or verifier VM. Do not add live provider calls to this test file.

For one integration case, build once and select the test:

```sh
npm run build
node --test --test-concurrency=1 --test-timeout=300000 \
  --test-name-pattern='lost suite-push acknowledgement' dist/test/coordinator.test.js
```

Inspect the selected test's dependencies before assuming it is offline.
Quick or focused checks do not replace the full suite or native acceptance.

## Fixture isolation and recovery

- Run one build or test command at a time. Quick checks share the normal build output.
- Use synthetic data, temporary state and local Git repositories. Keep live credentials, private suites and run records outside Git.
- Bridge tests need local Unix sockets. An `EPERM` socket error is a failed check; repeat it in a suitable environment.
- Ctrl-C stops a quick check. It holds no workflow lease or VM resources; rebuild before the next check.
- Bootstrap checks provenance, types, scripts and artifacts. It does not repeat the development suite.

Use `nice -n 10 npm run test:quick` to reduce scheduling priority when supported.
This is not a CPU or energy cap. An `Operation not permitted` error means no priority reduction occurred.
Use `/usr/bin/time -p npm test` to compare elapsed and CPU time when a test change affects capacity.

### Git configuration in fixtures

Test files that run Git outside the coordinator fixture use [`test/helpers/git-config.ts`](../test/helpers/git-config.ts) to exclude user and system Git configuration. Examples are the Builder-import, routing, ledger, ownership, verifier, adapter and provenance tests. The helper also clears Git variables that select another repository or index, for example `GIT_INDEX_FILE` from a Git hook. The coordinator fixture gives each CLI a private HOME instead.
The helper restores the environment after each file. Use it only with serial files and Node's default process isolation.
Repository-local configuration stays visible to the production safety checks.

To reproduce a host with Git LFS, create a temporary configuration with `[filter "lfs"]` and `clean = git-lfs clean -- %f`.
Then run:

```sh
GIT_CONFIG_GLOBAL=/path/to/temporary.gitconfig node --test \
  --test-concurrency=1 --test-timeout=300000 \
  dist/test/builder-import.test.js dist/test/installation.test.js dist/test/git-safety.test.js
```

Filter, hook and configuration-include rejection tests must still pass.
The coordinator's Git shim preserves synthetic origin checks and push fault injection.

## Live trials

Live trials consume subscription usage and require separate approval.
Use [operations](OPERATIONS.md) for the installed release's gates, records and cancellation procedure.
[Model use](MODEL-USAGE.md) describes monitored allowances; time limits are not strict token caps.
A source edit does not update an installation or its acceptance evidence.
