import { parseSnapshot } from '../adapters/builder-snapshot.js';
import { candidateGitChecked } from '../adapters/candidate-git.js';
import { boundedContext, byContextPriority, contextFragment, type ContextPart } from '../domain/context.js';
import type { TaskScope } from '../domain/model-policy.js';
import type { Project } from '../domain/config.js';
import { POLICY } from '../domain/workflow-policy.js';
import { scoutPrefix } from '../domain/scout.js';
/** All reads use committed Git objects through the candidate-safe adapter. Without `at`, the context is the commit at HEAD. */
export async function sourceContext(repo: string, task: TaskScope, limit: number, includeOptional = true, at?: string, options: { allowedFiles?: ReadonlySet<string>; signal?: AbortSignal } = {}) {
  const git = { cwd: repo, ...(options.signal ? { signal: options.signal } : {}) };
  const commit = at ?? await candidateGitChecked(['rev-parse', 'HEAD'], git);
  const records = (await candidateGitChecked(['ls-tree', '-rz', commit], git)).split('\0').filter(Boolean).map(record => { const separator = record.indexOf('\t'); return { path: record.slice(separator + 1), mode: record.slice(0, 6), object: record.slice(12, separator) }; });
  const names = records.map(record => record.path).sort();
  const metadata = new Map(records.map(record => [record.path, record]));
  const required = new Set([...task.paths, ...task.dependencies, ...names.filter(n => /(^|\/)(AGENTS|CLAUDE)\.md$|^README\.md$|^\.gitignore$/.test(n))]);
  const selected = names.filter(n => required.has(n) || includeOptional && task.class === 'unknown' && /\.(ts|js|cjs|mjs|py)$/.test(n) && !n.startsWith('test'));
  for (const path of required) if (!names.includes(path)) throw new Error(`required context missing: ${path}`);
  if (selected.length > 10000) throw new Error('source context file capacity exceeded');
  const parts: ContextPart[] = []; const omitted: string[] = []; let used = 0;
  selected.sort((a, b) => byContextPriority({ path: a, required: required.has(a) }, { path: b, required: required.has(b) }));
  for (const name of selected) {
    if (options.allowedFiles && !options.allowedFiles.has(name)) {
      if (required.has(name)) throw new Error(`required context was not confirmed: ${name}`);
      omitted.push(name); continue;
    }
    try {
      parseSnapshot({ schemaVersion: 1, files: [{ path: name, mode: 420, data: '' }] });
      if (!['100644', '100755'].includes(metadata.get(name)!.mode)) throw new Error('context must be a regular source file');
    } catch (error) { if (required.has(name)) throw new Error(`protected or invalid required context ${name}: ${(error as Error).message}`); omitted.push(name); continue; }
    const size = Number(await candidateGitChecked(['cat-file', '-s', `${commit}:${name}`], git));
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('invalid context blob size');
    const framing = Buffer.byteLength(contextFragment(name, ''));
    if (used + size + framing > limit) { if (required.has(name)) throw new Error(`required context exceeds ${limit} bytes: ${name}`); omitted.push(name); continue; }
    used += size + framing;
    parts.push({ path: name, text: await candidateGitChecked(['show', `${commit}:${name}`], { ...git, maxBytes: limit }), required: required.has(name) });
  }
  const result = boundedContext(parts, limit);
  return { ...result, commit, sourceObjects: selected.map(path => metadata.get(path)!), omitted: [...omitted, ...result.manifest.filter(p => !p.included).map(p => p.path)] };
}
/** The complete Scout prompt. The run and the project check preview both use this function. */
export async function scoutContext(repo: string, project: Project, request: string, at?: string, signal?: AbortSignal) {
  if (!project.modelExecution) throw new Error('explicit modelExecution policy required');
  const limit = POLICY.models.roles.scout.inputBytes, prefix = scoutPrefix(request, project);
  const source = await sourceContext(repo, project.modelExecution.task, limit - Buffer.byteLength(prefix) - 256, true, at, signal ? { signal } : {});
  return { source, limit, prompt: prefix + source.text + `\nContext limit: ${limit} bytes; omitted ${source.omitted.length} files.\n` };
}
