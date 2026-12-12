import assert from 'node:assert/strict';
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { parseArguments, recoveryHint, validateArguments } from '../src/application/cli-arguments.js';
import { fixture } from './helpers/coordinator.js';

const anchor = 'run-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const target = 'run-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const open = ['authorize-window', '--run', anchor, '--limits', 'limits.json', '--max-runs'];
const claim = ['claim-pilot', '--window', anchor, '--run', target];

test('window commands require their own flags and accept either JSON position', () => {
  for (const args of [
    [...open, '1'], [...open, '4'], claim, ['window-status', '--window', anchor], ['close-window', '--window', anchor],
  ]) {
    const [name, ...flags] = args;
    assert.ok(validateArguments([name!, '--help'])!.includes(args[1]!));
    assert.deepEqual(parseArguments([name!, '--json', ...flags]).args, args);
    assert.equal(validateArguments([...args, '--json']), undefined);
    for (let i = 1; i < args.length; i += 2) {
      assert.throws(() => validateArguments(args.toSpliced(i, 2)), /is required/);
      assert.throws(() => validateArguments([...args, args[i]!, args[i + 1]!]), /duplicate option/);
    }
  }
  assert.equal(validateArguments(['claim-pilot', '--run', anchor, '--window', anchor]), undefined);
  for (const count of ['0', '-1', '5', '01', '1.0', '1e0', '0x2', ' 2', '3 ', 'Infinity']) {
    assert.throws(() => validateArguments([...open, count]), /--max-runs/);
  }
  for (const args of [[...open, '1', '--yes'], [...claim, '--limits', 'other.json'], ['resume', '--window', anchor]]) {
    assert.throws(() => validateArguments(args), /unknown option/);
  }
  assert.match(recoveryHint('claim-pilot', 'no slots remain'), /window-status --window ID/);
});

test('invalid window commands stop before the CLI reserves the host or opens a log', async () => {
  const f = await fixture({ prerequisitesOnly: true, approvalMode: 'local' });
  try {
    for (const args of [
      [...open, '5'], ['authorize-window', '--run', anchor, '--limits', 'limits.json'],
      ['claim-pilot', '--window', anchor, '--run', 'invalid'], ['claim-pilot', '--run', target],
      ['window-status', '--window', '../other'], ['close-window', '--window', 'invalid'],
    ]) {
      const result = await f.cli([...args, '--json']);
      assert.equal(result.code, 1);
      assert.match(JSON.parse(result.stderr).error, /--max-runs|--window|invalid run identifier/);
    }
    await assert.rejects(readdir(join(f.home, 'Library/Logs/aegean')), /ENOENT/);
    await assert.rejects(readdir(join(f.state, 'host-activity')), /ENOENT/);
  } finally { await f.cleanup(); }
});

test('a wrong limits file does not disclose its text', async () => {
  const f = await fixture({ prerequisitesOnly: true, approvalMode: 'local' });
  try {
    const path = join(f.dir, 'wrong-file');
    for (const text of ['SYNTHETIC_PRIVATE_TEXT', '{"SYNTHETIC_PRIVATE_TEXT":true}']) {
      await writeFile(path, text);
      for (const args of [
        ['authorize-pilot', '--run', anchor, '--limits', path],
        ['authorize-window', '--run', anchor, '--limits', path, '--max-runs', '2'],
      ]) {
        const result = await f.cli(args);
        assert.equal(result.code, 1);
        assert.match(JSON.parse(result.stderr).error, /Invalid pilot limits file/);
        assert.doesNotMatch(result.stderr + result.stdout, /SYNTHETIC_PRIVATE_TEXT/);
      }
    }
  } finally { await f.cleanup(); }
});

test('a run on another host and a missing local run keep ordinary guidance', async () => {
  const f = await fixture({ prerequisitesOnly:true, approvalMode:'local' });
  try {
    const prepared = await f.cli(['prepare', '--request', join(f.dir, 'request.md')]);
    assert.equal(prepared.code, 0, prepared.stderr);
    const id = JSON.parse(prepared.stdout).id;
    const status = async () => {
      const result = await f.cli(['status', '--run', id]);
      assert.equal(result.code, 0, result.stderr);
      return JSON.parse(result.stdout);
    };
    const before = await status();
    assert.equal(before.pilotState, 'none');
    const local = join(f.state, 'runs', id, 'run.json');
    await rename(local, local + '.retained');
    const unknown = await status();
    assert.equal(unknown.pilotState, 'unknown');
    assert.deepEqual(unknown.next, before.next);
    const path = join(f.state, 'settings.json');
    const settings = JSON.parse(await readFile(path, 'utf8'));
    settings.host = '88888888-8888-4888-8888-888888888888';
    await writeFile(path, JSON.stringify(settings));
    const foreign = await status();
    assert.equal(foreign.pilotState, 'foreign');
    assert.deepEqual(foreign.next, before.next);
  } finally { await f.cleanup(); }
});
