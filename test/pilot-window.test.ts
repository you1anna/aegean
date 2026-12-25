import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { GitLedger } from '../src/adapters/ledger.js';
import { command, type Result } from '../src/adapters/process.js';
import { executionLock } from '../src/adapters/run-lock.js';
import { parsePilotLimits } from '../src/domain/pilot-limits.js';
import type { Run } from '../src/domain/run.js';
import { fixture } from './helpers/coordinator.js';

type Fixture = Awaited<ReturnType<typeof fixture>>;
const options = { approvalMode: 'local', prerequisitesOnly: true } as const;
const limits = { schemaVersion: 1, expiresInMinutes: 30, maxModelCalls: 6, activeMinutes: 20, maxRepairs: 1, maxRevisions: 1 };
const folder = (f: Fixture, id: string) => join(f.state, 'runs', id);
const read = async (file: string) => JSON.parse(await readFile(file, 'utf8'));
const success = (result: Result) => {
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout);
};
const claim = (f: Fixture, window: string, id: string) => f.cli(['claim-pilot', '--window', window, '--run', id]);
const status = async (f: Fixture, window: string) => success(await f.cli(['window-status', '--window', window]));

async function prepare(f: Fixture, request: string): Promise<string> {
  const path = join(f.dir, 'request.md');
  await writeFile(path, request);
  const { id, reused, state } = success(await f.cli(['prepare', '--request', path]));
  assert.equal(reused, false);
  assert.equal(state, 'requested');
  return id;
}

// Each child uses the fixture release, home and local Git remotes. Substitute only the interactive decision.
async function decision(f: Fixture, id: string, action: 'window' | 'approve' | 'publish' | 'pilot', maxRuns = 2) {
  const modulePath = (path: string) => JSON.stringify(pathToFileURL(join(f.root, 'dist/src', path)).href);
  const script = `
    import { randomUUID } from 'node:crypto';
    import { digest } from ${modulePath('domain/digest.js')};
    import { windowCoordinator } from ${modulePath('application/pilot-window.js')};
    import { decisionCoordinator } from ${modulePath('application/decision-commands.js')};
    const [root, id, action, limits, maxRuns] = process.argv.slice(1);
    const signal = new AbortController().signal;
    const confirm = async (kind, run, summary, artifact, actor, authenticate) => {
      if (kind !== action || run !== id) throw new Error('incorrect decision scope');
      if (kind === 'window' && (!summary.includes('future requests') || !summary.includes('monitored token') ||
          !summary.includes('Total for ' + maxRuns + ' slots') ||
          summary.includes('exceed the time left') !== (Number(maxRuns) > 1)))
        throw new Error('the window summary omits scope, totals or the deadline warning');
      await authenticate();
      const binding = digest(JSON.stringify(artifact));
      return { schemaVersion: 1, id: randomUUID(), action, run, actor, binding, decidedAt: Date.now() };
    };
    const result = action === 'window'
      ? await windowCoordinator(confirm)(root, id, JSON.parse(limits), Number(maxRuns), signal)
      : await decisionCoordinator(confirm)(root, id, action, action === 'pilot' ? JSON.parse(limits) : {}, signal);
    console.log(JSON.stringify(result));`;
  const args = ['--input-type=module', '-e', script, f.root, id, action, JSON.stringify(parsePilotLimits(limits)), String(maxRuns)];
  return success(await command(process.execPath, args, { cwd: f.repo, env: f.env, timeoutMs: 120_000 }));
}

async function evidence(f: Fixture, id: string) {
  const { references }: { references: { path: string }[] } = await read(join(folder(f, id), 'evidence-receipts.json'));
  return Promise.all(references.map(({ path }) => read(join(f.state, path))));
}

// Only the fixture process sees the later time. Keep elapsed times monotonic within that child.
function afterExpiry(f: Fixture, expiresAt: string, args: string[]) {
  const script = `
    import { pathToFileURL } from 'node:url';
    const now = Date.now, offset = Date.parse(process.argv.splice(1, 1)[0]) + 1 - now();
    Date.now = () => now() + offset;
    await import(pathToFileURL(process.argv[1]).href);`;
  return command(process.execPath, ['--input-type=module', '-e', script, expiresAt, join(f.root, 'dist/src/cli.js'), ...args],
    { cwd: f.repo, env: f.env, timeoutMs: 120_000 });
}

