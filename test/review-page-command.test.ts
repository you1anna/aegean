import test from 'node:test';
import assert from 'node:assert/strict';
import { lstat, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture } from './helpers/coordinator.js';
import { openReviewFile, reviewFolder, writeReviewFile } from '../src/adapters/review-file.js';
import { reviewSpecification } from '../src/application/review-page.js';
import { committedSpecDigest, committedSpecFiles } from '../src/adapters/spec-artifact.js';
import { toJson } from '../src/application/cli-output.js';
import { UNSAFE_CHARACTER } from '../src/domain/visible-text.js';

const ok = (result: { code: number; stderr: string }) => assert.equal(result.code, 0, result.stderr);
/**
 * Runs code in this process with the whole fixture environment, including GIT_CONFIG_NOSYSTEM, then restores it.
 * A variable that was not set stays unset: assigning undefined would set the text "undefined".
 */
async function withEnvironment<T>(env: Record<string, string>, body: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  try { return await body(); }
  finally { for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}
const cacheBase = (home: string) => join(home, process.platform === 'darwin' ? 'Library/Caches' : '.cache');
/** Each entry below a tree with its size, mode and modification time. */
async function listing(root: string): Promise<string> {
  const names = (await readdir(root, { recursive: true })).sort();
  return (await Promise.all(names.map(async name => { const info = await lstat(join(root, name)); return `${name} ${info.size} ${info.mode} ${info.mtimeMs}`; }))).join('\n');
}

test('the review command writes one private page from the committed revision and changes no protected tree', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    ok(await f.start()); const run = await f.current(); const local = await f.local();
    assert.equal(run.state, 'spec-drafted');
    await mkdir(cacheBase(f.home), { recursive: true });
    const proposal = join(local.worktree, 'openspec/changes', run.id, 'proposal.md');
    const recorded = await readFile(proposal, 'utf8');
    await writeFile(proposal, `${recorded}\nUNRECORDED EDIT\n`);
    const before = [await listing(f.state), await listing(f.repo)];
    const result = await f.cli(['review-page', '--run', run.id, '--json']); ok(result);
    assert.deepEqual([await listing(f.state), await listing(f.repo)], before, 'the command changes no file in the state folder, the run worktree or the project');
    const page = JSON.parse(result.stdout);
    const folder = join(cacheBase(f.home), 'aegean/review');
    assert.equal(page.path, join(folder, `${run.id}-${run.specCommit!.slice(0, 12)}.html`));
    assert.deepEqual([page.digest, page.specCommit, page.opened, page.writeError], [run.spec, run.specCommit, false, undefined]);
    assert.deepEqual(page.summary.requirements, [{ id: 'R001', name: 'Output', statement: 'The CLI SHALL output ok.' }]);
    assert.deepEqual(page.summary.warnings, [{ heading: 'Open questions that you must answer', items: ['Synthetic open question'] }]);
    assert.deepEqual([page.summary.approvalMode, page.summary.limits.kind, page.summary.usage.calls], ['local', 'policy', 1]);
    assert.equal((await stat(page.path)).mode & 0o777, 0o600);
    for (const level of [folder, join(cacheBase(f.home), 'aegean')]) assert.equal((await stat(level)).mode & 0o777, 0o700);
    const html = await readFile(page.path, 'utf8');
    assert.doesNotMatch(html, /UNRECORDED EDIT/, 'the page reads the committed blobs, not the worktree');
    assert.match(html, /Synthetic open question/);

    // A recorded revision gets its own file. Unsafe characters reach the JSON only as \u escapes.
    await writeFile(proposal, recorded.replace('Synthetic fixture', 'Synthetic fixture. Revised \u202Egnp.exe and \u0085 next.'));
    ok(await f.resume());
    const revised = await f.current(); assert.notEqual(revised.specCommit, run.specCommit);
    const second = await f.cli(['review-page', '--run', run.id, '--json']); ok(second);
    assert.equal(UNSAFE_CHARACTER.test(second.stdout.replace(/\n/g, '')), false, 'no raw control or direction character in the JSON');
    assert.match(second.stdout, /\\u202e/);
    const parsed = JSON.parse(second.stdout);
    assert.notEqual(parsed.path, page.path); assert.equal(parsed.specCommit, revised.specCommit);
    assert.ok((await readdir(folder)).includes(`${run.id}-${run.specCommit!.slice(0, 12)}.html`), 'the earlier page stays');
    assert.match(await readFile(parsed.path, 'utf8'), /Revised ⟨U\+202E⟩gnp\.exe and ⟨U\+0085⟩ next\./);
  } finally { await f.cleanup(); }
});

