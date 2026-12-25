import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { suiteRepository } from '../src/domain/config.js';
import { suiteDestination } from '../src/adapters/git-effects.js';
import { publishSuite } from '../src/adapters/suite-checkout.js';
import { suiteRelativePath } from '../src/application/run-record.js';
import { fixture } from './helpers/coordinator.js';

test('matching fetch and push URLs for the wrong repository stop before the test Auditor', async () => {
  const f = await fixture();
  try {
    const wrong = join(f.dir, 'wrong.git');
    await f.realGit(['clone', '--bare', f.verifier, wrong]);
    const main = () => f.realGit(['--git-dir', wrong, 'rev-parse', 'main']);
    const before = await main();
    await f.realGit(['remote', 'set-url', 'origin', wrong], f.verifier);
    const start = await f.start();
    assert.equal(start.code, 0, start.stderr);
    await f.scenario({ approved: true, quotaRole: 'builder' });
    const result = await f.resume();
    assert.equal(await main(), before, 'the wrong remote must receive no commit');
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /suite destination/);
    assert.ok(!result.stderr.includes(wrong));
    assert.equal((await f.current()).state, 'spec-approved');
    assert.equal(await f.realGit(['status', '--porcelain'], f.verifier), '');
    assert.ok(!(await f.events()).some(e => e.role === 'auditor-tests' || e.role === 'builder' || e.kind === 'suite'));
  } finally { await f.cleanup(); }
});

const repository = 'fixture/verifier';
const ssh = 'git@github.com:fixture/verifier.git';
const https = 'https://github.com/fixture/verifier';
type Fixture = Awaited<ReturnType<typeof fixture>>;

test('the control remote identifies a separate suite repository', () => {
  for (const control of [ssh, https + '.git']) {
    assert.equal(suiteRepository(control, 'fixture/project'), repository);
    for (const project of ['FIXTURE/Verifier', 'fixture/verifier.git', 'fixture/VERIFIER.GIT']) {
      assert.throws(() => suiteRepository(control, project), /suite destination/);
    }
  }
  for (const url of ['file:///tmp/example.git', 'https://other.invalid/fixture/verifier.git',
    ssh + '\n', ssh + '.git', 'git@github.com:../test.git', 'https://github.com/fixture/...git']) {
    assert.throws(() => suiteRepository(url, 'fixture/project'), /suite destination/);
  }
});

/** Use the same isolated Git and fake CLIs for adapter calls as for the coordinator child. */
async function withVerifier(body: (f: Fixture) => Promise<void>) {
  const f = await fixture();
  const original = process.env;
  try {
    process.env = { ...f.env };
    await body(f);
  } finally {
    process.env = original;
    await f.cleanup();
  }
}

function writer(f: Fixture) {
  const run = { id: `run-${randomUUID()}`, spec: 'e'.repeat(64) };
  const suite = { schemaVersion: 2 as const, spec: run.spec, cases: [{ input: '', stdout: 'ok', exit: 0, requirement: 'R001' }] };
  return { checkout: f.verifier, repository, relative: suiteRelativePath(run), run: run.id, suite,
    signal: new AbortController().signal, assertOwned: async () => {} };
}

test('all raw and effective URLs must agree, including whitespace, multiple URLs and rewrites', () => withVerifier(async f => {
  const git = (...args: string[]) => f.realGit(args, f.verifier);
  const check = () => suiteDestination(f.verifier, repository);
  for (const url of [ssh, https, https + '.git']) {
    await git('remote', 'set-url', 'origin', url);
    assert.equal(await check(), url);
    const write = writer(f);
    await publishSuite(write);
    assert.equal(await git('rev-parse', 'HEAD'), await git('--git-dir', f.control, 'rev-parse', 'main'));
  }
  for (const other of ['git@github.com:other/verifier.git', 'git@github.com:fixture/other.git']) {
    await git('remote', 'set-url', 'origin', other);
    await assert.rejects(check(), /suite destination/);
  }
  await git('remote', 'set-url', 'origin', ssh);
  for (const key of ['remote.origin.url', 'remote.origin.pushurl']) {
    for (const value of [' ', ssh]) {
      if (key.endsWith('pushurl')) await git('config', key, ssh);
      await git('config', '--add', key, value);
      await assert.rejects(check(), /suite destination/);
      await git('config', '--unset-all', key);
      await git('config', 'remote.origin.url', ssh);
    }
  }
  await git('config', 'remote.origin.pushurl', https);
  await assert.rejects(check(), /suite destination/);
  await git('config', '--unset', 'remote.origin.pushurl');
  for (const rule of ['insteadOf', 'pushInsteadOf']) {
    const key = `url.${f.remote}.${rule}`;
    await git('config', key, ssh);
    await assert.rejects(check(), /suite destination/);
    await git('config', '--unset', key);
  }
  await git('remote', 'remove', 'origin');
  await assert.rejects(check(), /suite destination/);
}));

