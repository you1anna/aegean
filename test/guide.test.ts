import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, utimes, writeFile, realpath, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guide, type Guide } from '../src/application/guide.js';
import { renderBrief } from '../src/domain/definition.js';
import { ProjectPreviewChanged } from '../src/application/definition.js';
import { GuideStop, runChoices, moreChoices, checkFix, limitFault, LIMIT_FIELDS, REQUEST_TEMPLATE, requestTitle, type Choice, type GuideUi } from '../src/domain/guide.js';
import { terminalUi, completePath, fileLink, openEditor, openPager, wrap } from '../src/adapters/terminal.js';
import { brandLines, colourDepth, MARK_WIDTH, WORDMARK } from '../src/adapters/brand.js';
import { validateArguments } from '../src/application/cli-arguments.js';
import { PilotLimitsSchema } from '../src/domain/pilot-limits.js';
import { digest } from '../src/domain/digest.js';
import { readFileSync, statSync } from 'node:fs';
import type { State } from '../src/domain/run.js';
import { fixture } from './helpers/coordinator.js';
import { reviewModel, type ReviewLimits } from '../src/domain/review-page.js';
import { defaultBudget } from '../src/domain/budgets.js';

const id = 'run-00000000-0000-4000-8000-000000000000';
const host = '11111111-1111-4111-8111-111111111111';
const facts = { pilot: false, pilotExpired: false, acceptedRelease: false, specification: true };
const values = (choices: Choice<string>[]) => choices.map(choice => choice.value);
const commit = 'c'.repeat(40);
const OPEN_NOTES = '# Review notes\n\n## Open questions\n\n- Which format? Recommendation: text.\n\n## Request coverage\n\n- Queue: NOT COVERED, because the request leaves it for later.\n';
/** A review-page result that the real domain model builds from synthetic committed documents. */
function reviewResult(options: { specCommit?: string; notes?: string; proposal?: string; limits?: ReviewLimits; opened?: boolean; writeError?: string; approvalMode?: 'local' | 'github-comments' } = {}) {
  const specCommit = options.specCommit ?? commit;
  const documents = { 'proposal.md': options.proposal ?? '# Print ok\n\n## Outcome\n\nThe tool prints ok.', 'specs/contract/spec.md': '### Requirement: Output\n\nThe CLI SHALL print ok.\n', 'allowed-paths.txt': 'app.cjs\n', 'review-notes.md': options.notes ?? OPEN_NOTES };
  const summary = reviewModel(documents, { run: id, specCommit, digest: 'a'.repeat(64), approvalMode: options.approvalMode ?? 'local', limits: options.limits ?? { kind: 'policy', budget: defaultBudget }, now: 1_000_000 });
  return { ...(options.writeError ? { writeError: options.writeError } : { path: `/cache/review/${id}-${specCommit.slice(0, 12)}.html` }), digest: 'a'.repeat(64), specCommit, opened: options.opened ?? false, summary };
}

/** Answers each question in order. A selection that the guide does not offer fails the test. */
function scripted(answers: (string | ((choices: Choice<string>[], lines: string[], initial: string) => string | Promise<string>))[]) {
  const lines: string[] = [], questions: string[] = [];
  const next = (question: string) => { questions.push(question); if (!answers.length) throw new Error(`no scripted answer for: ${question}`); return answers.shift()!; };
  const ui: GuideUi = {
    banner: (title, body) => { lines.push(title, ...body); }, step: text => { lines.push(text); }, say: text => { lines.push(text); }, note: text => { lines.push(text); },
    good: text => { lines.push(text); }, warn: text => { lines.push(text); }, bad: text => { lines.push(`FAILED ${text}`); },
    async select(question, choices, initial) {
      const answer = next(question); const value = typeof answer === 'function' ? await answer(choices, lines, initial ?? choices[0]!.value) : answer;
      assert.ok(values(choices).includes(value), `"${value}" is not offered for "${question}": ${values(choices).join(', ')}`);
      return value as never;
    },
    async text(question, options) { const value = next(question) as string || options?.initial || ''; assert.equal(options?.validate?.(value), undefined, question); return value; },
    task: (_label, work) => work(),
    async page(title, text) { lines.push(`PAGE ${title}`, text); },
    paths: list => { lines.push(...list.map(path => `PATH ${path}`)); },
    verbatim: text => { lines.push(`VERBATIM ${text}`); },
  };
  return { ui, lines, questions, text: () => lines.join('\n'), unused: answers };
}
const readiness = (overrides: Record<string, unknown> = {}) => ({ host, prerequisitesReady: true, fullWorkflowReady: false, operations: '/release/docs/OPERATIONS.md',
  checks: [{ name: 'node', ok: true, detail: 'v1' }, { name: 'host-config', ok: true, detail: 'configured' }, { name: 'release-acceptance', ok: false, detail: 'bootstrap' }], ...overrides });
const projectCheck = { base: 'a'.repeat(40), project: { repository: 'fixture/project' }, agentContext: { digest: 'b'.repeat(64), files: [{ path: 'README.md', bytes: 10, required: true }], omitted: [], bytes: 10, limitBytes: 100 } };

async function harness(answers: Parameters<typeof scripted>[0], respond: (args: string[], calls: string[][]) => unknown, options: { signal?: AbortSignal; now?: number; edit?: Guide['edit']; setup?: (state: string) => Promise<unknown> } = {}) {
  const state = await realpath(await mkdtemp(join(tmpdir(), 'aegean-guide-')));
  await options.setup?.(state);
  const script = scripted(answers); const calls: string[][] = [];
  const execute = async (args: string[]) => { assert.equal(validateArguments(args), undefined); calls.push(args); const value = respond(args, calls); if (value instanceof Error) throw value; return value; };
  const outcome = await guide({ ui: script.ui, execute, edit: options.edit ?? (async () => false), state, signal: options.signal ?? new AbortController().signal, now: () => options.now ?? 1_000_000 });
  return { ...script, calls, outcome, state, commands: () => calls.map(call => call.join(' ')), cleanup: () => rm(state, { recursive: true, force: true }) };
}

test('each live run state offers only its commands; later states and ended runs have no menu', () => {
  assert.deepEqual(values(runChoices('requested', facts)), ['authorise', 'stop', 'cancel']);
  assert.deepEqual(values(runChoices('requested', { ...facts, pilot: true })), ['draft', 'stop', 'cancel']);
  assert.deepEqual(values(runChoices('requested', { ...facts, acceptedRelease: true })), ['draft', 'stop', 'cancel']);
  // A verified summary gives four choices. Without one there is no approval. Comment approval happens on the pull request.
  assert.deepEqual(values(runChoices('spec-drafted', { ...facts, reviewed: 'local' })), ['browser', 'approve', 'more', 'stop']);
  assert.deepEqual(values(runChoices('spec-drafted', { ...facts, reviewed: 'github-comments' })), ['browser', 'more', 'stop']);
  assert.deepEqual(values(runChoices('spec-drafted', facts)), ['again', 'more', 'stop']);
  assert.deepEqual(values(moreChoices(facts)), ['read', 'edit', 'record', 'cancel', 'back']);
  // A run of another host has no local folder to read or edit.
  assert.deepEqual(values(moreChoices({ ...facts, specification: false })), ['record', 'cancel', 'back']);
  assert.deepEqual(values(runChoices('paused', facts)), ['continue', 'stop', 'cancel']);
  // Just after approval, continue is the first and default choice. In a later stage Enter stops; the resume command keeps each gate.
  assert.deepEqual(values(runChoices('spec-approved', facts)), ['continue', 'stop', 'cancel']);
  for (const state of ['tests-staged', 'building', 'verifying', 'reviewing', 'repair'] as const) assert.deepEqual(values(runChoices(state, facts)), ['stop', 'continue', 'cancel']);
  for (const state of ['human-merge-review', 'merged', 'archived', 'cancelled', 'escalated'] as const) assert.deepEqual(runChoices(state, facts), []);
  // An expired authorisation cannot be replaced; no choice may lead to a command that fails.
  for (const state of ['requested', 'spec-drafted', 'paused', 'building'] as State[]) assert.deepEqual(values(runChoices(state, { ...facts, pilot: true, pilotExpired: true, reviewed: 'local' })), ['cancel', 'stop']);
  // Each label and hint is ASCII and names no command, so the terminal can draw a compact menu.
  for (const state of ['requested', 'spec-drafted', 'paused', 'spec-approved'] as State[]) for (const variant of [facts, { ...facts, reviewed: 'local' as const }, { ...facts, reviewed: 'github-comments' as const }, { ...facts, pilot: true }])
    for (const choice of [...runChoices(state, variant), ...moreChoices(variant)]) { const text = `${choice.label} ${choice.hint ?? ''}`; assert.match(text, /^[ -~]*$/, text); assert.doesNotMatch(text, /aegean /, text); }
  assert.deepEqual(checkFix('claude-subscription')?.command, ['auth', 'login', 'claude']); assert.equal(checkFix('verifier-vm')?.terminal, false);
  assert.deepEqual(checkFix('pilot-prerequisites')?.command, ['qualify']); assert.equal(checkFix('pilot-prerequisites')?.terminal, false);
  for (const name of ['subscription-overflow', 'host-exclusions', 'release-acceptance']) assert.equal(checkFix(name), undefined, name);
  for (const fix of ['claude-subscription', 'codex-subscription', 'verifier-vm', 'pilot-prerequisites']) assert.equal(validateArguments(checkFix(fix)!.command), undefined);
});