async function finalize(f: Fixture, run: Run, expiresAt?: string) {
  const module = pathToFileURL(join(f.root, 'dist/src/application/run-evidence.js')).href;
  const script = `
    import { finalizeRunEvidence } from ${JSON.stringify(module)};
    const [root, dir, run, expiresAt] = process.argv.slice(1);
    if (expiresAt) Date.now = () => Date.parse(expiresAt) + 1;
    await finalizeRunEvidence(root, dir, JSON.parse(run));`;
  return command(process.execPath, ['--input-type=module', '-e', script, f.root, folder(f, run.id),
    JSON.stringify(run), expiresAt ?? ''], { cwd: f.repo, env: f.env, timeoutMs: 120_000 });
}

async function assertUnknown(f: Fixture, id: string, detail: RegExp, kinds = ['lifecycle', 'live-loop', 'real-pilot']) {
  const receipts = await evidence(f, id);
  assert.deepEqual(receipts.map(item => item.kind).sort(), kinds);
  for (const receipt of receipts) {
    assert.equal(receipt.outcome, 'unknown');
    const report = await read(join(f.state, receipt.report.path));
    assert.ok(report.observations.length);
    for (const observation of report.observations) {
      assert.equal(observation.outcome, 'unknown');
      assert.match(observation.detail, detail);
    }
  }
}

test('one window admits a later request after anchor cancellation and keeps each human gate through archive', async () => {
  const f = await fixture(options);
  try {
    const anchor = await prepare(f, 'Print a synthetic value.');
    const file = join(f.dir, 'limits.json');
    await writeFile(file, JSON.stringify(limits));
    const pipe = await f.cli(['authorize-window', '--run', anchor, '--limits', file, '--max-runs', '2']);
    assert.notEqual(pipe.code, 0);
    assert.match(pipe.stderr, /interactive terminal/);
    assert.notEqual((await f.cli(['window-status', '--window', anchor])).code, 0);
    await decision(f, anchor, 'window');
    success(await f.cli(['cancel', '--run', anchor]));
    const id = await prepare(f, 'Print ok.');
    const snapshot = await status(f, anchor);
    assert.equal(snapshot.remaining, 2);
    assert.equal(snapshot.closed, false);
    assert.equal(snapshot.expired, false);
    // Neither prepare nor an ordinary resume may silently take a slot.
    assert.notEqual((await f.resume()).code, 0);
    assert.deepEqual((await status(f, anchor)).reservations, []);
    const first = success(await claim(f, anchor, id));
    assert.equal(first.window, anchor);
    assert.equal(first.run, id);
    assert.equal(first.expiresAt, snapshot.expiresAt);
    assert.equal(first.slot, 1);
    assert.equal((await f.events()).filter(event => event.role).length, 0);
    success(await f.resume());
    assert.equal((await f.current()).state, 'spec-drafted');
    assert.deepEqual((await f.events()).filter(event => event.role).map(event => event.role), ['scout']);
    const approval = await f.cli(['approve', '--run', id]);
    assert.notEqual(approval.code, 0);
    assert.match(approval.stderr, /interactive terminal/);
    await decision(f, id, 'approve');
    success(await f.resume());
    const candidate = await f.current();
    assert.equal(candidate.state, 'human-merge-review');
    assert.equal(candidate.verification, 'pass');
    assert.equal(candidate.publicationRef, undefined);
    assert.equal((await f.events()).some(event => event.effect === 'pr-create'), false);
    await decision(f, id, 'publish');
    success(await f.resume());
    assert.equal((await f.current()).state, 'human-merge-review');
    await f.scenario({ merged: true });
    await f.merge();
    // A damaged anchor must stop the archive and preserve the observations for a retry.
    const request = join(folder(f, anchor), 'request.md');
    const bytes = await readFile(request);
    await writeFile(request, 'Corrupt anchor.');
    assert.notEqual((await f.resume()).code, 0);
    assert.equal((await f.events()).some(event => event.effect === 'push' && event.kind === 'archive'), false);
    await assert.rejects(readFile(join(folder(f, id), 'archive.json')), { code: 'ENOENT' });
    assert.deepEqual((await f.ledger()).repositories, {});
    const run = await f.current();
    const damaged = await finalize(f, run);
    assert.notEqual(damaged.code, 0);
    assert.match(damaged.stderr, /human authorization is stale/);
    const receipt = join(folder(f, id), 'evidence-receipts.json');
    await assert.rejects(readFile(receipt), { code: 'ENOENT' });
    await writeFile(request, bytes);
    // A failed control fetch at the last grant check must also permit a retry.
    const offline = f.control + '.offline';
    await rename(f.control, offline);
    try {
      const unavailable = await finalize(f, run);
      assert.notEqual(unavailable.code, 0);
      assert.match(unavailable.stderr, /control Git operation failed/);
      await assert.rejects(readFile(receipt), { code: 'ENOENT' });
    } finally { await rename(offline, f.control); }
    success(await f.resume());
    assert.equal((await f.current()).state, 'archived');
    const receipts = await evidence(f, id);
    assert.deepEqual(receipts.map(item => [item.kind, item.outcome]).sort(),
      [['lifecycle', 'pass'], ['live-loop', 'pass'], ['real-pilot', 'pass']]);
    assert.equal(success(await f.cli(['doctor'])).fullWorkflowReady, false);
    const expired = await finalize(f, await f.current(), snapshot.expiresAt);
    assert.equal(expired.code, 0, expired.stderr);
    await assertUnknown(f, id, /expired/i);
  } finally { await f.cleanup(); }
});

