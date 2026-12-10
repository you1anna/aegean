import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixture } from './helpers/coordinator.js';
import { command } from '../src/adapters/process.js';
import { validateArguments } from '../src/application/cli-arguments.js';
import { MISSING_NOTES } from '../src/domain/scout.js';

type Fixture = Awaited<ReturnType<typeof fixture>>;
const ok = (result: { code: number; stderr: string }) => assert.equal(result.code, 0, result.stderr);
// Test-only coordinator edge, as in local-lifecycle.test.ts. No unattended production flag or environment bypass.
async function decision(f: Fixture, options: Record<string, unknown>, during = '') {
  const id = (await f.current()).id;
  const script = `import {decisionCoordinator} from ${JSON.stringify(pathToFileURL(join(f.root, 'dist/src/application/decision-commands.js')).href)};
import {digest} from ${JSON.stringify(pathToFileURL(join(f.root, 'dist/src/domain/digest.js')).href)};
import {randomUUID} from 'node:crypto';
const confirm=async(action,run,summary,artifact,actor,authenticate)=>{ await authenticate(); ${during}; return {schemaVersion:1,id:randomUUID(),action,run,actor,binding:digest(JSON.stringify(artifact)),decidedAt:Date.now()}; };
console.log(JSON.stringify(await decisionCoordinator(confirm)(${JSON.stringify(f.root)},${JSON.stringify(id)},'approve',${JSON.stringify(options)},new AbortController().signal)));`;
  return command(process.execPath, ['--input-type=module', '-e', script], { cwd: f.repo, env: f.env, timeoutMs: 120000 });
}
const proposal = async (f: Fixture) => join((await f.local()).worktree, 'openspec/changes', (await f.current()).id, 'proposal.md');

test('the approval names the reviewed commit: another commit refuses before the prompt, also with the same document bytes', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    ok(await f.start()); const first = await f.current();
    const path = await proposal(f), original = await readFile(path, 'utf8');
    await writeFile(path, `${original}\nTemporary edit.\n`); ok(await f.resume());
    await writeFile(path, original); ok(await f.resume());
    const third = await f.current();
    assert.notEqual(third.specCommit, first.specCommit); assert.equal(third.spec, first.spec, 'two commits with the same document bytes');
    const marker = join(f.dir, 'prompted');
    const refused = await decision(f, { expectCommit: first.specCommit }, `await import('node:fs/promises').then(fs => fs.writeFile(${JSON.stringify(marker)}, 'x'))`);
    assert.notEqual(refused.code, 0); assert.match(refused.stderr, /the specification changed after your review; no decision was recorded/);
    await assert.rejects(access(marker), 'no typed prompt for another commit');
    assert.equal((await f.current()).state, 'spec-drafted');
    ok(await decision(f, { expectCommit: third.specCommit }));
    assert.equal((await f.current()).state, 'spec-approved');
  } finally { await f.cleanup(); }
});

test('a revision recorded during the typed prompt refuses the decision', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    ok(await f.start()); const run = await f.current(); const path = await proposal(f);
    const during = `const fs = await import('node:fs/promises'); await fs.appendFile(${JSON.stringify(path)}, '\\nEdited during the prompt.\\n');
const { execFileSync } = await import('node:child_process'); execFileSync(process.execPath, [${JSON.stringify(join(f.root, 'dist/src/cli.js'))}, 'resume', '--run', run, '--json'], { stdio: 'ignore' })`;
    const refused = await decision(f, { expectCommit: run.specCommit }, during);
    assert.notEqual(refused.code, 0); assert.match(refused.stderr, /the specification changed after your review/);
    const after = await f.current();
    assert.equal(after.state, 'spec-drafted'); assert.notEqual(after.specCommit, run.specCommit); assert.equal(after.approvalRef, undefined);
  } finally { await f.cleanup(); }
});

test('a -diff attribute cannot hide the review notes from the typed approval, and a large draft still reaches it', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    await writeFile(join(f.repo, '.gitattributes'), '*.md -diff\n'); await f.realGit(['add', '.gitattributes']); await f.realGit(['commit', '-m', 'binary markdown']); await f.realGit(['push', 'origin', 'main']);
    ok(await f.start());
    const design = join((await f.local()).worktree, 'openspec/changes', (await f.current()).id, 'design.md');
    await writeFile(design, `${'x'.repeat(150_000)}\n`); ok(await f.resume());
    const check = `if (!summary.includes('+- Synthetic open question') || /Binary files/.test(summary)) throw new Error('the notes are hidden: ' + summary.slice(-600));
if (!summary.includes('The Scout reports 1 open question.')) throw new Error('no committed warning');`;
    ok(await decision(f, { expectCommit: (await f.current()).specCommit }, check));
  } finally { await f.cleanup(); }
});

test('a draft without review notes says that its warnings are unknown, on the page and in the typed approval', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    ok(await f.start());
    await rm(join((await f.local()).worktree, 'openspec/changes', (await f.current()).id, 'review-notes.md')); ok(await f.resume());
    const page = await f.cli(['review-page', '--run', (await f.current()).id, '--json']); ok(page);
    assert.deepEqual(JSON.parse(page.stdout).summary.warnings, [{ heading: 'The review notes are missing', items: [MISSING_NOTES] }]);
    const check = `if (!summary.includes(${JSON.stringify(MISSING_NOTES)})) throw new Error('no missing-notes warning: ' + summary.slice(-400));`;
    ok(await decision(f, { expectCommit: (await f.current()).specCommit }, check));
  } finally { await f.cleanup(); }
});

test('a folder at the review notes path counts as missing notes on the page and in the typed approval', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    ok(await f.start());
    const notes = join((await f.local()).worktree, 'openspec/changes', (await f.current()).id, 'review-notes.md');
    await rm(notes); await mkdir(notes); await writeFile(join(notes, 'inner.md'), '## Open questions\n'); ok(await f.resume());
    const page = await f.cli(['review-page', '--run', (await f.current()).id, '--json']); ok(page);
    assert.deepEqual(JSON.parse(page.stdout).summary.warnings, [{ heading: 'The review notes are missing', items: [MISSING_NOTES] }]);
    const check = `if (!summary.includes(${JSON.stringify(MISSING_NOTES)})) throw new Error('no missing-notes warning: ' + summary.slice(-400));`;
    ok(await decision(f, { expectCommit: (await f.current()).specCommit }, check));
  } finally { await f.cleanup(); }
});

test('the expected commit must be a full commit identifier', () => {
  const run = 'run-00000000-0000-4000-8000-000000000000';
  assert.equal(validateArguments(['approve', '--run', run, '--expect-commit', 'a'.repeat(40)]), undefined);
  for (const value of ['a'.repeat(12), 'A'.repeat(40), `${'a'.repeat(39)}g`]) assert.throws(() => validateArguments(['approve', '--run', run, '--expect-commit', value]), /full 40-character commit/);
  assert.equal(validateArguments(['review-page', '--run', run, '--open']), undefined);
  assert.throws(() => validateArguments(['review-page', '--run', run, '--expect-commit', 'a'.repeat(40)]), /unknown option/);
});