test('the guide runs the documented command sequence to specification approval, then stops', async () => {
  let state: State = 'requested', pilot = false;
  const h = await harness([
    'new', 'yes', 'file', '/tmp/request.md',
    'authorise', 'enter', '', '6', '', '', '',
    'draft', 'browser', 'approve', (choices, _lines, initial) => { assert.equal(initial, 'continue'); assert.deepEqual(values(choices), ['continue', 'stop', 'cancel']); return 'stop'; },
  ], args => {
    switch (args[0]) {
      case 'doctor': return readiness();
      case 'project': return projectCheck;
      case 'prepare': return { id, state: 'requested', reused: false };
      case 'authorize-pilot': pilot = true; return { authorized: true };
      case 'resume': state = 'spec-drafted'; return { run: { id } };
      case 'approve': assert.deepEqual(args.slice(3), ['--expect-commit', commit]); state = 'spec-approved'; return { authorized: true };
      case 'review-page': return reviewResult({ opened: args.includes('--open'), limits: { kind: 'pilot', budget: defaultBudget, expiresAt: 2_000_000 } });
      case 'status': return args.length === 1 ? { runs: [{ id: 'run-other', host, state: 'spec-drafted' }, { id: 'run-foreign', host: 'another', state: 'building' }, { id: 'run-old', host, state: 'cancelled' }] }
        : { id, state, ...(pilot ? { pilot: { expiresAt: new Date(2_000_000).toISOString() } } : {}), ...(state === 'requested' ? {} : { specification: '/state/spec/', spec: 'a'.repeat(64), specCommit: commit }),
          ...(state === 'spec-drafted' ? { review: { projectRulesThatLimitedTheRequest: ['AGENTS.md: no code'], openQuestions: ['Which format?'], notCovered: ['Queue: NOT COVERED'] } } : {}), next: [] };
      default: return new Error(`unexpected command ${args.join(' ')}`);
    }
  });
  try {
    const limits = join(h.state, 'pilot-limits.json');
    assert.deepEqual(h.commands(), ['doctor', 'status', 'project check', 'prepare --request /tmp/request.md', `status --run ${id}`,
      `authorize-pilot --run ${id} --limits ${limits}`, `status --run ${id}`, `resume --run ${id}`, `status --run ${id}`, `review-page --run ${id}`, `review-page --run ${id} --open`,
      `status --run ${id}`, `approve --run ${id} --expect-commit ${commit}`, `status --run ${id}`]);
    assert.deepEqual(h.outcome, { run: id, interrupted: false }); assert.deepEqual(h.unused, []);
    // The entered limits pass the owner schema and stay private.
    const saved = PilotLimitsSchema.parse(JSON.parse(await readFile(limits, 'utf8')));
    assert.equal(saved.maxModelCalls, 6); assert.equal(saved.expiresInMinutes, LIMIT_FIELDS[0].initial); assert.equal((await stat(limits)).mode & 0o077, 0);
    const text = h.text();
    for (const expected of ['$ aegean prepare --request /tmp/request.md', '1 unfinished run(s) belong to another host', 'README.md  10 bytes', 'What will be built: Print ok', '1 requirement for the test writer. The Builder may change 1 path.',
      'Which format? Recommendation: text.', 'Queue: NOT COVERED, because the request leaves it for later.', 'The review page is open in your browser.', 'Type the confirmation yourself', `aegean status --run ${id}`]) assert.ok(text.includes(expected), expected);
    assert.ok(!text.includes('$ aegean status --run'), 'status polls are not echoed');
    assert.ok(!text.includes('$ aegean review-page'), 'the summary and the page commands are not echoed');
    // The main screen names no file path; only the explicit browser choice gives the page path.
    assert.ok(!text.includes('/state/spec/')); assert.deepEqual(h.lines.filter(line => line.startsWith('PATH ')), [`PATH /cache/review/${id}-${commit.slice(0, 12)}.html`]);
    assert.ok(text.indexOf('PATH /cache') > text.indexOf('What will be built'));
    // The lists appear once for the revision; the advice repeats. No extra question comes before the typed approval.
    assert.equal(text.split('Open questions that you must answer:').length, 2);
    assert.equal(text.split('The Scout reports 1 open question, 1 request need not covered. Check each reason.').length, 3);
    assert.ok(!h.questions.includes('Do you want to approve the draft as it is?'));
    assert.doesNotMatch(text, /draft is not complete|Correct the specification files/);
    assert.match(text, /The pilot authorisation ends in 16 minutes, at \d\d:\d\d\. You cannot extend it\./); assert.ok(!text.includes('you can only cancel this run'));
  } finally { await h.cleanup(); }
});

test('the guide offers no saved limits that cannot finish a run, and it starts each such field from a value that can', async () => {
  assert.equal(LIMIT_FIELDS[0].initial, 1440);
  assert.match(limitFault('maxModelCalls', 3)!, /Give at least 4\. One run makes 4 model calls/); assert.equal(limitFault('maxModelCalls', 4), undefined);
  assert.match(limitFault('expiresInMinutes', 119)!, /Give at least 120 minutes/); assert.equal(limitFault('expiresInMinutes', 120), undefined);
  assert.equal(limitFault('maxRepairs', 0), undefined); assert.equal(limitFault('activeMinutes', 1), undefined);
  // Two real pilots used these saved limits, and each expired during the specification review.
  const short = { schemaVersion: 1, expiresInMinutes: 30, maxModelCalls: 6, activeMinutes: 20, maxRepairs: 2, maxRevisions: 2 };
  let pilot = false;
  const h = await harness([id, 'authorise', choices => { assert.deepEqual(values(choices), ['enter', 'file', 'back']); return 'enter'; }, '', '', '', '', '', 'stop'],
    args => args[0] === 'doctor' ? readiness() : args[0] === 'authorize-pilot' ? (pilot = true, { authorized: true })
      : args[0] === 'status' ? (args.length === 1 ? { runs: [{ id, host, state: 'requested' }] } : { id, state: 'requested', ...(pilot ? { pilot: { expiresAt: new Date(1_000_000 + 1440 * 60_000).toISOString() } } : {}), next: [] })
      : new Error(`unexpected command ${args.join(' ')}`),
    { setup: state => writeFile(join(state, 'pilot-limits.json'), JSON.stringify(short)) });
  try {
    assert.match(h.text(), /The saved limits cannot finish a run\. expiresInMinutes 30: Give at least 120 minutes/);
    // The short expiry starts again from the recommended value. The other saved values stay.
    const saved = PilotLimitsSchema.parse(JSON.parse(await readFile(join(h.state, 'pilot-limits.json'), 'utf8')));
    assert.deepEqual(saved, { ...short, expiresInMinutes: 1440 });
    assert.ok(h.commands().includes(`authorize-pilot --run ${id} --limits ${join(h.state, 'pilot-limits.json')}`)); assert.deepEqual(h.unused, []);
  } finally { await h.cleanup(); }
});

test('a failed command shows its recovery hint and causes no later effect', async () => {
  const h = await harness(['yes', 'file', '/tmp/request.md', 'stop'], args => args[0] === 'doctor' ? readiness() : args[0] === 'status' ? { runs: [] } : args[0] === 'project' ? projectCheck
    : new Error('commit or preserve current work before starting an isolated run'));
  try {
    assert.deepEqual(h.commands(), ['doctor', 'status', 'project check', 'prepare --request /tmp/request.md']);
    assert.match(h.text(), /FAILED commit or preserve current work/); assert.match(h.text(), /Commit the project changes, push main to origin/);
    assert.deepEqual(h.outcome, { interrupted: false });
  } finally { await h.cleanup(); }
});

test('failed host checks offer only the commands that correct them; no configuration means no continue', async () => {
  let checked = 0;
  const failing = [{ name: 'claude-subscription', ok: false, detail: 'not verified' }, { name: 'subscription-overflow', ok: false, detail: 'operator must confirm' }, { name: 'host-config', ok: false, detail: 'run aegean configure' }];
  const h = await harness([choices => { assert.deepEqual(values(choices), ['fix-0', 'again', 'stop']); return 'fix-0'; }, 'stop'],
    args => args[0] === 'doctor' ? (checked++, readiness({ prerequisitesReady: false, checks: failing })) : args[0] === 'auth' ? { claude: true } : new Error('unexpected'));
  try {
    assert.deepEqual(h.commands(), ['doctor', 'auth login claude', 'doctor']); assert.equal(checked, 2);
    assert.match(h.text(), /2 host checks failed|3 host checks failed/); assert.match(h.text(), /\/release\/docs\/OPERATIONS\.md/);
  } finally { await h.cleanup(); }
});

test('cancellation needs a second answer, and an expired pilot offers no resume', async () => {
  const expired = { id, state: 'spec-drafted', spec: 'a'.repeat(64), specCommit: commit, pilot: { expiresAt: new Date(500).toISOString() }, specification: '/state/spec/', next: ['The pilot authorisation expired. It cannot be replaced.'] };
  const h = await harness([id, choices => { assert.deepEqual(values(choices), ['cancel', 'stop']); return 'cancel'; }, 'no', 'stop'],
    args => args[0] === 'doctor' ? readiness() : args.length === 1 ? { runs: [{ id, host, state: 'spec-drafted' }] } : args[0] === 'status' ? expired
      : args[0] === 'review-page' ? reviewResult({ limits: { kind: 'expired', budget: defaultBudget, expiresAt: 500 } }) : new Error('unexpected'), { now: 1000 });
  try {
    assert.ok(!h.commands().some(command => /^(cancel|resume|approve|authorize-pilot)/.test(command)), h.commands().join('; '));
    assert.match(h.text(), /expired\. It cannot be replaced/); assert.ok(!h.text().includes('The pilot authorisation ends in'));
  } finally { await h.cleanup(); }
});

test('the specification review warns before the authorisation ends and keeps each file open until the operator closes it', async () => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'aegean-spec-')));
  await writeFile(join(folder, 'review-notes.md'), '# Review notes\n'); await writeFile(join(folder, 'proposal.md'), 'Synthetic \u202Eproposal\u001b[2J\n');
  const expiresAt = 1000 + 9 * 60_000 + 59_000;
  const drafted = { id, state: 'spec-drafted', spec: 'a'.repeat(64), specCommit: commit, pilot: { expiresAt: new Date(expiresAt).toISOString() }, specification: folder, next: [] };
  const files: (string | undefined)[] = [];
  const pick = (value: string) => (choices: Choice<string>[]) => { files.push(choices.map(choice => `${choice.value}${choice.hint ? `:${choice.hint}` : ''}`).join(' ')); return value; };
  const h = await harness([id, 'more', 'read', pick('review-notes.md'), pick('proposal.md'), pick('design.md'), pick(''), 'stop'],
    args => args[0] === 'doctor' ? readiness() : args.length === 1 ? { runs: [{ id, host, state: 'spec-drafted' }] } : args[0] === 'status' ? drafted
      : args[0] === 'review-page' ? reviewResult({ notes: '# Review notes\n\n## Open questions\n\nNone reported.\n', limits: { kind: 'pilot', budget: defaultBudget, expiresAt } }) : new Error('unexpected'), { now: 1000 });
  try {
    assert.match(h.text(), /The pilot authorisation ends in 9 minutes, at \d\d:\d\d\. You cannot extend it\. After that time you can only cancel this run\./);
    assert.deepEqual(h.lines.filter(line => line.startsWith('PAGE ')), ['PAGE review-notes.md', 'PAGE proposal.md']);
    // A control or direction character reaches the pager only as a marker.
    assert.ok(h.lines.includes('Synthetic \u27E8U+202E\u27E9proposal\u27E8U+001B\u27E9[2J\n'), h.lines.join('|'));
    assert.match(h.text(), /FAILED Cannot read design\.md/);
    // The allowed paths are part of the approval, so the guide offers them with the requirements.
    assert.match(files[0]!, /specs\/contract\/spec\.md allowed-paths\.txt design\.md/);
    // A file that was read is marked. One status poll serves all the files; the menu returns only after "Go back".
    assert.match(files[1]!, /^review-notes\.md:read proposal\.md /); assert.match(files[3]!, /^review-notes\.md:read proposal\.md:read specs/);
    assert.deepEqual(h.commands(), ['doctor', 'status', `status --run ${id}`, `review-page --run ${id}`, `status --run ${id}`]);
    // A complete draft has no warning.
    assert.ok(!h.text().includes('The Scout reports'));
  } finally { await h.cleanup(); await rm(folder, { recursive: true, force: true }); }
});