test('the last slot has one winner and no refund after cancellation', async () => {
  const f = await fixture(options);
  try {
    const anchor = await prepare(f, 'Print ok.');
    await decision(f, anchor, 'window', 1);
    const other = await prepare(f, 'Print ok again.');
    const ids = [anchor, other];
    const results = await Promise.all(ids.map(id => claim(f, anchor, id)));
    const won = results.findIndex(result => result.code === 0);
    assert.equal(results.filter(result => result.code === 0).length, 1, results.map(r => r.stderr).join('\n'));
    const winner = ids[won]!, loser = ids[1 - won]!;
    const snapshot = await status(f, anchor);
    assert.equal(snapshot.remaining, 0);
    assert.equal(snapshot.reservations.length, 1);
    assert.equal(snapshot.reservations[0].run, winner);
    assert.equal(snapshot.reservations[0].slot, 1);
    assert.equal(success(await claim(f, anchor, winner)).alreadyAuthorized, true);
    assert.notEqual((await claim(f, anchor, loser)).code, 0);
    success(await f.cli(['cancel', '--run', winner]));
    assert.notEqual((await claim(f, anchor, loser)).code, 0);
    assert.deepEqual((await status(f, anchor)).reservations, snapshot.reservations);
    await assert.rejects(readFile(join(folder(f, loser), 'pilot.json')), { code: 'ENOENT' });
    assert.equal((await f.events()).filter(event => event.role).length, 0);
  } finally { await f.cleanup(); }
});

test('closure with a busy repository preserves the interrupted reservation and blocks new claims', async () => {
  const f = await fixture(options);
  try {
    const anchor = await prepare(f, 'Print ok.');
    await decision(f, anchor, 'window');
    const id = await prepare(f, 'Print one more value.');
    const receipt = join(folder(f, id), 'pilot.json');
    const first = success(await claim(f, anchor, id));
    const original = await read(receipt);
    // Reproduce a stop after the slot was committed and before the receipt reached disk.
    await unlink(receipt);
    const dir = folder(f, anchor);
    const marker = join(dir, 'window-closed', 'record.json');
    const ledger = new GitLedger(f.control);
    const local = await read(join(dir, 'run.json'));
    const host = (await f.current()).host;
    const unlock = await executionLock(dir);
    const held = await ledger.resumeOwned(anchor, host, local.generation);
    const generation = held.owners[anchor]!.generation;
    try {
      await writeFile(join(dir, 'run.json'), JSON.stringify({ ...local, generation }));
      success(await f.cli(['close-window', '--window', anchor]));
      const initial = await read(marker);
      success(await f.cli(['close-window', '--window', anchor]));
      assert.deepEqual(await read(marker), initial);
      const closed = await status(f, anchor);
      assert.equal(closed.closed, true);
      assert.equal(closed.reservations.length, 1);
      assert.equal(closed.reservations[0].run, id);
      assert.deepEqual(await f.ledger(), held);
    } finally {
      await ledger.releasePermits(anchor, host, generation);
      await unlock();
    }
    assert.notEqual((await claim(f, anchor, anchor)).code, 0);
    const closedBytes = await readFile(marker);
    await writeFile(marker, '{');
    assert.notEqual((await f.cli(['window-status', '--window', anchor])).code, 0);
    assert.notEqual((await claim(f, anchor, anchor)).code, 0);
    await writeFile(marker, closedBytes);
    const replay = success(await claim(f, anchor, id));
    assert.equal(replay.slot, first.slot);
    assert.equal(replay.expiresAt, first.expiresAt);
    assert.deepEqual(await read(receipt), original);
    assert.equal((await status(f, anchor)).reservations.length, 1);
    success(await f.resume());
    assert.equal((await f.current()).state, 'spec-drafted');
    // A budget charge without a completed role record forces the real recovery evidence path.
    const budgetFile = join(folder(f, id), 'model-budget.json');
    const budget = await read(budgetFile);
    budget.reservations.orphan = { kind: 'execution', timeoutMs: 1234 };
    await writeFile(budgetFile, JSON.stringify(budget));
    success(await f.cli(['recover', '--run', id, '--confirm-stopped']));
    assert.equal((await f.current()).state, 'paused');
    assert.equal((await read(budgetFile)).reservations.orphan.durationMs, 1234);
    const receipts = await evidence(f, id);
    assert.deepEqual(receipts.map(item => [item.kind, item.outcome]), [['recovery', 'unknown']]);
  } finally { await f.cleanup(); }
});

