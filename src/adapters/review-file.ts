import { open, rename, realpath, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { privateDirectory, syncDirectory } from './files.js';
import { command } from './process.js';

/** The page files of the review command: a private cache folder, never a project, a worktree or the state folder. */
export const reviewFolder = (home = homedir(), platform = process.platform): string =>
  join(home, platform === 'darwin' ? 'Library/Caches' : '.cache', 'aegean', 'review');

const inside = (root: string, path: string) => { const rel = relative(root, path); return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('../')); };

/** The real path that a folder will have: the real path of its nearest existing ancestor, then the missing names. */
async function plannedPath(folder: string): Promise<string> {
  const missing: string[] = [];
  for (let path = resolve(folder); ; path = dirname(path)) {
    const real = await realpath(path).catch(() => undefined);
    if (real !== undefined) return join(real, ...missing.reverse());
    if (dirname(path) === path) return resolve(folder);
    missing.push(basename(path));
  }
}

/**
 * Writes one page into the review folder and returns its path. The folder must resolve outside each protected tree,
 * before Aegean creates a folder and again after. Each folder that Aegean owns passes the private directory check.
 * The file is created exclusively, then renamed; a failure removes the temporary file.
 */
export async function writeReviewFile(name: string, html: string, protectedTrees: readonly string[], folder = reviewFolder()): Promise<string> {
  if (!/^[\w-]{1,200}\.html$/.test(name)) throw new Error('invalid review page name');
  const roots = await Promise.all(protectedTrees.map(tree => realpath(tree).catch(() => resolve(tree))));
  const refuse = (path: string) => {
    if (roots.some(root => inside(root, path) || inside(path, root))) throw new Error('the review folder must be outside the project, the run worktree and the Aegean state folder');
  };
  refuse(await plannedPath(folder));
  await privateDirectory(resolve(folder, '..'), true);
  await privateDirectory(folder, true);
  refuse(await realpath(folder));
  const path = join(folder, name), temporary = join(folder, `.${name}.${randomUUID()}.tmp`);
  const file = await open(temporary, 'wx', 0o600);
  let closed = false;
  try {
    await file.writeFile(html); await file.sync();
    await file.close(); closed = true;
    await rename(temporary, path);
  } catch (error) {
    if (!closed) await file.close().catch(() => undefined);
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
  await syncDirectory(folder);
  return path;
}

/** Opens a local file in the default browser. False means that no browser opened it; the caller shows the path. */
export async function openReviewFile(path: string, platform = process.platform): Promise<boolean> {
  if (platform !== 'darwin') return false;
  const result = await command('/usr/bin/open', [path], { timeoutMs: 15_000 }).catch(() => undefined);
  return result?.code === 0 && !result.interrupted;
}
