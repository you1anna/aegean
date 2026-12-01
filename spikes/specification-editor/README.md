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
- Nobody other than the author used it. One synthetic document set does not show that it is easy to use.
