import { realpath } from 'node:fs/promises';
import { assertSupportedImage, assertVerifierEntryPoint } from '../domain/config.js';
import { candidateGitChecked } from '../adapters/candidate-git.js';
import { committedProjectPolicy, workingPolicyDigest } from '../adapters/project-policy.js';
import { eligible } from './enrol.js';
import { hostConfig } from './runtime.js';
import { identity } from '../domain/digest.js';
import type { Project } from '../domain/config.js';
import { scoutContext } from './model-context.js';
export async function checkProject(repo: string, signal?: AbortSignal) {
  repo = await realpath(repo);
  eligible(repo, (await hostConfig()).excludedRoots);
  const opts = { cwd: repo, ...(signal ? {signal} : {}) };
  if (await candidateGitChecked(['rev-parse','--show-toplevel'],opts) !== repo) throw new Error('run from repository root');
  if (await candidateGitChecked(['status','--porcelain'],opts)) throw new Error('commit or preserve current work before starting an isolated run');
  const base = await candidateGitChecked(['rev-parse','HEAD'],opts);
  const { project, projectPolicy } = await committedProjectPolicy(repo, base, signal);
  if (await workingPolicyDigest(repo) !== projectPolicy) throw new Error('the working project policy differs from its committed bytes');
  if (!project.modelExecution) throw new Error('modelExecution requires an explicit token budget and task scope before start');
  if(project.modelExecution.budget.enforcement !== 'monitored') throw new Error('strict token caps are unsupported; review modelExecution.budget');
  assertSupportedImage(project); assertVerifierEntryPoint(project);
  const remote = await candidateGitChecked(['remote','get-url','origin'],opts);
  const repository = remote.replace(/^git@github\.com:/,'').replace(/^https:\/\/github\.com\//,'').replace(/\.git$/,'');
  if (repository !== project.repository) throw new Error('repository identity differs from reviewed configuration');
  const remoteBase = (await candidateGitChecked(['ls-remote','origin','refs/heads/main'],opts)).split(/\s/)[0];
  if (base !== remoteBase) throw new Error('start from the reviewed remote main revision');
  if (await candidateGitChecked(['rev-parse', 'HEAD'], opts) !== base) throw new Error('the project base changed during the check');
  // Image identity is established; executable availability needs native verification.
  return { repo, project: { ...project, modelExecution: project.modelExecution }, base, projectPolicy, verifierCompatibility: 'image accepted; executable and dependency availability require protected verification' };
}
/** Lists the committed files that the Scout receives. No model call; no file text in the result. */
export async function agentContext(repo: string, project: Project, base: string, signal?: AbortSignal) {
  const { source, limit: limitBytes } = await scoutContext(repo, project, '', base, signal);
  const files = source.manifest.filter(part => part.included).map(part => ({ path: part.path, bytes: part.bytes, required: part.required }));
  return {
    files, digest: identity({ repository: project.repository, base, files }),
    omitted: source.omitted, bytes: source.bytes, limitBytes,
    note: 'The Scout reads only these committed files, the request and the project checks. The request and the instructions also count towards the limit. To add a file, commit it and add its path to modelExecution.task.paths in aegean.json.',
  };
}
