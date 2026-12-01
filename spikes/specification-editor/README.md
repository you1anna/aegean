# Specification editor prototype

**Throwaway.** The product does not import this folder, and a release does not contain it. Remove it before the product code merges.
It tests the [proposal](../../openspec/changes/specification-editor/proposal.md), which is not approved. It also shows the question step,
which the [guided specification](../../openspec/changes/guided-specification/proposal.md) owns.

## Try it

From the root of this checkout, with the pinned Node runtime:

```sh
npm ci && npm run build
cd spikes/specification-editor
npm ci --ignore-scripts
npm start
```

The prototype works on a private copy of the synthetic [sample](sample). It never opens a real run, and it cannot approve or record.
The checks use the source functions and the pinned OpenSpec CLI of the installed release. Set `OPENSPEC` to use another path.

The questions are sample questions. `npm start -- --live` also offers Claude and Codex. Each question call then uses your subscription.

To run the tests, use `npm test`. The browser tests need Google Chrome; set `CHROME` to use another path.

## Editor libraries

Measured on 1 December 2026 in headless Chrome 158, with a strict content policy. "Unchanged" means that the editor opened a document and gave the same text back without an edit.

| Candidate | Packages | Real draft files unchanged | One edit at 49 KB, median | Result |
| --- | --- | --- | --- | --- |
| CodeMirror 6 with its Markdown grammar and compare view | 16, MIT | 25 of 25 | 0.2 ms | Selected for the prototype |
| Native text field with a highlight layer | 0 | 25 of 25 | 6.0 ms | Exact, but search, inline faults, hidden characters and compare need own code |
| Milkdown 7.23 (rich text) | 207 | 4 of 25 | Not measured | Rewrites tables, list marks and spaces |
| TipTap 3.35 with its Markdown extension, without its table extension (rich text) | 44, MIT | 0 of 25 | Not measured | Lost a table and changed `<name>` to `&lt;name&gt;`; fails under Trusted Types |

CodeMirror needs a nonce for its styles. It needs no bundler: the browser loads 16 module files (1.3 MB, uncompressed) from the local server through an import map.
The editor has no framework. The question step needs no agent library: the pinned Claude CLI has `--json-schema`, and the pinned Codex CLI has `--output-schema`.

## Tests

| Set | Result |
| --- | --- |
| Server, saves, checks and questions | 13 of 13 pass |
| The same set with one control removed at a time | 10 of 10 removals make a test fail |
| Real browser: typing, faults, conflict, reload, hostile text, hidden characters, questions, restore, keyboard, names and contrast, speed | 12 of 12 pass |
| Private copies of five real drafts | A visit changed no byte; one edit was exact in each; the other documents kept each byte; ready in 154 to 166 ms |

Faults that these tests found, now corrected: a hidden browser function, an oversized request that held its connection for six seconds,
and direction characters that the library does not mark by default.

## Live calls

Eight calls with made-up requests, with the operator's approval. [The design](../../openspec/changes/specification-editor/design.md#9-the-question-step) gives the figures.
The first prompt got no question from either model. The corrected prompt got five valid questions in each of six calls.
The first Codex answer was also refused, because the tool guard read a notice of the CLI as a tool call. The guard is corrected.

## Not established

- The quality of the questions for a real request. The author of the prompt judged them on made-up requests.
- Safari, VoiceOver, SSH and a second account on the same computer were not tested.
- The prototype uses a state file in place of the run record, and a constant in place of the required source bytes.
- No operator used it. One synthetic document set does not show that it is easy to use.
