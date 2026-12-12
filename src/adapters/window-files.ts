import { lstat, mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { atomicJson, privateDirectory, readBoundedFile, syncDirectory } from './files.js';

/** Only absence of the folder means that a slot is free. A missing file is a fault. */
export async function readWindowRecord(folder: string): Promise<unknown> {
  try { await lstat(folder); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  await privateDirectory(folder);
  return JSON.parse((await readBoundedFile(join(folder, 'record.json'), 16_384, { access:'0600' })).toString('utf8'));
}

/** All slot writers hold the repository permit. A rename cannot replace a populated folder. */
export async function publishWindowRecord(folder: string, value: unknown, beforePublish?: () => void | Promise<void>): Promise<void> {
  const parent = dirname(folder);
  await privateDirectory(parent);
  const temp = await mkdtemp(join(parent, '.pending-'));
  try {
    await atomicJson(join(temp, 'record.json'), value);
    if (await readWindowRecord(folder) !== undefined) throw new Error('pilot window record already exists');
    await beforePublish?.();
    await rename(temp, folder);
    await syncDirectory(parent);
  } finally {
    await rm(temp, { recursive:true, force:true });
  }
}
