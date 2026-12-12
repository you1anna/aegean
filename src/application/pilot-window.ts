import { randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { readBoundedEvidenceFile } from '../adapters/acceptance-evidence.js';
import { atomicJson, syncDirectory } from '../adapters/files.js';
import { authenticatedApprover } from '../adapters/github.js';
import { assertDecision, confirmHumanDecision } from '../adapters/human-decision.js';
import { publishWindowRecord, readWindowRecord } from '../adapters/window-files.js';
import { digest, identity } from '../domain/digest.js';
import { assertWindowTime, type parsePilotLimits, windowTotals } from '../domain/pilot-limits.js';
import { REQUEST_MAX_BYTES, type Run } from '../domain/run.js';
import { remoteIdentity, withRun } from './decision-commands.js';
import { DecisionSchema, frozenProject } from './decisions.js';
import { assertPilotScope, pilotArtifact, PilotRecord, savedPilot } from './pilot.js';
import { assertTarget, loadWindow, Reservation, reservations, windowArtifact, type Window } from './pilot-window-record.js';
import { assertPreparedRequest, decodeRequest } from './prepare.js';
import type { LocalRun } from './run-record.js';
import { doctor } from './runtime.js';
import { assertUnusedBudget } from './usage-budget.js';

async function exists(path: string) {
  try { await lstat(path); return true; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return false; }
}

async function checkUnused(root: string, dir: string, local: LocalRun, run: Run, signal: AbortSignal, action: 'pilot' | 'reserved-pilot' = 'pilot') {
  signal.throwIfAborted();
  if (run.state !== 'requested' || run.events.length || run.activeMs || run.repairs || run.revisions ||
      await exists(join(dir, 'effects')) || await exists(join(dir, 'budget-lock')) || await savedPilot(dir))
    throw new Error('pilot window requires an unused prepared run');
  const project = await frozenProject(local, run, { allowMissingWorktree:true });
  if (project.approvalMode !== 'local' || !project.modelExecution) throw new Error('pilot window requires local approval and model limits');
  await assertUnusedBudget(dir, project.modelExecution.budget);
  await remoteIdentity(local, run, action, signal);
  if (!(await doctor(root)).prerequisitesReady) throw new Error('pilot window requires native and subscription prerequisites');
  await authenticatedApprover(run.approver, signal);
  signal.throwIfAborted();
}

function summary(artifact: Window['artifact'], request: string) {
  const { maxRuns, budget, tokens, expiresAt } = artifact;
  const total = windowTotals(maxRuns, budget, tokens);
  return [
    'PILOT WINDOW — Unattended claims for future requests whose text you have not seen.',
    'The prepared request can also claim one slot. Each claim reserves its whole budget. There are no refunds.',
    'All runs share one repository permit and one deadline. Runs execute one at a time.',
    'The draft, human review and build must finish before ' + new Date(expiresAt).toISOString() + '.',
    ...(maxRuns * budget.activeTimeoutMs > expiresAt - Date.now() ? ['Warning: the total active minutes exceed the time left.'] : []),
    'Per run: ' + JSON.stringify(windowTotals(1, budget, tokens)),
    'Total for ' + maxRuns + ' slots: ' + JSON.stringify(total),
    'A call can exceed the monitored token allowance. This grants no specification approval, publication, merge or release acceptance.',
    'Prepared request:', request, 'Window scope:', JSON.stringify(artifact, null, 2),
  ].join('\n');
}

/** Only the synthetic test edge substitutes the interactive decision. No permit spans human review. */
export function windowCoordinator(confirm = confirmHumanDecision) {
  return async (root: string, id: string, limits: ReturnType<typeof parsePilotLimits>, maxRuns: number, signal: AbortSignal) => {
    const terms = { ...limits, maxRuns, nonce:randomUUID() };
    const inspect = async (dir: string, local: LocalRun, run: Run) => {
      if (await readWindowRecord(join(dir, 'window')) !== undefined) throw new Error('pilot window already exists');
      await checkUnused(root, dir, local, run, signal);
      const artifact = await windowArtifact(root, local, run, terms);
      const bytes = await readBoundedEvidenceFile(local.sourceRequest, REQUEST_MAX_BYTES);
      if (digest(bytes) !== artifact.request) throw new Error('pilot request changed');
      await assertPreparedRequest(local, run, artifact.request);
      const now = Date.now();
      assertWindowTime(now, artifact.expiresAt, now);
      return { artifact, request:decodeRequest(bytes), run };
    };
    const reviewed = await withRun(id, inspect);
    const { artifact, run } = reviewed;
    const decision = DecisionSchema.parse(await confirm('window', id, summary(artifact, reviewed.request), artifact, run.approver,
      () => authenticatedApprover(run.approver, signal), signal));
    return withRun(id, async (dir, local, current) => {
      const after = await inspect(dir, local, current);
      if (identity(reviewed) !== identity(after)) throw new Error('pilot window changed during human review');
      assertDecision(decision, 'window', id, after.artifact, current.approver);
      const window = { dir, decision, artifact:after.artifact };
      await publishWindowRecord(join(dir, 'window'), { decision, artifact:after.artifact }, () => {
        signal.throwIfAborted();
        assertWindowTime(decision.decidedAt, artifact.expiresAt);
      });
      return describeWindow(window);
    });
  };
}
export const authorizeWindow = windowCoordinator();

const Closure = z.object({ decision:z.string().uuid(), closedAt:z.number().int().positive() }).strict();
const closurePath = (window: Window) => join(window.dir, 'window-closed');
async function isClosed(window: Window) {
  const raw = await readWindowRecord(closurePath(window));
  if (raw === undefined) return false;
  const marker = Closure.parse(raw);
  if (marker.decision !== window.decision.id || marker.closedAt < window.decision.decidedAt)
    throw new Error('invalid pilot window closure record');
  return true;
}

async function describeWindow(window: Window) {
  const { artifact } = window;
  const rows = await reservations(window);
  const closed = await isClosed(window);
  const expired = Date.now() >= artifact.expiresAt;
  return {
    window:artifact.anchor, expiresAt:new Date(artifact.expiresAt).toISOString(), maxRuns:artifact.maxRuns,
    perRun:windowTotals(1, artifact.budget, artifact.tokens), total:windowTotals(artifact.maxRuns, artifact.budget, artifact.tokens),
    closed, expired, remaining:closed || expired ? 0 : artifact.maxRuns - rows.length,
    reservations:rows.map(({ slot, run, reservedAt }) => ({ slot, run, reservedAt:new Date(reservedAt).toISOString() })),
  };
}

export async function windowStatus(root: string, id: string) {
  return describeWindow(await loadWindow(root, id));
}

export async function closeWindow(root: string, id: string, signal: AbortSignal) {
  const window = await loadWindow(root, id);
  await authenticatedApprover(window.decision.actor, signal);
  signal.throwIfAborted();
  if (!await isClosed(window)) {
    try {
      await publishWindowRecord(closurePath(window), { decision:window.decision.id, closedAt:Date.now() });
    } catch (error) {
      // Another close can win the rename. Confirm that exact decision and its durability.
      if (!await isClosed(window)) throw error;
      await syncDirectory(window.dir);
    }
  }
  return describeWindow(window);
}

/** The target run lock and repository permit serialise claims, including those on different runs. */
export async function claimPilot(root: string, windowId: string, id: string, signal: AbortSignal) {
  return withRun(id, async (dir, local, run) => {
    const existing = await savedPilot(dir);
    if (existing) {
      if (!('slot' in existing) || existing.decision.run !== windowId) throw new Error('run already has a different pilot grant');
      await assertPilotScope(root, dir, local, run, existing);
      await authenticatedApprover(run.approver, signal);
      assertWindowTime(existing.decision.decidedAt, existing.artifact.expiresAt);
      return { window:windowId, run:id, slot:existing.slot, expiresAt:new Date(existing.artifact.expiresAt).toISOString(), alreadyAuthorized:true };
    }

    const window = await loadWindow(root, windowId);
    const { artifact:terms, decision } = window;
    const artifact = await pilotArtifact(root, dir, local, run, terms.expiresAt, terms.budget, terms.limitsDigest);
    assertTarget(window, local, run, artifact);
    await assertPreparedRequest(local, run, artifact.request);
    assertWindowTime(decision.decidedAt, terms.expiresAt);
    const rows = await reservations(window);
    const previous = rows.find(row => row.run === id || row.request === artifact.request);
    if (previous && (previous.run !== id || previous.request !== artifact.request || previous.pilot !== identity(artifact)))
      throw new Error('conflicting pilot window reservation');
    await checkUnused(root, dir, local, run, signal, previous ? 'reserved-pilot' : 'pilot');
    const slot = previous?.slot ?? rows.length + 1;
    if (slot > terms.maxRuns) throw new Error('no pilot window slots remain');
    if (!previous) {
      const row = Reservation.parse({ schemaVersion:1, slot, run:id, request:artifact.request, decision:identity(decision),
        pilot:identity(artifact), reservedAt:Date.now() });
      await publishWindowRecord(join(window.dir, 'slot-' + slot), row, async () => {
        // A close after this check may overlap a commit. Such a claim keeps its slot.
        if (await isClosed(window)) throw new Error('pilot window closed');
        signal.throwIfAborted();
        assertWindowTime(decision.decidedAt, terms.expiresAt);
      });
    } else {
      // Complete a prior uncertain directory sync before any receipt can use the reservation.
      await syncDirectory(window.dir);
    }
    const receipt = PilotRecord.parse({ artifact, decision, slot });
    await assertPilotScope(root, dir, local, run, receipt);
    await authenticatedApprover(run.approver, signal);
    if (await savedPilot(dir)) throw new Error('run already has a pilot grant');
    signal.throwIfAborted();
    assertWindowTime(decision.decidedAt, terms.expiresAt);
    await atomicJson(join(dir, 'pilot.json'), receipt);
    return { window:windowId, run:id, slot, expiresAt:new Date(terms.expiresAt).toISOString(), alreadyAuthorized:false };
  });
}
