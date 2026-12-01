import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createSession, sampleRun } from '../server.mjs';
import { DOCUMENTS } from '../documents.mjs';
import { browser } from './cdp.mjs';

let chrome; before(async () => { chrome = await browser(); }); after(async () => { await chrome.close(); });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function open(options = {}) {
  const sample = await sampleRun(); await options.prepare?.(sample);
  const session = await createSession({ ...sample, ...options }), page = await chrome.page();
  await page.send('Network.enable'); await page.send('Page.setBypassCSP', { enabled: false });
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false });
  await page.go(session.address());
  const until = async (expression, what = expression) => { for (let n = 0; n < 80; n++) { if (await page.evaluate(`Boolean(${expression})`)) return; await wait(50); } throw new Error(`not reached: ${what}; problems: ${page.problems().join(' | ')}`); };
  await until("document.getElementById('side')?.children.length >= 6", 'the document list');
  const click = id => page.evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
  const type = async (marker, text) => { await page.evaluate(`window.spike.focusAt(window.spike.text().indexOf(${JSON.stringify(marker)}))`); await page.send('Input.insertText', { text }); };
  const key = async (name, code, modifiers = 0, vk = 0) => { for (const kind of ['rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type: kind, key: name, code, modifiers, windowsVirtualKeyCode: vk }); };
  const saved = () => until("/^Saved/.test(document.getElementById('saved').textContent)", 'saved');
  const file = id => join(sample.folder, DOCUMENTS.find(d => d.id === id).file), read = id => readFile(file(id), 'utf8');
  const faults = () => page.evaluate("[...document.querySelectorAll('#panel .bad button')].map(b => b.textContent)");
  return { ...sample, session, page, until, click, type, key, saved, file, read, faults, close: async () => { await page.close(); session.end('stopped'); await session.done; await sample.remove(); } };
}

test('the page opens without a policy problem, removes the start code and asks no other host', async () => {
  const s = await open();
  try {
    assert.deepEqual(s.page.problems(), []); assert.equal(await s.page.evaluate('location.hash'), '');
    const hosts = new Set(s.page.events.filter(e => e.method === 'Network.requestWillBeSent').map(e => new URL(e.params.request.url).host)); assert.deepEqual([...hosts], [`127.0.0.1:${s.session.port}`]);
    assert.equal(await s.page.evaluate("document.getElementById('finish').disabled"), false);
  } finally { await s.close(); }
});
test('typed text is saved exactly, and each other document keeps its bytes', async () => {
  const s = await open();
  try {
    const before = Object.fromEntries(await Promise.all(DOCUMENTS.map(async d => [d.id, await s.read(d.id)])));
    await s.type('refuse an `add`', 'always '); await s.saved();
    const expected = before.contract.replace('refuse an `add`', 'always refuse an `add`'); assert.equal(await s.read('contract'), expected);
    await s.click('doc-design'); await s.type('Compare the exact', '🧭 <b>not bold</b> & "quoted" '); await s.until("document.getElementById('saved').textContent.startsWith('Saving')"); await s.saved();
    assert.equal(await s.read('design'), before.design.replace('Compare the exact', '🧭 <b>not bold</b> & "quoted" Compare the exact'));
    for (const id of ['review-notes', 'allowed-paths', 'proposal', 'tasks']) assert.equal(await s.read(id), before[id], id);
    assert.deepEqual(s.page.problems(), []);
  } finally { await s.close(); }
});
test('a fault appears, leads to its line, stops Finish and goes away', async () => {
  const s = await open();
  try {
    await s.type('### Requirement: Reject', '#'); await s.saved(); await s.until("document.querySelector('#panel .bad button')");
    assert.match((await s.faults())[0], /heading level 4\. Use level 3/); assert.equal(await s.page.evaluate("document.getElementById('finish').disabled"), true); assert.ok(await s.page.evaluate("document.querySelectorAll('.cm-lintRange-error').length > 0"));
    await s.page.evaluate('window.spike.focusAt(0)'); await s.key('F8', 'F8', 0, 119); assert.equal(await s.page.evaluate("window.spike.state.current"), 'contract');
    assert.match(await s.page.evaluate("document.querySelector('.cm-activeLine').textContent"), /^#### Requirement: Reject/);
    await s.page.evaluate("(()=>{const t=window.spike.text();window.spike.insert(t.length,'');})()"); await s.key('z', 'KeyZ', 4, 90); await s.until("!document.querySelector('#panel .bad button') && !document.getElementById('finish').disabled", 'no fault after undo');
    assert.ok((await s.read('contract')).includes('\n### Requirement: Reject'));
  } finally { await s.close(); }
});
test('an outside edit shows both versions, and each choice keeps what the operator selected', async () => {
  const s = await open();
  try {
    for (const [choice, expected] of [['keep-mine', 'mine'], ['take-disk', 'outside']]) {
      await s.click('doc-tasks'); const now = await s.read('tasks'); await writeFile(s.file('tasks'), `${now}outside ${choice}\n`);
      await s.type('# Tasks', `mine ${choice} `); await s.until("document.getElementById('dialog').open", 'the conflict dialog');
      assert.equal(await s.read('tasks'), `${now}outside ${choice}\n`, 'nothing is overwritten before the choice'); assert.equal(await s.page.evaluate("document.querySelectorAll('#dialog .cm-content').length"), 2);
      await s.click(choice); await s.until("!document.getElementById('dialog').open"); await wait(1200);
      const text = await s.read('tasks'); assert.equal(text.includes(`${expected} ${choice}`), true, choice); assert.equal(await s.page.evaluate('window.spike.text()'), text);
    }
  } finally { await s.close(); }
});
test('a reload continues, and a second start disconnects the older page', async () => {
  const s = await open();
  try {
    await s.type('## ADDED', 'x'); await s.saved(); const loaded = s.page.event('Page.loadEventFired'); await s.page.send('Page.reload'); await loaded; await s.until("document.getElementById('side')?.children.length >= 6"); assert.ok((await s.page.evaluate('window.spike.text()')).startsWith('x## ADDED'));
    const second = await chrome.page(); await second.go(s.session.address()); await wait(800); await s.type('x## ADDED', 'y'); await s.until("/not connected/.test(document.getElementById('saved').textContent)", 'the older page is disconnected'); assert.ok(!(await s.read('contract')).startsWith('y')); await second.close();
  } finally { await s.close(); }
});
test('text from a document or a model never becomes markup, a link or a request', async () => {
  const hostile = '<img src="http://127.0.0.1:9/x.png" onerror="document.title=1"><script>document.title=2</script>\n![a](http://127.0.0.1:9/y.png) [z](javascript:alert(1)) <!-- hidden -->\n<iframe src="http://127.0.0.1:9/"></iframe>\n';
  const question = { question: '<img src=x onerror="document.title=3"> Which?', why: '<b>why</b>', options: ['<script>document.title=4</script>', 'b'], recommended: 0 };
  const s = await open({ prepare: sample => writeFile(join(sample.folder, 'design.md'), hostile), asker: async () => ({ questions: [question] }) });
  try {
    await s.click('doc-design'); await wait(300); assert.equal(await s.page.evaluate('window.spike.text()'), hostile); assert.ok((await s.page.evaluate("document.querySelector('.cm-content').textContent")).includes('<!-- hidden -->'));
    await s.click('step-describe'); await s.click('ask'); await s.until("document.querySelector('.card')"); assert.ok((await s.page.evaluate("document.querySelector('.card').textContent")).includes('<img src=x onerror='));
    assert.equal(await s.page.evaluate("document.querySelectorAll('main img, main script, main iframe, main a, main b').length"), 0); assert.equal(await s.page.evaluate('document.title'), 'Specification');
    const hosts = new Set(s.page.events.filter(e => e.method === 'Network.requestWillBeSent').map(e => new URL(e.params.request.url).host)); assert.deepEqual([...hosts], [`127.0.0.1:${s.session.port}`]); assert.deepEqual(s.page.problems(), []);
  } finally { await s.close(); }
});
test('hidden and direction characters show in place and as warnings', async () => {
  const s = await open({ prepare: sample => writeFile(join(sample.folder, 'design.md'), 'a​b ‮abc‬\n') });
  try { await s.click('doc-design'); await wait(300); assert.equal(await s.page.evaluate("document.querySelectorAll('.cm-specialChar').length"), 3); assert.equal(await s.page.evaluate("[...document.querySelectorAll('#panel li button')].filter(b => /Hidden character/.test(b.textContent)).length"), 3); } finally { await s.close(); }
});
test('questions: the recommended answer comes first, and the answers do not change the request', async () => {
  const s = await open();
  try {
    await s.click('step-describe'); await s.click('ask'); await s.until("document.querySelectorAll('.card').length === 3"); assert.equal(await s.page.evaluate("document.querySelectorAll('.option input:checked').length"), 3); assert.match(await s.page.evaluate("document.querySelector('.card .option').textContent"), /recommended/);
    await s.click('q1-scout'); await s.page.evaluate("(()=>{const i=document.querySelectorAll('.card')[2].querySelector('input[type=text]');i.value='Yes, as \"total\"';i.dispatchEvent(new Event('input'));})()"); await s.click('answered'); await s.until("document.getElementById('side')");
    const request = await readFile(join(s.run, 'request.md'), 'utf8'), text = await readFile(join(s.run, 'clarifications.md'), 'utf8'); assert.equal(request, '# Goal\nThe list must refuse an item that it already holds.\n'); assert.match(text, /# Clarifications\n\n- What happens .+\? Refuse only that action and continue\n- When are two items equal\? The Scout decides\.\n- Must the output .+\? Yes, as "total"\n/);
  } finally { await s.close(); }
});
test('changes and restore: one action brings the earlier text back', async () => {
  const s = await open();
  try {
    const first = await s.read('contract'); await s.type('refuse an `add`', 'never '); await s.saved(); await s.click('compare'); await s.until("document.querySelector('.cm-deletedChunk')"); assert.ok(await s.page.evaluate("[...document.querySelectorAll('.cm-chunkButtons button')].some(b => b.textContent === 'Restore this part')")); await s.click('compare');
    await s.click('restore'); await wait(1500); assert.equal(await s.read('contract'), first); await s.page.evaluate('window.spike.focusAt(0)'); await s.key('z', 'KeyZ', 4, 90); await wait(1500); assert.ok((await s.read('contract')).includes('never refuse'));
  } finally { await s.close(); }
});
test('keyboard only: select a document, find text, and finish', async () => {
  const s = await open();
  try {
    await s.key('™', 'Digit2', 1, 50); assert.equal(await s.page.evaluate('window.spike.state.current'), 'contract'); await s.key('¡', 'Digit1', 1, 49); assert.equal(await s.page.evaluate('window.spike.state.current'), 'review-notes');
    await s.key('f', 'KeyF', 4, 70); await s.until("document.querySelector('.cm-search input')"); await s.key('Escape', 'Escape', 0, 27); await s.key('Enter', 'Enter', 4, 13); await s.until("/Return to the terminal/.test(document.querySelector('main').textContent)", 'finished'); assert.equal((await s.session.done).outcome, 'finished');
  } finally { await s.close(); }
});
test('each control has a name, and text has enough contrast in both themes', async () => {
  const s = await open();
  try {
    for (const step of ['describe', 'questions', 'documents']) {
      await s.click(`step-${step}`); if (step === 'describe') { await s.click('ask'); await s.until("document.querySelector('.card')"); } await wait(200);
      const { nodes } = await s.page.send('Accessibility.getFullAXTree'); const unnamed = nodes.filter(n => !n.ignored && ['button', 'textbox', 'radio', 'link', 'combobox'].includes(n.role?.value) && !n.name?.value?.trim()).map(n => `${n.role.value} ${n.nodeId}`); assert.deepEqual(unnamed, [], step);
      for (const scheme of ['light', 'dark']) {
        await s.page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] }); await wait(250);
        const low = await s.page.evaluate(`(()=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});const rgb=v=>{c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data]};const lum=([r,g,b])=>{const f=x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};const out=[];for(const e of document.querySelectorAll('body *')){const own=[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());if(!own||!e.checkVisibility()||e.disabled)continue;let bg=[255,255,255,255],p=e;while(p){const b=rgb(getComputedStyle(p).backgroundColor);if(b[3]>250){bg=b;break}p=p.parentElement}const fg=rgb(getComputedStyle(e).color);const a=lum(fg),b=lum(bg),r=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(r<4.5)out.push(e.tagName+'.'+e.className+' '+r.toFixed(2)+' '+e.textContent.trim().slice(0,30))}return [...new Set(out)].slice(0,8)})()`);
        assert.deepEqual(low, [], `${step} ${scheme}`);
      }
    }
  } finally { await s.close(); }
});
test('typing stays fast at the size of the largest real draft', async () => {
  const s = await open({ prepare: async sample => { const path = join(sample.folder, 'specs/contract/spec.md'), one = await readFile(path, 'utf8'); await writeFile(path, one + one.replace('## ADDED Requirements\n', '').repeat(65)); } });
  try { const r = await s.page.evaluate("(()=>{const n=window.spike.text().length,t=[];let s=7;for(let i=0;i<200;i++){s=s*16807%2147483647;const a=performance.now();window.spike.insert(s%n,i%10?'x':'\\n');void document.querySelector('.cm-content').offsetHeight;t.push(performance.now()-a)}t.sort((a,b)=>a-b);return {bytes:n,median:t[100],p95:t[190],max:t[199]}})()"); console.log(`# ${r.bytes} characters: median ${r.median.toFixed(1)} ms, 95% ${r.p95.toFixed(1)} ms, max ${r.max.toFixed(1)} ms`); assert.ok(r.bytes > 45_000); assert.ok(r.p95 < 50); } finally { await s.close(); }
});
