import { join } from 'node:path';
import { z } from 'zod';
import { identityShape, readBoundedEvidenceFile, releaseIdentity } from '../adapters/acceptance-evidence.js';
import { assertDecision, type HumanDecision } from '../adapters/human-decision.js';
import { GitLedger } from '../adapters/ledger.js';
import { committedProjectPolicy } from '../adapters/project-policy.js';
import { readWindowRecord } from '../adapters/window-files.js';
import { ExecutionBudget } from '../domain/budgets.js';
import { digest, identity } from '../domain/digest.js';
import { TokenPolicySchema } from '../domain/model-policy.js';
import { assertWindowTime, WindowCount, windowTotals } from '../domain/pilot-limits.js';
import { assertRunPolicy, REQUEST_MAX_BYTES, RUN_ID, type Run } from '../domain/run.js';
import { DecisionSchema, type PilotArtifact } from './decisions.js';
import { loadLocalRun, type LocalRun } from './run-record.js';
import { hostConfig, stateRoot } from './runtime.js';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const time = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const WindowArtifact = z.object({
  schemaVersion:z.literal(1), kind:z.literal('window'), nonce:z.string().uuid(), anchor:z.string().regex(RUN_ID),
  request:hash, host:z.string().uuid(), control:hash, checkout:hash, repository:z.string().min(3).max(256),
  base:z.string().regex(/^[a-f0-9]{40}$/), projectPolicy:hash, approverId:z.number().int().positive(),
  release:z.object(identityShape).strict(), maxRuns:WindowCount, expiresAt:time,
  budget:ExecutionBudget, tokens:TokenPolicySchema, limitsDigest:hash,
}).strict();
const WindowRecord = z.object({ artifact:WindowArtifact, decision:DecisionSchema }).strict();
export type Window = z.infer<typeof WindowRecord> & { dir:string };
export const Reservation = z.object({
  schemaVersion:z.literal(1), slot:WindowCount, run:z.string().regex(RUN_ID), request:hash,
  decision:hash, pilot:hash, reservedAt:time,
}).strict();

type WindowTerms = Pick<Window['artifact'], 'nonce'|'maxRuns'|'expiresAt'|'limitsDigest'|'budget'>;
/** The anchor may have ended. Its retained request, committed policy and durable run identity still apply. */
export async function windowArtifact(root: string, local: LocalRun, run: Run, terms: WindowTerms) {
  assertRunPolicy(run);
  const host = await hostConfig();
  const { project, projectPolicy } = await committedProjectPolicy(local.repo, local.base);
  if (run.host !== host.host || run.id !== local.id || project.repository !== run.repository ||
      project.approver.id !== run.approver.id || project.approvalMode !== 'local' || projectPolicy !== run.projectPolicy ||
      !project.modelExecution) throw new Error('pilot window host, account or local project policy mismatch');
  const tokens = project.modelExecution.budget;
  windowTotals(terms.maxRuns, terms.budget, tokens);
  return WindowArtifact.parse({
    schemaVersion:1, kind:'window', nonce:terms.nonce, anchor:run.id,
    request:digest(await readBoundedEvidenceFile(local.sourceRequest, REQUEST_MAX_BYTES)),
    host:run.host, control:digest(host.controlRemote), checkout:digest(local.repo), repository:run.repository,
    base:local.base, projectPolicy, approverId:run.approver.id, release:await releaseIdentity(root),
    maxRuns:terms.maxRuns, expiresAt:terms.expiresAt, budget:terms.budget, tokens, limitsDigest:terms.limitsDigest,
  });
}

export async function loadWindow(root: string, id: string): Promise<Window> {
  if (!RUN_ID.test(id)) throw new Error('invalid window identifier');
  const dir = join(stateRoot(), 'runs', id);
  const local = await loadLocalRun(dir);
  const raw = await readWindowRecord(join(dir, 'window'));
  if (raw === undefined) throw new Error('no pilot window for this run');
  const record = WindowRecord.parse(raw);
  const host = await hostConfig();
  const run = (await new GitLedger(host.controlRemote).read()).runs[id];
  if (run?.schemaVersion !== 2) throw new Error('unknown pilot window anchor');
  const artifact = await windowArtifact(root, local, run, record.artifact);
  const { decision } = record;
  assertDecision(decision, 'window', id, artifact, run.approver);
  if (decision.decidedAt > Date.now()) throw new Error('pilot window decision is in the future. Check the host clock');
  if (identity(artifact) !== identity(record.artifact)) throw new Error('pilot window decision scope changed');
  // Expired decisions remain available for status and evidence.
  assertWindowTime(decision.decidedAt, artifact.expiresAt, decision.decidedAt);
  return { dir, artifact, decision };
}

export function assertTarget(window: Window, local: LocalRun, run: Run, pilot: PilotArtifact) {
  const { artifact, decision } = window;
  if (run.id !== artifact.anchor && run.createdAt <= decision.decidedAt)
    throw new Error('run predates this window. Use authorize-pilot for that run or prepare a changed request');
  if (local.base !== artifact.base || digest(local.repo) !== artifact.checkout || run.approver.id !== artifact.approverId ||
      pilot.host !== artifact.host || pilot.repository !== artifact.repository || pilot.projectPolicy !== artifact.projectPolicy ||
      identity(pilot.release) !== identity(artifact.release) || pilot.run !== run.id ||
      pilot.expiresAt !== artifact.expiresAt || pilot.limitsDigest !== artifact.limitsDigest ||
      identity(pilot.budget) !== identity(artifact.budget) || (pilot.run === artifact.anchor && pilot.request !== artifact.request))
    throw new Error('pilot window scope mismatch');
}

export async function readSlot(window: Window, slot: number) {
  WindowCount.parse(slot);
  if (slot > window.artifact.maxRuns) throw new Error('pilot window slot exceeds capacity');
  const raw = await readWindowRecord(join(window.dir, 'slot-' + slot));
  if (raw === undefined) return;
  const saved = Reservation.parse(raw);
  if (saved.slot !== slot || saved.decision !== identity(window.decision) || saved.reservedAt > Date.now())
    throw new Error('invalid pilot window reservation');
  assertWindowTime(window.decision.decidedAt, window.artifact.expiresAt, saved.reservedAt);
  return saved;
}

export async function reservations(window: Window) {
  const rows: z.infer<typeof Reservation>[] = [];
  for (let slot = 1; slot <= window.artifact.maxRuns; slot++) {
    const item = await readSlot(window, slot);
    if (!item) continue;
    if (slot !== rows.length + 1 || rows.some(r => r.run === item.run || r.request === item.request))
      throw new Error('inconsistent pilot window reservations');
    rows.push(item);
  }
  return rows;
}

export async function verifyWindowGrant(root: string, local: LocalRun, run: Run, pilot: PilotArtifact, decision: HumanDecision, slot: number) {
  const window = await loadWindow(root, decision.run);
  assertTarget(window, local, run, pilot);
  const item = await readSlot(window, slot);
  if (identity(decision) !== identity(window.decision) || item?.run !== run.id ||
      item.request !== pilot.request || item.pilot !== identity(pilot))
    throw new Error('pilot window grant differs from its reservation or decision');
}
