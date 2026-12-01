// Exact reads and saves of a fixed set of documents. No path comes from a request.
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, open, rename, rm } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';

export const LIMIT = 200_000;
export const DOCUMENTS = [
  { id: 'review-notes', file: 'review-notes.md', title: 'Review notes', readers: 'You read it in the guide and at the approval. The test writer and the Builder prompt do not get it.' },
  { id: 'contract', file: 'specs/contract/spec.md', title: 'Contract', readers: 'The test writer, the Builder, the reviewer and the archive read it.' },
  { id: 'allowed-paths', file: 'allowed-paths.txt', title: 'Allowed paths', readers: 'The Builder reads it. The verifier refuses a change to another path.' },
  { id: 'proposal', file: 'proposal.md', title: 'Proposal', readers: 'The Builder reads it.' },
  { id: 'design', file: 'design.md', title: 'Design', readers: 'The Builder reads it.' },
  { id: 'tasks', file: 'tasks.md', title: 'Tasks', readers: 'The Builder reads it.' },
];
export class Refused extends Error { constructor(status, message, details = {}) { super(message); this.status = status; this.details = details; } }
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

/** The text of a document, or a reason why the editor cannot keep its exact bytes. */
export function decode(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { return { text: bytes.toString('utf8'), ending: 'lf', readOnly: 'This file is not valid UTF-8.' }; }
  if (!text.includes('\r')) return { text, ending: 'lf' };
  if (!/\r(?!\n)|(?<!\r)\n/.test(text)) return { text: text.replaceAll('\r\n', '\n'), ending: 'crlf' };
  return { text: text.replaceAll('\r\n', '\n').replaceAll('\r', '\n'), ending: 'lf', readOnly: 'This file mixes line endings.' };
}
export function encode(text, ending) {
  if (!text.isWellFormed() || /[\r\0]/.test(text)) throw new Refused(422, 'The text contains a character that a file cannot keep exactly.');
  const bytes = Buffer.from(ending === 'crlf' ? text.replaceAll('\n', '\r\n') : text, 'utf8');
  if (bytes.length > LIMIT) throw new Refused(413, `The document is larger than ${LIMIT} bytes.`);
  return bytes;
}
/** One regular file with one link, never a symbolic link. */
async function readExact(path) {
  let handle;
  try { handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (error) { throw new Refused(409, error.code === 'ENOENT' ? 'The document is missing.' : 'The document is not a regular file.'); }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.nlink !== 1) throw new Refused(409, 'The document is not a regular file with one link.');
    if (info.size > LIMIT) throw new Refused(413, `The document is larger than ${LIMIT} bytes.`);
    return { bytes: await handle.readFile(), mode: info.mode & 0o777 };
  } finally { await handle.close(); }
}

export class DocumentStore {
  #runStamp; #state;
  /** `run` is the private run directory: the marker, the state file and the temporary files are there. */
  constructor(folder, run) { this.folder = folder; this.run = run; this.counts = { saves: 0, conflicts: 0, refusals: 0 }; }
  path(id) { const entry = DOCUMENTS.find(item => item.id === id); if (!entry) throw new Refused(404, 'Unknown document.'); return join(this.folder, entry.file); }
  async read(id) { const { bytes } = await readExact(this.path(id)); return { id, digest: digest(bytes), bytes: bytes.length, ...decode(bytes) }; }
  async all() { return Promise.all(DOCUMENTS.map(async ({ id, title, file, readers }) => ({ title, file, readers, ...await this.read(id).catch(error => ({ id, text: '', digest: '', bytes: 0, readOnly: error.message })) }))); }
  /** Another command changes the modification time of the run directory, so the state is read again only then. */
  async assertOpen() {
    if (await lstat(join(this.run, 'executing')).then(() => true, () => false)) throw new Refused(423, 'Another Aegean command uses this run.');
    const stamp = (await lstat(this.run)).mtimeMs;
    if (stamp !== this.#runStamp) { this.#runStamp = stamp; this.#state = (await readExact(join(this.run, 'state'))).bytes.toString('utf8').trim(); }
    if (this.#state !== 'spec-drafted') throw new Refused(423, `The run is ${this.#state}. Edits are closed.`);
  }
  async save(id, base, text) {
    try {
      const path = this.path(id);
      await this.assertOpen();
      const current = await readExact(path), decoded = decode(current.bytes);
      if (decoded.readOnly) throw new Refused(409, decoded.readOnly);
      if (digest(current.bytes) !== base) throw new Refused(409, 'The file changed on disk.', { conflict: true, text: decoded.text, digest: digest(current.bytes) });
      const bytes = encode(text, decoded.ending);
      if (bytes.equals(current.bytes)) return { digest: base, unchanged: true };
      const staging = join(this.run, 'edit'); await mkdir(staging, { recursive: true, mode: 0o700 });
      const temporary = join(staging, randomUUID());
      try {
        const handle = await open(temporary, 'wx', 0o600);
        try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
        await chmod(temporary, current.mode);
        if (process.env.SPIKE_STOP === 'before-rename') process.kill(process.pid, 'SIGKILL');
        if (digest((await readExact(path)).bytes) !== base) throw new Refused(409, 'The file changed on disk.', { conflict: true });
        await rename(temporary, path);
        if (process.env.SPIKE_STOP === 'after-rename') process.kill(process.pid, 'SIGKILL');
      } finally { await rm(temporary, { force: true }); }
      this.counts.saves++;
      return { digest: digest(bytes) };
    } catch (error) { if (error instanceof Refused) this.counts[error.details.conflict ? 'conflicts' : 'refusals']++; throw error; }
  }
}
