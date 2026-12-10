import { join } from 'node:path';
import { GitLedger } from '../adapters/ledger.js';
import { committedSpecFiles } from '../adapters/spec-artifact.js';
import { openReviewFile, writeReviewFile } from '../adapters/review-file.js';
import { reviewModel, reviewPage, type ReviewLimits, type ReviewModel } from '../domain/review-page.js';
import { RUN_ID, assertRunPolicy } from '../domain/run.js';
import { defaultBudget } from '../domain/budgets.js';
import { SPEC_FILES } from '../domain/guide.js';
import { hostConfig, stateRoot } from './runtime.js';
import { loadLocalRun } from './run-record.js';
import { frozenProject } from './decisions.js';
import { pilotView } from './pilot.js';
import { budgetStatus } from './usage-budget.js';

export interface ReviewPageResult {
  /** Absent when only the page write failed. The summary is then still verified. */
  path?: string;
  digest: string; specCommit: string; opened: boolean;
  summary: ReviewModel;
  writeError?: string;
}
interface Edges { write: typeof writeReviewFile; open: typeof openReviewFile; now: () => number }
const EDGES: Edges = { write: writeReviewFile, open: openReviewFile, now: Date.now };

/**
 * A read-only review page for the recorded revision of a drafted specification. Every document comes from the
 * committed blobs at the recorded commit, and their digest must equal the recorded specification digest.
 * The command writes only the page file. It reserves no host and records nothing.
 */
export async function reviewSpecification(root: string, id: string, openPage: boolean, signal: AbortSignal, edges: Edges = EDGES): Promise<ReviewPageResult> {
  if (!RUN_ID.test(id)) throw new Error('invalid run identifier');
  signal.throwIfAborted();
  const host = await hostConfig();
  const run = (await new GitLedger(host.controlRemote).read()).runs[id];
  if (!run) throw new Error('unknown run');
  if (run.host !== host.host) throw new Error('the run belongs to another host; its specification is not on this host');
  assertRunPolicy(run);
  if (run.state !== 'spec-drafted' || !run.spec || !run.specCommit) throw new Error(`the review page is for a drafted specification; this run is ${run.state}`);
  const dir = join(stateRoot(), 'runs', id), local = await loadLocalRun(dir);
  const project = await frozenProject(local, run);
  signal.throwIfAborted();
  // Only the six documents stay in memory. An other file shows by its name.
  const known: readonly string[] = SPEC_FILES;
  const committed = await committedSpecFiles(local.worktree, run.specCommit, `openspec/changes/${id}`, signal, name => known.includes(name));
  if (committed.digest !== run.spec) throw new Error('the committed specification differs from the recorded revision; no page was written');
  const pilot = await pilotView(root, dir, local, run, edges.now());
  const limits: ReviewLimits = pilot.kind === 'none' ? { kind: 'policy', budget: defaultBudget }
    : pilot.kind === 'valid' ? { kind: 'pilot', budget: pilot.budget, expiresAt: pilot.expiresAt } : pilot;
  const usage = await budgetStatus(dir).then(value => ({ calls: value.calls, activeMs: value.activeMs }), () => undefined);
  const now = edges.now();
  const summary = reviewModel(committed.files, { run: id, specCommit: run.specCommit, digest: run.spec, approvalMode: project.approvalMode, limits, ...(usage ? { usage } : {}), otherFiles: committed.names, now });
  const html = reviewPage(summary, committed.files, now);
  signal.throwIfAborted();
  const base = { digest: run.spec, specCommit: run.specCommit, summary };
  let path: string;
  try { path = await edges.write(`${id}-${run.specCommit.slice(0, 12)}.html`, html, [local.worktree, local.repo, stateRoot()]); }
  catch (error) { return { ...base, opened: false, writeError: (error as Error).message }; }
  signal.throwIfAborted();
  return { path, ...base, opened: openPage ? await edges.open(path) : false };
}
