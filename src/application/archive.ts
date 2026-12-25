import { join } from 'node:path';
import { z } from 'zod';
import { candidateGitChecked, candidateGit } from '../adapters/candidate-git.js';
import { checked } from '../adapters/process.js';
import { atomicJson, readBoundedFile } from '../adapters/files.js';
import { assertRemoteIdentity, pushExact } from '../adapters/git-effects.js';
import { POLICY } from '../domain/workflow-policy.js';
import { archiveAttempts, budgetedExecution } from './usage-budget.js';
import { checkRunAuthority } from './pilot.js';
import type { RunSession } from './run-session.js';

export function assertArchiveOnly(paths: string[]): void {
  if (!paths.length || paths.some(path => !path.startsWith('openspec/') || path.split('/').includes('..'))) throw new Error('archive attempted to modify implementation or an unsafe path');
}

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const Intent = z.object({ id: z.string(), attempt: z.number().int().nonnegative(), base: sha }).strict();
const Receipt = Intent.extend({ tree: sha, commit: sha }).strict();
const ArchiveRecord = z.union([Receipt, Intent]);
type Receipt = z.infer<typeof Receipt>;
const receiptPath = (dir: string, attempt: number) => join(dir, `archive-${attempt}.json`);
const workspace = (dir: string, attempt: number) => join(dir, `archive-work-${attempt}`);