test('the specification review gives the path of each file for an editor outside the terminal', async () => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'aegean-spec-')));
  await writeFile(join(folder, 'review-notes.md'), '# Review notes\n'); await writeFile(join(folder, 'proposal.md'), 'Synthetic proposal\n');
  const drafted = { id, state: 'spec-drafted', spec: 'a'.repeat(64), specCommit: commit, specification: folder, next: [] };
  const files: string[] = [];
  const pick = (value: string) => (choices: Choice<string>[]) => { files.push(choices.map(choice => `${choice.value}${choice.hint ? `:${choice.hint}` : ''}`).join(' ')); return value; };
  const h = await harness([id, 'more', 'read', pick('paths'), pick(''), 'stop'],
    args => args[0] === 'doctor' ? readiness() : args.length === 1 ? { runs: [{ id, host, state: 'spec-drafted' }] } : args[0] === 'status' ? drafted
      : args[0] === 'review-page' ? reviewResult() : new Error('unexpected'));
  try {
    // The choice comes after the files, so the cursor still starts on the review notes.
    assert.match(files[0]!, /^review-notes\.md .* tasks\.md paths $/);
    // The folder comes first, then each file that the draft contains. A missing file gets no path.
    assert.deepEqual(h.lines.filter(line => line.startsWith('PATH ')), [`PATH ${folder}`, `PATH ${join(folder, 'review-notes.md')}`, `PATH ${join(folder, 'proposal.md')}`]);
    assert.match(h.text(), /No file in this draft: specs\/contract\/spec\.md, allowed-paths\.txt, design\.md, tasks\.md/);
    // An edit outside the guide changes the specification head, and the approval refuses a changed head until the edit is recorded.
    assert.match(h.text(), /After you save the files, select "Record my edits to the specification"\./);
    // A path is not a read file, and the guide runs no command to show the paths.
    assert.ok(!h.lines.some(line => line.startsWith('PAGE '))); assert.ok(!files[1]!.includes(':read'));
    assert.deepEqual(h.commands(), ['doctor', 'status', `status --run ${id}`, `review-page --run ${id}`, `status --run ${id}`]);
  } finally { await h.cleanup(); await rm(folder, { recursive: true, force: true }); }
});

test('an interrupted command stops the guide with the interruption result', async () => {
  const controller = new AbortController();
  const h = await harness([id, 'more', 'record'], args => {
    if (args[0] === 'doctor') return readiness({ fullWorkflowReady: true });
    if (args[0] === 'resume') { controller.abort(); return new Error('interrupted before external effect'); }
    if (args[0] === 'review-page') return reviewResult();
    return args.length === 1 ? { runs: [{ id, host, state: 'spec-drafted' }] } : { id, state: 'spec-drafted', spec: 'a'.repeat(64), specCommit: commit, next: [] };
  }, { signal: controller.signal });
  try { assert.deepEqual(h.outcome, { run: id, interrupted: true }); assert.equal(h.commands().at(-1), `resume --run ${id}`); assert.match(h.text(), /keeps its state/); }
  finally { await h.cleanup(); }
});

test('a written request stays private; an unchanged template prepares nothing', async () => {
  const respond = (args: string[]) => args[0] === 'doctor' ? readiness() : args[0] === 'status' ? { runs: [] } : args[0] === 'project' ? projectCheck : args[0] === 'prepare' ? { id, reused: true } : new Error('unexpected');
  const empty = await harness(['yes', 'write', 'stop'], respond, { edit: async () => true });
  try { assert.ok(!empty.commands().some(command => command.startsWith('prepare'))); assert.match(empty.text(), /The request has no text/); } finally { await empty.cleanup(); }
  let edited = '';
  const written = await harness(['yes', 'write', 'stop'], (args, calls) => args[0] === 'status' && args.length > 1 ? { id, state: 'requested', next: [] } : respond(calls.at(-1)!),
    { edit: async path => { edited = path; assert.equal(await readFile(path, 'utf8'), REQUEST_TEMPLATE); await writeFile(path, '# Goal\nPrint ok.\n'); return true; } });
  try {
    assert.equal(edited, join(written.state, 'requests', (await readdir(join(written.state, 'requests')))[0]!));
    assert.equal((await stat(edited)).mode & 0o077, 0); assert.equal((await stat(join(written.state, 'requests'))).mode & 0o077, 0);
    assert.ok(written.commands().includes(`prepare --request ${edited}`)); assert.match(written.text(), /is the existing run for this request/);
  } finally { await written.cleanup(); }
});

test('an editor that saves the unchanged request template with CRLF prepares nothing', async () => {
  let saved = '';
  const crlf = REQUEST_TEMPLATE.replaceAll('\n', '\r\n');
  const h = await harness(['yes', 'write', 'stop'], savedResponse, { edit: async path => {
    saved = path;
    assert.equal(await readFile(path, 'utf8'), REQUEST_TEMPLATE);
    await writeFile(path, crlf);
    return true;
  } });
  try {
    assert.deepEqual(h.calls, [['doctor'], ['status'], ['project', 'check']]);
    assert.match(h.text(), /The request has no text/);
    assert.equal(await readFile(saved, 'utf8'), crlf);
    assert.equal(h.questions.filter(q => q === 'Where is the request?').length, 2);
    assert.deepEqual(h.outcome, { interrupted: false });
  } finally { await h.cleanup(); }
});

const definition = 'def-00000000-0000-4000-8000-000000000000';
const briefs = ['# Print ok\n\n## Goal\n\nPrint ok.\n', '# Print ok, corrected\n\n## Goal\n\nPrint ok on stdout.\n'];
/** A synthetic `define` command set. It checks that operator text arrives as a private file, never as an argument. */
function defineRespond(options: { questionsFail?: boolean } = {}) {
  const inputs: { name: string; text: string }[] = [];
  const file = (args: string[], flag: string) => {
    const path = args[args.indexOf(flag) + 1]!;
    assert.equal(statSync(path).mode & 0o777, 0o600); inputs.push({ name: flag, text: readFileSync(path, 'utf8') });
    return path;
  };
  const respond = (args: string[]) => {
    if (args[0] === 'doctor') return readiness();
    if (args[0] === 'status') return args.length > 1 ? { id, state: 'requested', next: [] } : { runs: [] };
    if (args[0] === 'project') return projectCheck;
    if (args[0] === 'prepare') {
      assert.deepEqual(args.slice(3), ['--expect-digest', digest(briefs[1]!), '--expect-base', projectCheck.base]);
      return { id, reused: false };
    }
    if (args[0] !== 'define') return new Error('unexpected');
    switch (args[1]) {
      case 'start': file(args, '--idea'); return { id: definition, base: projectCheck.base, expiresAt: '2026-12-08T20:00:00.000Z', maxModelCalls: 3 };
      case 'questions': return options.questionsFail ? new Error('the questions call did not finish (failed), so this idea has ended. Start a new idea')
        : { id: definition, questions: [{ question: 'Which output?', recommendation: 'ok', reason: 'The verifier compares stdout.' }] };
      case 'brief': file(args, '--answers'); return { id: definition, revision: 1, brief: briefs[0], digest: digest(briefs[0]!), base: projectCheck.base };
      case 'revise': file(args, '--correction'); return { id: definition, revision: 2, brief: briefs[1], digest: digest(briefs[1]!), base: projectCheck.base };
      case 'accept':
        assert.deepEqual(args.slice(2), ['--definition', definition, '--revision', '2', '--digest', digest(briefs[1]!)]);
        return { id: definition, revision: 2, request: `/state/requests/idea-${definition}-r2.md`, digest: digest(briefs[1]!), base: projectCheck.base };
      default: return new Error('unexpected');
    }
  };
  return { respond, inputs };
}

test('a changed preview returns to project review before another definition can start', async () => {
  for (const continueIdea of [false, true]) {
    const fresh = { ...projectCheck, base: 'c'.repeat(40), agentContext: { ...projectCheck.agentContext, digest: 'd'.repeat(64),
      files: [{ path: 'guide.ts', bytes: 20, required: true }] } };
    let checks = 0, confirmed = false;
    const choices: Parameters<typeof scripted>[0] = ['yes', 'idea', 'Print ok.', () => {
      assert.equal(checks, 2); confirmed = continueIdea; return continueIdea ? 'yes' : 'stop';
    }];
    if (continueIdea) choices.push('idea', 'Print ok.', 'stop');
    const h = await harness(choices, args => {
      if (args[0] === 'doctor') return readiness();
      if (args[0] === 'status') return { runs: [] };
      if (args[0] === 'project') return ++checks === 1 ? projectCheck : fresh;
      if (args[1] === 'start') {
        if (args.at(-1) === projectCheck.agentContext.digest) return new ProjectPreviewChanged();
        assert.equal(confirmed, true); assert.equal(args.at(-1), fresh.agentContext.digest);
        return { id: definition };
      }
      assert.equal(confirmed, true); assert.equal(args[1], 'questions');
      return new Error('synthetic provider unavailable');
    });
    try {
      const expected = ['doctor', 'status', 'project check', 'define start', 'project check'];
      if (continueIdea) expected.push('define start', 'define questions');
      assert.deepEqual(h.calls.map(args => args.slice(0, 2).join(' ')), expected);
      assert.match(h.text(), /guide\.ts  20 bytes/);
      assert.equal(h.questions.filter(question => question === 'Is this the correct project and file list?').length, 2);
      assert.deepEqual(await readdir(join(h.state, 'ideas')), []);
      assert.deepEqual(h.unused, []);
    } finally { await h.cleanup(); }
  }
});

