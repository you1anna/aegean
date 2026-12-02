# Specification editor prototype

**Throwaway.** The product does not import this folder, and a release does not contain it. Remove it before the product code merges.
It tests the [proposal](../../openspec/changes/specification-editor/proposal.md), which is not approved. It also shows the question step,
which the [guided specification](../../openspec/changes/guided-specification/proposal.md) owns.

## Try it

From the root of this checkout. `mise` selects the pinned Node runtime:

```sh
mise exec -- npm ci && mise exec -- npm run build
cd spikes/specification-editor
mise exec -- npm ci --ignore-scripts
mise exec -- npm start
```

The prototype works on a private copy of the synthetic [sample](sample). It never opens a real run, and it cannot approve or record.
The checks use the source functions and the pinned OpenSpec CLI of the installed release. Set `OPENSPEC` to use another path.

The questions are sample questions. `npm start -- --live` also offers Claude and Codex. Each question call then uses your subscription.

**The question step shows the screens only.** Here the page asks for the questions itself. In the product a terminal command makes the call,
after the typed authorisation, and the page shows the result. Both write the answers to their own file and do not change the request.

## Tests

Run `npm test`. The browser tests need Google Chrome; set `CHROME` to use another path. Results on 1 December 2026, headless Chrome 158, macOS:

| Set | Result |
| --- | --- |
| Server, saves, checks, questions and answers | 14 of 14 pass |
| The server and save tests with one control removed at a time | 10 of 10 removals made a test fail (a manual run) |
| Real browser: typing, faults, conflict, reload, hostile text, hidden characters, questions, restore, keyboard, names and contrast, speed | 12 of 12 pass |
| Private copies of five real drafts | A visit changed no byte; one edit was exact in each; the other documents kept each byte |

Faults that these tests found, now corrected: a hidden browser function, an oversized request that held its connection for six seconds,
direction characters that the library does not mark by default, and a tool guard that read a CLI notice as a tool call.

The control removals were one manual run, and the tests do not repeat it.

## Faults that the review found

An independent review of commit `a64279a` found these faults in the prototype. The plan corrects them; this prototype keeps them, so do not reuse its code.

| Fault | Plan |
| --- | --- |
| Two saves from the same version can both succeed: the store checks the digest, and then renames in a separate step. 300 timed trials on one Mac lost no edit; the code still allows it. | [Design decision 6](../../openspec/changes/specification-editor/design.md#6-a-short-lock-for-each-save) |
| The archive check copies six texts, not each file of the change, so a fault in another file passes. | [Design decision 1](../../openspec/changes/specification-editor/design.md#1-one-owner-for-the-checks) |
| The page reads `###  Requirement:` with two spaces as a heading, and the test stage does not. Sizes come from the editor text, not the stored bytes. A missing or unreadable review notes file gives no fault. | Design decision 1 |
| The store checks only the last part of a path for a link. The request and answer routes write without the store. | [Design decision 5](../../openspec/changes/specification-editor/design.md#5-access) |
| A read from a foreign Origin with a valid key gets the documents. The start code is in a process argument and in the printed output. | Design decisions 4 and 5 |
| A file with NUL or a control character gives no fault. | Design decision 1 |
| A stop before the rename leaves a staging file that the next save does not remove. | Design decision 6 |

A second review, of commit `80d71e5`, found faults in the plan. The [design](../../openspec/changes/specification-editor/design.md#review-of-2-december-2026) lists them.
A [third review](../../openspec/changes/specification-editor/design.md#third-review-2-december-2026), of commit `c7aa527`, found more. Neither review tested the prototype again.

## Comparison and live calls

The [lab](lab) folder has its own packages. `npm ci --ignore-scripts` installs them there.

| Command | What it does |
| --- | --- |
| `npm run compare` | Opens synthetic documents in four editors under a strict content policy. Add `-- --drafts FOLDER` for counts on private drafts. |
| `npm run drafts -- --drafts FOLDER` | Opens a private copy of each draft in the prototype, makes one edit and prints counts. |
| `npm run ask -- claude --live` | Makes three subscription calls. Run it only with the operator's approval. |

[Design decision 2](../../openspec/changes/specification-editor/design.md#2-codemirror-6-for-each-complete-document) holds the comparison figures.
[Design decision 9](../../openspec/changes/specification-editor/design.md#9-the-question-step) holds the live figures, and [the results](lab/live-2026-12-01.md) hold each question.

## Not established

- The quality of the questions for a real request. The author of the prompt judged them on made-up requests.
- The time and the tokens of the question call in the product. It uses a higher effort and the project files.
- Safari, VoiceOver, SSH and a second account on the same computer.
- The prototype uses a state file in place of the run record, and a constant in place of the required source bytes.
- The comparison with the first draft and the last recorded revision in Git. The prototype compares with the text at the start of the session.
- Nobody other than the author used it. One synthetic document set does not show that it is easy to use.
