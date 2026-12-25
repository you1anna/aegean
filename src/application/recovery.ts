import { recoveryLock } from '../adapters/recovery-lock.js';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { GitLedger, assertOwned } from '../adapters/ledger.js';
import { transition } from '../domain/workflow.js';
import { hostConfig, stateRoot } from './runtime.js';
import { observeRun, finalizeRunEvidence } from './run-evidence.js';
import { loadLocalRun, privateRunDirectory } from './run-record.js';
import { budgetStatus, reconcileCompletedBudget, recoverBudgetLock } from './usage-budget.js';
import { reconcileVerifierResource } from './verifier-recovery.js';
import { reconcileBuilder } from './builder.js';
import { acquireRunPermit, reconcilePermitIntent, releaseQuiescentPermits } from './ownership.js';
import { RUN_ID } from '../domain/run.js';
import { restorePreparationGeneration } from './prepare.js';

export async function recover(id: string, confirmedStopped: boolean, root: string): Promise<unknown> {
  if (!RUN_ID.test(id) || !confirmedStopped) throw new Error('recovery requires a valid run and --confirm-stopped after inspecting its child processes');
  const dir = join(stateRoot(), 'runs', id);
  const host = await hostConfig(), ledger = new GitLedger(host.controlRemote);
  await privateRunDirectory(dir);
  const release = await recoveryLock(dir);
  let done = false;
  try {
    const local = await loadLocalRun(dir);
    await reconcilePermitIntent(ledger, dir, local, host.host);
    const state = await ledger.read(), run = state.runs[id];
    if (!run) throw new Error('unknown run');
    if (run.host !== host.host) throw new Error('foreign run ownership; recovery refused');
    await recoverBudgetLock(dir);
    const active = !['archived', 'cancelled', 'escalated'].includes(run.state);
    if (active) {
      if (local.generation === 0) await restorePreparationGeneration(dir, local, state, host.host);
      assertOwned(state, id, host.host, local.generation, false);
      await acquireRunPermit(ledger, dir, local, host.host);
    }
    await reconcileVerifierResource(dir);
    await reconcileBuilder(dir, local.worktree);
    let evidenceWarning: string | undefined;
    let action = `Inspect aegean status --run ${id} before you continue. Recovery starts no model or archive.`;
    if (active) {
      const merged = run.state === 'merged';
      let paused = run.state === 'paused';
      await reconcileCompletedBudget(dir, {
        merged, event: run.events.length,
        async pause(activeMs) {
          if (paused || merged) return;
          await ledger.owned(id, host.host, local.generation, current => transition(current, {
            id: randomUUID(), at: Date.now(), type: 'pause', reason: 'operator confirmed a stopped process after a failed or interrupted call', activeMs,
          }));
          paused = true;
        },
        async recordInterruption(keys) {
          if (run.schemaVersion !== 2) return;
          // Optional evidence must never prevent a full charge or keep a stopped run locked.
          try {
            await observeRun(root, dir, run, 'recovery', 'interruption', 'pass', { merged, keys });
            await finalizeRunEvidence(root, dir, run, ['recovery']);
          } catch {
            evidenceWarning = 'Recovery evidence unavailable. Check the observation record and the release before you rely on this result.';
          }
        },
      });
      const usage = await budgetStatus(dir);
      if (usage.unresolved) action = `The saved result cannot prove token use. The charge stays reserved. Cancel this run with aegean cancel --run ${id}.`;
    }
    await releaseQuiescentPermits(ledger, dir, local, host.host);
    done = true;
    return { id, recovered: true, action, evidenceWarning };
  } finally { await release(done); }
}
