// A minimal DevTools protocol driver: no package, only Node's WebSocket.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export async function browser() {
  const profile = await mkdtemp(join(tmpdir(), 'lab-chrome-'));
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1360,900', 'about:blank'], { stdio: 'ignore' });
  let port; for (let i = 0; i < 100 && !port; i++) { await new Promise(r => setTimeout(r, 100)); try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; } catch {} }
  if (!port) throw new Error('Chrome did not start');
  const page = async () => {
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let id = 0; const pending = new Map(); const events = []; const waits = [];
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.no(new Error(d.error.message)) : p.ok(d.result); } else { events.push(d); for (const w of [...waits]) if (w.method === d.method) { waits.splice(waits.indexOf(w), 1); w.ok(d.params); } } };
    const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; pending.set(n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params })); });
    const event = method => new Promise(ok => waits.push({ method, ok }));
    await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
    const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    const go = async url => { const loaded = event('Page.loadEventFired'); await send('Page.navigate', { url }); await loaded; };
    const problems = () => events.flatMap(e => e.method === 'Log.entryAdded' && ['error', 'warning'].includes(e.params.entry.level) ? [e.params.entry.text] : e.method === 'Runtime.exceptionThrown' ? [e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text] : []);
    return { send, event, evaluate, go, problems, events, close: () => { ws.close(); return fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {}); } };
  };
  return { page, close: async () => { child.kill('SIGTERM'); await new Promise(r => child.once('exit', r)); await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => {}); } };
}
