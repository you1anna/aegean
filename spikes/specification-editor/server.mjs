// Throwaway prototype of the local editor. It works on a private copy of a synthetic sample and never on a real run.
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DOCUMENTS, DocumentStore, Refused } from './documents.mjs';
import { check } from './checks.mjs';
import { ask, PROVIDERS } from './ask.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const PACKAGES = ['@codemirror/commands', '@codemirror/language', '@codemirror/lint', '@codemirror/merge', '@codemirror/search', '@codemirror/state', '@codemirror/streamparser', '@codemirror/view', '@lezer/common', '@lezer/highlight', '@lezer/lr', '@lezer/markdown', '@marijn/find-cluster-break', 'crelt', 'style-mod', 'w3c-keyname'];
const BODY_LIMIT = 500_000, CODE_MS = 60_000;

/** Page code and library modules, read once. The browser gets a fixed list and no path reaches the disk. */
async function assets() {
  const files = new Map();
  for (const name of ['app.js', 'app.css']) files.set(`/${name}`, { type: name.endsWith('.css') ? 'text/css' : 'text/javascript', body: await readFile(join(here, 'page', name)) });
  const imports = {};
  for (const name of PACKAGES) {
    const info = JSON.parse(await readFile(join(here, 'node_modules', name, 'package.json'), 'utf8'));
    const pick = value => typeof value === 'string' ? value : value?.import ? pick(value.import) : value?.default ? pick(value.default) : undefined;
    const entry = pick(info.exports?.['.'] ?? info.exports) ?? info.module ?? info.main, url = `/lib/${name.replaceAll('/', '-')}.js`;
    files.set(url, { type: 'text/javascript', body: await readFile(join(here, 'node_modules', name, entry)) }); imports[name] = url;
  }
  return { files, imports, html: await readFile(join(here, 'page/index.html'), 'utf8') };
}
const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function createSession({ folder, run, live = false, now = Date.now, minutes = 60, asker = ask }) {
  const { files, imports, html } = await assets();
  const store = new DocumentStore(folder, run), first = Object.fromEntries((await store.all()).map(d => [d.id, d.text]));
  let code = '', codeAt = 0, key = '', outcome, busy = false;
  const ends = now() + minutes * 60_000; let finish; const done = new Promise(resolve => { finish = resolve; });
  const texts = async () => Object.fromEntries((await store.all()).map(d => [d.id, d.text]));
  const server = createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, (req, res) => void handle(req, res).catch(error => {
    const refused = error instanceof Refused;
    if (res.headersSent) { res.destroy(); return; }
    const { close, ...details } = refused ? error.details : {};
    if (close) { res.setHeader('Connection', 'close'); res.once('finish', () => req.destroy()); }
    send(res, refused ? error.status : 500, { error: refused ? error.message : 'The request failed.', ...details });
  }));
  server.maxConnections = 8;
  const send = (res, status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
  const body = req => new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    // The connection closes with the refusal, so a large body cannot hold it open.
    const tooLarge = () => reject(new Refused(413, 'The request is too large.', { close: true }));
    if (Number(req.headers['content-length']) > BODY_LIMIT) { tooLarge(); return; }
    req.on('data', part => { size += part.length; if (size > BODY_LIMIT) tooLarge(); else parts.push(part); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { reject(new Refused(400, 'The request is not valid JSON.')); } });
    req.on('error', reject);
  });
  async function handle(req, res) {
    const origin = `http://127.0.0.1:${server.address().port}`, nonce = randomBytes(16).toString('base64');
    res.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'`);
    for (const [name, value] of [['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'no-referrer'], ['Cache-Control', 'no-store'], ['Cross-Origin-Opener-Policy', 'same-origin'], ['Cross-Origin-Resource-Policy', 'same-origin']]) res.setHeader(name, value);
    if (req.headers.host !== origin.slice(7)) throw new Refused(403, 'Wrong host.');
    const route = `${req.method} ${req.url}`;
    if (req.method === 'GET') {
      if (req.url === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html.replaceAll('{{nonce}}', nonce).replace('{{imports}}', JSON.stringify({ imports }))); return; }
      if (req.url === '/favicon.ico') { res.statusCode = 204; res.end(); return; }
      const asset = files.get(req.url); if (asset) { res.setHeader('Content-Type', `${asset.type}; charset=utf-8`); res.end(asset.body); return; }
    } else {
      // A write comes only from the own page, as JSON. A cross-site form or a preflight gets no permission.
      if (req.headers.origin !== origin || (req.headers['sec-fetch-site'] ?? 'same-origin') !== 'same-origin') throw new Refused(403, 'Wrong origin.');
      if (req.headers['content-type'] !== 'application/json') throw new Refused(415, 'JSON is necessary.');
    }
    if (!req.url.startsWith('/api/')) throw new Refused(404, 'Unknown address.');
    if (route === 'POST /api/open') {
      const given = (await body(req)).code;
      if (!code || now() - codeAt > CODE_MS || !same(given, code)) throw new Refused(403, 'This start link was used or is too old. Open the page again from the terminal.');
      code = ''; key = randomBytes(32).toString('hex'); send(res, 200, { key, providers: PROVIDERS.filter(p => p === 'scripted' || live) }); return;
    }
    if (!key || !same(req.headers.authorization, `Bearer ${key}`)) throw new Refused(401, 'This page is not connected. Open it again from the terminal.');
    const saved = /^PUT \/api\/documents\/([a-z-]+)$/.exec(route);
    if (saved) { const { base, text } = await body(req); if (typeof base !== 'string' || typeof text !== 'string') throw new Refused(400, 'A base and a text are necessary.'); const result = await store.save(saved[1], base, text); send(res, 200, { ...result, checks: await check(await texts()) }); return; }
    if (route === 'GET /api/documents') { send(res, 200, { documents: await store.all(), first, checks: await check(await texts()), ends }); return; }
    if (route === 'POST /api/ask') {
      if (busy) throw new Refused(409, 'A question call is active.');
      const { provider, request } = await body(req); if (!PROVIDERS.includes(provider) || typeof request !== 'string' || !request.trim() || request.length > 60_000) throw new Refused(400, 'A provider and a request are necessary.');
      busy = true; try { send(res, 200, await asker({ provider, request, live }).catch(error => { throw new Refused(502, error.message.slice(0, 300)); })); } finally { busy = false; } return;
    }
    if (route === 'POST /api/request') { const { text } = await body(req); if (typeof text !== 'string' || !text.trim() || Buffer.byteLength(text) > 60_000) throw new Refused(400, 'A request of 1 to 60000 bytes is necessary.'); await writeFile(join(run, 'request.md'), text, { mode: 0o600 }); send(res, 200, { saved: true }); return; }
    // The answers have their own file: the request is bound when the run is prepared, so an answer must not change it.
    if (route === 'POST /api/answers') {
      const { answers } = await body(req), ok = value => typeof value === 'string' && value.trim() && value.length <= 400 && !/[\r\n]/.test(value);
      if (!Array.isArray(answers) || answers.length > 5 || !answers.every(a => ok(a?.question) && ok(a.answer))) throw new Refused(400, 'At most five answers are necessary.');
      await writeFile(join(run, 'clarifications.md'), `# Clarifications\n\n${answers.map(a => `- ${a.question} ${a.answer}`).join('\n')}\n`, { mode: 0o600 }); send(res, 200, { saved: true }); return;
    }
    if (route === 'POST /api/finish') {
      const { digests } = await body(req); await store.assertOpen(); const documents = await store.all(), result = await check(await texts());
      if (documents.some(d => digests?.[d.id] !== d.digest)) throw new Refused(409, 'A change is not saved.');
      if (result.faults.length) throw new Refused(409, 'Correct the faults first.', { checks: result });
      send(res, 200, { ended: true }); end('finished', { changed: documents.filter(d => d.text !== first[d.id]).map(d => d.file), warnings: result.warnings.length }); return;
    }
    if (route === 'POST /api/stop') { send(res, 200, { ended: true }); end('stopped', { changed: (await store.all()).filter(d => d.text !== first[d.id]).map(d => d.file) }); return; }
    throw new Refused(404, 'Unknown address.');
  }
  function end(reason, result = {}) { if (outcome) return; outcome = { outcome: reason, ...result, counts: store.counts }; key = ''; code = ''; clearTimeout(timer); server.close(() => finish(outcome)); setTimeout(() => server.closeAllConnections(), 200).unref(); }
  const timer = setTimeout(() => end('expired'), minutes * 60_000); timer.unref();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = () => { code = randomBytes(24).toString('hex'); codeAt = now(); return `http://127.0.0.1:${server.address().port}/#${code}`; };
  return { address, port: server.address().port, done, end, store };
}

/** A private copy of the sample, with the run directory next to it. */
export async function sampleRun() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'specification-editor-'))), folder = join(root, 'run/worktree/change'), run = join(root, 'run');
  await mkdir(folder, { recursive: true, mode: 0o700 }); await cp(join(here, 'sample'), folder, { recursive: true });
  await writeFile(join(run, 'state'), 'spec-drafted\n', { mode: 0o600 });
  return { folder, run, remove: () => rm(root, { recursive: true, force: true }) };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const sample = await sampleRun(), session = await createSession({ ...sample, live: process.argv.includes('--live') });
  const open = () => { const address = session.address(); console.log(`Editor: ${address}`); if (!process.argv.includes('--no-open')) spawn(process.platform === 'darwin' ? '/usr/bin/open' : 'xdg-open', [address], { stdio: 'ignore' }).on('error', () => undefined); };
  console.log('Throwaway prototype with synthetic documents. Press o to open the page again, or q to stop.'); open();
  if (process.stdin.isTTY) { process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.on('data', data => { const k = data.toString(); if (k === 'o') open(); if (k === 'q' || k === '\u0003') session.end('stopped'); }); }
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => session.end('interrupted'));
  console.log(JSON.stringify(await session.done, null, 2)); await sample.remove(); process.exit(0);
}
