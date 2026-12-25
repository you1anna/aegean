import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture } from './helpers/coordinator.js';
import { command, type Result } from '../src/adapters/process.js';
import { POLICY } from '../src/domain/workflow-policy.js';

type Fixture = Awaited<ReturnType<typeof fixture>>;
function ok(result: Result) { assert.equal(result.code, 0, result.stderr); return JSON.parse(result.stdout); }
const read = async (path: string) => JSON.parse(await readFile(path, 'utf8'));
const recover = (id: string) => ['recover', '--run', id, '--confirm-stopped'];
const status = async (f: Fixture, id: string) => ok(await f.cli(['status', '--run', id]));
const main = (f: Fixture) => f.realGit(['--git-dir', f.remote, 'rev-parse', 'main']);
async function advanceMain(f: Fixture) {
  await f.realGit(['fetch', 'origin', 'main']);
  await f.realGit(['checkout', '--detach', 'origin/main']);
  await f.realGit(['commit', '--allow-empty', '-m', 'Other change']);
  await f.realGit(['push', 'origin', 'HEAD:main']);
}
async function merged(f: Fixture) {
  ok(await f.start());
  await f.scenario({ approved: true, publishApproved: true });
  ok(await f.resume()); await f.merge();
  return (await f.current()).id;
}

// Stop only the synthetic coordinator, immediately after a selected durable write.
async function crashAfter(f: Fixture, args: string[], pathPattern: RegExp) {
  const hook = join(f.dir, 'interrupt.mjs');
  await writeFile(hook, `import fs from 'node:fs/promises';
    import { syncBuiltinESMExports } from 'node:module';
    const rename = fs.rename;
    fs.rename = async (from, to) => {
      await rename(from, to);
      if (${pathPattern}.test(to)) process.kill(process.pid, 'SIGKILL');
    };
    syncBuiltinESMExports();`);
  const stopped = await command(process.execPath, ['--import', hook, join(f.root, 'dist/src/cli.js'), ...args], { env: f.env, cwd: f.repo, timeoutMs: 120000 });
  assert.equal(stopped.code, 128, stopped.stderr);
}

test('a quota failure with a final report can resume with its original approval and tests', async () => {
  const f = await fixture();
  try {
    ok(await f.start()); await f.scenario({ approved: true, quotaRole: 'builder' });
    assert.notEqual((await f.resume()).code, 0);
    const paused = await f.current(), id = paused.id, before = await status(f, id);
    assert.equal(before.usage.tokens.unknown, 1);
    assert.match(before.next.join(' '), /recover --run .* --confirm-stopped/);
    await f.scenario({ approved: true });
    assert.match((await f.resume()).stderr, /unknown token usage/);
    assert.deepEqual(await f.current(), paused);
    const dir = join(f.state, 'runs', id);
    await crashAfter(f, recover(id), /\/usage\/builder-.*\.json$/);
    await crashAfter(f, recover(id), /\/usage\/builder-.*\.json$/);
    for (let i = 0; i < 2; i++) {
      ok(await f.cli(recover(id)));
      const after = await status(f, id);
      assert.equal(after.usage.tokens.consumed, before.usage.tokens.consumed + 15);
      assert.equal(after.usage.tokens.unknown, 0);
      assert.equal(after.usage.calls, before.usage.calls);
      assert.equal(after.usage.activeMs, before.usage.activeMs);
      assert.match(after.next.join(' '), /resume --run/);
      assert.deepEqual(await f.current(), paused);
      await assert.rejects(access(join(dir, 'executing')), { code: 'ENOENT' });
      assert.deepEqual((await f.ledger()).repositories, {});
    }
    const path = join(dir, 'model-budget.json'), original = await read(path);
    // Each synthetic call below its own allowance can still exhaust the run budget.
    const example = Object.values(original.reservations)[0] as object;
    for (const [count, consumed, reason] of [[10, 950, /token allowance/], [POLICY.maxModelCalls, 10, /model-call usage budget/]] as const) {
      const reservations = Object.fromEntries(Array.from({ length: count }, (_, i) => [`prior-${i}`, { ...example, consumed }]));
      await writeFile(path, JSON.stringify({ ...original, reservations }));
      assert.match((await f.resume()).stderr, reason);
      assert.match((await status(f, id)).next.join(' '), /cancel --run/);
      assert.deepEqual(await f.current(), paused);
    }
    await writeFile(path, JSON.stringify(original));
    assert.equal((await f.events()).filter(event => event.role === 'builder').length, 1);
    ok(await f.resume());
    const done = await f.current();
    assert.equal(done.state, 'human-merge-review');
    assert.equal(done.suite, paused.suite); assert.equal(done.approvalRef, paused.approvalRef);
    assert.equal((await f.events()).filter(event => event.role === 'auditor-tests').length, 1);
    assert.equal((await f.events()).filter(event => event.role === 'builder').length, 2);
  } finally { await f.cleanup(); }
});

