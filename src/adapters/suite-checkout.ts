import { lstat, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { MAX_SUITE_BYTES, type Suite } from '../domain/config.js';
import { atomicJson, jsonFileText, readBoundedFile } from './files.js';
import { candidateGit, candidateGitChecked } from './candidate-git.js';
import { pushSuite, suiteDestination } from './git-effects.js';
import { executionLock } from './run-lock.js';

interface SuiteWrite {
  checkout: string;
  repository: string;
  relative: string;
  run: string;
  suite: Suite;
  signal: AbortSignal;
  assertOwned: () => Promise<void>;
}

/** A previous attempt can leave the same suite on disk. Never replace a different one. */
async function saveSuite(path: string, suite: Suite): Promise<Buffer> {
  const parent = await lstat(dirname(path)).catch(missing);
  if (parent && !parent.isDirectory()) throw new Error();
  const expected = Buffer.from(jsonFileText(suite));
  if (expected.length > MAX_SUITE_BYTES) throw new Error();
  const existing = await readBoundedFile(path, MAX_SUITE_BYTES).catch(missing);
  if (existing && !existing.equals(expected)) throw new Error();
  if (!existing) await atomicJson(path, suite);
  return expected;
}

function missing(error: NodeJS.ErrnoException): undefined {
  if (error.code !== 'ENOENT') throw error;
  return undefined;
}

async function commitSuite({ checkout, relative, run, suite, signal }: SuiteWrite): Promise<string> {
  const options = { cwd: checkout, signal };
  const git = (args: string[]) => candidateGitChecked(args, options);
  if (await git(['branch', '--show-current']) !== 'main') throw new Error();
  const dirty = await candidateGit(['status', '--porcelain', '-z', '--untracked-files=all'], options);
  if (dirty.code !== 0 || dirty.interrupted ||
      dirty.stdout.split('\0').some(entry => entry && entry.slice(3) !== relative)) throw new Error();

  const bytes = await saveSuite(join(checkout, relative), suite);
  await git(['add', '--', relative]);
  const changed = await candidateGit(['diff', '--cached', '--quiet'], options);
  if (changed.interrupted || ![0, 1].includes(changed.code)) throw new Error();
  if (changed.code === 1) await git(['commit', '-m', `acceptance suite for ${run}`, '--', relative]);

  const commit = await git(['rev-parse', 'HEAD']);
  const blob = await candidateGit(['cat-file', 'blob', `${commit}:${relative}`], { ...options, maxBytes: MAX_SUITE_BYTES, captureStdoutBytes: true });
  if (blob.code !== 0 || blob.interrupted || !blob.stdoutBytes?.equals(bytes)) throw new Error();
  return commit;
}

async function commonDirectory(checkout: string, signal: AbortSignal): Promise<string> {
  const git = (flag: string) => candidateGitChecked(['rev-parse', flag], { cwd: checkout, signal });
  if (await git('--show-toplevel') !== await realpath(checkout)) throw new Error();
  return resolve(checkout, await git('--git-common-dir'));
}

/** Project permits do not serialise two projects that share the same verifier index. */
export async function publishSuite(write: SuiteWrite): Promise<void> {
  const { checkout, repository, signal } = write;
  const common = await commonDirectory(checkout, signal).catch(() => { throw new Error('cannot verify the private suite checkout root'); });
  const unlock = await executionLock(common, 'suite-lock').catch(() => {
    throw new Error('cannot lock the private suite checkout. Inspect suite-lock and its owner before retry');
  });
  try {
    await suiteDestination(checkout, repository, signal);
    const commit = await commitSuite(write).catch(() => {
      throw new Error('cannot confirm the protected suite. Check main, unrelated changes and the saved suite before retry');
    });
    await write.assertOwned();
    await pushSuite(checkout, repository, commit, signal);
  } finally { await unlock(); }
}