test('an older run, a different account and changed request bytes cannot take a slot and a changed receipt cannot run', async () => {
  const f = await fixture(options);
  try {
    const older = await prepare(f, 'An older request.');
    const anchor = await prepare(f, 'A new window.');
    await decision(f, anchor, 'window');
    assert.notEqual((await claim(f, anchor, older)).code, 0);
    const id = await prepare(f, 'A later request.');
    await f.scenario({ authId: 2 });
    assert.notEqual((await claim(f, anchor, id)).code, 0);
    assert.notEqual((await f.cli(['close-window', '--window', anchor])).code, 0);
    await f.scenario({});
    const request = join(folder(f, id), 'request.md');
    const text = await readFile(request);
    await writeFile(request, 'Changed after preparation.');
    assert.notEqual((await claim(f, anchor, id)).code, 0);
    await writeFile(request, text);
    assert.equal((await status(f, anchor)).remaining, 2);
    success(await claim(f, anchor, id));
    const file = join(folder(f, id), 'pilot.json');
    const record = await read(file);
    assert.equal(record.decision.action, 'window');
    assert.equal(record.decision.run, anchor);
    // A different decision UUID leaves the artifact digest intact and must still be rejected.
    record.decision.id = randomUUID();
    await writeFile(file, JSON.stringify(record));
    const view = success(await f.cli(['status', '--run', id]));
    assert.equal(view.pilotState, 'unavailable');
    assert.equal(view.pilot, undefined);
    assert.doesNotMatch(view.next.join(' '), /aegean (resume|authorize-pilot)/);
    assert.notEqual((await claim(f, anchor, id)).code, 0);
    assert.notEqual((await f.resume()).code, 0);
    assert.deepEqual(await read(file), record);
    assert.equal((await f.events()).filter(event => event.role).length, 0);
  } finally { await f.cleanup(); }
});

test('one decision covers its anchor and a later run within the same fixed budget', async () => {
  const f = await fixture(options);
  try {
    const anchor = await prepare(f, 'Print ok.');
    const opened = await decision(f, anchor, 'window');
    const second = await prepare(f, 'Print another result.');
    const extra = await prepare(f, 'One request too many.');
    assert.equal(opened.total.maxModelCalls, limits.maxModelCalls * 2);
    assert.equal(opened.total.activeMinutes, limits.activeMinutes * 2);
    assert.equal(opened.total.monitoredTokens, 20000);
    for (const [index, id] of [anchor, second].entries()) {
      const result = success(await claim(f, anchor, id));
      assert.equal(result.expiresAt, opened.expiresAt);
      assert.equal(result.slot, index + 1);
      assert.equal(success(await f.cli(['status', '--run', id])).pilotState, 'valid');
      assert.equal(success(await claim(f, anchor, id)).alreadyAuthorized, true);
    }
    const exhausted = await claim(f, anchor, extra);
    assert.notEqual(exhausted.code, 0);
    assert.match(exhausted.stderr, /no pilot window slots/);
    const windowFile = join(folder(f, anchor), 'window', 'record.json');
    const record = await read(windowFile);
    for (const patch of [{ maxRuns:3 }, { base:'0'.repeat(40) }, { expiresAt:record.artifact.expiresAt + 1 },
                         { control:'1'.repeat(64) }, { checkout:'2'.repeat(64) }]) {
      await writeFile(windowFile, JSON.stringify({ ...record, artifact:{ ...record.artifact, ...patch } }));
      assert.notEqual((await f.cli(['window-status', '--window', anchor])).code, 0);
    }
    await writeFile(windowFile, JSON.stringify(record));
    const secondSlot = join(folder(f, anchor), 'slot-2', 'record.json');
    const row = await read(secondSlot);
    await writeFile(secondSlot, JSON.stringify({ ...row, pilot:'0'.repeat(64) }));
    assert.equal(success(await f.cli(['status', '--run', second])).pilotState, 'unavailable');
    assert.equal(success(await f.cli(['status', '--run', anchor])).pilotState, 'valid');
    const original = join(folder(f, anchor), 'request.md');
    await writeFile(original, 'Changed anchor.');
    assert.equal(success(await f.cli(['status', '--run', anchor])).pilotState, 'unavailable');
    assert.equal((await f.events()).filter(e => e.role).length, 0);
  } finally { await f.cleanup(); }
});

