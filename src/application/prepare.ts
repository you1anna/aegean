import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { RUN_ID, REQUEST_MAX_BYTES, type Run, createRun } from '../domain/run.js';
import { digest } from '../domain/digest.js';
import { POLICY } from '../domain/workflow-policy.js';
import { atomicJson } from '../adapters/files.js';
import { GitLedger, type Ledger } from '../adapters/ledger.js';
import { executionLock } from '../adapters/run-lock.js';
import { readBoundedEvidenceFile } from '../adapters/acceptance-evidence.js';
import { checkProject } from './project-check.js';
import { hostConfig, stateRoot, prepareState } from './runtime.js';
import { initializeBudget } from './usage-budget.js';
import { loadLocalRun, type LocalRun } from './run-record.js';
import { quiescentResources, releaseQuiescentPermits } from './ownership.js';

interface PreparationIntent { id: string; key: string; pid: number; run?: unknown; registration?: 'owner-only' }
function preparationKey(host: string, repo: string, request: string, base: string, policy: string) {
  return digest(JSON.stringify({ host, repo, request, base, policy }));
}
async function readIntent(marker: string): Promise<PreparationIntent> {
  return JSON.parse((await readBoundedEvidenceFile(join(marker, 'intent.json'), 16_384)).toString());
}

/** Restore a legacy checkpoint only under the run lock and for the exact original request. */
export async function restorePreparationGeneration(dir: string, local: LocalRun, state: Ledger, host: string) {
  const run = state.runs[local.id], owner = state.owners[local.id];
  if (!run || run.state !== 'requested' || run.schemaVersion !== 2 || owner?.host !== host) {
    throw new Error('uncertain preparation has no matching requested run and owner');
  }
  const request = digest(await readBoundedEvidenceFile(local.sourceRequest, REQUEST_MAX_BYTES));
  const key = preparationKey(host, local.repo, request, local.base, run.projectPolicy);
  const intent = await readIntent(join(stateRoot(), 'preparations', key));
  if (intent.registration !== undefined || intent.id !== local.id || intent.key !== key || !Number.isSafeInteger(intent.pid) || intent.pid <= 0 ||
      !isDeepStrictEqual(intent.run, run) || !await quiescentResources(dir)) {
    throw new Error('uncertain preparation differs from its exact requested intent; manual review required');
  }
  try {
    process.kill(intent.pid, 0);
    throw new Error(`preparation ${local.id} is still active; retry after its owner stops`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
  local.generation = owner.generation;
  await atomicJson(join(dir, 'run.json'), local);
}

/** Decode request text without changing its bytes, including a leading byte order mark. */
export function decodeRequest(bytes: Buffer): string {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new Error('the request file is not valid UTF-8'); }
}

export function approvedRequest(bytes: Buffer, expected: string): string {
  if (digest(bytes) !== expected) throw new Error('the request file changed after review');
  return decodeRequest(bytes);
}
/** With `expect`, the request and the project base must be the approved ones; the check comes before any write or ledger use. */
export async function prepareRun(repo: string, request: string, signal: AbortSignal, expect?: { digest: string; base: string }) {
  signal.throwIfAborted();
  if (!request.trim() || Buffer.byteLength(request)>REQUEST_MAX_BYTES) throw new Error(`request must contain 1–${REQUEST_MAX_BYTES} bytes`);
  if (expect && digest(request)!==expect.digest) throw new Error('the request file changed after review');
  const checked=await checkProject(repo,signal);const host=await hostConfig();
  if (expect && checked.base!==expect.base) throw new Error('the project base changed after review');
  const ledger=new GitLedger(host.controlRemote);
  const key=preparationKey(host.host,checked.repo,digest(request),checked.base,checked.projectPolicy);
  await prepareState();const intents=join(stateRoot(),'preparations');await mkdir(intents,{recursive:true,mode:0o700});
  const marker=join(intents,key);let existing=false;
  try{await mkdir(marker,{mode:0o700});}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;existing=true;}
  if(existing){
    let intent:PreparationIntent;
    try{intent=await readIntent(marker);}
    catch{throw new Error(`preparation is active or interrupted at ${marker}; inspect before recovery; no second run created`);}
    const id=intent.id;
    if(!RUN_ID.test(id)||intent.key!==key)throw new Error('invalid preparation intent');
    const state=await ledger.read();const run=state.runs[id];
    if(!run)throw new Error(`preparation ${id} has uncertain ownership; inspect ${marker}; no second run created`);
    if(['archived','cancelled','escalated'].includes(run.state))throw new Error(`matching request already ended as ${run.state}: ${id}; revise the request for a new run`);
    const dir=join(stateRoot(),'runs',id),local=await loadLocalRun(dir);
    if(run.host!==host.host||local.repo!==checked.repo||local.base!==checked.base)throw new Error('preparation identity differs');
    if(digest(await readBoundedEvidenceFile(local.sourceRequest,REQUEST_MAX_BYTES))!==digest(request))throw new Error(expect?'the stored request for the existing run differs from the reviewed request':'preparation identity differs');
    if(local.generation===0){
      const unlock=await executionLock(dir);
      try {
        const current=await loadLocalRun(dir);
        if(current.generation!==0) throw new Error(`preparation ${id} changed; retry to inspect its current ownership`);
        await restorePreparationGeneration(dir,current,await ledger.read(),host.host);
        await releaseQuiescentPermits(ledger,dir,current,host.host);
      } finally { await unlock(); }
    } else if(intent.registration!=='owner-only' && state.repositories[run.repository.toLowerCase()]?.run===id) {
      throw new Error(`preparation ${id} still holds a repository permit; inspect its owner before recovery with aegean recover --run ${id} --confirm-stopped`);
    }
    return {id,state:run.state,reused:true,next:`aegean authorize-pilot --run ${id} --limits FILE`};
  }
  const id=`run-${randomUUID()}`;
  const run=createRun(id,host.host,checked.project.repository,POLICY.version,Date.now(),{approver:checked.project.approver,projectPolicy:checked.projectPolicy});
  await atomicJson(join(marker,'intent.json'),{id,key,pid:process.pid,createdAt:Date.now(),run,registration:'owner-only'});
  const dir=join(stateRoot(),'runs',id);await mkdir(dir,{mode:0o700});
  const local:LocalRun={id,repo:checked.repo,worktree:join(dir,'worktree'),generation:0,branch:`aegean/${id}`,base:checked.base,sourceRequest:join(dir,'request.md')};
  await initializeBudget(dir,checked.project.modelExecution!.budget);
  await writeFile(local.sourceRequest,request,{mode:0o600,flag:'wx'});
  signal.throwIfAborted();
  await ledger.registerPrepared(run, generation => atomicJson(join(dir, 'run.json'), { ...local, generation }));
  return {id,state:'requested',reused:false,next:`aegean authorize-pilot --run ${id} --limits FILE`};
}

/** A new window grant requires the exact, current-format consent inputs from prepare. */
export async function assertPreparedRequest(local: LocalRun, run: Run, request: string): Promise<void> {
  const key = preparationKey(run.host, local.repo, request, local.base, run.projectPolicy);
  const marker = join(stateRoot(), 'preparations', key);
  const intent = await readIntent(marker).catch(() => undefined);
  if (intent?.registration !== 'owner-only' || intent.id !== run.id || intent.key !== key || !isDeepStrictEqual(intent.run, run))
    throw new Error('pilot window request differs from its preparation or uses an older format');
}