test('invalid model evidence leaves the charge intact but releases the permit for cancellation', async () => {
  const f = await fixture();
  try {
    await f.scenario({ quotaRole: 'scout' }); await f.start();
    const id = (await f.current()).id, dir = join(f.state, 'runs', id);
    const path = join(dir, 'effects', (await readdir(join(dir, 'effects')))[0]!);
    const record = await read(path);
    record.result.stdout = JSON.stringify({ ...JSON.parse(record.result.stdout), model: 'claude-other' });
    await writeFile(path, JSON.stringify(record));
    await mkdir(join(dir, 'executing'));
    await writeFile(join(dir, 'executing/owner.json'), JSON.stringify({ pid: 2147483647 }));
    assert.match(ok(await f.cli(recover(id))).action, /cancel/i);
    const after = await status(f, id);
    assert.equal(after.usage.tokens.unknown, 1);
    await assert.rejects(access(join(dir, 'evidence-receipts.json')), { code: 'ENOENT' });
    assert.match(after.next.join(' '), /cancel --run/); assert.doesNotMatch(after.next.join(' '), /resume|recover --run/);
    assert.deepEqual((await f.ledger()).repositories, {});
    ok(await f.cli(['cancel', '--run', id]));
  } finally { await f.cleanup(); }
});

test('recovery keeps the merge, isolates partial output and recognises the last push at zero time', async () => {
  const f = await fixture();
  try {
    const id = await merged(f), dir = join(f.state, 'runs', id), budget = join(dir, 'model-budget.json');
    const merge = await main(f);
    await f.scenario({ approved: true, merged: true, archivePartial: true });
    assert.notEqual((await f.resume()).code, 0);
    const partial = (await readdir(dir)).find(name => name.startsWith('archive-') && !name.endsWith('.json'))!;
    const file = join(dir, partial, 'openspec/specs/contract/spec.md');
    await writeFile(file, 'Partial output\n');
    await advanceMain(f);
    assert.notEqual((await f.resume()).code, 0);
    assert.equal((await read(budget)).reservations['archive-1'], undefined);
    assert.match((await status(f, id)).next.join(' '), /recover --run/);
    ok(await f.cli(recover(id)));
    assert.equal((await f.current()).mergeCommit, merge);
    const remaining = POLICY.activeTimeoutMs - (await status(f, id)).usage.activeMs;
    const value = await read(budget);
    value.reservations.elapsed = { kind: 'execution', timeoutMs: remaining, durationMs: remaining - 90000 };
    await writeFile(budget, JSON.stringify(value));
    await crashAfter(f, ['resume', '--run', id], /\/archive\.json$/);
    const delivered = await main(f);
    assert.equal((await f.current()).state, 'merged');
    assert.match((await status(f, id)).next.join(' '), /resume --run/);
    // Recreate the earlier crash boundary just after the push but before the completion record.
    const effectPath = join(dir, 'effects/archive-1.json'), effect = await read(effectPath);
    assert.equal(effect.result.stdout, delivered);
    effect.status = 'running'; delete effect.result;
    await writeFile(effectPath, JSON.stringify(effect));
    const charged = await read(budget);
    delete charged.reservations['archive-1'].durationMs;
    await writeFile(budget, JSON.stringify(charged));
    await advanceMain(f);
    await crashAfter(f, recover(id), /\/model-budget\.json$/);
    for (let index = 0; index < 2; index++) {
      assert.equal((await read(join(dir, 'observations.json'))).observations['recovery:interruption'].outcome, 'pass');
      ok(await f.cli(recover(id)));
      assert.equal((await f.current()).state, 'merged');
      assert.equal((await status(f, id)).usage.activeMs, POLICY.activeTimeoutMs);
      assert.deepEqual((await f.ledger()).repositories, {});
    }
    ok(await f.resume()); ok(await f.resume());
    assert.equal((await f.current()).state, 'archived');
    assert.equal((await read(join(dir, 'archive.json'))).archiveCommit, delivered);
    assert.equal(await readFile(file, 'utf8'), 'Partial output\n');
    assert.equal((await f.events()).filter(event => event.effect === 'archive').length, 2);
    assert.equal((await f.events()).filter(event => event.kind === 'archive').length, 1);
    assert.deepEqual((await f.ledger()).owners, {});
  } finally { await f.cleanup(); }
});

test('an undelivered archive can retry on a newer main without replacing its first receipt', async () => {
  const f = await fixture();
  try {
    const id = await merged(f), dir = join(f.state, 'runs', id);
    await f.scenario({ merged: true, pushBefore: 'archive' });
    assert.notEqual((await f.resume()).code, 0);
    const path = join(dir, 'archive-0.json'), receipt = await read(path);
    assert.notEqual(receipt.commit, await main(f));
    assert.equal((await read(join(dir, 'observations.json'))).observations['recovery:interruption'], undefined);
    await advanceMain(f); ok(await f.cli(recover(id)));
    const before = await main(f);
    await writeFile(path, JSON.stringify({ ...receipt, tree: 'a'.repeat(40) }));
    assert.match((await f.resume()).stderr, /differs from receipt/);
    assert.equal(await main(f), before);
    await writeFile(path, JSON.stringify(receipt));
    ok(await f.resume());
    assert.deepEqual(await read(path), receipt);
    assert.equal((await read(join(dir, 'archive.json'))).archiveCommit, await main(f));
    assert.equal((await f.events()).filter(event => event.effect === 'archive').length, 2);
    assert.equal((await f.events()).filter(event => event.kind === 'archive').length, 2);
  } finally { await f.cleanup(); }
});

