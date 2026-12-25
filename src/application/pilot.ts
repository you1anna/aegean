import { join } from 'node:path';
import { open } from 'node:fs/promises';
import { z } from 'zod';
import { releaseIdentity, readBoundedEvidenceFile } from '../adapters/acceptance-evidence.js';
import { assertDecision, type HumanDecision } from '../adapters/human-decision.js';
import { digest } from '../domain/digest.js';
import { REQUEST_MAX_BYTES, type Run } from '../domain/run.js';
import { ExecutionBudget, defaultBudget, remainingExecution } from '../domain/budgets.js';
import { privateRunDirectory, type LocalRun } from './run-record.js';
import { DecisionSchema, frozenProject, PilotArtifactSchema, type PilotArtifact } from './decisions.js';
import { WindowCount } from '../domain/pilot-limits.js';
import { verifyWindowGrant } from './pilot-window-record.js';
import { budgetStatus } from './usage-budget.js';
export type { PilotArtifact } from './decisions.js';
const IndividualPilot = z.object({ artifact: PilotArtifactSchema, decision: DecisionSchema }).strict();
export const PilotRecord = z.union([IndividualPilot, IndividualPilot.extend({ slot:WindowCount })]);
export async function pilotArtifact(root: string, dir: string, local: LocalRun, run: Run, expiresAt: number, budget: ExecutionBudget, limitsDigest?: string): Promise<PilotArtifact> {
  await privateRunDirectory(dir); await frozenProject(local, run, { allowMissingWorktree: true });
  return PilotArtifactSchema.parse({ schemaVersion: 1, kind: 'pilot', host: run.host, run: run.id, repository: run.repository, request: digest(await readBoundedEvidenceFile(local.sourceRequest, REQUEST_MAX_BYTES)), projectPolicy: run.projectPolicy, release: await releaseIdentity(root), expiresAt, budget, ...(limitsDigest ? {limitsDigest} : {}) });
}
export async function persistPilot(dir: string, run: Run, artifact: PilotArtifact, decision: HumanDecision): Promise<void> {
  await privateRunDirectory(dir); PilotRecord.parse({ artifact, decision });
  assertDecision(decision, 'pilot', run.id, artifact, run.approver);
  if (decision.decidedAt >= artifact.expiresAt || artifact.expiresAt <= Date.now()) throw new Error('pilot authorization expired');
  const file = await open(join(dir, 'pilot.json'), 'wx', 0o600);
  try { await file.writeFile(JSON.stringify({ artifact, decision })); await file.sync(); } finally { await file.close(); }
  const folder = await open(dir, 'r'); try { await folder.sync(); } finally { await folder.close(); }
}
export async function savedPilot(dir: string): Promise<z.infer<typeof PilotRecord> | undefined> {
  try { return PilotRecord.parse(JSON.parse((await readBoundedEvidenceFile(join(dir, 'pilot.json'), 65_536)).toString('utf8'))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return undefined; }
}
/** An authorisation is written once. A repeated request with the same limits reports it; no other request can replace it. */
export function repeatedPilot(saved: PilotArtifact, run: string, requested: { expiresAt?: number; budget?: ExecutionBudget; limitsDigest?: string }, now = Date.now()) {
  if (saved.run !== run) throw new Error('pilot authorization belongs to another run');
  const budget = ExecutionBudget.safeParse(requested.budget);
  const sameLimits = budget.success && digest(JSON.stringify(saved.budget)) === digest(JSON.stringify(budget.data))
    && (saved.limitsDigest || requested.limitsDigest ? saved.limitsDigest === requested.limitsDigest : saved.expiresAt === requested.expiresAt);
  if (!sameLimits) throw new Error(`run already has a pilot authorization with different limits; it cannot be replaced. Inspect it with aegean status --run ${run}`);
  if (saved.expiresAt <= now) throw new Error(`pilot authorization expired at ${new Date(saved.expiresAt).toISOString()}; it cannot be replaced. Cancel this run and prepare a new run`);
  return { alreadyAuthorized: true as const, expiresAt: new Date(saved.expiresAt).toISOString(), budget: saved.budget };
}
/** The run and decision-binding checks of a saved pilot record. It reads only; a fault throws. */
export async function assertPilotScope(root: string, dir: string, local: LocalRun, run: Run, saved: z.infer<typeof PilotRecord>): Promise<void> {
  const actual = await pilotArtifact(root, dir, local, run, saved.artifact.expiresAt, saved.artifact.budget, saved.artifact.limitsDigest);
  if ('slot' in saved) await verifyWindowGrant(root, local, run, actual, saved.decision, saved.slot);
  else assertDecision(saved.decision, 'pilot', run.id, actual, run.approver);
  if (digest(JSON.stringify(actual)) !== digest(JSON.stringify(saved.artifact)) || saved.decision.decidedAt >= actual.expiresAt) throw new Error('pilot authorization scope changed');
}
export type PilotView = { kind: 'none' } | { kind: 'valid'; budget: ExecutionBudget; expiresAt: number } | { kind: 'expired'; budget: ExecutionBudget; expiresAt: number } | { kind: 'unavailable'; reason: string };
/**
 * The pilot record for a review, with the same checks as executionAuthorization and no effect.
 * An unreadable, invalid or foreign record is unavailable; it never gives limits or an expiry.
 */
export async function pilotView(root: string, dir: string, local: LocalRun, run: Run, now = Date.now()): Promise<PilotView> {
  let saved: z.infer<typeof PilotRecord> | undefined;
  try { saved = await savedPilot(dir); }
  catch { return { kind: 'unavailable', reason: 'The pilot record cannot be read or is not valid.' }; }
  if (!saved) return { kind: 'none' };
  try { await assertPilotScope(root, dir, local, run, saved); }
  catch { return { kind: 'unavailable', reason: 'The pilot record does not match this run, its decision or this release.' }; }
  return { kind: saved.artifact.expiresAt <= now ? 'expired' : 'valid', budget: saved.artifact.budget, expiresAt: saved.artifact.expiresAt };
}
export async function checkRunAuthority(root: string, dir: string, local: LocalRun, run: Run, ordinaryReady: boolean) {
  const saved = await savedPilot(dir);
  // A pilot's limits continue to apply even if ordinary acceptance arrives later.
  if (saved) await assertPilotScope(root, dir, local, run, saved);
  else if (!ordinaryReady) throw new Error(`Pilot authorization required: aegean authorize-pilot --run ${run.id}; ordinary acceptance is pending`);
  if (saved && Date.now() >= saved.artifact.expiresAt) throw new Error('pilot authorization expired');
  return saved;
}
export async function executionAuthorization(root: string, dir: string, local: LocalRun, run: Run, ordinaryReady: boolean) {
  const saved = await checkRunAuthority(root, dir, local, run, ordinaryReady);
  const budget = saved?.artifact.budget ?? defaultBudget;
  const usage = await budgetStatus(dir);
  const remainingMs = remainingExecution(run, budget, usage.activeMs, Date.now(), saved?.artifact.expiresAt);
  return { budget, usage, remainingMs, pilot: saved?.artifact };
}
