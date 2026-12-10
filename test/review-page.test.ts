import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { buildLine, reviewModel, reviewPage, renderMarkdown, limitLines, nextStages, REVIEW_PAGE_POLICY, type ReviewFacts } from '../src/domain/review-page.js';
import { markUnsafe, UNSAFE_CHARACTER } from '../src/domain/visible-text.js';
import { parseReviewNotes, reviewAdvice, reviewWarnings, reviewNotes, type Draft } from '../src/domain/scout.js';
import { defaultBudget } from '../src/domain/budgets.js';
import { displaySafe } from '../src/domain/definition.js';
import { clean } from '../src/adapters/terminal.js';

const run = 'run-00000000-0000-4000-8000-000000000000';
const facts: ReviewFacts = { run, specCommit: 'c'.repeat(40), digest: 'd'.repeat(64), approvalMode: 'local', limits: { kind: 'policy', budget: defaultBudget }, usage: { calls: 1, activeMs: 120_000 }, now: Date.UTC(2026, 0, 1, 10) };
const draft: Draft = {
  proposal: '# Print a greeting\n\n## Outcome\n\nThe tool prints **ok** on one line.\n\n## Scope\n\nOnly the greeting.',
  requirements: '## ADDED Requirements\n\n### Requirement: Greeting output\n\nThe entry point SHALL print ok. It exits with 0.\n\n#### Scenario: Plain run\n\n- WHEN run\n- THEN ok\n\n### Requirement: Error exit\n\n#### Scenario: Bad input\n\n- THEN exit 2\n',
  design: '# Design\n\n| Part | Role |\n| --- | --- |\n| cli | prints |\n',
  tasks: '1. Write the entry point.\n2. Add tests.',
  verification: 'The hidden cases run the entry point.',
  coverage: ['Print ok: covered by Greeting output.', 'Colour output: NOT COVERED, because the request leaves it for later.'],
  constraints: ['AGENTS.md: tests use node --test.'],
  openQuestions: ['Should the tool accept a name? Recommendation: no.'],
  allowedPaths: ['bin/app.mjs', 'test/'],
};
const documents = (overrides: Record<string, string | undefined> = {}): Record<string, string> => {
  const base: Record<string, string | undefined> = { 'proposal.md': draft.proposal, 'specs/contract/spec.md': draft.requirements, 'design.md': draft.design, 'tasks.md': draft.tasks, 'review-notes.md': reviewNotes(draft), 'allowed-paths.txt': 'bin/app.mjs\ntest/\n', ...overrides };
  return Object.fromEntries(Object.entries(base).filter((entry): entry is [string, string] => entry[1] !== undefined));
};
/** The text between two section headings of the page. */
const sectionOrder = (html: string) => [...html.matchAll(/<h2>([^<(]+)/g)].map(match => match[1]!.trim());

test('the model states what will be built, the numbered requirements, the paths and each warning with its reason', () => {
  const model = reviewModel(documents(), facts);
  assert.equal(model.title, 'Print a greeting');
  assert.deepEqual(model.outcome, { heading: 'Outcome', text: 'The tool prints **ok** on one line.' });
  assert.deepEqual(model.requirements, [{ id: 'R001', name: 'Greeting output', statement: 'The entry point SHALL print ok.' }, { id: 'R002', name: 'Error exit', statement: 'no statement' }]);
  assert.equal(model.requirementsFault, undefined);
  assert.deepEqual(model.allowedPaths, ['bin/app.mjs', 'test/']);
  assert.deepEqual(model.warnings, [
    { heading: 'Open questions that you must answer', items: ['Should the tool accept a name? Recommendation: no.'] },
    { heading: 'Request needs that the draft does not cover', items: ['Colour output: NOT COVERED, because the request leaves it for later.'] },
  ]);
  assert.match(model.advice!, /^The Scout reports 1 open question, 1 request need not covered\. Check each reason\./);
  assert.doesNotMatch(model.advice!, /correct the specification|cancel the run/i);
  assert.deepEqual(model.extraFiles, []); assert.deepEqual(model.missingFiles, []);
});

test('a proposal without a section gives its first paragraph, and an empty proposal says that nothing is stated', () => {
  assert.deepEqual(reviewModel(documents({ 'proposal.md': '# Proposal: Small fix\n\nFix the exit code.\nOnly that.\n\nMore.' }), facts).outcome, { text: 'Fix the exit code. Only that.' });
  const empty = reviewModel(documents({ 'proposal.md': '' }), facts);
  assert.equal(empty.title, 'not stated'); assert.equal(empty.outcome.text, 'not stated');
  assert.equal(reviewModel(documents({ 'proposal.md': '# T\n\n## Outcome\n\n## Next' }), facts).outcome.text, 'not stated');
});

test('a contract that the test writer refuses gives a prominent warning that the run stops after approval', () => {
  const model = reviewModel(documents({ 'specs/contract/spec.md': '## Requirement: Wrong level\n\n#### Scenario: x\n' }), facts);
  assert.deepEqual(model.requirements, []);
  assert.match(model.requirementsFault!, /test writer cannot use this contract: contract must contain 1–100 public Requirement headings\. If you approve it, the run stops/);
  const html = reviewPage(model, documents(), facts.now);
  assert.equal(html.match(/class="fault"/g)?.length, 2, 'once at the top and once in the requirements section');
  assert.match(reviewModel(documents({ 'specs/contract/spec.md': undefined }), facts).requirementsFault!, /no specs\/contract\/spec\.md/);
});

test('missing or invalid allowed paths, extra files and missing documents are reported', () => {
  const model = reviewModel(documents({ 'allowed-paths.txt': '../escape', 'tasks.md': undefined, 'notes/extra.md': 'x' }), facts);
  assert.match(model.allowedPathsFault!, /allowed-paths\.txt is missing or not valid: .*The approval refuses this specification\./);
  assert.deepEqual(model.extraFiles, ['notes/extra.md']); assert.deepEqual(model.missingFiles, ['tasks.md']);
  assert.match(reviewModel(documents({ 'allowed-paths.txt': undefined }), facts).allowedPathsFault!, /no such file/);
});

test('the page sections come in the agreed order and the details fold the full documents', () => {
  const html = reviewPage(reviewModel(documents(), facts), documents(), facts.now);
  assert.deepEqual(sectionOrder(html), ['What will be built', 'Requirements', 'Files the Builder may change', 'Check before you approve', 'Usage, limits and expiry', 'What happens after approval', 'Details']);
  for (const label of ['Full proposal', 'Full contract with scenarios', 'Design', 'Tasks', 'Scout review notes']) assert.match(html, new RegExp(`<details><summary>${label} \\(`));
  assert.match(html, /<b>R001<\/b>Greeting output<span class="statement">The entry point SHALL print ok\.<\/span>/);
  assert.match(html, /Read-only review of a drafted specification\. This page changes nothing\. Run run-0+-0000-4000-8000-0+, revision c{12}, specification digest d{64}\./);
  assert.match(html, /<table><thead><tr><th>Part<\/th><th>Role<\/th><\/tr><\/thead><tbody><tr><td>cli<\/td><td>prints<\/td><\/tr><\/tbody><\/table>/);
});

test('a complete draft says that the Scout reports no open question and no uncovered need', () => {
  const complete = reviewNotes({ ...draft, openQuestions: [], coverage: ['Print ok: covered.'] });
  const model = reviewModel(documents({ 'review-notes.md': complete }), facts);
  assert.deepEqual(model.warnings, []); assert.equal(model.advice, undefined);
  assert.match(reviewPage(model, documents(), facts.now), /The Scout reports no open questions and no uncovered request needs\./);
});

test('hostile document text stays visible as text and cannot run, navigate or load anything', () => {
  const hostile = [
    '# <script>alert(1)</script>', '<img src=x onerror="alert(2)">', '[click](javascript:alert(3))', '| a | b |', '| --- | --- |', '| <b onmouseover=x>cell</b> | `<i>` |',
    '```', '<iframe src="https://example.invalid/"></iframe>', 'unclosed fence to the end', `long ${'x'.repeat(10_000)}`, 'evil \u202Eexe.txt and \u001b[31mred', '"quoted" & \'single\'',
  ].join('\n');
  const docs = documents({ 'proposal.md': hostile, 'design.md': hostile, 'specs/contract/spec.md': `${draft.requirements}\n### Requirement: <svg onload=x>\n\nThe <a href="javascript:x">link</a> SHALL work.\n` });
  const html = reviewPage(reviewModel(docs, facts), docs, facts.now);
  const body = html.slice(html.indexOf('<body>'));
  // Only the page's own fixed tags remain. No document text becomes an element or an attribute.
  const vocabulary = ['b', 'body', 'code', 'details', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'li', 'main', 'ol', 'p', 'pre', 'section', 'span', 'strong', 'summary', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul'];
  const tags = new Set([...body.matchAll(/<([a-z0-9]+)[\s>]/g)].map(match => match[1]!));
  assert.deepEqual([...tags].filter(tag => !vocabulary.includes(tag)), []);
  assert.ok(tags.has('table') && tags.has('pre'), 'the hostile table and fence still render as structure');
  assert.deepEqual([...body.matchAll(/<[a-z0-9]+\s+([a-z-]+)=/g)].map(match => match[1]).filter(name => name !== 'class'), [], 'no attribute except the page class names');
  assert.doesNotMatch(html, /<(script|img|iframe|svg|a|link|form|base|object|embed|input|button)[\s>/]|<meta http-equiv="refresh"/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /\[click\]\(javascript:alert\(3\)\)/, 'a link stays as text');
  assert.match(html, /evil ⟨U\+202E⟩exe\.txt and ⟨U\+001B⟩\[31mred/);
  assert.match(html, /&quot;quoted&quot; &amp; &#39;single&#39;/);
  assert.match(html, /<pre><code>&lt;iframe src=&quot;https:\/\/example\.invalid\/&quot;&gt;&lt;\/iframe&gt;\nunclosed fence to the end/);
  assert.ok(html.includes('x'.repeat(10_000)), 'a long line stays whole');
  assert.equal(UNSAFE_CHARACTER.test(html.replace(/\n/g, '')), false, 'the page has no raw control or direction character');
});

test('the page has exactly the intended content security policy, no script and no external resource', () => {
  const html = reviewPage(reviewModel(documents(), facts), documents(), facts.now);
  assert.equal(REVIEW_PAGE_POLICY, "default-src 'none'; style-src 'unsafe-inline'");
  const policies = [...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/g)].map(match => match[1]);
  assert.deepEqual(policies, ["default-src 'none'; style-src 'unsafe-inline'"]);
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<title>'), 'the policy comes before any document text');
  assert.doesNotMatch(html, /<script|https?:\/\/|url\(|@import/i);
});

test('limits come from the verified source; unavailable and expired records say so', () => {
  const pilot = { kind: 'pilot' as const, budget: { ...defaultBudget, maxModelCalls: 6 }, expiresAt: facts.now + 30 * 60_000 };
  assert.deepEqual(limitLines({ limits: pilot, usage: facts.usage! }, facts.now), [
    'Source: the pilot authorisation of this run.', 'Model calls: 1 of 6 used.', `Active time: 2 of ${defaultBudget.activeTimeoutMs / 60_000} minutes used.`,
    `Code repairs allowed: ${defaultBudget.maxRepairs}. Human revisions allowed: ${defaultBudget.maxRevisions}.`,
    'The authorisation ends at 2026-01-01 10:30 UTC, in 30 minutes. You cannot extend it. After that time you can only cancel this run.',
  ]);
  assert.match(limitLines({ limits: { kind: 'policy', budget: defaultBudget } }, facts.now).join('\n'), /Source: the policy limits\. This run has no pilot authorisation\.\nModel calls: unknown of \d+ used\.\nActive time: unknown of/);
  // The usage shows for every kind of limit; an unreadable usage record shows as unknown.
  assert.deepEqual(limitLines({ limits: { kind: 'unavailable', reason: 'The pilot record cannot be verified.' }, usage: facts.usage! }, facts.now),
    ['Limits and expiry: unavailable. The pilot record cannot be verified.', 'Model calls used: 1.', 'Active time used: 2 minutes.']);
  assert.deepEqual(limitLines({ limits: { kind: 'unavailable', reason: 'x' } }, facts.now).slice(1), ['Model calls used: unknown.', 'Active time used: unknown minutes.']);
  // A verified expired pilot keeps its budget and its expiry.
  assert.deepEqual(limitLines({ limits: { ...pilot, kind: 'expired', expiresAt: facts.now - 60_000 }, usage: facts.usage! }, facts.now), [
    'Source: the pilot authorisation of this run.', 'Model calls: 1 of 6 used.', `Active time: 2 of ${defaultBudget.activeTimeoutMs / 60_000} minutes used.`,
    `Code repairs allowed: ${defaultBudget.maxRepairs}. Human revisions allowed: ${defaultBudget.maxRevisions}.`,
    'The pilot authorisation expired at 2026-01-01 09:59 UTC. You can only cancel this run.',
  ]);
});

test('the approval instruction follows the approval mode; comment mode names no command', () => {
  const specCommit = 'c'.repeat(40);
  // The full commit binds a command copied from this page to this revision.
  const local = nextStages({ approvalMode: 'local', run, specCommit });
  assert.match(local[0]!, new RegExp(`aegean approve --run ${run} --expect-commit ${specCommit}\\. Aegean shows the request and the exact change, and you type the confirmation yourself\\.`));
  assert.match(local.join('\n'), /The build runs only if the base fails at least one protected case\./);
  const comments = nextStages({ approvalMode: 'github-comments', run, specCommit });
  assert.match(comments[0]!, /approves the specification by a comment on its pull request, not in the guide\. The description of the draft pull request gives the exact comment\./);
  // An expired pilot cannot be replaced: the page names cancellation, not approval.
  const expired = nextStages({ approvalMode: 'local', run, specCommit, limits: { kind: 'expired', budget: defaultBudget, expiresAt: 0 } });
  assert.deepEqual(expired, ['The pilot authorisation of this run expired, so this run cannot continue. Cancel it. A new run needs a new request preparation and a new pilot authorisation.']);
  const html = reviewPage(reviewModel(documents(), { ...facts, approvalMode: 'github-comments' }), documents(), facts.now);
  assert.doesNotMatch(html, /aegean approve|aegean resume/);
});

test('the renderer covers the draft subset: headings below the page headings, lists, code and bold', () => {
  assert.equal(renderMarkdown('# Title\n\n- one\n  - two\n- three **bold** `code`\n\n1. first\n2. second\n\ntext\nmore'),
    '<h3>Title</h3>\n<ul><li>one</li><li class="nested">two</li><li>three <strong>bold</strong> <code>code</code></li></ul>\n<ol><li>first</li><li>second</li></ol>\n<p>text more</p>');
  assert.equal(renderMarkdown('`**not bold**`'), '<p><code>**not bold**</code></p>');
  assert.equal(renderMarkdown('###### Six'), '<h6>Six</h6>');
});

test('one owner marks unsafe characters; displaySafe and clean use the same class', () => {
  assert.equal(markUnsafe('a\u202Eb\u2066c\u200Fd\u061Ce\u0085f\u2028g\u007Fh\u001bi\rj\r\nk\tl\nm'), 'a⟨U+202E⟩b⟨U+2066⟩c⟨U+200F⟩d⟨U+061C⟩e⟨U+0085⟩f⟨U+2028⟩g⟨U+007F⟩h⟨U+001B⟩i⟨U+000D⟩j\nk\tl\nm');
  for (const unsafe of ['\u200E', '\u200F', '\u061C']) { assert.equal(displaySafe(`a${unsafe}b`), false); assert.equal(clean(`a${unsafe}b`), 'ab'); }
  assert.equal(clean('a\u2029b\nc', true), 'ab\nc');
});

test('review notes with CRLF line ends give the same summary as LF; the shared wording keeps each reason', () => {
  const notes = reviewNotes(draft);
  assert.deepEqual(parseReviewNotes(notes.replace(/\n/g, '\r\n')), parseReviewNotes(notes));
  assert.equal(parseReviewNotes(notes.replace(/\n/g, '\r\n')).openQuestions.length, 1);
  const review = parseReviewNotes(notes);
  assert.deepEqual(reviewWarnings(review).map(group => group.items.length), [1, 1]);
  assert.deepEqual(reviewWarnings({ ...review, openQuestions: [] }).map(group => group.heading), ['Request needs that the draft does not cover']);
  assert.equal(reviewAdvice({ ...review, openQuestions: [], notCovered: [] }), undefined);
});

test('the renderer ends on a line separator in a heading, and each rule consumes input', () => {
  // A child process with a time limit: a renderer that does not end fails this test instead of the test run.
  const module = new URL('../src/domain/review-page.js', import.meta.url).href;
  const text = '# a\u2028b\n## c\u2029d\n###### e\u2028\n####### seven\nplain\u2028text\n';
  const script = `const m = await import(${JSON.stringify(module)}); process.stdout.write(m.renderMarkdown(${JSON.stringify(text)}) + String.fromCharCode(10) + m.reviewPage(m.reviewModel({ 'proposal.md': ${JSON.stringify(text)} }, ${JSON.stringify({ ...facts, limits: { kind: 'policy', budget: defaultBudget } })}), {}, 0).length);`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { timeout: 20_000, encoding: 'utf8' });
  assert.equal(result.signal, null, 'the renderer did not end'); assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /<h3>a⟨U\+2028⟩b<\/h3>/); assert.match(result.stdout, /<h4>c⟨U\+2029⟩d<\/h4>/);
  assert.match(result.stdout, /<p>####### seven plain⟨U\+2028⟩text<\/p>/);
});

test('malformed tables and fences stay visible; only a complete separator or closing fence is markup', () => {
  const table = renderMarkdown('| a | b |\n| --- | --- | hidden text\n| 1 | 2 |\n');
  assert.match(table, /hidden text/); assert.doesNotMatch(table, /<table>/);
  assert.match(renderMarkdown('| a | b |\n|:---|---:|\n| 1 | 2 |\n'), /<table><thead><tr><th>a<\/th><th>b<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr><\/tbody><\/table>/);
  const fence = renderMarkdown('````\ncode\n``` trailing prose\n```\nstill code\n````\nafter\n');
  assert.match(fence, /<pre><code>code\n``` trailing prose\n```\nstill code<\/code><\/pre>\n<p>after<\/p>/);
  assert.match(renderMarkdown('~~~\nx\n```\n~~~\n'), /<pre><code>x\n```<\/code><\/pre>/);
  // A fence line with prose after it does not close the block, so the prose stays in the code. A longer fence closes it.
  assert.match(renderMarkdown('```\ncode\n``` trailing prose\nmore\n````\nafter\n'), /<pre><code>code\n``` trailing prose\nmore<\/code><\/pre>\n<p>after<\/p>/);
});

test('missing review notes make the warnings unknown, never absent', () => {
  const { 'review-notes.md': _, ...rest } = documents();
  const model = reviewModel(rest, facts);
  assert.deepEqual(model.warnings, [{ heading: 'The review notes are missing', items: ['The draft has no review-notes.md. Its open questions and uncovered needs are unknown.'] }]);
  assert.equal(model.advice, 'Read the complete specification before you approve. If you approve, you accept the specification as it is.');
  const html = reviewPage(model, rest, facts.now);
  assert.match(html, /<section class="warn"><h2>Check before you approve<\/h2>/); assert.doesNotMatch(html, /reports no open questions/);
  // The page names the full commit in the approval command.
  assert.ok(html.includes(`--expect-commit ${facts.specCommit}`));
});

test('the line of what will be built falls back to the outcome when the title says nothing', () => {
  assert.equal(buildLine({ title: 'Print ok', outcome: { text: 'x' } }), 'Print ok');
  for (const title of ['not stated', 'Proposal', 'change']) assert.equal(buildLine({ title, outcome: { text: 'The CLI prints ok. Then it ends.' } }), 'The CLI prints ok.');
  assert.equal(buildLine({ title: 'not stated', outcome: { text: 'not stated' } }), 'not stated');
});

test('a malformed separator with long runs of spaces renders in bounded time', () => {
  const module = new URL('../src/domain/review-page.js', import.meta.url).href;
  // The child builds the long row itself: Linux refuses one argument longer than 128 KB.
  const script = `const m = await import(${JSON.stringify(module)}); const text = '| a |\\n|' + ' '.repeat(5) + '---' + ' '.repeat(200000) + 'x\\n'; process.stdout.write(String(m.renderMarkdown(text).length));`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { timeout: 10_000, encoding: 'utf8' });
  assert.equal(result.error, undefined); assert.equal(result.signal, null, 'the renderer did not end in time'); assert.equal(result.status, 0, result.stderr);
  assert.ok(Number(result.stdout) > 200_000, 'the row stays visible as text');
});

test('a list ends where a fenced example starts, and the example keeps its spaces', () => {
  assert.equal(renderMarkdown('- item\n```\n  out  put\n```\n'), '<ul><li>item</li></ul>\n<pre><code>  out  put</code></pre>');
  assert.match(renderMarkdown('- item\n## Next\n'), /<ul><li>item<\/li><\/ul>\n<h4>Next<\/h4>/);
});

test('review notes accept each list bullet, and an indented line stays with its item', () => {
  const review = parseReviewNotes('# Review notes\n\n## Open questions\n\n* Which format?\n  Recommendation: text.\n+ Which order?\n\n## Request coverage\n\n- Queue: NOT COVERED,\n  because the request leaves it for later.\n');
  assert.deepEqual(review.openQuestions, ['Which format? Recommendation: text.', 'Which order?']);
  assert.deepEqual(review.notCovered, ['Queue: NOT COVERED, because the request leaves it for later.']);
});
