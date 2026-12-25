import { randomUUID } from 'node:crypto';
import { candidateGitChecked, candidateGit } from './candidate-git.js';

function repositoryUrls(repository: string): string[] {
  return [`git@github.com:${repository}.git`, `https://github.com/${repository}.git`, `https://github.com/${repository}`];
}

export async function assertRemoteIdentity(repo: string, repository?: string, signal?: AbortSignal): Promise<void> {
  const options = { cwd: repo, ...(signal ? { signal } : {}) };
  const fetch = await candidateGitChecked(['remote', 'get-url', '--all', 'origin'], options);
  const push = await candidateGitChecked(['remote', 'get-url', '--push', '--all', 'origin'], options);
  if (!fetch || fetch.includes('\n') || push !== fetch) throw new Error('publication remote has multiple or differing fetch/push destinations');
  if (repository && !repositoryUrls(repository).includes(fetch)) throw new Error('remote repository identity changed');
}

/** Compare the configured URLs and Git's expanded URLs. Never trim an extra destination away. */
export async function suiteDestination(repo: string, repository: string, signal?: AbortSignal): Promise<string> {
  const options = { cwd: repo, ...(signal ? { signal } : {}) };
  try {
    const configured = await candidateGit(['config', '--null', '--get-all', 'remote.origin.url'], options);
    const url = repositoryUrls(repository).find(value => configured.stdout === value + '\0');
    if (!url || configured.code !== 0 || configured.interrupted) throw new Error();
    const push = await candidateGit(['config', '--null', '--get-all', 'remote.origin.pushurl'], options);
    const absent = push.code === 1 && !push.stdout && !push.stderr;
    if (push.interrupted || (!absent && (push.code !== 0 || push.stdout !== url + '\0'))) throw new Error();
    for (const flags of [[], ['--push']]) {
      const result = await candidateGit(['remote', 'get-url', ...flags, '--all', 'origin'], options);
      if (result.code !== 0 || result.interrupted || result.stdout !== url + '\n') throw new Error();
    }
    return url;
  } catch { throw new Error('cannot verify private suite destination. Check the verifier origin against the configured control repository'); }
}

export async function pushExact(repo: string, branch: string, commit: string, signal?: AbortSignal, repository?: string): Promise<void> {
  await assertRemoteIdentity(repo, repository, signal);
  await pushCommit(repo, branch, commit, signal, [], 'origin', () => assertRemoteIdentity(repo, repository));
}

export async function pushSuite(repo: string, repository: string, commit: string, signal: AbortSignal): Promise<void> {
  const url = await suiteDestination(repo, repository, signal);
  // A late edit to origin must not redirect either command. An explicit pushurl also prevents pushInsteadOf.
  const remote = `aegean-suite-${randomUUID()}`;
  const config = ['-c', `remote.${remote}.url=${url}`, '-c', `remote.${remote}.pushurl=${url}`, '-c', 'push.followTags=false'];
  try {
    await pushCommit(repo, 'main', commit, signal, config, remote, async () => {
      if (await suiteDestination(repo, repository) !== url) throw new Error();
    });
  } catch { throw new Error('private suite push unconfirmed. Check the destination and remote main before retry'); }
}

// A failed client response does not establish that the server rejected a write.
// Read the exact ref; never force, blindly retry, or publish a different HEAD.
async function pushCommit(repo: string, branch: string, commit: string, signal: AbortSignal | undefined,
  config: string[], remote: string, recheck: () => Promise<void>): Promise<void> {
  if (signal?.aborted) throw new Error('publication interrupted before push');
  if (!/^[a-f0-9]{40}$/.test(commit) || !/^[\w/-]+$/.test(branch) || branch.includes('..')) throw new Error('invalid publication identity');
  const ref = `refs/heads/${branch}`;
  const result = await candidateGit([...config, 'push', remote, `${commit}:${ref}`], { cwd: repo, ...(signal ? { signal } : {}) });
  if (result.code === 0 && !result.interrupted) return;
  await recheck();
  const observed = await candidateGitChecked([...config, 'ls-remote', remote, ref], { cwd: repo });
  const confirmed = remote === 'origin' ? observed.split(/\s/)[0] === commit : observed === `${commit}\t${ref}`;
  if (!confirmed) throw new Error(`publication unconfirmed for ${ref}; remote ref must be reconciled before retry`);
}