test('a change after the test Auditor stops before a write and preserves its result for retry', async () => {
  const f = await fixture();
  try {
    const before = await f.realGit(['rev-parse', 'main'], f.verifier);
    assert.equal((await f.start()).code, 0);
    await f.scenario({ approved: true, switchAfterAudit: f.remote });
    const refused = await f.resume();
    assert.notEqual(refused.code, 0);
    assert.match(refused.stderr, /suite destination/);
    const run = await f.current();
    assert.equal(run.state, 'spec-approved');
    assert.equal(await f.realGit(['rev-parse', 'main'], f.verifier), before);
    await assert.rejects(access(join(f.verifier, 'suites')), { code: 'ENOENT' });
    assert.ok(!(await f.events()).some(e => e.kind === 'suite' || e.role === 'builder'));
    await f.realGit(['remote', 'set-url', 'origin', ssh], f.verifier);

    const retry = async (scenario: Record<string, unknown>) => {
      await f.scenario({ approved: true, ...scenario });
      const result = await f.resume();
      assert.notEqual(result.code, 0);
      assert.deepEqual(await f.current(), run);
      assert.equal(await f.realGit(['--git-dir', f.control, 'rev-parse', 'main']), before);
      return result;
    };
    assert.match((await retry({ pushBefore: 'suite' })).stderr, /push unconfirmed/);
    const path = join(f.verifier, suiteRelativePath(run));
    const bytes = await readFile(path);
    const marker = 'SYNTHETIC_PROTECTED_VALUE';
    await writeFile(path, marker);
    const malformed = await retry({});
    assert.match(malformed.stderr, /cannot confirm the protected suite/);
    assert.ok(!(malformed.stdout + malformed.stderr + JSON.stringify(await f.current())).includes(marker));
    await writeFile(path, bytes);
    assert.equal((await retry({ interruptSuitePush: true })).code, 130);

    await f.scenario({ approved: true });
    const resumed = await f.resume();
    assert.equal(resumed.code, 0, resumed.stderr);
    assert.equal((await f.current()).state, 'human-merge-review');
    assert.equal((await f.events()).filter(e => e.role === 'auditor-tests').length, 1);
    assert.equal(await f.realGit(['--git-dir', f.control, 'rev-list', '--count', `${before}..main`]), '1');
  } finally { await f.cleanup(); }
});

test('a second project cannot write under the first lock and can continue after a failed push', () => withVerifier(async f => {
  const first = writer(f);
  assert.equal((await f.start()).code, 0);
  await f.scenario({ approved: true, pushBefore: 'suite' });
  first.assertOwned = async () => {
    // This process runs in the source checkout. The other coordinator runs in its project folder.
    const blocked = await f.resume();
    assert.notEqual(blocked.code, 0);
    assert.match(blocked.stderr, /cannot lock the private suite checkout/);
    assert.equal((await f.current()).state, 'spec-approved');
    await access(join(f.verifier, '.git', 'suite-lock', 'owner.json'));
    assert.ok(!(await f.events()).some(e => e.kind === 'suite'));
  };
  await assert.rejects(publishSuite(first), /push unconfirmed/);
  const firstCommit = await f.realGit(['rev-parse', 'main'], f.verifier);
  await f.scenario({ approved: true });
  const second = await f.resume();
  assert.equal(second.code, 0, second.stderr);
  assert.equal((await f.current()).state, 'human-merge-review');
  assert.equal((await f.events()).filter(e => e.role === 'auditor-tests').length, 1);
  const head = await f.realGit(['--git-dir', f.control, 'rev-parse', 'main']);
  assert.equal(await f.realGit(['rev-parse', head + '^'], f.verifier), firstCommit);
  await publishSuite({ ...first, assertOwned: async () => {} });
  assert.equal(await f.realGit(['rev-parse', 'HEAD'], f.verifier), head);
  assert.equal(await f.realGit(['--git-dir', f.control, 'rev-parse', 'main']), head);
}));

