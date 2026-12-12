import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { assertWindowTime, parsePilotLimits, windowTotals } from '../src/domain/pilot-limits.js';
import { publishWindowRecord, readWindowRecord } from '../src/adapters/window-files.js';

const limits = { schemaVersion:1, expiresInMinutes:30, maxModelCalls:4, activeMinutes:15, maxRepairs:1, maxRevisions:2 };
const { budget, expiresAt } = parsePilotLimits(limits, 100);
const tokens = { enforcement:'monitored' as const, maxTokensPerRun:1000, maxTokensPerCall:500 };

test('a window has a fixed safe total and a single exclusive expiry', () => {
  assert.deepEqual(windowTotals(3, budget, tokens), { maxModelCalls:12, activeMinutes:45, maxRepairs:3, maxRevisions:6, monitoredTokens:3000 });
  for (const count of [0, 1.2, 5]) assert.throws(() => windowTotals(count, budget, tokens));
  assert.throws(() => windowTotals(2, budget, { ...tokens, maxTokensPerRun:Number.MAX_SAFE_INTEGER }));
  assertWindowTime(100, expiresAt, expiresAt - 1);
  assert.throws(() => assertWindowTime(100, expiresAt, expiresAt), /expired/);
  assert.throws(() => assertWindowTime(100, expiresAt, 99));
  assert.throws(() => assertWindowTime(100, 100 + 86_400_001, 101));
});

test('a reservation becomes visible once and a partial or linked slot cannot count as free', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'window-files-')));
  try {
    const slot = join(dir, 'slot-1');
    assert.equal(await readWindowRecord(slot), undefined);
    const writers = await Promise.allSettled([1,2].map(n => publishWindowRecord(slot, { n })));
    assert.equal(writers.filter(r => r.status === 'fulfilled').length, 1);
    const winner = await readWindowRecord(slot);
    assert.ok([1,2].some(n => JSON.stringify(winner) === JSON.stringify({ n })));
    await assert.rejects(publishWindowRecord(slot, { n: 3 }));
    assert.deepEqual(await readWindowRecord(slot), winner);
    assert.deepEqual(await readdir(dir), ['slot-1']);
    const empty = join(dir, 'slot-2');
    await mkdir(empty, { mode:0o700 });
    await assert.rejects(readWindowRecord(empty));
    await assert.rejects(publishWindowRecord(empty, { n: 4 }));
    await writeFile(join(empty, 'record.json'), 'broken', { mode:0o600 });
    await assert.rejects(readWindowRecord(empty));
    await assert.rejects(publishWindowRecord(join(dir, 'slot-3'), {}, () => { throw new Error('interrupted'); }));
    assert.equal(await readWindowRecord(join(dir, 'slot-3')), undefined);
    await symlink(slot, join(dir, 'slot-4'));
    await assert.rejects(readWindowRecord(join(dir, 'slot-4')));
  } finally { await rm(dir, { recursive:true, force:true }); }
});