test('"Describe your idea" asks each question, shows the brief exactly and prepares the approved request', async () => {
  const d = defineRespond();
  let offered: string[] = [];
  const h = await harness(['yes', 'idea', 'Make the CLI print ok.', 'accept', 'correct', 'Use stdout only.',
    choices => { offered = values(choices); return 'approve'; }, 'prepare', 'stop'], d.respond);
  try {
    assert.deepEqual(h.commands().filter(line => /^(define|prepare)/.test(line)).map(line => line.replace(/ \/\S+ideas\/\S+/, ' FILE')), [
      `define start --idea FILE --expect-context ${projectCheck.agentContext.digest}`, `define questions --definition ${definition}`, `define brief --definition ${definition} --answers FILE`,
      `define revise --definition ${definition} --correction FILE`, `define accept --definition ${definition} --revision 2 --digest ${digest(briefs[1]!)}`,
      `prepare --request /state/requests/idea-${definition}-r2.md --expect-digest ${digest(briefs[1]!)} --expect-base ${projectCheck.base}`,
    ]);
    assert.deepEqual(d.inputs.map(input => input.text), ['Make the CLI print ok.', JSON.stringify({ schemaVersion: 1, answers: [{ answer: 'ok', recommended: true }] }), 'Use stdout only.']);
    // One correction only: the second brief offers no second redraft.
    assert.deepEqual(offered, ['approve', 'stop']);
    assert.ok(h.lines.includes(`VERBATIM ${briefs[0]}`) && h.lines.includes(`VERBATIM ${briefs[1]}`));
    assert.ok(h.lines.includes('Which output?') && h.lines.includes('Recommended: ok') && h.lines.includes('Why: The verifier compares stdout.'));
    assert.deepEqual(await readdir(join(h.state, 'ideas')), []);
    assert.equal((await stat(join(h.state, 'ideas'))).mode & 0o777, 0o700);
    assert.equal(h.unused.length, 0);
  } finally { await h.cleanup(); }
});

test('an interrupted guide stops before it displays a completed brief for approval', async () => {
  const controller = new AbortController(), d = defineRespond();
  const h = await harness(['yes', 'idea', 'Print ok.', 'accept'], args => {
    const result = d.respond(args);
    if (args[0] === 'define' && args[1] === 'brief') controller.abort();
    return result;
  }, { signal: controller.signal });
  try {
    assert.deepEqual(h.outcome, { interrupted: true });
    assert.equal(h.calls.at(-1)?.[1], 'brief');
    assert.ok(!h.questions.includes('Do you approve this brief?'));
    assert.ok(!h.text().includes('VERBATIM'));
  } finally { await h.cleanup(); }
});

test('an ended idea returns to the request step, and a saved request can wait', async () => {
  const failed = defineRespond({ questionsFail: true });
  const h = await harness(['yes', 'idea', 'Print ok.', 'stop'], failed.respond);
  try {
    assert.ok(h.text().includes('so this idea has ended') && h.text().includes('The guide does not continue this idea'));
    assert.deepEqual(h.questions.filter(question => question === 'Where is the request?').length, 2);
    assert.ok(!h.commands().some(line => line.startsWith('prepare')));
  } finally { await h.cleanup(); }
  const saved = defineRespond();
  const later = await harness(['yes', 'idea', 'Print ok.', 'own', 'Print OK', 'approve', 'stop'], args => {
    // Without a correction, revision 1 is accepted.
    if (args[1] === 'accept') return { id: definition, revision: 1, request: `/state/requests/idea-${definition}-r1.md`, digest: digest(briefs[0]!), base: projectCheck.base };
    return saved.respond(args);
  });
  try {
    assert.ok(later.commands().includes(`define accept --definition ${definition} --revision 1 --digest ${digest(briefs[0]!)}`));
    assert.equal(saved.inputs[1]!.text, JSON.stringify({ schemaVersion: 1, answers: [{ answer: 'Print OK', recommended: false }] }));
    assert.ok(!later.commands().some(line => line.startsWith('prepare')));
    assert.ok(later.text().includes(`The request is saved: /state/requests/idea-${definition}-r1.md`));
  } finally { await later.cleanup(); }
});

test('a failed prepare from an approved idea rechecks the project before the saved brief can start a run', async () => {
  const original = projectCheck.base, changed = 'c'.repeat(40), brief = briefs[0]!;
  const definitionCommands = defineRespond();
  let base = original, path = '';
  const h = await harness([
    'yes', 'idea', 'Print ok.', 'accept', 'approve',
    () => { base = changed; return 'prepare'; },
    (_choices, lines) => { assert.ok(lines.includes(`fixture/project at revision ${changed.slice(0, 12)}`)); return 'yes'; },
    choices => { assert.ok(choices.some(choice => choice.value === path)); return path; },
    (_choices, lines) => { const page = lines.indexOf('PAGE Saved request'); assert.notEqual(page, -1); assert.equal(lines[page + 1], brief); return 'prepare'; },
    'stop',
  ], args => {
    if (args[0] === 'project') return { ...projectCheck, base };
    if (args[0] === 'define' && args[1] === 'accept') {
      assert.deepEqual(args.slice(2), ['--definition', definition, '--revision', '1', '--digest', digest(brief)]);
      return writeFile(path, brief).then(() => ({ request: path }));
    }
    if (args[0] === 'prepare') return args.at(-1) === base ? { id, reused: false } : new Error('the project base changed after review');
    return definitionCommands.respond(args);
  }, { setup: async state => { const folder = join(state, 'requests'); await mkdir(folder, { mode: 0o700 }); path = join(folder, `idea-${definition}-r1.md`); } });
  try {
    const guarded = (revision: string) => ['prepare', '--request', path, '--expect-digest', digest(brief), '--expect-base', revision];
    assert.deepEqual(h.calls.slice(h.calls.findIndex(args => args[0] === 'prepare')), [guarded(original), ['project', 'check'], guarded(changed), ['status', '--run', id]]);
    assert.equal(h.questions.filter(q => q === 'Is this the correct project and file list?').length, 2);
    assert.deepEqual(h.outcome, { run: id, interrupted: false });
  } finally { await h.cleanup(); }
});

test('the guide offers saved requests, newest first, by their title', async () => {
  const respond = (args: string[]) => args[0] === 'doctor' ? readiness() : args[0] === 'status' ? (args.length > 1 ? { id, state: 'requested', next: [] } : { runs: [] }) : args[0] === 'project' ? projectCheck : args[0] === 'prepare' ? { id, reused: false } : new Error('unexpected');
  const setup = async (state: string) => {
    const folder = join(state, 'requests'); await mkdir(folder, { mode: 0o700 });
    await writeFile(join(folder, 'old.md'), '# Request: the old slice\n\n# Goal\nOld.\n'); await utimes(join(folder, 'old.md'), 1000, 1000);
    await writeFile(join(folder, 'new.md'), '# Goal\nNew.\n'); await utimes(join(folder, 'new.md'), 2000, 2000);
    await writeFile(join(folder, 'empty.md'), REQUEST_TEMPLATE);
    await writeFile(join(folder, 'crlf-template.md'), REQUEST_TEMPLATE.replaceAll('\n', '\r\n'));
    await writeFile(join(folder, 'notes.txt'), 'not a request');
    await symlink(join(folder, 'old.md'), join(folder, 'link.md'));
  };
  let offered: Choice<string>[] = [];
  const h = await harness(['yes', choices => { offered = choices; return choices[2]!.value; }, 'prepare', 'stop'], respond, { setup });
  try {
    const folder = join(h.state, 'requests');
    // "Describe your idea" is the first choice; the saved requests follow it.
    assert.deepEqual(values(offered), ['idea', join(folder, 'new.md'), join(folder, 'old.md'), 'file', 'write', 'stop']);
    assert.deepEqual(offered.slice(1, 3).map(choice => choice.label), ['Review new.md', 'Review the old slice']);
    assert.deepEqual(offered.find(choice => choice.value === 'file')?.label, 'Use another request file');
    const path = join(folder, 'old.md');
    assert.deepEqual(h.calls.find(args => args[0] === 'prepare'), ['prepare', '--request', path, '--expect-digest', digest(await readFile(path)), '--expect-base', projectCheck.base]);
    assert.ok(!h.questions.includes('Path of the request file'));
  } finally { await h.cleanup(); }
});

const producedRequest = renderBrief(
  { title: 'Print an example', goal: 'Print the chosen line.', limits: ['Use one line.'], tests: ['Check the output.'], outOfScope: ['A second command.'] },
  [{ question: 'Which line?', recommendation: 'OK', reason: 'The fixture expects it.' }], [{ answer: 'OK', recommended: true }],
  'Preserve two spaces between the words.',
);
const savedSource = (choices: Choice<string>[]) => choices.find(choice => choice.value.endsWith('/saved.md'))!.value;
async function seedSavedRequest(state: string) {
  const folder = join(state, 'requests');
  await mkdir(folder, { mode: 0o700 });
  await writeFile(join(folder, 'saved.md'), producedRequest);
}
function savedResponse(args: string[]) {
  switch (args[0]) {
    case 'doctor': return readiness();
    case 'status': return args.length === 1 ? { runs: [] } : { id, state: 'requested', next: [] };
    case 'project': return projectCheck;
    case 'prepare': return { id, reused: false };
    default: return new Error(`unexpected command ${args.join(' ')}`);
  }
}

test('a saved brief shows every section from the definition producer before the prepare decision', async () => {
  const h = await harness(['yes', savedSource, (choices, lines, initial) => {
    const page = lines.indexOf('PAGE Saved request');
    assert.notEqual(page, -1); assert.equal(lines[page + 1], producedRequest);
    assert.deepEqual(values(choices), ['stop', 'prepare', 'back']); assert.equal(initial, 'stop');
    const explanation = lines.slice(page + 2).join(' ');
    assert.match(explanation, /reserv|creat/i); assert.match(explanation, /reus|existing/i);
    assert.match(explanation, /model call/i); assert.match(explanation, /authoris/i);
    assert.match(explanation, /draft|Scout/i);
    return 'prepare';
  }, 'stop'], savedResponse, { setup: seedSavedRequest });
  try {
    assert.deepEqual(h.calls, [['doctor'], ['status'], ['project', 'check'],
      ['prepare', '--request', join(h.state, 'requests', 'saved.md'), '--expect-digest', digest(producedRequest), '--expect-base', projectCheck.base], ['status', '--run', id]]);
    assert.deepEqual(h.outcome, { run: id, interrupted: false });
  } finally { await h.cleanup(); }
});

test('stop, back and interruption leave a reviewed saved file alone', async () => {
  for (const action of ['stop', 'back', 'interrupt']) {
    const controller = new AbortController();
    const h = await harness(['yes', savedSource, (choices, lines) => {
      assert.deepEqual(values(choices), ['stop', 'prepare', 'back']); assert.ok(lines.includes(producedRequest));
      if (action === 'interrupt') { controller.abort(); return 'prepare'; }
      return action;
    }, ...(action === 'back' ? ['stop'] : [])], savedResponse, { setup: seedSavedRequest, signal: controller.signal });
    try {
      assert.deepEqual(h.calls, [['doctor'], ['status'], ['project', 'check']]);
      assert.equal(h.questions.filter(q => q === 'Where is the request?').length, action === 'back' ? 2 : 1);
      assert.deepEqual(h.outcome, { interrupted: action === 'interrupt' });
      assert.equal(await readFile(join(h.state, 'requests', 'saved.md'), 'utf8'), producedRequest);
    } finally { await h.cleanup(); }
  }
});