test('a linked cache folder is refused, but the verified summary still returns; a recorded digest mismatch writes no page', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    ok(await f.start()); const run = await f.current();
    await mkdir(join(f.dir, 'elsewhere'), { recursive: true, mode: 0o700 });
    await mkdir(cacheBase(f.home), { recursive: true });
    await symlink(join(f.dir, 'elsewhere'), join(cacheBase(f.home), 'aegean'));
    const linked = await f.cli(['review-page', '--run', run.id, '--json']); ok(linked);
    const result = JSON.parse(linked.stdout);
    assert.equal(result.path, undefined); assert.equal(result.opened, false);
    assert.match(result.writeError, /real directory|private directory|canonical/);
    assert.equal(result.summary.requirements.length, 1);
    assert.deepEqual(await readdir(join(f.dir, 'elsewhere')), [], 'nothing was written through the link');
    await rm(join(cacheBase(f.home), 'aegean'));

    // A ledger whose specification digest differs from the committed folder.
    const work = join(f.dir, 'ledger-edit');
    await f.realGit(['clone', '-q', '-b', 'control', f.control, work], f.dir);
    const file = join(work, 'control.json'), ledger = JSON.parse(await readFile(file, 'utf8'));
    ledger.runs[run.id].spec = 'e'.repeat(64);
    await writeFile(file, JSON.stringify(ledger));
    await f.realGit(['commit', '-qam', 'synthetic mismatch'], work); await f.realGit(['push', '-q', 'origin', 'control'], work);
    const mismatch = await f.cli(['review-page', '--run', run.id, '--json']);
    assert.notEqual(mismatch.code, 0);
    assert.match(mismatch.stderr, /committed specification differs from the recorded revision; no page was written/);
    await assert.rejects(readdir(join(cacheBase(f.home), 'aegean')), { code: 'ENOENT' });

    const unknown = await f.cli(['review-page', '--run', 'run-00000000-0000-4000-8000-000000000000', '--json']);
    assert.notEqual(unknown.code, 0); assert.match(unknown.stderr, /unknown run/);
  } finally { await f.cleanup(); }
});

test('Ctrl-C during generation opens no browser and writes no page', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    ok(await f.start()); const run = await f.current();
    await withEnvironment(f.env, async () => {
    const calls: string[] = [];
    const edges = { now: Date.now, write: async (...args: Parameters<typeof writeReviewFile>) => { calls.push('write'); return writeReviewFile(...args); }, open: async () => { calls.push('open'); return true; } };
    await assert.rejects(reviewSpecification(f.root, run.id, true, AbortSignal.abort(), edges), { name: 'AbortError' });
    const late = new AbortController();
    await mkdir(cacheBase(f.home), { recursive: true });
    const stopped = reviewSpecification(f.root, run.id, true, late.signal, { ...edges, write: async (...args) => { const path = await edges.write(...args); late.abort(); return path; } });
    await assert.rejects(stopped, { name: 'AbortError' });
    assert.deepEqual(calls, ['write'], 'the opener never runs after an interruption');
    const opened = await reviewSpecification(f.root, run.id, true, new AbortController().signal, edges);
    assert.equal(opened.opened, true); assert.deepEqual(calls, ['write', 'write', 'open']);
    });
  } finally { await f.cleanup(); }
});

test('the page folder is private and outside protected trees; an opener failure gives false', async () => {
  const f = await fixture();
  try {
    const folder = reviewFolder(f.home, 'linux');
    assert.equal(folder, join(f.home, '.cache/aegean/review'));
    assert.equal(reviewFolder(f.home, 'darwin'), join(f.home, 'Library/Caches/aegean/review'));
    await mkdir(join(f.home, '.cache'), { recursive: true });
    await assert.rejects(writeReviewFile('page.html', 'x', [f.home], folder), /outside the project/);
    // A folder below a protected tree is refused before Aegean creates any folder in that tree.
    const before = await listing(f.repo);
    await assert.rejects(writeReviewFile('page.html', 'x', [f.repo], join(f.repo, 'cache/aegean/review')), /outside the project/);
    assert.equal(await listing(f.repo), before, 'the refused write created nothing in the project');
    await assert.rejects(writeReviewFile('../page.html', 'x', [], folder), /invalid review page name/);
    const path = await writeReviewFile('page.html', '<p>x</p>', [f.repo, f.state], folder);
    assert.equal(await readFile(path, 'utf8'), '<p>x</p>');
    assert.deepEqual((await readdir(folder)).filter(name => name.endsWith('.tmp')), [], 'no temporary file stays');
    // A failed rename also removes the temporary file: here the final name is a folder.
    await mkdir(join(folder, 'taken.html', 'inner'), { recursive: true });
    await assert.rejects(writeReviewFile('taken.html', '<p>private</p>', [f.repo], folder));
    assert.deepEqual((await readdir(folder)).filter(name => name.endsWith('.tmp')), [], 'no temporary file stays after a failed rename');
    assert.equal(await openReviewFile(path, 'linux'), false);
    assert.equal(await openReviewFile(join(f.dir, 'missing.html')), false);
  } finally { await f.cleanup(); }
});

test('CLI JSON escapes the unsafe characters that JSON.stringify leaves raw, and JSON.parse recovers them', () => {
  const value = { text: 'a\u202Eb\u0085c\u2028d\u200Fe\nf\u001bg', list: ['\u2066x\u2069'] };
  const text = toJson(value)!;
  assert.equal(UNSAFE_CHARACTER.test(text.replace(/\n/g, '')), false);
  assert.deepEqual(JSON.parse(text), value);
  assert.equal(toJson({ plain: 'café “ok”' }), JSON.stringify({ plain: 'café “ok”' }, null, 2));
});

test('the committed read keeps only the documents that the caller selects; the digest path keeps none', async () => {
  const f = await fixture({ approvalMode: 'local' });
  try {
    ok(await f.start()); const run = await f.current(); const local = await f.local();
    const path = `openspec/changes/${run.id}`;
    await withEnvironment(f.env, async () => {
      const all = await committedSpecFiles(local.worktree, run.specCommit!, path);
      assert.deepEqual(Object.keys(all.files), []); assert.ok(all.names.includes('proposal.md')); assert.equal(all.digest, run.spec);
      assert.equal(await committedSpecDigest(local.worktree, run.specCommit!, path), run.spec);
      const some = await committedSpecFiles(local.worktree, run.specCommit!, path, undefined, name => name === 'proposal.md');
      assert.deepEqual(Object.keys(some.files), ['proposal.md']); assert.equal(some.digest, run.spec);
    });
  } finally { await f.cleanup(); }
});
