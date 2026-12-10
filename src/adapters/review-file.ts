import { open, rename, realpath, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { privateDirectory, syncDirectory } from './files.js';
import { command } from './process.js';

/** The page files of the review command: a private cache folder, never a project, a worktree or the state folder. */
export const reviewFolder = (home = homedir(), platform = process.platform): string =>
  join(home, platform === 'darwin' ? 'Library/Caches' : '.cache', 'aegean', 'review');

const inside = (root: string, path: string) => { const rel = relative(root, path); return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('../')); };

/**
 * Writes one page into the review folder and returns its path. Each folder that Aegean owns passes the private
 * directory check; the folder must resolve outside each protected tree. The file is created exclusively, then renamed.
 */
export async function writeReviewFile(name: string, html: string, protectedTrees: readonly string[], folder = reviewFolder()): Promise<string> {
  if (!/^[\w-]{1,200}\.html$/.test(name)) throw new Error('invalid review page name');
  await privateDirectory(resolve(folder, '..'), true);
  await privateDirectory(folder, true);
  const real = await realpath(folder);
  for (const tree of protectedTrees) {
    const root = await realpath(tree).catch(() => resolve(tree));
    if (inside(root, real) || inside(real, root)) throw new Error('the review folder must be outside the project, the run worktree and the Aegean state folder');
  }
  const path = join(folder, name), temporary = join(folder, `.${name}.${randomUUID()}.tmp`);
  const file = await open(temporary, 'wx', 0o600);
  try { await file.writeFile(html); await file.sync(); }
  catch (error) { await file.close(); await unlink(temporary).catch(() => undefined); throw error; }
  await file.close();
  await rename(temporary, path);
  await syncDirectory(folder);
  return path;
}

/** Opens a local file in the default browser. False means that no browser opened it; the caller shows the path. */
export async function openReviewFile(path: string, platform = process.platform): Promise<boolean> {
  if (platform !== 'darwin') return false;
  const result = await command('/usr/bin/open', [path], { timeoutMs: 15_000 }).catch(() => undefined);
  return result?.code === 0 && !result.interrupted;
}