test('saved preparation checks the bytes read after selection and rechecks the project and request after any failure', async () => {
  const firstText = '\uFEFF# Saved\r\n\r\n\tTwo  words 👩‍💻\r\n', secondText = 'Fresh request.\n', nextBase = 'c'.repeat(40);
  let path = '', base = projectCheck.base, busy = true;
  const h = await harness([
    'yes', async choices => { path = savedSource(choices); await writeFile(path, firstText); return path; },
    async (_choices, lines) => { assert.ok(lines.includes(firstText)); await writeFile(path, secondText); return 'prepare'; },
    'yes', savedSource, (_choices, lines) => { assert.ok(lines.includes(secondText)); base = nextBase; return 'prepare'; },
    'yes', savedSource, 'prepare',
    'yes', savedSource, 'prepare', 'stop',
  ], args => {
    if (args[0] === 'project') return { ...projectCheck, base };
    if (args[0] === 'prepare') {
      if (args[4] !== digest(readFileSync(path))) return new Error('the request file changed after review');
      if (args[6] !== base) return new Error('the project base changed after review');
      if (busy) { busy = false; return new Error('repository permit active for another run'); }
    }
    return savedResponse(args);
  }, { setup: seedSavedRequest });
  try {
    const attempt = (text: string, sha: string) => [['project', 'check'], ['prepare', '--request', path, '--expect-digest', digest(text), '--expect-base', sha]];
    assert.deepEqual(h.calls, [['doctor'], ['status'], ...attempt(firstText, projectCheck.base), ...attempt(secondText, projectCheck.base),
      ...attempt(secondText, nextBase), ...attempt(secondText, nextBase), ['status', '--run', id]]);
    assert.equal(h.questions.filter(q => q === 'Is this the correct project and file list?').length, 4);
    const pages = h.lines.flatMap((line, n) => line === 'PAGE Saved request' ? [h.lines[n + 1]] : []);
    assert.deepEqual(pages, [firstText, secondText, secondText, secondText]);
    assert.deepEqual(h.outcome, { run: id, interrupted: false });
  } finally { await h.cleanup(); }
});

test('an unreadable or unsafe saved file returns to the request choices without showing or preparing it', async () => {
  const invalid: { content: Buffer | undefined; reason: string }[] = [
    { content: Buffer.from([0xff]), reason: 'the request file is not valid UTF-8' },
    { content: Buffer.alloc(60_001, 65), reason: 'saved request exceeds bounded file size (60000 bytes)' },
    { content: Buffer.from(' \r\n\t'), reason: 'the request has no text' },
    { content: Buffer.from(REQUEST_TEMPLATE.replaceAll('\n', '\r\n')), reason: 'the request has no text' },
    ...['\r', '\u001b', '\u0000', '\u0085', '\u202e', '\u2066', '\u2028', '\u2029', '\ufeff'].map(character => ({
      content: Buffer.from(`before${character}after`), reason: 'the request contains a character that cannot be shown safely',
    })),
    { content: undefined, reason: 'ENOENT' },
  ];
  for (const { content, reason } of invalid) {
    const h = await harness(['yes', async choices => {
      const path = savedSource(choices);
      if (content) await writeFile(path, content); else await rm(path);
      return path;
    }, 'stop'], savedResponse, { setup: seedSavedRequest });
    try {
      assert.deepEqual(h.calls, [['doctor'], ['status'], ['project', 'check']]);
      assert.equal(h.questions.filter(q => q === 'Where is the request?').length, 2);
      assert.ok(!h.lines.includes('PAGE Saved request'));
      const failures = h.lines.filter(line => line.startsWith('FAILED '));
      assert.equal(failures.length, 1);
      assert.ok(failures[0]!.startsWith(`FAILED Cannot review the saved request. ${reason}`), failures[0]!);
    } finally { await h.cleanup(); }
  }
});

test('review checks the private requests folder again after selection', async () => {
  let folder = '';
  const h = await harness(['yes', async choices => {
    const path = savedSource(choices);
    const other = `${folder}-other`;
    await mkdir(other, { mode: 0o700 }); await writeFile(join(other, 'saved.md'), 'Outside the original folder.');
    await rename(folder, `${folder}-original`); await symlink(other, folder);
    return path;
  }, 'stop'], savedResponse, { setup: async state => { folder = join(state, 'requests'); await seedSavedRequest(state); } });
  try {
    assert.deepEqual(h.calls, [['doctor'], ['status'], ['project', 'check']]);
    assert.match(h.text(), /FAILED .*saved request/i);
    assert.ok(!h.lines.includes('PAGE Saved request'));
    assert.ok(!h.text().includes('Outside the original folder.'));
  } finally { await h.cleanup(); }
});

test('a linked requests folder is not read', async () => {
  const respond = (args: string[]) => args[0] === 'doctor' ? readiness() : args[0] === 'status' ? { runs: [] } : args[0] === 'project' ? projectCheck : new Error('unexpected');
  const setup = async (state: string) => {
    const elsewhere = join(state, 'elsewhere'); await mkdir(elsewhere, { mode: 0o700 });
    await writeFile(join(elsewhere, 'other.md'), '# Other\n'); await symlink(elsewhere, join(state, 'requests'));
  };
  let offered: Choice<string>[] = [];
  const h = await harness(['yes', choices => { offered = choices; return 'stop'; }], respond, { setup });
  try {
    assert.deepEqual(values(offered), ['idea', 'file', 'write', 'stop']);
    assert.match(h.text(), /The saved requests are not shown: .*never a link/);
  } finally { await h.cleanup(); }
});

test('a request title is its first heading, not a template section', () => {
  assert.equal(requestTitle('# Request: one evidence item\n# Goal\n'), 'one evidence item');
  assert.equal(requestTitle('\n# Goal\nPrint ok.\n'), undefined);
  assert.equal(requestTitle('No heading.'), undefined);
  assert.equal(requestTitle(`# ${'a'.repeat(80)}`)?.length, 60);
});

test('without saved requests the guide asks for a path', async () => {
  let offered: Choice<string>[] = [];
  const h = await harness(['yes', choices => { offered = choices; return 'stop'; }], args => args[0] === 'doctor' ? readiness() : args[0] === 'status' ? { runs: [] } : projectCheck);
  try { assert.deepEqual(values(offered), ['idea', 'file', 'write', 'stop']); assert.equal(offered[1]!.label, 'Use a request file'); } finally { await h.cleanup(); }
});

function terminal(pager: (text: string) => Promise<boolean> = async () => false, env: NodeJS.ProcessEnv = {}, columns = 60, rows = 24) {
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => undefined });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns, rows });
  let written = ''; output.on('data', chunk => { written += chunk; });
  const keys = (text: string) => setImmediate(() => input.write(text));
  return { ui: terminalUi(input, output, pager, env), keys, end: () => input.end(), output, raw: () => written, screen: () => stripVTControlCharacters(written) };
}

test('the terminal shows each path whole on its own line, as a link where the terminal draws links', () => {
  const path = `/state/a folder/${'x'.repeat(80)}.md`, url = 'file:///state/a%20folder/';
  // A path wider than the terminal stays whole, and a space does not break it, so that a copy or a click gets the complete path.
  const plain = terminal(undefined, { TERM_PROGRAM: 'Apple_Terminal' }); plain.ui.paths([path, '/state/b.md']);
  assert.equal(plain.raw(), `  ${path}\n  /state/b.md\n`);
  const linked = terminal(undefined, { TERM_PROGRAM: 'iTerm.app' }); linked.ui.paths([path]);
  assert.ok(linked.raw().includes(`\x1b]8;;${url}${'x'.repeat(80)}.md\x1b\\${path}\x1b]8;;\x1b\\`)); assert.equal(linked.screen(), `  ${path}\n`);
  for (const program of ['vscode', 'WezTerm', 'ghostty']) assert.notEqual(fileLink('/a.md', { TERM_PROGRAM: program }), '/a.md', program);
  assert.notEqual(fileLink('/a.md', { KITTY_WINDOW_ID: '1' }), '/a.md');
  // Over SSH, a file link would name a path on the wrong computer.
  assert.equal(fileLink('/a.md', { TERM_PROGRAM: 'iTerm.app', SSH_CONNECTION: '10.0.0.1 1 10.0.0.2 22' }), '/a.md');
  assert.equal(fileLink('/a.md', {}), '/a.md');
});

test('the saved request pager and terminal fallback preserve paragraph breaks and spacing', async () => {
  const body = '# Example\n\n  Keep  two spaces.\n\tKeep a tab.\nLast line.';
  let paged = '';
  const pager = terminal(async text => { paged = text; return true; });
  await pager.ui.page('Saved request', body);
  assert.ok(paged.includes(body));
  const fallback = terminal();
  fallback.keys('\r');
  await fallback.ui.page('Saved request', body);
  assert.ok(fallback.screen().includes(body)); assert.match(fallback.screen(), /End of Saved request/);
});

test('long text breaks at spaces with the list indent; a pager shows a file, and without one the file waits for an answer', async () => {
  assert.equal(wrap('  - one two three four', 12), '  - one two\n    three\n    four'); assert.equal(wrap('short\n\n1. a b', 80), 'short\n\n1. a b');
  assert.equal(wrap('/a/very/long/path/that/has/no/space next', 10), '/a/very/long/path/that/has/no/space\nnext'); assert.equal(wrap(`${' '.repeat(8)}a b c`, 10), `${' '.repeat(8)}a b c`); assert.equal(wrap('$ aegean status --run ID', 10), '$ aegean status --run ID');
  assert.equal(wrap('see a=[one,two,three] now', 10), 'see\na=[one,\ntwo,three]\nnow', 'a list without spaces that is too long breaks after a comma');
  assert.equal(wrap('a,b c', 3), 'a,b\nc', 'a word that fits keeps its commas on one line');
  const long = `- ${'word '.repeat(30).trim()}`;
  const t = terminal(); t.ui.warn(long); t.ui.say(long);
  for (const line of t.screen().split('\n')) assert.ok(line.length <= 59, line);
  assert.match(t.screen(), /! - word[^\n]*\n {4}word/); assert.match(t.screen(), /\n- word[^\n]*\n {2}word/);
  // The fallback prints the file and then waits. The menu of the guide cannot replace the text before the answer.
  let answered = false; t.keys('\r');
  await t.ui.page('proposal.md', long).then(() => { answered = true; });
  assert.ok(answered); assert.match(t.screen(), /proposal\.md\n\n- word[\s\S]*End of proposal\.md/);
  let paged = ''; const p = terminal(async text => { paged = text; return true; });
  await p.ui.page('design.md', long);
  assert.match(paged, /^design\.md {2}\(Space: next page, q: close\)\n\n- word/); for (const line of paged.split('\n')) assert.ok(line.length <= 59, line);
  assert.match(p.screen(), /✔ Read design\.md/); assert.ok(!p.screen().includes('- word'));
  assert.equal(await openPager('text', { PAGER: '/bin/cat >/dev/null' }), true); assert.equal(await openPager('text', { PAGER: 'exit 3' }), false);
  assert.equal(await openPager('x'.repeat(500_000), { PAGER: '/usr/bin/true' }), true);
  p.keys('\r'); assert.equal(await p.ui.select('Which?', [{ value: 'a', label: 'First' }, { value: 'b', label: 'Second' }], 'b'), 'b');
});

