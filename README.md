# Aegean

Aegean coordinates Claude Code and Codex for command-line projects. Claude Code helps you turn an idea into a testable request.
You approve the specification before Codex writes code. A separate verifier checks the result against tests that Codex cannot read.

[Start here](#start-here) · [Run the tests](#run-the-workflow-tests) · [Workflow](docs/WORKFLOW.md) · [Architecture](docs/ARCHITECTURE.md)

<p align="center">
  <img src="docs/images/aegean.png" width="480" alt="The Aegean wordmark above the sea at dusk.">
</p>

> **Experimental.** Separate live trials reached brief approval and specification review.
> The full workflow still needs release acceptance. [Status and evidence](docs/STATUS.md)

## Start here

An authorised pilot needs a reviewed release on macOS, an enrolled GitHub project and subscription accounts for Claude Code and Codex.
[Installation](docs/OPERATIONS.md#install-on-either-mac) · [Project eligibility](docs/OPERATIONS.md#project-eligibility)

Open the interactive guide from the project root.

```sh
aegean guide
```

The guide shows which project files Claude can read. Choose **Describe your idea** or supply a written request.
For an idea, you authorise up to three Claude calls. Claude asks up to five questions and drafts a brief from your answers.

Approve the brief to save a private Markdown request. You can stop there and read it again later.
**Prepare the run** creates or reuses a run for that request and project revision without a model call. [Request options](docs/OPERATIONS.md#use-the-interactive-guide)

With local approval, you can open a [pilot window](docs/OPERATIONS.md#pilot-windows) for several requests on one project revision.
New requests can then reach draft review without another pilot prompt. You still approve each specification.

## An example request

> Let a shell script check whether its input is valid JSON.

Should the caller read a message or check an exit code? Here the caller needs only the exit code. [Example requirement](qualification/builder-v1/invalid-json/requirements.md)

| Input | Standard output | Exit code |
| --- | --- | --- |
| `null` | Empty | `0` |
| `{"id":}` | Empty | `2` |

The brief records this decision alongside the goal, limits and tests of success.

## How it works

The Scout uses Claude Code to draft an OpenSpec contract from your request. You approve its requirements and the files the Builder may change.
The test Auditor writes protected cases from the contract before the build.

```mermaid
flowchart TB
    accTitle: Who receives the contract and the protected tests
    accDescr: The test Auditor and the Codex Builder each receive the approved contract. The verifier receives protected cases from the test Auditor and a candidate commit from the Builder.
    Contract["Approved<br/>contract"]
    Author["Test Auditor"]
    Builder["Codex Builder"]
    Verify["Verifier"]
    Contract -->|requirements| Author
    Contract -->|approved scope| Builder
    Author -->|protected cases| Verify
    Builder -->|candidate commit| Verify
    classDef decision fill:#fce8d8,stroke:#ae7044,color:#442b1b,stroke-width:2px
    classDef role fill:#e8eff8,stroke:#56749a,color:#182d49,stroke-width:1.5px
    class Contract decision
    class Author,Builder,Verify role
    linkStyle default stroke:#56749a,stroke-width:2px
```

The verifier runs the protected cases on the base commit first. If every case already passes, Aegean stops before the build.
To check a candidate, the verifier runs its code in a container without network access and compares the results on the host.

A fresh Auditor reviews the diff. You approve the exact commit for publication. Once the pull request is open, you decide whether to merge it.

## Run the workflow tests

With `mise` installed, run the workflow tests from a source checkout. They exercise approvals, stale test results and repair limits without model accounts or a VM.

```sh
./scripts/dev setup
mise exec -- npm run test:quick
```

[Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Test coverage](docs/TESTING.md#what-the-tests-cover) · [Security policy](SECURITY.md) · [MIT licence](LICENSE)