async function receipt(dir: string, attempt: number): Promise<Receipt | z.infer<typeof Intent> | undefined> {
  try {
    const bytes = await readBoundedFile(receiptPath(dir, attempt), 2048);
    const saved = ArchiveRecord.parse(JSON.parse(bytes.toString()));
    if (saved.attempt !== attempt) throw new Error('archive attempt differs from receipt');
    return saved;
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
}

/** Status only. A local receipt can prompt a delivery check but cannot prove a push. */
export async function archiveGuidance(dir: string) {
  const attempts = await archiveAttempts(dir);
  const last = attempts.at(-1);
  if (!last) return undefined;
  if (last.completed) return 'delivery' as const;
  if (!last.stopped) return 'archive' as const;
  if (attempts.length <= POLICY.maxInfrastructureRetries) return undefined;
  for (const { index } of attempts) {
    const saved = await receipt(dir, index);
    if (saved && 'commit' in saved) return 'delivery' as const;
  }
  return 'review' as const;
}

type Git = { cwd: string; signal: AbortSignal };
const git = (options: Git, ...args: string[]) => candidateGitChecked(args, options);
async function ancestor(options: Git, parent: string, tip: string) {
  const result = await candidateGit(['merge-base', '--is-ancestor', parent, tip], options);
  if (result.interrupted || ![0, 1].includes(result.code)) throw new Error('could not verify archive history');
  return result.code === 0;
}

async function proposal(options: Git, ref: string, id: string) {
  const active = `openspec/changes/${id}/proposal.md`;
  const archived = new RegExp(`^openspec/changes/archive/\\d{4}-\\d{2}-\\d{2}-${id}/proposal\\.md$`);
  const entries = await git(options, 'ls-tree', '-rz', ref, '--', active, 'openspec/changes/archive');
  const matches = entries.split('\0').flatMap(entry => {
    const tab = entry.indexOf('\t'), metadata = entry.slice(0, tab), path = entry.slice(tab + 1);
    if (path !== active && !archived.test(path)) return [];
    if (!/^100(644|755) blob [a-f0-9]{40}$/.test(metadata)) throw new Error('invalid archive proposal');
    return [{ path, blob: metadata, active: path === active }];
  });
  if (matches.length !== 1) throw new Error('expected exactly one active or archived proposal for this run');
  return matches[0]!;
}

async function checkPaths(options: Git, ...range: string[]) {
  const result = await candidateGit(['diff', '--no-renames', '--name-only', '-z', ...range], options);
  if (result.code || result.interrupted) throw new Error(`could not inspect archive changes (${result.termination ?? result.code})`);
  assertArchiveOnly(result.stdout.split('\0').filter(Boolean));
}

async function checkOutput(options: Git, saved: Receipt, blob: string) {
  const { commit, base, tree, id } = saved;
  if (await git(options, 'show', '-s', '--format=%P %T', commit) !== `${base} ${tree}`) throw new Error('archive parent or tree differs from receipt');
  await checkPaths(options, base, commit);
  const archived = await proposal(options, commit, id);
  if (archived.active || archived.blob !== blob) throw new Error('archive does not contain the merged proposal');
  return archived.path;
}

/** Check every recorded delivery before deciding whether another attempt is necessary. */
async function inspectArchive(session: RunSession) {
  const { root, local, dir, id, run } = session;
  await checkRunAuthority(root, dir, local, run, session.ordinaryReady);
  await session.assertOwned();
  const options = { cwd: local.repo, signal: AbortSignal.any([session.signal, AbortSignal.timeout(30000)]) };
  await assertRemoteIdentity(local.repo, run.repository, options.signal);
  await git(options, 'fetch', 'origin', 'main');
  const tip = await git(options, 'rev-parse', 'origin/main');
  const merge = sha.parse(run.mergeCommit);
  if (!await ancestor(options, merge, tip)) throw new Error('main no longer contains the human merge');
  const original = await proposal(options, merge, id), current = await proposal(options, tip, id);
  if (!original.active || original.blob !== current.blob) throw new Error('merged proposal changed');
  const attempts = await archiveAttempts(dir);
  let reuse: Receipt | undefined, delivered: string | undefined;
  for (const attempt of attempts) {
    const saved = await receipt(dir, attempt.index);
    if (!saved) {
      if (attempt.completed) throw new Error('missing archive receipt');
      continue;
    }
    if (saved.id !== id || !await ancestor(options, merge, saved.base) || !await ancestor(options, saved.base, tip))
      throw new Error('archive base is outside the history of this merge');
    const before = await proposal(options, saved.base, id);
    if (!before.active || before.blob !== original.blob) throw new Error('archive base proposal changed');
    if (!('commit' in saved)) {
      if (attempt.completed) throw new Error('incomplete archive receipt');
      continue;
    }
    const path = await checkOutput(options, saved, original.blob);
    if (attempt.completed && attempt.completed !== saved.commit) throw new Error('archive result differs from receipt');
    if (await ancestor(options, saved.commit, tip)) {
      if (current.path !== path || delivered && delivered !== saved.commit) throw new Error('conflicting archive delivery');
      delivered = saved.commit;
    } else {
      if (attempt.completed) throw new Error('main lost the confirmed archive');
      if (tip === saved.base) reuse = saved;
    }
  }
  if (!delivered && !current.active) throw new Error('no receipt proves delivery of this archive');
  if (delivered) {
    await session.assertOwned();
    await checkRunAuthority(root, dir, local, run, session.ordinaryReady);
  }
  return { attempts, tip, delivered, reuse, blob: original.blob };
}

async function createArchive(session: RunSession, index: number, base: string, signal: AbortSignal, fence: () => Promise<void>) {
  const { id, dir, local, bins } = session;
  const options = { cwd: workspace(dir, index), signal };
  await atomicJson(receiptPath(dir, index), { id, attempt: index, base });
  await fence();
  await git({ cwd: local.repo, signal }, 'worktree', 'add', '--detach', options.cwd, base);
  if (await git(options, 'status', '--porcelain') || await git(options, 'rev-parse', 'HEAD') !== base) throw new Error('archive requires a clean worktree at the merged base');
  await fence();
  await checked(bins.openspec, ['archive', id, '--yes', '--json'], { ...options, env: { ...process.env, OPENSPEC_TELEMETRY: '0' } });
  await git(options, 'add', '-A');
  await checkPaths(options, '--cached');
  const tree = await git(options, 'write-tree');
  await fence();
  await git(options, 'commit', '-m', `docs: archive accepted Aegean change ${id}`);
  return { id, attempt: index, base, tree, commit: await git(options, 'rev-parse', 'HEAD') };
}

async function checkWorkspace(dir: string, output: Receipt, signal: AbortSignal) {
  const options = { cwd: workspace(dir, output.attempt), signal };
  if (await git(options, 'status', '--porcelain') || await git(options, 'rev-parse', 'HEAD') !== output.commit ||
      await git(options, 'write-tree') !== output.tree) throw new Error('archive worktree differs from completed operation receipt');
}

export async function archiveMerged(session: RunSession): Promise<string> {
  const { dir, local, run } = session;
  const { attempts, tip, delivered, reuse, blob } = await inspectArchive(session);
  if (delivered) return delivered;
  if (attempts.length && !attempts.at(-1)?.stopped) throw new Error('archive stopped; inspect processes and use recover --confirm-stopped before retry');
  if (attempts.length > POLICY.maxInfrastructureRetries) throw new Error('archive retry budget exhausted; stop for operator review');
  const limits = await session.authorization();
  const timeout = Math.min(120_000, limits.remainingMs);
  const signal = AbortSignal.any([session.signal, AbortSignal.timeout(timeout)]);
  const fence = async () => {
    await session.assertOwned();
    if (signal.aborted || limits.pilot && Date.now() >= limits.pilot.expiresAt) throw new Error('archive execution budget exhausted or pilot authorization expired');
  };
  // Check the saved workspace before we spend the retry, then check it again before the push.
  if (reuse) await checkWorkspace(dir, reuse, signal);
  const index = attempts.length;
  const result = await budgetedExecution(dir, `archive-${index}`, timeout, async () => {
    const started = Date.now();
    try {
      const output = reuse ?? await createArchive(session, index, tip, signal, fence);
      await checkWorkspace(dir, output, signal);
      await checkOutput({ cwd: local.repo, signal }, output, blob);
      await atomicJson(receiptPath(dir, index), { ...output, attempt: index });
      await fence();
      await pushExact(local.repo, 'main', output.commit, signal, run.repository);
      return { code: 0, stdout: output.commit, stderr: '', interrupted: false, durationMs: Date.now() - started };
    } catch (error) {
      return { code: 1, stdout: '', stderr: (error as Error).message, interrupted: signal.aborted, durationMs: Date.now() - started };
    }
  });
  if (result.code !== 0 || result.interrupted) throw new Error(result.stderr || 'archive interrupted');
  if ((await inspectArchive(session)).delivered !== result.stdout) throw new Error('archive delivery could not be confirmed');
  return result.stdout;
}
