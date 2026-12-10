import { digest } from '../domain/digest.js';
import { candidateGit, candidateGitChecked } from './candidate-git.js';

/**
 * The committed files of a specification folder and their digest. The digest covers the same text that the caller
 * receives, so a check of the digest also covers what the caller shows. The signal is checked between blobs.
 */
export async function committedSpecFiles(repo: string, commit: string, path: string, signal?: AbortSignal): Promise<{ digest: string; files: Record<string, string> }> {
  const options = { cwd: repo, ...(signal ? { signal } : {}) };
  signal?.throwIfAborted();
  const listed = await candidateGit(['ls-tree', '-rz', `${commit}:${path}`], options);
  signal?.throwIfAborted();
  if (listed.code !== 0 || listed.interrupted) throw new Error('published specification tree is unavailable');
  // A null prototype keeps a file named __proto__ an ordinary entry.
  const entries: string[] = [], files = Object.create(null) as Record<string, string>;
  for (const entry of listed.stdout.split('\0').filter(Boolean)) {
    const match = /^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/s.exec(entry);
    if (!match) throw new Error('unsupported committed specification artifact');
    const size = Number(await candidateGitChecked(['cat-file', '-s', match[1]!], options));
    if (!Number.isSafeInteger(size) || size > 2_000_000) throw new Error('specification artifact exceeds capacity');
    signal?.throwIfAborted();
    const result = await candidateGit(['cat-file', 'blob', match[1]!], { ...options, maxBytes: 2_000_001 });
    signal?.throwIfAborted();
    if (result.code !== 0 || result.interrupted) throw new Error('cannot read committed specification');
    entries.push(`${match[2]}\0${digest(result.stdout)}`);
    files[match[2]!] = result.stdout;
  }
  if (!entries.length) throw new Error('empty committed specification');
  return { digest: digest(entries.sort().join('\n')), files };
}

export async function committedSpecDigest(repo: string, commit: string, path: string): Promise<string> {
  return (await committedSpecFiles(repo, commit, path)).digest;
}