test('the terminal selects with arrow keys or a number, applies defaults and stops on Ctrl-C', async () => {
  const choices = [{ value: 'a', label: 'First' }, { value: 'b', label: 'Second', hint: 'a hint' }, { value: 'c', label: 'Third' }];
  const t = terminal();
  t.keys('\x1b[B\r'); assert.equal(await t.ui.select('Which?', choices), 'b');
  t.keys('\x1b[A\r'); assert.equal(await t.ui.select('Which?', choices), 'c');
  for (const columns of [40, 80]) {
    const menu = terminal(undefined, {}, columns);
    menu.keys('j\r'); assert.equal(await menu.ui.select('Which?', choices), 'b');
    menu.keys('k\r'); assert.equal(await menu.ui.select('Which?', choices), 'c');
  }
  t.keys('3'); t.keys('9'); t.keys('\r'); assert.equal(await t.ui.select('Which?', choices), 'c');
  assert.match(t.screen(), /2\. Second {2}\(a hint\)/); assert.match(t.screen(), /✔ Which\? Second/);
  t.keys('\r'); assert.equal(await t.ui.text('Calls', { initial: '12' }), '12');
  t.keys('x\r'); t.keys('7\r'); assert.equal(await t.ui.text('Calls', { validate: value => /^\d+$/.test(value) ? undefined : 'Give a whole number.' }), '7');
  assert.match(t.screen(), /Give a whole number\./);
  t.keys('\x03'); await assert.rejects(t.ui.select('Which?', choices), (error: unknown) => error instanceof GuideStop && error.interrupted);
  t.keys('\x03'); await assert.rejects(t.ui.text('Path'), (error: unknown) => error instanceof GuideStop && error.interrupted);
  assert.equal(await t.ui.task('Work', async () => 5), 5); await assert.rejects(t.ui.task('Work', async () => { throw new Error('failed'); }), /failed/);
  assert.match(t.screen(), /✔ Work/); assert.match(t.screen(), /✖ Work/);
});

