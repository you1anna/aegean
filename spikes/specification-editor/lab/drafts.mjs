// Opens a private copy of each draft below --drafts FOLDER in the prototype. It prints counts only and removes the copies.
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile, realpath } from 'node:fs/promises'; import { existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { createSession } from '../server.mjs'; import { DOCUMENTS } from '../documents.mjs'; import { browser } from '../test/cdp.mjs';
const runs = process.argv[process.argv.indexOf('--drafts') + 1]; if (!process.argv.includes('--drafts') || !runs) throw new Error('Give --drafts FOLDER');
const chrome = await browser(); let n = 0;
try {
  for (const id of await readdir(runs)) {
    const source = join(runs, id, 'worktree/openspec/changes', id); if (!existsSync(source)) continue; n++;
    const root = await realpath(await mkdtemp(join(tmpdir(), 'real-'))), run = join(root, 'run'), folder = join(run, 'change'); await mkdir(run); await cp(source, folder, { recursive: true }); await writeFile(join(run, 'state'), 'spec-drafted');
    const bytes = async () => Object.fromEntries(await Promise.all(DOCUMENTS.map(async d => [d.id, await readFile(join(folder, d.file)).catch(() => undefined)])));
    const session = await createSession({ folder, run }), page = await chrome.page();
    try {
      const before = await bytes(), t = performance.now(); await page.go(session.address()); for (let i = 0; i < 80 && !await page.evaluate("Boolean(document.getElementById('side')?.children.length)"); i++) await new Promise(r => setTimeout(r, 25)); const opened = Math.round(performance.now() - t);
      for (const d of DOCUMENTS) await page.evaluate(`document.getElementById('doc-${d.id}').click()`); await new Promise(r => setTimeout(r, 1200));
      const visited = await bytes(), unchanged = DOCUMENTS.every(d => !before[d.id] || before[d.id].equals(visited[d.id]));
      await page.evaluate("document.getElementById('doc-contract').click()"); const at = Math.floor(before.contract.toString('utf8').length / 2); await page.evaluate(`window.spike.focusAt(${at})`); await page.send('Input.insertText', { text: 'SYNTHETIC EDIT ' }); await new Promise(r => setTimeout(r, 2200));
      const text = before.contract.toString('utf8'), edited = await bytes(), exact = edited.contract.toString('utf8') === text.slice(0, at) + 'SYNTHETIC EDIT ' + text.slice(at), others = DOCUMENTS.filter(d => d.id !== 'contract').every(d => !before[d.id] || before[d.id].equals(edited[d.id]));
      const checks = await page.evaluate('({f:window.spike.state.checks.faults.map(x=>x.stage),w:window.spike.state.checks.warnings.length,r:window.spike.state.checks.views.contract.requirements.length})'); const stages = {}; for (const f of checks.f) stages[f] = (stages[f] ?? 0) + 1;
      console.log(`draft ${n}: page ready in ${opened} ms; visit changes nothing: ${unchanged}; one edit is exact: ${exact}; other documents unchanged: ${others}; requirements ${checks.r}; faults ${JSON.stringify(stages)}; to read ${checks.w}; page problems ${page.problems().length}`);
    } finally { await page.close(); session.end('stopped'); await session.done; await rm(root, { recursive: true, force: true }); }
  }
} finally { await chrome.close(); }
