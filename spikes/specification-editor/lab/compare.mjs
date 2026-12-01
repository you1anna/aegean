// Compares editor libraries: exact text after open and read back, speed and the strict content policy. Synthetic text, and --drafts FOLDER for counts on private drafts.
// Run: npm ci --ignore-scripts && npm run compare -- [--drafts FOLDER]
import { createServer } from 'node:http';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { browser } from '../test/cdp.mjs';
for (const name of ['native', 'codemirror', 'milkdown', 'tiptap']) execFileSync('node_modules/.bin/esbuild', [`src/${name}.js`, '--bundle', '--minify', '--format=esm', '--target=es2023', `--outfile=out/${name}.js`, '--log-level=error']);
const BASE = "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const css = `body{margin:0}.wrap{position:relative;width:760px}textarea,pre{font:15px/1.65 ui-monospace,Menlo,monospace;margin:0;padding:24px;border:0;box-sizing:border-box;width:100%;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4}textarea{position:absolute;inset:0;height:100%;background:none;color:transparent;caret-color:#000;resize:none;overflow:hidden}.h{font-weight:700}`;
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x'); const style = url.searchParams.get('style') ?? 'strict', name = url.searchParams.get('e');
  if (url.pathname === '/page') { const nonce = 'labnonce'; res.setHeader('Content-Security-Policy', `${BASE}; style-src 'self'${style === 'nonce' ? ` 'nonce-${nonce}'` : style === 'loose' ? " 'unsafe-inline'" : ''}${style === 'loose' ? '' : "; require-trusted-types-for 'script'"}`); res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(`<!doctype html><meta charset="utf-8">${style === 'nonce' ? `<meta name="nonce" content="${nonce}">` : ''}<link rel="stylesheet" href="/lab.css"><div id="root"></div><script type="module" src="/${name}.js"></script>`); return; }
  if (url.pathname === '/lab.css') { res.setHeader('Content-Type', 'text/css'); res.end(css); return; }
  const file = join('out', url.pathname.slice(1)); if (/^\/[a-z]+\.js$/.test(url.pathname) && existsSync(file)) { res.setHeader('Content-Type', 'text/javascript'); res.end(readFileSync(file)); return; }
  res.statusCode = 404; res.end();
}); await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`;
const synthetic = {
  'contract': '## ADDED Requirements\n\n### Requirement: Reject a repeat\nThe command MUST print `{"ok":false}` when the item <name> exists.\n\n| Field | Type |\n| --- | --- |\n| id | string |\n\n#### Scenario: Repeat\n- **WHEN** the item exists\n- **THEN** it exits with 2\n  - and prints nothing else\n',
  'list styles': '* star item\n* second\n\n1) first\n2) second\n\n+ plus\n\n- [ ] 1.1 Task\n- [x] 1.2 Done\n',
  'hard breaks and spaces': 'Line with two spaces  \nnext line\\\nthird\n\n\n\nThree blank lines above.\n',
  'emphasis and escapes': '__bold__ and _em_ and *em* and \\*literal\\* and a_b_c and 2 * 3 * 4\n',
  'angle brackets': 'Use <item> and <!-- a comment --> and <details>x</details> and `<id>`.\n',
  'tables': '|a|b|\n|-|:-:|\n|1|`x\\|y`|\n',
  'rules and setext': 'Title\n=====\n\nSub\n---\n\n***\n\n___\n',
  'links': '[text](https://example.invalid "t") and <https://example.invalid> and [ref]\n\n[ref]: https://example.invalid\n',
  'fences': '~~~json\n{"a": 1}\n~~~\n\n    indented code\n\n```\nplain\n```\n',
  'no final newline': '# Title\n\nText', 'json line': 'stdout: {"ok":true,"items":["a","b"],"next":null}\n',
  'unicode': 'café café  nbsp – dash “quotes” 🧭\n',
};
const real = {}, at = process.argv.indexOf('--drafts');
if (at > 0) for (const id of readdirSync(process.argv[at + 1])) for (const f of ['review-notes.md', 'proposal.md', 'specs/contract/spec.md', 'allowed-paths.txt', 'design.md', 'tasks.md']) { const p = join(process.argv[at + 1], id, 'worktree/openspec/changes', id, f); if (existsSync(p)) real[`${id}/${f}`] = readFileSync(p, 'utf8'); }
const chrome = await browser();
try {
  for (const [name, style] of [['native', 'strict'], ['codemirror', 'strict'], ['codemirror', 'nonce'], ['milkdown', 'strict'], ['tiptap', 'strict'], ['milkdown', 'loose'], ['tiptap', 'loose']]) {
    const page = await chrome.page(); const t0 = performance.now(); await page.go(`${origin}/page?e=${name}&style=${style}`);
    let ready = false; for (let i = 0; i < 60 && !ready; i++) { ready = await page.evaluate('Boolean(window.lab)'); if (!ready) await new Promise(r => setTimeout(r, 100)); }
    const csp = page.problems(); console.log(`\n== ${name} (${style} style policy): ${ready ? `ready in ${Math.round(performance.now() - t0)} ms` : 'NOT READY'}; policy or script problems: ${csp.length}${csp.length ? ' e.g. ' + csp[0].slice(0, 170).replace(/\n/g, ' ') : ''}`);
    if (!ready) { await page.close(); continue; }
    const trip = async text => page.evaluate(`(async()=>{ try { await window.lab.set(${JSON.stringify(text)}); return window.lab.get(); } catch (e) { return 'FAILED ' + e.message; } })()`);
    const lost = []; for (const [k, v] of Object.entries(synthetic)) { const out = await trip(v); if (out !== v) lost.push(k); }
    console.log(`   open and read back, no edit: synthetic ${Object.keys(synthetic).length - lost.length} of ${Object.keys(synthetic).length} unchanged${lost.length ? '; changed: ' + lost.join(', ') : ''}`);
    let files = 0, same = 0, failed = 0; for (const v of Object.values(real)) { const out = await trip(v); files++; if (typeof out !== 'string' || out.startsWith('FAILED')) { failed++; continue; } if (out === v) same++; }
    if (files) console.log(`   open and read back, no edit: real draft files ${same} of ${files} unchanged${failed ? `, ${failed} failed` : ''}`);
    if (name === 'native' || name === 'codemirror') {
      for (const size of [49000, 200000]) { const base = (synthetic.contract.repeat(Math.ceil(size / synthetic.contract.length))).slice(0, size) + '\n'; await trip(base);
        const r = await page.evaluate(`(()=>{const t=[];let s=7;for(let i=0;i<200;i++){s=s*16807%2147483647;const at=s%${size};const a=performance.now();window.lab.insert(at,i%10?'x':'\\n');t.push(performance.now()-a);}t.sort((a,b)=>a-b);return [t[100],t[190],t[199]].map(x=>x.toFixed(1));})()`); console.log(`   ${size / 1000} KB, 200 edits: median ${r[0]} ms, 95% ${r[1]} ms, max ${r[2]} ms`); }
      if (name === 'codemirror') { await trip('## Requirement: Wrong\na​b‮c\n'); await new Promise(r => setTimeout(r, 700)); console.log('   built in:', JSON.stringify(await page.evaluate('({invisibleMarks:window.lab.special(),faultMarks:window.lab.faults(),searchPanel:window.lab.search(),mergeView:window.lab.merge(),layoutStyled:window.lab.styled()})'))); }
    }
    const late = page.problems().length - csp.length; if (late > 0) console.log(`   further policy problems during use: ${late}, e.g. ${page.problems().at(-1).slice(0, 140)}`);
    await page.close();
  }
} finally { await chrome.close(); server.close(); }
