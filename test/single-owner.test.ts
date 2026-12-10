import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Source checks: a fact with one owner must not be copied back into another module.
async function sources(): Promise<Map<string, string>> {
  const files = (await readdir('src', { recursive: true })).filter(name => name.endsWith('.ts')).sort();
  return new Map(await Promise.all(files.map(async name => [join('src', name), await readFile(join('src', name), 'utf8')] as const)));
}
/** Each place where `token` occurs in `text`, as an index. */
function places(text: string, token: RegExp): number[] {
  return [...text.matchAll(new RegExp(token.source, 'g'))].map(match => match.index);
}

// Every other 60,000 in the source is a minute in milliseconds or a command timeout, not the request limit.
const TIME_USES: readonly (readonly [string, string])[] = [
  ['src/application/cli-output.ts', 'ms < 60_000'],
  ['src/application/decision-commands.ts', 'Date.now()) / 60_000'],
  ['src/application/definition.ts', 'expiryMinutes * 60_000'],
  ['src/application/guide.ts', 'g.now()) / 60_000'],
  ['src/cli.ts', "required('--active-minutes')) * 60000"],
  ['src/cli.ts', 'timeoutMs: 60000'],
  ['src/domain/guide.ts', 'activeTimeoutMs / 60_000'],
  ['src/domain/pilot-limits.ts', 'activeMinutes * 60_000'],
  ['src/domain/pilot-limits.ts', 'expiresInMinutes * 60_000'],
  ['src/domain/review-page.ts', 'ms / 60_000'],
];
const REQUEST_LIMIT_OWNER = ['src/domain/run.ts', 'export const REQUEST_MAX_BYTES = 60_000;'] as const;

test('the request byte limit has one owner: REQUEST_MAX_BYTES', async () => {
  const token = /\b60_?000\b/;
  let owners = 0;
  for (const [file, text] of await sources()) {
    const explained = new Set<number>();
    for (const [allowed, expression] of [...TIME_USES, REQUEST_LIMIT_OWNER]) {
      if (allowed !== file) continue;
      for (let at = text.indexOf(expression); at >= 0; at = text.indexOf(expression, at + 1)) {
        for (const offset of places(expression, token)) explained.add(at + offset);
        if (expression === REQUEST_LIMIT_OWNER[1]) owners++;
      }
    }
    for (const at of places(text, token)) {
      const line = text.slice(0, at).split('\n').length;
      assert.ok(explained.has(at), `${file}:${line} writes the request limit 60000; import REQUEST_MAX_BYTES from src/domain/run.ts`);
    }
  }
  assert.equal(owners, 1, 'src/domain/run.ts declares REQUEST_MAX_BYTES once');
});

// Each candidate container flag and the candidate user have one owner in src/adapters/verifier.ts.
const HARDENING_OWNER = 'src/adapters/verifier.ts';
const FLAGS = ['--network=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--user=', '--pids-limit=64', '--memory=512m', '--cpus=1'];

test('the candidate container flags and the candidate user have one owner', async () => {
  const files = await sources();
  const owner = files.get(HARDENING_OWNER)!;
  const declaration = owner.split('\n').find(line => line.startsWith('export const CANDIDATE_HARDENING'));
  assert.ok(declaration, `${HARDENING_OWNER} declares CANDIDATE_HARDENING`);
  for (const flag of FLAGS) {
    const found = [...files].flatMap(([file, text]) => places(text, new RegExp(flag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).map(() => file));
    assert.deepEqual(found, [HARDENING_OWNER], `${flag} is written ${found.length} times (${found.join(', ')}); spread CANDIDATE_HARDENING instead`);
    assert.ok(declaration.includes(flag), `${flag} is in the CANDIDATE_HARDENING declaration`);
  }
  const users = [...files].flatMap(([file, text]) => text.split('\n').flatMap((line, index) => /\b65534\b/.test(line) ? [`${file}:${index + 1}`] : []));
  assert.equal(users.length, 1, `the candidate user ID is written on ${users.join(', ')}; use CANDIDATE_USER`);
  assert.match(owner.split('\n')[Number(users[0]!.split(':')[1]) - 1]!, /^export const CANDIDATE_USER = \{ uid: 65534, gid: 65534 \} as const;$/);
});