test('expiry blocks fresh claims and interrupted retries without a second charge', async () => {
  const f = await fixture(options);
  try {
    const anchor = await prepare(f, 'Print a value.');
    const { expiresAt } = await decision(f, anchor, 'window');
    const id = await prepare(f, 'A later request.');
    success(await claim(f, anchor, anchor));
    const receipt = join(folder(f, anchor), 'pilot.json');
    await unlink(receipt);
    const before = await status(f, anchor);
    assert.equal(before.remaining, 1);
    const later = (...args: string[]) => afterExpiry(f, expiresAt, args);
    const expired = success(await later('window-status', '--window', anchor));
    assert.equal(expired.expired, true);
    assert.equal(expired.remaining, 0);
    for (const target of [anchor, id]) {
      const result = await later('claim-pilot', '--window', anchor, '--run', target);
      assert.notEqual(result.code, 0);
      assert.match(result.stderr, /expired/i);
      await assert.rejects(readFile(join(folder(f, target), 'pilot.json')), { code: 'ENOENT' });
    }
    assert.deepEqual(success(await later('window-status', '--window', anchor)).reservations, before.reservations);
    assert.equal((await f.events()).some(event => event.role), false);
  } finally { await f.cleanup(); }
});

test('a missing window and a future decision have distinct errors and cannot reserve a slot', async () => {
  const f = await fixture(options);
  try {
    const id = await prepare(f, 'Open a window.');
    const check = async (reason: RegExp) => {
      for (const args of [['window-status'], ['claim-pilot', '--run', id], ['close-window']]) {
        const result = await f.cli([...args, '--window', id]);
        assert.notEqual(result.code, 0);
        assert.match(result.stderr, reason);
      }
      await assert.rejects(readFile(join(folder(f, id), 'slot-1', 'record.json')), { code: 'ENOENT' });
      await assert.rejects(readFile(join(folder(f, id), 'pilot.json')), { code: 'ENOENT' });
    };
    await check(/no pilot window for this run/);
    await decision(f, id, 'window');
    const path = join(folder(f, id), 'window', 'record.json');
    const record = await read(path);
    record.decision.decidedAt += 600_000;
    await writeFile(path, JSON.stringify(record));
    await check(/in the future.*host clock/);
  } finally { await f.cleanup(); }
});

test('a window cannot replace an individual decision or admit a run after the remote base changes', async () => {
  const f = await fixture(options);
  try {
    const anchor = await prepare(f, 'Open a window.');
    await decision(f, anchor, 'window');
    const single = await prepare(f, 'Use an individual decision.');
    await decision(f, single, 'pilot');
    const file = join(folder(f, single), 'pilot.json');
    const original = await readFile(file);
    assert.equal((await read(file)).decision.action, 'pilot');
    assert.notEqual((await claim(f, anchor, single)).code, 0);
    assert.deepEqual(await readFile(file), original);
    const id = await prepare(f, 'Use the original base.');
    const receipt = join(folder(f, anchor), 'pilot.json');
    success(await claim(f, anchor, anchor));
    const saved = await read(receipt);
    const before = await status(f, anchor);
    await unlink(receipt);
    await f.realGit(['commit', '--allow-empty', '-m', 'Advance the synthetic project']);
    await f.realGit(['push', 'origin', 'main']);
    const stale = await claim(f, anchor, id);
    assert.notEqual(stale.code, 0);
    assert.match(stale.stderr, /remote base changed/);
    assert.equal(success(await claim(f, anchor, anchor)).slot, 1);
    assert.deepEqual(await read(receipt), saved);
    assert.deepEqual((await status(f, anchor)).reservations, before.reservations);
    await assert.rejects(readFile(join(folder(f, id), 'pilot.json')), { code: 'ENOENT' });
    assert.equal((await f.events()).some(event => event.role), false);
  } finally { await f.cleanup(); }
});

