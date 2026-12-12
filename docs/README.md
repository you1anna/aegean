# Documentation

[Overview](../README.md) · [Workflow](WORKFLOW.md) · [Architecture](ARCHITECTURE.md) · [Contribute](../CONTRIBUTING.md)

Aegean accepts an idea, a saved request or a request file. The [workflow](WORKFLOW.md) follows one request from its definition to a merge decision.

## Use Aegean

| Task | Guide |
| --- | --- |
| Install a reviewed release | [Installation](OPERATIONS.md#install-on-either-mac) |
| Inspect login and verifier readiness | [Host commands](OPERATIONS.md#host-commands) |
| Configure an eligible project | [Project eligibility](OPERATIONS.md#project-eligibility) |
| Turn an idea into a request | [Describe an idea](OPERATIONS.md#describe-an-idea) |
| Read a saved request and decide whether to prepare a run | [Review a saved request](OPERATIONS.md#review-a-saved-request) |
| Supply a written request | [Project and request](OPERATIONS.md#prepare-the-project-and-the-request) |
| Authorise new requests within a fixed time and budget | [Pilot windows](OPERATIONS.md#pilot-windows) |
| Review and approve the Scout's specification | [Specification and approval](OPERATIONS.md#specification-and-approval) |
| Verify and publish a candidate | [Verification and publication](OPERATIONS.md#verification-and-publication) |
| Inspect evidence or recover a run | [Run records](OPERATIONS.md#run-records-and-debugging) · [Recovery](OPERATIONS.md#recovery) |

## Supported use

The first verifier supports command-line changes with a fixed command, standard input, standard output and an exit code.
A live trial reached brief approval. Earlier trials reached specification review.
The full workflow still needs release acceptance. An authorised pilot requires passing checks on the host. [Status and evidence](STATUS.md)

If Aegean is installed, check the release and host prerequisites.

```sh
aegean info --json
aegean doctor --require prerequisites
```

Read `fullWorkflowReady` and each reported check. Use the operations guide for that installed release.

## Understand Aegean

| Task | Reference |
| --- | --- |
| Understand which files and test results each role can see | [Architecture](ARCHITECTURE.md) |
| Find the test for a workflow rule | [Test coverage](TESTING.md#what-the-tests-cover) |
| Explore proposals for guided specification and an advisory Lead | [Proposals and trial records](ENGINEERING.md#proposals-and-trial-records) |

## Develop Aegean

For source checks, change review and documentation standards, read the [contribution guide](../CONTRIBUTING.md).
