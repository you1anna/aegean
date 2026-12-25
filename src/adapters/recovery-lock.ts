import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rename, rm, rmdir } from 'node:fs/promises';
import { atomicJson, readBoundedFile } from './files.js';

/** Claim the first free marker below the stopped owners. Never remove a lock to compete for it. */
export async function recoveryLock(dir: string) {
  const root = join(dir, 'executing');
  let marker = root, parent = await lstat(dir);
  for (let depth = 0; depth < 16; depth++) {
    try { await mkdir(marker, { mode: 0o700 }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      parent = await lstat(marker);
      if (!parent.isDirectory()) throw new Error('invalid execution marker');
      const owner = await readBoundedFile(join(marker, 'owner.json'), 1024).catch(error => {
        if (error.code === 'ENOENT') throw new Error('execution owner record missing; inspect the processes before manual recovery');
        throw error;
      });
      const { pid } = JSON.parse(owner.toString());
      if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('invalid execution owner; inspect marker manually');
      try { process.kill(pid, 0); throw new Error('owning coordinator is still alive; recovery refused'); }
      catch (failure) { if ((failure as NodeJS.ErrnoException).code !== 'ESRCH') throw failure; }
      marker = join(marker, 'recovery');
      continue;
    }
    const current = await lstat(join(marker, '..'));
    if (parent.dev !== current.dev || parent.ino !== current.ino) {
      await rmdir(marker);
      throw new Error('execution owner changed during recovery');
    }
    await atomicJson(join(marker, 'owner.json'), { pid: process.pid, startedAt: Date.now() });
    return async (success: boolean) => {
      // On a cleanup fault keep the dead coordinator's lock. A later recovery can inspect it.
      const detached = join(dir, `released-${randomUUID()}`);
      await rename(success ? root : marker, detached);
      await rm(detached, { recursive: true });
    };
  }
  throw new Error('too many interrupted recoveries; inspect the owners manually');
}
