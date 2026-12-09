import { join } from 'node:path';
import { candidateGit, candidateGitChecked } from './candidate-git.js';
import { readBoundedFile } from './files.js';
import { ProjectSchema } from '../domain/config.js';
import { digest } from '../domain/digest.js';

export const PROJECT_POLICY_BYTES = 65_536;

export async function workingPolicyDigest(repo: string): Promise<string> {
  return digest(await readBoundedFile(join(repo, 'aegean.json'), PROJECT_POLICY_BYTES));
}

/** Read the regular policy blob at the reviewed commit and bind its original bytes. */
export async function committedProjectPolicy(repo: string, base: string, signal?: AbortSignal) {
  const options = { cwd: repo, ...(signal ? { signal } : {}) };
  const entry = await candidateGitChecked(['ls-tree', base, '--', 'aegean.json'], options);
  const blob = /^100(?:644|755) blob ([a-f0-9]{40})\taegean\.json$/.exec(entry)?.[1];
  if (!blob) throw new Error('the committed aegean.json must be a regular file');
  const result = await candidateGit(['cat-file', 'blob', blob], { ...options, maxBytes: PROJECT_POLICY_BYTES, captureStdoutBytes: true });
  if (result.termination === 'output-limit') throw new Error(`the committed project policy exceeds ${PROJECT_POLICY_BYTES} bytes`);
  if (result.code !== 0 || result.interrupted || !result.stdoutBytes) throw new Error('cannot read the committed project policy');
  const projectPolicy = digest(result.stdoutBytes);
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(result.stdoutBytes); }
  catch { throw new Error('the committed project policy is not valid UTF-8'); }
  const parsed = ProjectSchema.safeParse(JSON.parse(text));
  if (!parsed.success) throw new Error(`Review aegean.json before a run: ${parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}. See OPERATIONS configuration examples.`);
  return { project: parsed.data, projectPolicy };
}