test('ownership and destination checks precede push, and a late origin edit cannot redirect it', () => withVerifier(async f => {
  const write = writer(f);
  const wrong = join(f.dir, 'wrong.git');
  await f.realGit(['clone', '--bare', f.verifier, wrong]);
  const tip = (repo: string) => f.realGit(['--git-dir', repo, 'rev-parse', 'main']);
  const before = await tip(wrong);
  const change = async (url: string) => { await f.realGit(['remote', 'set-url', 'origin', url], f.verifier); };
  await assert.rejects(publishSuite({ ...write, assertOwned: async () => { throw new Error('stale owner'); } }), /stale owner/);
  await assert.rejects(publishSuite({ ...write, assertOwned: () => change(wrong) }), /suite destination/);
  assert.ok(!(await f.events()).some(e => e.kind === 'suite'));
  await change(ssh);
  await f.scenario({ switchAtPush: wrong, pushAfter: 'suite' });
  await assert.rejects(publishSuite(write), /push unconfirmed/);
  assert.equal(await tip(wrong), before);
  assert.equal(await tip(f.control), await f.realGit(['rev-parse', 'HEAD'], f.verifier));
  assert.ok(!(await f.events()).some(e => e.effect === 'confirm-suite'));

  await change(ssh);
  await rm(join(f.home, 'fault-after-suite'));
  await f.scenario({ switchAtConfirmation: wrong, pushAfter: 'suite' });
  await publishSuite(writer(f));
  assert.ok((await f.events()).some(e => e.effect === 'confirm-suite'));
  assert.equal(await f.realGit(['remote', 'get-url', 'origin'], f.verifier), wrong);
  assert.equal(await tip(wrong), before);
  assert.equal(await tip(f.control), await f.realGit(['rev-parse', 'HEAD'], f.verifier));
}));

test('a linked or changed suite, unrelated changes and the wrong branch cannot enter a suite commit', () => withVerifier(async f => {
  const write = writer(f);
  const git = (...args: string[]) => f.realGit(args, f.verifier);
  const before = await git('rev-parse', 'HEAD');
  const folder = join(f.verifier, 'suites');
  const path = join(f.verifier, write.relative);
  const refused = () => assert.rejects(publishSuite(write), /cannot confirm the protected suite/);
  await symlink(f.home, folder);
  await refused();
  await rm(folder);
  await mkdir(folder);
  await symlink(join(f.home, 'fixture.json'), path);
  await refused();
  await rm(path);
  await writeFile(path, JSON.stringify({ ...write.suite, cases: [] }));
  await refused();
  await rm(path);
  await git('switch', '-c', 'other');
  await refused();
  await git('switch', 'main');
  await writeFile(join(f.verifier, 'unrelated'), 'preserve');
  await git('add', 'unrelated');
  await refused();
  assert.equal(await git('diff', '--cached', '--name-only'), 'unrelated');
  assert.equal(await git('rev-parse', 'HEAD'), before);
  assert.ok(!(await f.events()).some(e => e.kind === 'suite'));
}));

test('a committed suites symlink cannot receive protected data outside a clean checkout', () => withVerifier(async f => {
  const write = writer(f);
  const git = (...args: string[]) => f.realGit(args, f.verifier);
  const target = join(f.dir, 'outside');
  await mkdir(target);
  await symlink(target, join(f.verifier, 'suites'));
  await git('add', 'suites');
  await git('commit', '-m', 'synthetic linked directory');
  assert.equal(await git('status', '--porcelain'), '');
  await assert.rejects(publishSuite(write), /cannot confirm the protected suite/);
  assert.deepEqual(await readdir(target), []);
  assert.ok(!(await f.events()).some(e => e.kind === 'suite'));
}));