test('a damaged anchor blocks execution but recovery records unknown evidence and releases ownership of the permit', async () => {
  const f = await fixture(options);
  try {
    const anchor = await prepare(f, 'Open a window.');
    await decision(f, anchor, 'window');
    const id = await prepare(f, 'Print ok.');
    success(await claim(f, anchor, id));
    success(await f.resume());
    await decision(f, id, 'approve');
    await writeFile(join(folder(f, anchor), 'request.md'), 'Damaged request.');
    assert.notEqual((await f.resume()).code, 0);
    assert.equal((await f.current()).state, 'spec-approved');
    const path = join(folder(f, id), 'model-budget.json');
    const budget = await read(path);
    budget.reservations.orphan = { kind: 'execution', timeoutMs: 4321 };
    await writeFile(path, JSON.stringify(budget));
    success(await f.cli(['recover', '--run', id, '--confirm-stopped']));
    assert.equal((await f.current()).state, 'paused');
    assert.equal((await read(path)).reservations.orphan.durationMs, 4321);
    await assertUnknown(f, id, /unavailable/i, ['recovery']);
    assert.deepEqual((await f.ledger()).repositories, {});
    await assert.rejects(readFile(join(folder(f, id), 'executing', 'owner.json')), { code: 'ENOENT' });
    assert.deepEqual((await f.events()).filter(event => event.role).map(event => event.role), ['scout']);
  } finally { await f.cleanup(); }
});

test('a completed provider error does not prove that a pilot recovered an interruption', async () => {
  const f = await fixture(options);
  try {
    const id = await prepare(f, 'Print ok.');
    await decision(f, id, 'pilot');
    await f.scenario({ quotaRole: 'scout', missingUsage: 'scout' });
    assert.match((await f.resume()).stderr, /unknown token/);
    assert.match(success(await f.cli(['recover', '--run', id, '--confirm-stopped'])).action, /cancel/i);
    await assert.rejects(read(join(folder(f, id), 'evidence-receipts.json')), { code: 'ENOENT' });
  } finally { await f.cleanup(); }
});

test('a local fault preserves the archive retry and expiry blocks even a delivered archive', async () => {
  const f = await fixture(options);
  try {
    const id = await prepare(f, 'Print ok.'), dir = folder(f, id);
    await decision(f, id, 'pilot');
    success(await f.resume()); await decision(f, id, 'approve'); success(await f.resume());
    await decision(f, id, 'publish'); success(await f.resume()); await f.merge();
    await f.scenario({ merged: true, pushBefore: 'archive' });
    assert.match((await f.resume()).stderr, /publication unconfirmed/);
    success(await f.cli(['recover', '--run', id, '--confirm-stopped']));
    assert.equal((await read(join(dir, 'observations.json'))).observations['recovery:interruption'], undefined);
    await assert.rejects(read(join(dir, 'evidence-receipts.json')), { code: 'ENOENT' });
    const { commit } = await read(join(dir, 'archive-0.json'));
    const extra = join(dir, 'archive-work-0', 'untracked');
    await writeFile(extra, 'Unrelated file');
    assert.match((await f.resume()).stderr, /archive worktree differs/);
    assert.equal((await read(join(dir, 'model-budget.json'))).reservations['archive-1'], undefined);
    await unlink(extra);
    // Stop the ledger update after the original archive commit reaches main.
    const final = join(dir, 'archive.json');
    await mkdir(final);
    assert.notEqual((await f.resume()).code, 0);
    assert.equal(await f.realGit(['--git-dir', f.remote, 'rev-parse', 'main']), commit);
    await rmdir(final);
    const expiry = (await read(join(dir, 'pilot.json'))).artifact.expiresAt;
    const expired = await afterExpiry(f, new Date(expiry).toISOString(), ['resume', '--run', id]);
    assert.notEqual(expired.code, 0); assert.match(expired.stderr, /expired/);
    assert.equal((await f.current()).state, 'merged');
    await assert.rejects(read(final), { code: 'ENOENT' });
    success(await f.resume());
    assert.equal((await read(final)).archiveCommit, commit);
    assert.equal((await f.current()).state, 'archived');
    assert.equal((await f.events()).filter(event => event.effect === 'archive').length, 1);
    assert.equal((await f.events()).filter(event => event.kind === 'archive').length, 2);
  } finally { await f.cleanup(); }
});
