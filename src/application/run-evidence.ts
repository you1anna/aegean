import { savedPilot, assertPilotScope } from './pilot.js';
import { loadLocalRun } from './run-record.js';
import { join } from 'node:path';
import { z } from 'zod';
import { atomicJson } from '../adapters/files.js';
import { identityShape, releaseIdentity, readBoundedEvidenceFile, recordObservedEvidence, requiredEvidenceChecks, type EvidenceKind, type EvidenceObservation } from '../adapters/acceptance-evidence.js';
import { digest } from '../domain/digest.js';
import type { Run } from '../domain/run.js';
import { stateRoot } from './runtime.js';
const kinds = ['live-loop', 'lifecycle', 'recovery', 'real-pilot'] as const;
type Kind = typeof kinds[number];
const Observation = z.object({ name: z.string(), outcome: z.enum(['pass', 'fail', 'unknown']), observedAt: z.number().int().positive(), detail: z.string().max(2048) }).strict();
const Journal = z.object({ schemaVersion: z.literal(1), run: z.string(), host: z.string(), release: z.object(identityShape).strict(), startedAt: z.number().int().positive(), observations: z.record(z.string(), Observation) }).strict();
async function journal(root: string, dir: string, run: Run) {
  const release = await releaseIdentity(root);
  try {
    const saved = Journal.parse(JSON.parse((await readBoundedEvidenceFile(join(dir, 'observations.json'), 65_536)).toString('utf8')));
    if (saved.run !== run.id || saved.host !== run.host || digest(JSON.stringify(saved.release)) !== digest(JSON.stringify(release))) throw new Error('observation scope changed');
    return saved;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return Journal.parse({ schemaVersion: 1, run: run.id, host: run.host, release, startedAt: Date.now(), observations: {} });
  }
}
/** Internal coordinator observations only; no user-supplied booleans or CLI input. */
export async function observeRun(root: string, dir: string, run: Run, kind: Kind, name: string, outcome: EvidenceObservation['outcome'], evidence: unknown): Promise<void> {
  if (!requiredEvidenceChecks[kind].includes(name)) throw new Error('unsupported coordinator observation');
  const saved = await journal(root, dir, run);
  saved.observations[`${kind}:${name}`] = { name, outcome, observedAt: Date.now(), detail: `Run ${run.id}; observed artifact SHA-256 ${digest(JSON.stringify(evidence))}` };
  await atomicJson(join(dir, 'observations.json'), Journal.parse(saved));
}
/** Missing exercises remain unknown. This writes evidence, never acceptance.json. */
export async function finalizeRunEvidence(root: string, dir: string, run: Run, selected?: readonly Kind[]) {
  const saved = await journal(root, dir, run);
  const references = [];
  const finalize = selected ?? ['live-loop', 'lifecycle', ...(saved.observations['real-pilot:compatible-project'] ? ['real-pilot' as const] : [])] as readonly Kind[];
  const isPilot = Boolean(saved.observations['real-pilot:compatible-project']);
  let pilot: Awaited<ReturnType<typeof savedPilot>>;
  if (isPilot) {
    try {
      pilot = await savedPilot(dir);
      if (pilot) await assertPilotScope(root, dir, await loadLocalRun(dir), run, pilot);
    } catch (error) {
      // Keep archive retryable after a failed grant check. Only recovery must
      // release its permit with unknown evidence even if that check fails.
      if (finalize.length !== 1 || finalize[0] !== 'recovery') throw error;
      pilot = undefined;
    }
  }
  const finishedAt = Date.now();
  const fault = !pilot ? 'Pilot record unavailable; acceptance remains incomplete'
    : finishedAt >= pilot.artifact.expiresAt ? 'Pilot authorization expired; acceptance remains incomplete' : undefined;
  const evidence = pilot && 'slot' in pilot ? { journal:saved, window:pilot.decision, slot:pilot.slot } : saved;
  for (const kind of finalize) {
    // Ordinary runs retain journals without replacing release-qualification
    // receipts. New receipts would invalidate an existing acceptance manifest.
    if (!isPilot) continue;
    const observations = requiredEvidenceChecks[kind as EvidenceKind].map(name => {
      const recorded = saved.observations[`${kind}:${name}`];
      if (!fault && recorded) return recorded;
      return { name, outcome:'unknown' as const, observedAt:finishedAt, detail:fault ?? `Run ${run.id}: no observation; acceptance remains incomplete` };
    });
    references.push(await recordObservedEvidence(root, stateRoot(), run.host, kind, observations, { kind: 'coordinator', name: 'bounded-cli-coordinator-v1', startedAt: saved.startedAt, finishedAt, evidenceHash: digest(JSON.stringify(evidence)) }));
  }
  await atomicJson(join(dir, 'evidence-receipts.json'), { run: run.id, references });
  return references;
}