test('a narrow menu shows the full question, choices, controls and selected answer', async () => {
  const t = terminal(undefined, {}, 40);
  const question = 'Is this the correct project and file list?';
  const label = 'Continue with this project and the listed files';
  const hint = 'you can review the list again before you decide';
  const choices = [{ value: 'yes', label, hint }, { value: 'stop', label: 'Stop here' }];
  const selection = t.ui.select(question, choices, 'stop');
  const frame = t.screen();
  // The rows wrap at 40 columns but fit on the screen, so the menu keeps its highlight.
  assert.ok(frame.includes('\u276F 2. Stop here'));
  // Capture the menu before the first key. The final answer cannot satisfy these checks.
  t.keys('\x1b[A\r');
  assert.equal(await selection, 'yes');
  for (const text of [question, label, hint, 'Enter to select', 'Ctrl-C to stop']) assert.ok(frame.includes(text), text);
  assert.ok(t.screen().split('✔').at(-1)!.replace(/\s+/g, ' ').includes(`${question} ${label}`));
  // Each redraw and the close erase exactly the 8 physical rows of the frame: 2 + 3 + 1 + 2.
  assert.deepEqual([...t.raw().matchAll(/\x1b\[(\d+)A/g)].map(match => Number(match[1])), [8, 8]);
  const cancelled = t.ui.select(question, choices);
  t.keys('\x03');
  await assert.rejects(cancelled, (error: unknown) => error instanceof GuideStop && error.interrupted);
});

test('a long task label leaves room for elapsed time in a narrow terminal', async () => {
  const label = 'Claude reads the project and writes the questions';
  for (const columns of [40, 15, 5, 3, 1]) {
    const t = terminal(undefined, {}, columns);
    await t.ui.task(label, async () => {
      const frame = t.screen().trim();
      assert.ok(frame.length <= Math.max(1, columns - 1), `frame at ${columns} columns: ${frame}`);
      if (columns >= 40) assert.match(frame, /^⠋ Claude /);
      if (columns >= 5) assert.match(frame, /0 s$/);
      else assert.ok(frame.length > 0);
    });
    assert.ok(t.screen().includes(label), 'the completion line retains the full task label');
  }
});

test('menu redraws erase only their own rows, including on cancellation or input end', async () => {
  const choices = [{ value: 'a', label: 'First' }, { value: 'b', label: 'Second' }];
  const complete = '✔ Which? Second\n';
  const title = '? Which?\n  1. First\n';
  for (const [columns, expected] of [
    // The terminal wraps the controls row at 40 columns. The menu still draws its highlight.
    [40, title + '❯ 2. Second\n  Up/Down or a number to move. Enter to select. Ctrl-C to stop.\n' + complete],
    [80, title + '❯ 2. Second\n  Up/Down or a number to move. Enter to select. Ctrl-C to stop.\n' + complete],
  ] as const) {
    const t = terminal(undefined, {}, columns);
    t.keys('\r');
    assert.equal(await t.ui.select('Which?', choices, 'b'), 'b');
    assert.equal(t.screen(), expected);
  }
  // The erased rows equal the physical rows of the frame: at 40 columns the controls row takes 2. A short screen falls back.
  for (const [columns, rows, expectedRows] of [[80, 24, 4], [40, 24, 5], [80, 3, 1], [40, 5, 1]] as const) {
    for (const ending of ['enter', 'interrupt', 'end']) {
      const t = terminal(undefined, {}, columns, rows);
      t.ui.verbatim('Text above the menu');
      const selection = t.ui.select('Which?', choices, 'b');
      t.keys('kj1\x1b[B');
      if (ending === 'enter') { t.keys('\r'); assert.equal(await selection, 'b'); }
      else {
        if (ending === 'end') setImmediate(t.end);
        else t.keys('\x03');
        await assert.rejects(selection, GuideStop);
      }
      const moves = [...t.raw().matchAll(/\x1b\[(\d+)A/g)].map(match => Number(match[1]));
      assert.deepEqual(moves, Array(5).fill(expectedRows), `${columns} columns, ${rows} rows, ${ending}`);
    }
  }
});

test('long paths and wide characters stay visible; a resize preserves the earlier frame', async () => {
  const t = terminal(undefined, {}, 80);
  const options = [{ value: 'a', label: 'First' }, { value: 'b', label: 'Second' }];
  const wide = t.ui.select('Which?', options);
  assert.ok(t.screen().includes('❯ 1. First'), 'the wide menu starts with the moving highlight');
  const beforeResize = t.screen().length;
  t.output.columns = 40;
  t.keys('2\r');
  assert.equal(await wide, 'b');
  assert.ok(!t.raw().includes('\x1b[4A'), 'the narrow screen cannot erase the previous wide frame');
  assert.match(t.screen().slice(beforeResize), /^\? Which\?\n  1\. First\n  2\. Second\n[\s\S]*Current choice 2\n✔ Which\? Second\n$/);

  // Five physical rows do not fit on a screen of four rows, so this menu starts in scrollback mode.
  const narrow = terminal(undefined, {}, 40, 4);
  const resized = narrow.ui.select('Which?', options, 'b');
  const beforeKey = narrow.raw().length;
  narrow.output.columns = 38;
  narrow.keys('1\r');
  assert.equal(await resized, 'a');
  const firstUpdate = narrow.raw().slice(beforeKey).split('\n')[0]!;
  assert.equal(stripVTControlCharacters(firstUpdate), 'Current choice 1');
  assert.doesNotMatch(firstUpdate, /\x1b\[\d+A/, 'a resize leaves the earlier list and indicator in scrollback');
  assert.ok(narrow.screen().endsWith('✔ Which? First\n'));

  const path = '/' + 'x'.repeat(90);
  const unicode = '界'.repeat(35);
  // A long ASCII path wraps to 2 rows in a compact frame of 4 rows. A wide character has no certain column count, so it falls back.
  for (const [label, erased] of [[path, 4], [unicode, 1]] as const) {
    const term = terminal(undefined, {}, 80);
    const choice = term.ui.select('Which?', [{ value: 'a', label }]);
    assert.ok(term.screen().includes(label));
    term.keys('\r');
    await choice;
    assert.deepEqual([...term.raw().matchAll(/\x1b\[(\d+)A/g)].map(m => Number(m[1])), [erased]);
  }
  // A row of exactly the terminal width has no certain cursor position after it, so the menu falls back.
  const exact = terminal(undefined, {}, 40);
  const edge = exact.ui.select('Which?', [{ value: 'a', label: 'x'.repeat(40 - 5) }]);
  exact.keys('\r'); await edge;
  assert.ok(exact.screen().includes('Current choice 1'));
  for (const [question, hint] of [['Résumé?', 'short'], ['Which?', '例']] as const) {
    const term = terminal(undefined, {}, 80);
    const choice = term.ui.select(question, [{ value: 'a', label: 'One', hint }]);
    assert.ok(term.screen().endsWith('Current choice 1\n'));
    term.keys('\r');
    await choice;
  }
});

test('the spinner draws each frame in one write with the cursor hidden and always shows the cursor again', async context => {
  context.mock.timers.enable({ apis: ['setInterval'] });
  const SHOW = '\x1b[?25h', HIDE = '\x1b[?25l', before = process.listenerCount('exit');
  for (const fails of [false, true]) {
    const output = Object.assign(new PassThrough(), { isTTY: true, columns: 60 }), writes: string[] = [];
    output.write = ((chunk: unknown) => { writes.push(String(chunk)); return true; }) as typeof output.write;
    const ui = terminalUi(Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => undefined }), output);
    let settle!: () => void;
    const work = new Promise<void>((resolve, reject) => { settle = () => fails ? reject(new Error('failed')) : resolve(); });
    const done = ui.task('Work', () => work);
    context.mock.timers.tick(120 * 3);
    assert.equal(writes.length, 4, 'one write for each frame');
    for (const frame of writes) { assert.ok(frame.startsWith(`${HIDE}\r`), JSON.stringify(frame)); assert.match(frame, /^\x1b\[\?25l\r[⠋⠙⠹⠸] Work \d+ s\x1b\[K$/); }
    ui.note('A message.');
    assert.match(stripVTControlCharacters(writes.join('')), /A message\.\n/);
    // A process exit during the work shows the cursor again.
    assert.equal(process.listenerCount('exit'), before + 1);
    (process.listeners('exit').at(-1) as () => void)(); assert.equal(writes.at(-1), SHOW);
    settle();
    if (fails) await assert.rejects(done, /failed/); else await done;
    assert.ok(writes.join('').lastIndexOf(SHOW) > writes.join('').lastIndexOf(HIDE));
    assert.equal(process.listenerCount('exit'), before);
    const count = writes.length; context.mock.timers.tick(1200); assert.equal(writes.length, count, 'no frame after the end');
  }
});

test('the banner shows the mark in the colours that the terminal supports and fits the width', () => {
  const stream = (depth?: number) => Object.assign(new PassThrough(), { isTTY: true, ...(depth ? { getColorDepth: () => depth } : {}) });
  const plain = brandLines(59, stream(1));
  assert.equal(colourDepth(stream(1)), 1); assert.equal(colourDepth(stream(24)), 24);
  assert.equal(plain.join('\n'), stripVTControlCharacters(plain.join('\n')), 'no escape code without colour');
  assert.ok(plain.length > 5); assert.equal(plain.at(-1)!.trim(), WORDMARK); for (const line of plain) assert.ok(line.length <= 59, line);
  const full = brandLines(59, stream(24)).join('\n');
  assert.match(full, /\x1b\[38;2;240;140;72m/); assert.equal(stripVTControlCharacters(full), plain.join('\n'));
  assert.match(brandLines(59, stream(8)).join('\n'), /\x1b\[38;5;\d+m/);
  // Below the width of the mark, only the wordmark shows. The narrowest terminal gets the short name.
  assert.deepEqual(brandLines(MARK_WIDTH, stream(1)), [`  ${WORDMARK}`]); assert.deepEqual(brandLines(20, stream(1)), ['AEGEAN']);
  const t = terminal(); t.ui.banner('Aegean guide', ['One line.']); t.ui.step('Host'); t.ui.step('x'.repeat(80));
  assert.match(t.screen(), /Λ {3}E {3}G[\s\S]*Aegean guide\nOne line\.\n\nHost ─+\n/);
  for (const line of t.screen().split('\n')) assert.ok(line.length <= 59, line);
});

test('the terminal has no unattended mode and completes paths only from real folders', async () => {
  assert.throws(() => terminalUi(new PassThrough(), Object.assign(new PassThrough(), { isTTY: true })), /interactive terminal/);
  assert.throws(() => terminalUi(Object.assign(new PassThrough(), { isTTY: true }), new PassThrough()), /interactive terminal/);
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'aegean-complete-')));
  try {
    await writeFile(join(dir, 'request.md'), 'x'); await writeFile(join(dir, 'other.md'), 'x');
    assert.deepEqual(completePath(`${dir}/req`), [[`${dir}/request.md`], `${dir}/req`]);
    assert.deepEqual(completePath(`${dir}/`)[0].sort(), [`${dir}/other.md`, `${dir}/request.md`]);
    assert.deepEqual(completePath(`${dir}/absent/x`), [[], `${dir}/absent/x`]);
    assert.equal(await openEditor(join(dir, 'request.md'), {}), false);
    assert.equal(await openEditor(join(dir, 'request.md'), { EDITOR: '/usr/bin/true' }), true);
    await assert.rejects(openEditor(join(dir, 'request.md'), { VISUAL: '/usr/bin/false', EDITOR: '/usr/bin/true' }), /editor stopped/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the guide drives the real commands to a drafted specification; the command itself refuses a pipe', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    const refused = await f.cli(['guide']); assert.equal(refused.code, 1); assert.match(refused.stderr, /interactive terminal/);
    const bare = await f.cli([]); assert.equal(bare.code, 0); assert.match(bare.stdout, /aegean guide/); assert.match(bare.stdout, /prepare --request FILE/);
    assert.deepEqual((await f.ledger()).runs, {});
    const execute = async (args: string[]) => {
      const result = await f.cli(args);
      if (result.code !== 0) throw new Error(JSON.parse(result.stderr.trim().split('\n').at(-1)!).error);
      return JSON.parse(result.stdout);
    };
    const first = scripted(['yes', 'file', join(f.dir, 'request.md'), 'draft', 'more', 'read', 'review-notes.md', '', 'stop']);
    const outcome = await guide({ ui: first.ui, execute, edit: async () => false, state: f.state, signal: new AbortController().signal, now: Date.now });
    const run = await f.current();
    assert.equal(run.state, 'spec-drafted'); assert.deepEqual(outcome, { run: run.id, interrupted: false });
    assert.equal((await f.events()).filter(event => event.role).length, 1);
    assert.match(first.text(), /fixture\/project at revision [a-f0-9]{12}/); assert.match(first.text(), /aegean\.json|app\.cjs/);
    assert.match(first.text(), /Synthetic open question/); assert.match(first.text(), /# Review notes/);
    // A second session finds the unfinished run, makes no model call and leaves the approval to the terminal prompt.
    const second = scripted([run.id, choices => { assert.deepEqual(values(choices), ['browser', 'approve', 'more', 'stop']); return 'approve'; }, 'stop']);
    await guide({ ui: second.ui, execute, edit: async () => false, state: f.state, signal: new AbortController().signal, now: Date.now });
    // The review command reads the warnings from the committed notes; a new session shows them without a model call.
    assert.match(second.text(), /Synthetic open question/); assert.match(second.text(), /The Scout reports 1 open question\. Check each reason\./);
    assert.match(second.text(), /FAILED Human decision requires the operator at an interactive terminal/);
    assert.equal((await f.current()).state, 'spec-drafted'); assert.equal((await f.events()).filter(event => event.role).length, 1);
  } finally { await f.cleanup(); }
});

/** A run at spec-drafted whose status and review answers the test controls. */
function draftedRun(respond: (args: string[]) => unknown, status: () => Record<string, unknown>) {
  return (args: string[]) => {
    if (args[0] === 'doctor') return readiness();
    if (args[0] === 'status') return args.length === 1 ? { runs: [{ id, host, state: 'spec-drafted' }] } : { id, state: 'spec-drafted', spec: 'a'.repeat(64), specification: '/state/spec/', next: [], ...status() };
    return respond(args);
  };
}

test('a revision recorded after the browser opens is shown before the next approval, and the approval names it', async () => {
  const second = 'f'.repeat(40);
  let current = commit, approvals: string[] = [];
  const h = await harness([id, 'browser', 'approve', 'stop'], draftedRun(args => {
    if (args[0] === 'review-page') { const result = reviewResult({ specCommit: current, opened: true }); if (args.includes('--open')) current = second; return result; }
    if (args[0] === 'approve') { approvals.push(args.at(-1)!); return { authorized: true }; }
    return new Error('unexpected');
  }, () => ({ specCommit: current })));
  try {
    const text = h.text();
    assert.ok(text.indexOf('The specification changed after the summary that you saw') > text.indexOf('The review page is open'));
    assert.equal(text.split('Open questions that you must answer:').length, 3, 'each revision gets its complete summary once');
    assert.deepEqual(approvals, [second]);
    assert.deepEqual(h.commands().filter(command => command.startsWith('review-page')), [`review-page --run ${id}`, `review-page --run ${id} --open`, `review-page --run ${id}`]);
  } finally { await h.cleanup(); }
});

test('the guide takes the warnings from the committed summary, not from the worktree notes', async () => {
  const h = await harness([id, 'stop'], draftedRun(args => args[0] === 'review-page' ? reviewResult() : new Error('unexpected'),
    () => ({ specCommit: commit, review: { projectRulesThatLimitedTheRequest: [], openQuestions: [], notCovered: [] } })));
  try { assert.match(h.text(), /Which format\? Recommendation: text\./); assert.match(h.text(), /The Scout reports 1 open question, 1 request need not covered\./); }
  finally { await h.cleanup(); }
});

test('an unverified or foreign pilot record shows limits as unavailable and does not reduce the menu', async () => {
  let offered: string[] = [];
  const h = await harness([id, choices => { offered = values(choices); return 'stop'; }], draftedRun(args => args[0] === 'review-page'
    ? reviewResult({ limits: { kind: 'unavailable', reason: 'The pilot record does not match this run, its decision or this release.' } }) : new Error('unexpected'),
  // The status field holds an expired time from a record that the review could not verify.
  () => ({ specCommit: commit, pilot: { expiresAt: new Date(500).toISOString() } })), { now: 1000 });
  try {
    assert.deepEqual(offered, ['browser', 'approve', 'more', 'stop']);
    assert.ok(!h.text().includes('The pilot authorisation ends in')); assert.ok(!h.text().includes('expired'));
  } finally { await h.cleanup(); }
});

test('a page write failure keeps the summary and Approve; a browser that does not open still gives the path', async () => {
  let written = false;
  const offered: string[][] = [];
  const h = await harness([id, 'browser', choices => { offered.push(values(choices)); return 'browser'; }, choices => { offered.push(values(choices)); return 'stop'; }], draftedRun(args => {
    if (args[0] !== 'review-page') return new Error('unexpected');
    if (!args.includes('--open')) return reviewResult();
    if (!written) { written = true; return reviewResult({ writeError: 'the review folder must be outside the project' }); }
    return reviewResult({ opened: false });
  }, () => ({ specCommit: commit })));
  try {
    assert.match(h.text(), /FAILED Cannot write the review page: the review folder must be outside the project/);
    assert.match(h.text(), /The browser did not open the page\. Open this file in your browser:/);
    assert.deepEqual(h.lines.filter(line => line.startsWith('PATH ')), [`PATH /cache/review/${id}-${commit.slice(0, 12)}.html`]);
    assert.deepEqual(offered, [['browser', 'approve', 'more', 'stop'], ['browser', 'approve', 'more', 'stop']]);
  } finally { await h.cleanup(); }
});

test('a verification failure clears the kept revision and offers only Try again, More choices and Stop', async () => {
  let current = commit, fail = false;
  const offered: string[][] = [];
  const pick = (value: string) => (choices: Choice<string>[]) => { offered.push(values(choices)); return value; };
  const h = await harness([id, pick('more'), 'back', pick('again'), pick('more'), 'back', pick('stop')], draftedRun(args => {
    if (args[0] !== 'review-page') return new Error('unexpected');
    if (fail) { fail = false; return new Error('the committed specification differs from the recorded revision; no page was written'); }
    return reviewResult({ specCommit: current });
  }, () => {
    // After the first menu, another terminal records a revision whose blobs cannot be verified once.
    if (offered.length === 1 && current === commit) { current = 'e'.repeat(40); fail = true; }
    return { specCommit: current };
  }));
  try {
    assert.deepEqual(offered, [['browser', 'approve', 'more', 'stop'], ['again', 'more', 'stop'], ['browser', 'approve', 'more', 'stop'], ['browser', 'approve', 'more', 'stop']]);
    assert.match(h.text(), /FAILED the committed specification differs from the recorded revision/);
    assert.match(h.text(), /The guide shows the specification only after it verifies the recorded revision\./);
    assert.ok(!h.commands().some(command => command.startsWith('approve')));
  } finally { await h.cleanup(); }
});

test('a failed status read after a review keeps the reviewed revision for the approval', async () => {
  let reads = 0; const approvals: string[] = [];
  const h = await harness([id, 'browser', 'again', 'approve', 'stop'], args => {
    if (args[0] === 'doctor') return readiness();
    if (args[0] === 'status' && args.length === 1) return { runs: [{ id, host, state: 'spec-drafted' }] };
    if (args[0] === 'status') return ++reads === 2 ? new Error('control ledger is unavailable') : { id, state: 'spec-drafted', spec: 'a'.repeat(64), specCommit: commit, next: [] };
    if (args[0] === 'review-page') return reviewResult({ opened: true });
    if (args[0] === 'approve') { approvals.push(args.at(-1)!); return { authorized: true }; }
    return new Error('unexpected');
  });
  try {
    assert.deepEqual(approvals, [commit]);
    assert.equal(h.commands().filter(command => command === `review-page --run ${id}`).length, 1, 'the summary is not read again for the same revision');
  } finally { await h.cleanup(); }
});

test('Ctrl-C while the page is written stops the guide; a run keeps its state', async () => {
  const controller = new AbortController();
  const h = await harness([id, 'browser'], draftedRun(args => {
    if (args[0] !== 'review-page') return new Error('unexpected');
    if (args.includes('--open')) { controller.abort(); return new Error('This operation was aborted'); }
    return reviewResult();
  }, () => ({ specCommit: commit })), { signal: controller.signal });
  try { assert.deepEqual(h.outcome, { run: id, interrupted: true }); assert.ok(!h.lines.some(line => line.startsWith('PATH '))); }
  finally { await h.cleanup(); }
});

test('a failed verification in the browser removes Approve until the guide verifies the revision again', async () => {
  const offered: string[][] = []; let reads = 0;
  const pick = (value: string) => (choices: Choice<string>[]) => { offered.push(values(choices)); return value; };
  const h = await harness([id, pick('browser'), pick('again'), pick('stop')], draftedRun(args => {
    if (args[0] !== 'review-page') return new Error('unexpected');
    // The first summary verifies. The page and the next summary cannot verify the revision; the third read can.
    reads++;
    return reads === 1 || reads === 4 ? reviewResult() : new Error('the committed specification differs from the recorded revision; no page was written');
  }, () => ({ specCommit: commit })));
  try {
    assert.deepEqual(offered, [['browser', 'approve', 'more', 'stop'], ['again', 'more', 'stop'], ['browser', 'approve', 'more', 'stop']]);
    assert.match(h.text(), /The guide could not confirm the revision that you saw\./);
    assert.ok(!h.commands().some(command => command.startsWith('approve')));
  } finally { await h.cleanup(); }
});

test('the first verified summary after a failure shows each reason before Approve', async () => {
  let reads = 0; const before: string[] = [];
  const h = await harness([id, 'again', (choices, lines) => { before.push(lines.join('\n')); assert.deepEqual(values(choices), ['browser', 'approve', 'more', 'stop']); return 'stop'; }],
    draftedRun(args => args[0] !== 'review-page' ? new Error('unexpected') : ++reads === 1 ? new Error('cannot read committed specification') : reviewResult(), () => ({ specCommit: commit })));
  try {
    for (const text of ['1 requirement for the test writer. The Builder may change 1 path.', 'Open questions that you must answer:', 'Which format? Recommendation: text.', 'Queue: NOT COVERED, because the request leaves it for later.'])
      assert.ok(before[0]!.includes(text), text);
  } finally { await h.cleanup(); }
});

test('a project with comment approval gets no terminal approval and is told where it approves', async () => {
  let offered: string[] = [];
  const h = await harness([id, choices => { offered = values(choices); return 'stop'; }],
    draftedRun(args => args[0] === 'review-page' ? reviewResult({ approvalMode: 'github-comments' }) : new Error('unexpected'), () => ({ specCommit: commit })));
  try {
    assert.deepEqual(offered, ['browser', 'more', 'stop']);
    assert.match(h.text(), /This project approves the specification by a comment on its pull request, not in the guide\. The description of the draft pull request gives the exact comment\./);
  } finally { await h.cleanup(); }
});

test('a proposal without a useful title states what will be built from its first sentence', async () => {
  const h = await harness([id, 'stop'], draftedRun(args => args[0] === 'review-page' ? reviewResult({ proposal: 'The CLI prints a short report. It has no options.\n' }) : new Error('unexpected'), () => ({ specCommit: commit })));
  try { assert.match(h.text(), /What will be built: The CLI prints a short report\./); } finally { await h.cleanup(); }
});

test('a changed specification digest with the same commit removes the summary and Approve', async () => {
  const offered: string[][] = []; let reads = 0;
  const pick = (value: string) => (choices: Choice<string>[]) => { offered.push(values(choices)); return value; };
  const h = await harness([id, pick('more'), 'back', pick('stop')], draftedRun(args => args[0] === 'review-page' ? reviewResult() : new Error('unexpected'),
    () => ({ specCommit: commit, spec: ++reads === 1 ? 'a'.repeat(64) : 'b'.repeat(64) })));
  try {
    assert.deepEqual(offered, [['browser', 'approve', 'more', 'stop'], ['again', 'more', 'stop']]);
    assert.match(h.text(), /The specification changed after the summary that you saw\./);
  } finally { await h.cleanup(); }
});

test('the page result and a changed pilot record give the guide the newest verified limits', async () => {
  const offered: string[][] = [];
  const pick = (value: string) => (choices: Choice<string>[]) => { offered.push(values(choices)); return value; };
  const valid = { kind: 'pilot' as const, budget: defaultBudget, expiresAt: 2_000_000 }, expired = { kind: 'expired' as const, budget: defaultBudget, expiresAt: 500 };
  // The page reports an expired pilot that the first summary did not have.
  const browser = await harness([id, pick('browser'), pick('stop')], draftedRun(args => args[0] !== 'review-page' ? new Error('unexpected')
    : reviewResult({ limits: args.includes('--open') ? expired : valid }), () => ({ specCommit: commit })), { now: 1000 });
  try { assert.deepEqual(offered.splice(0), [['browser', 'approve', 'more', 'stop'], ['cancel', 'stop']]); } finally { await browser.cleanup(); }
  // A new pilot record makes the guide read the verified limits again.
  let reads = 0, pilotReads = 0;
  const changed = await harness([id, pick('more'), 'back', pick('stop')], draftedRun(args => args[0] !== 'review-page' ? new Error('unexpected')
    : reviewResult({ limits: ++reads === 1 ? valid : expired }), () => ({ specCommit: commit, pilot: { expiresAt: new Date(++pilotReads === 1 ? 2_000_000 : 500).toISOString() } })), { now: 1000 });
  try {
    assert.deepEqual(offered, [['browser', 'approve', 'more', 'stop'], ['cancel', 'stop']]);
    assert.equal(changed.commands().filter(command => command === `review-page --run ${id}`).length, 2);
  } finally { await changed.cleanup(); }
});

test('the guide offers no pilot or draft if it cannot validate a pilot record', async () => {
  const run = { id, host, state:'requested', pilotState:'unavailable' };
  const h = await harness([id], args => args[0] === 'doctor' ? readiness() : args.length === 1 ? { runs:[run] } : run);
  try {
    assert.match(h.text(), /pilot record is unavailable/);
    assert.deepEqual(h.commands(), ['doctor', 'status', 'status --run ' + id]);
  } finally { await h.cleanup(); }
});

test('the guide reports the final state if the pilot becomes unavailable after the list appears', async () => {
  for (const state of ['cancelled', 'archived', 'escalated']) {
    const h = await harness([id], args => args[0] === 'doctor' ? readiness() : args.length === 1
      ? { runs: [{ id, host, state: 'requested' }] } : { id, host, state, pilotState: 'unavailable' });
    try {
      assert.ok(h.text().includes(`This run is ${state}`));
      assert.doesNotMatch(h.text(), /pilot record is unavailable/);
      assert.deepEqual(h.commands(), ['doctor', 'status', 'status --run ' + id]);
    } finally { await h.cleanup(); }
  }
});

test('status retains the completion instructions when a cancelled run has an unreadable pilot', async () => {
  const f = await fixture();
  try {
    const prepared = await f.cli(['prepare', '--request', join(f.dir, 'request.md')]);
    assert.equal(prepared.code, 0, prepared.stderr);
    const run = (await f.current()).id;
    const cancelled = await f.cli(['cancel', '--run', run]);
    assert.equal(cancelled.code, 0, cancelled.stderr);
    await writeFile(join(f.state, 'runs', run, 'pilot.json'), '{');
    const result = await f.cli(['status', '--run', run]);
    assert.equal(result.code, 0, result.stderr);
    const status = JSON.parse(result.stdout);
    assert.equal(status.pilotState, 'unavailable');
    assert.match(status.next[0], /This run is complete/);
  } finally { await f.cleanup(); }
});

test('a blocked model call shows the recovery steps without a Continue menu', async () => {
  const step = `aegean recover --run ${id} --confirm-stopped`;
  const h = await harness([id], args => args[0] === 'doctor' ? readiness()
    : args.length === 1 ? { runs: [{ id, host, state: 'paused' }] }
    : { id, state: 'paused', blocked: 'unknown token usage', next: [step] });
  try {
    assert.ok(h.text().includes(step));
    assert.ok(!h.commands().some(command => /^(resume|recover|cancel)/.test(command)));
  } finally { await h.cleanup(); }
});
