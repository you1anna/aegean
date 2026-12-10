import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BuilderSession, builderResource, builderContainerArgs } from '../src/adapters/builder-session.js';
import { containerArgs } from '../src/adapters/verifier.js';
import { prepareRun } from '../src/application/prepare.js';
import type { Result } from '../src/adapters/process.js';
import { fixture } from './helpers/coordinator.js';

// These pins were written on the commit before the single-owner refactor and passed there unchanged.
const id = '00000000-0000-4000-8000-000000000001';
const hardening = ['--network=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--user=65534:65534', '--pids-limit=64', '--memory=512m', '--cpus=1', '--tmpfs=/tmp:rw,noexec,nosuid,size=32m'];
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

test('the verifier container arguments are unchanged', () => {
  const image = `node@sha256:${'a'.repeat(64)}`;
  assert.deepEqual(containerArgs('case-1', '/tmp/candidate', image, ['node', 'app.js', '--flag']), [
    'run', '-i', '--name', 'case-1', ...hardening,
    '--mount', 'type=bind,src=/tmp/candidate,dst=/candidate,readonly', '--workdir=/candidate', '--entrypoint', 'node', image, 'app.js', '--flag']);
});

test('the Builder writer and collector container arguments are unchanged', () => {
  const resource = builderResource(id, '/tmp/aegean-pin-root');
  const writer = builderContainerArgs(resource, 'writer'), collector = builderContainerArgs(resource, 'collector');
  assert.deepEqual(writer.slice(0, -1), [
    'run', '--detach', '--name', `aegean-builder-${id}`, ...hardening,
    '--mount', `type=volume,src=aegean-builder-${id}-data,dst=/candidate,volume-nocopy`,
    '--mount', `type=bind,src=/tmp/aegean-pin-root/builder-${id}/seed,dst=/seed,readonly`,
    '--workdir=/candidate', '--entrypoint=node', resource.image, '-e']);
  assert.equal(sha256(writer.at(-1)!), '5ff0f57ba86bac844cee7b1854ad1a47929a1fecc48d3c86b26adea4aeedc74c');
  assert.deepEqual(collector.slice(0, -1), [
    'run', '--detach', '--name', `aegean-builder-${id}-capture`, ...hardening,
    '--mount', `type=volume,src=aegean-builder-${id}-data,dst=/candidate,volume-nocopy,readonly`,
    '--workdir=/candidate', '--entrypoint=node', resource.image, '-e']);
  assert.equal(collector.at(-1), 'setInterval(()=>{},1000)');
});

test('the Builder session creates its volume and containers with unchanged arguments', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aegean-pin-'));
  const resource = builderResource(id, root);
  const calls: string[][] = [];
  const execute = async (file: string, args: readonly string[]): Promise<Result> => { calls.push([file, ...args]); return { code: 0, stdout: 'ready', stderr: '', durationMs: 1, interrupted: false }; };
  try {
    await mkdir(resource.seed, { recursive: true });
    await new BuilderSession(resource, async () => {}, execute, root).start();
    // Every call goes to the Docker client with the Colima context of the verifier VM.
    const prefix = ['docker', '--context', 'colima-aegean'];
    for (const call of calls) assert.deepEqual(call.slice(0, prefix.length), prefix);
    assert.deepEqual(calls.slice(0, 4), [
      [...prefix, 'image', 'inspect', resource.image],
      [...prefix, 'volume', 'create', '--driver=local', '--opt=type=tmpfs', '--opt=device=tmpfs', '--opt=o=size=128m,uid=65534,gid=65534,mode=0700', resource.volume],
      [...prefix, ...builderContainerArgs(resource, 'collector')],
      [...prefix, ...builderContainerArgs(resource, 'writer')],
    ]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the request size refusal keeps its byte limit and its text', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aegean-pin-'));
  const signal = new AbortController().signal;
  const refusal = /^request must contain 1–60000 bytes$/;
  try {
    for (const request of ['x'.repeat(60_001), 'é'.repeat(30_001), '   \n']) {
      await assert.rejects(prepareRun(dir, request, signal), (error: Error) => refusal.test(error.message));
    }
    // A request at the limit passes the size check and reaches the next check, the expected digest, before any host access.
    for (const request of ['x'.repeat(60_000), 'é'.repeat(30_000)]) {
      await assert.rejects(prepareRun(dir, request, signal, { digest: 'not-the-request-digest', base: 'base' }), { message: 'the request file changed after review' });
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('aegean prepare --request refuses a request file above 60,000 bytes and accepts one of exactly 60,000 bytes', async () => {
  const f = await fixture();
  try {
    const file = join(f.dir, 'pinned-request.md');
    const refusal = { error: 'acceptance evidence exceeds bounded file size (60000 bytes)' };
    for (const text of ['x'.repeat(60_001), 'é'.repeat(30_001)]) {
      await writeFile(file, text);
      const refused = await f.cli(['prepare', '--request', file]);
      assert.equal(refused.code, 1, refused.stdout); assert.equal(refused.stdout, '');
      // The first stderr line names the private diagnostic log; the last line is the JSON error.
      assert.deepEqual({ error: JSON.parse(refused.stderr.trim().split('\n').at(-1)!).error }, refusal);
    }
    await writeFile(file, 'é'.repeat(30_000));
    const accepted = await f.cli(['prepare', '--request', file]);
    assert.equal(accepted.code, 0, accepted.stderr);
    assert.equal(JSON.parse(accepted.stdout).state, 'requested');
  } finally { await f.cleanup(); }
});