test('a move into OpenSpec cannot hide a code deletion or reset the archive retry limit', async () => {
  const f = await fixture();
  try {
    const id = await merged(f), before = await main(f);
    await f.scenario({ merged: true, archiveRename: true });
    for (let i = 0; i < 2; i++) {
      assert.match((await f.resume()).stderr, /archive attempted to modify implementation/);
      ok(await f.cli(recover(id)));
    }
    assert.match((await status(f, id)).next.join(' '), /operator review/);
    assert.match((await f.resume()).stderr, /retry budget exhausted/);
    assert.equal(await main(f), before);
    assert.equal((await f.events()).filter(event => event.effect === 'archive').length, 2);
    assert.equal((await f.events()).filter(event => event.kind === 'archive').length, 0);
  } finally { await f.cleanup(); }
});

test('a final undelivered commit permits a delivery check but never a third push', async () => {
  const f = await fixture();
  try {
    const id = await merged(f), before = await main(f);
    await f.scenario({ merged: true, rejectArchives: true });
    for (let i = 0; i < 2; i++) {
      assert.match((await f.resume()).stderr, /publication unconfirmed/);
      ok(await f.cli(recover(id)));
    }
    assert.match((await status(f, id)).next.join(' '), /check whether the archive reached main/);
    assert.match((await f.resume()).stderr, /retry budget exhausted.*operator review/);
    assert.equal(await main(f), before);
    assert.equal((await f.events()).filter(event => event.effect === 'archive').length, 1);
    assert.equal((await f.events()).filter(event => event.kind === 'archive').length, 2);
  } finally { await f.cleanup(); }
});

for (const signalAfterTurn of [false, true]) test(`Builder host faults cannot turn a ${signalAfterTurn ? 'signal' : 'successful call'} into a provider error`, async () => {
  const f = await fixture();
  try {
    ok(await f.start());
    const id = (await f.current()).id, dir = join(f.state, 'runs', id);
    // Fail the host's post-bridge write after a signal, or reject a protected change at import.
    if (signalAfterTurn) await mkdir(join(dir, 'builder-context-usage.json'));
    await f.scenario({ approved: true, builderChangesConfig: !signalAfterTurn, signalAfterTurn });
    assert.match((await f.resume()).stderr, /unknown token/);
    const path = (await readdir(join(dir, 'effects'))).find(name => name.startsWith('builder-'))!;
    const { result } = await read(join(dir, 'effects', path));
    assert.match(result.stdout, /turn.completed/);
    assert.match(result.stderr, signalAfterTurn ? /EISDIR|ENOTDIR/ : /protected configuration/);
    assert.equal(result.code, 1); assert.equal(result.providerExit, undefined);
    assert.match(ok(await f.cli(recover(id))).action, /cancel/i);
  } finally { await f.cleanup(); }
});

test('a damaged observation record cannot prevent cleanup or cancellation after a crash', async () => {
  const f = await fixture();
  try {
    await f.scenario({ quotaRole: 'scout' }); await f.start();
    const id = (await f.current()).id, dir = join(f.state, 'runs', id);
    const path = join(dir, 'model-budget.json'), budget = await read(path);
    const key = Object.keys(budget.reservations)[0]!, effect = join(dir, 'effects', key + '.json');
    const saved = await read(effect);
    saved.status = 'running'; delete saved.result; delete budget.reservations[key].durationMs;
    await writeFile(effect, JSON.stringify(saved)); await writeFile(path, JSON.stringify(budget));
    await writeFile(join(dir, 'observations.json'), '{');
    await mkdir(join(dir, 'executing'));
    await writeFile(join(dir, 'executing/owner.json'), JSON.stringify({ pid: 2147483647 }));
    const recovered = ok(await f.cli(recover(id)));
    assert.match(recovered.evidenceWarning, /evidence unavailable/i);
    assert.match(recovered.action, /cancel/i);
    await assert.rejects(access(join(dir, 'executing')), { code: 'ENOENT' });
    await assert.rejects(access(join(dir, 'evidence-receipts.json')), { code: 'ENOENT' });
    assert.deepEqual((await f.ledger()).repositories, {});
    const settled = await read(path);
    assert.equal(settled.reservations[key].durationMs, saved.timeoutMs);
    assert.equal(settled.reservations[key].consumed, undefined);
    ok(await f.cli(recover(id)));
    assert.deepEqual(await read(path), settled);
    ok(await f.cli(['cancel', '--run', id]));
    assert.deepEqual((await f.ledger()).owners, {});
  } finally { await f.cleanup(); }
});
