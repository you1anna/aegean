import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { atomicJson, privateDirectory, readJson, syncDirectory } from '../adapters/files.js';
import type { Result } from '../adapters/process.js';
export interface RoleRecord { key: string; startedAt: number; timeoutMs: number; status: 'running' | 'completed'; result?: Result }
function newIntent(key: string, timeoutMs: number): RoleRecord {
  if (!/^[\w-]+$/.test(key)) throw new Error('invalid role effect key');
  return { key, startedAt: Date.now(), timeoutMs, status: 'running' };
}
/** Claim the effect name once. A caller must finish the budget reservation before it invokes the provider. */
export async function claimRoleEffect(dir: string, key: string, timeoutMs: number): Promise<RoleRecord> {
  const intent = newIntent(key, timeoutMs);
  const folder = join(dir, 'effects');
  await privateDirectory(folder, true);
  try { await writeFile(join(folder, `${key}.json`), JSON.stringify(intent), { flag: 'wx', mode: 0o600, flush: true }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`an effect already exists for ${key}`); throw error; }
  await syncDirectory(folder);
  return intent;
}
export async function completeRoleEffect(dir: string, intent: RoleRecord, invoke: () => Promise<Result>, requirePrivate = false): Promise<Result> {
  const result = await invoke();
  if (requirePrivate) await privateDirectory(join(dir, 'effects'));
  await atomicJson(join(dir, 'effects', `${intent.key}.json`), { ...intent, status: 'completed', result });
  return result;
}
export async function roleResult(dir: string, key: string, timeoutMs: number, invoke: () => Promise<Result>): Promise<Result> {
  const intent = newIntent(key, timeoutMs);
  const path = join(dir, 'effects', `${key}.json`);
  let saved: RoleRecord | undefined;
  try { saved = await readJson(path) as RoleRecord; } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  if (saved) {
    if (saved.key !== key || saved.status !== 'completed' || !saved.result) throw new Error(`Unknown outcome for ${key}; inspect child processes, then use aegean recover --run ID --confirm-stopped`);
    return saved.result;
  }
  await atomicJson(path, intent);
  return completeRoleEffect(dir, intent, invoke);
}
