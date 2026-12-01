import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { request as httpRequest } from 'node:http';
import { execFile } from 'node:child_process';
import { link, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { createSession, sampleRun } from '../server.mjs';
import { DOCUMENTS, DocumentStore, digest } from '../documents.mjs';
import { check } from '../checks.mjs';
import { ask, parseQuestions } from '../ask.mjs';

async function open(options = {}) {
  const sample = await sampleRun(), session = await createSession({ ...sample, ...options }), origin = `http://127.0.0.1:${session.port}`;
  // Node fetch does not let a test set Host or Origin, so the test uses a plain request.
  const raw = (method, path, { headers = {}, body, host = `127.0.0.1:${session.port}` } = {}) => new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: session.port, agent: false, method, path, headers: { Host: host, ...headers } }, res => { let text = ''; res.on('data', d => { text += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) })); });
    req.on('error', reject); req.end(body);
  });
  const post = (path, value, extra = {}) => raw('POST', path, { headers: { Origin: origin, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(value) });
  const code = session.address().split('#')[1], key = (await post('/api/open', { code })).json().key;
  const auth = { Authorization: `Bearer ${key}` };
  const put = (id, value, extra = {}) => raw('PUT', `/api/documents/${id}`, { headers: { Origin: origin, 'Content-Type': 'application/json', ...auth, ...extra }, body: JSON.stringify(value) });
  const documents = async () => Object.fromEntries((await raw('GET', '/api/documents', { headers: auth })).json().documents.map(d => [d.id, d]));
  const close = async () => { session.end('stopped'); await session.done; await sample.remove(); };
  return { ...sample, session, origin, raw, post, put, auth, code, key, documents, close, file: id => join(sample.folder, DOCUMENTS.find(d => d.id === id).file) };
}
const SECRET = 'Reject a repeated item';

test('the server listens on the IPv4 loopback address only', async () => {
  const s = await open();
  try {
    const others = Object.values(networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address);
    for (const address of [...others, '::1']) await assert.rejects(new Promise((ok, no) => { const c = connect({ host: address, port: s.session.port, timeout: 1500 }, () => { c.destroy(); ok(); }); c.on('error', no); c.on('timeout', () => { c.destroy(); no(new Error('timeout')); }); }), undefined, address);
  } finally { await s.close(); }
});
test('a request with another host, origin, type or key gets no document text', async () => {
  const s = await open();
  try {
    const json = { 'Content-Type': 'application/json' };
    const cases = {
      'rebound host': await s.raw('GET', '/api/documents', { host: `evil.example:${s.session.port}`, headers: s.auth }),
      'localhost alias': await s.raw('GET', '/', { host: `localhost:${s.session.port}` }),
      'no key': await s.raw('GET', '/api/documents'),
      'wrong key': await s.raw('GET', '/api/documents', { headers: { Authorization: `Bearer ${'0'.repeat(64)}` } }),
      'foreign origin': await s.raw('PUT', '/api/documents/contract', { headers: { ...s.auth, ...json, Origin: 'https://evil.example' }, body: '{}' }),
      'no origin': await s.raw('PUT', '/api/documents/contract', { headers: { ...s.auth, ...json }, body: '{}' }),
      'null origin': await s.raw('POST', '/api/stop', { headers: { ...s.auth, ...json, Origin: 'null' }, body: '{}' }),
      'cross-site fetch': await s.raw('POST', '/api/stop', { headers: { ...s.auth, ...json, Origin: s.origin, 'Sec-Fetch-Site': 'cross-site' }, body: '{}' }),
      'form post': await s.raw('POST', '/api/stop', { headers: { ...s.auth, Origin: s.origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'a=b' }),
      preflight: await s.raw('OPTIONS', '/api/documents/contract', { headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'PUT' } }),
      'used start code': await s.post('/api/open', { code: s.code }), 'guessed start code': await s.post('/api/open', { code: '0'.repeat(48) }),
    };
    for (const [name, r] of Object.entries(cases)) { assert.ok(r.status >= 400 && r.status < 500, `${name}: ${r.status}`); assert.ok(!r.text.includes(SECRET), name); assert.equal(Object.keys(r.headers).some(h => h.startsWith('access-control')), false, name); }
    const page = await s.raw('GET', '/'); assert.equal(page.status, 200); assert.ok(!page.text.includes(SECRET));
    assert.match(page.headers['content-security-policy'], /default-src 'none'.*frame-ancestors 'none'.*require-trusted-types-for 'script'/); assert.ok(!/unsafe/.test(page.headers['content-security-policy']));
  } finally { await s.close(); }
});
test('a start code expires, and a new start replaces the older page', async () => {
  let time = 1_000_000; const s = await open({ now: () => time });
  try {
    const late = s.session.address().split('#')[1]; time += 60_001;
    assert.equal((await s.post('/api/open', { code: late })).status, 403);
    const fresh = s.session.address().split('#')[1]; assert.equal((await s.post('/api/open', { code: fresh })).status, 200);
    assert.equal((await s.put('contract', { base: 'x', text: 'y' })).status, 401);
  } finally { await s.close(); }
});
test('unknown documents, paths and large bodies change nothing', async () => {
  const s = await open();
  try {
    const before = await s.documents();
    for (const path of ['/api/documents/unknown', '/api/documents/..%2f..%2fstate', '/api/documents/../../state', '/api/approve', '/app.js/../../server.mjs', '/lib/../server.mjs', '/node_modules/crelt/index.js']) { const r = await s.raw('PUT', path, { headers: { Origin: s.origin, 'Content-Type': 'application/json', ...s.auth }, body: '{"base":"x","text":"y"}' }); assert.equal(r.status, 404, path); }
    assert.equal((await s.raw('GET', '/server.mjs', { headers: s.auth })).status, 404);
    assert.equal((await s.put('contract', { base: before.contract.digest, text: 'x'.repeat(300_000) })).status, 413);
    const started = Date.now(), huge = await s.put('contract', { base: before.contract.digest, text: 'x'.repeat(600_000) }).catch(error => ({ status: error.code })); assert.ok([413, 'ECONNRESET', 'EPIPE'].includes(huge.status), String(huge.status)); assert.ok(Date.now() - started < 2_000, 'the connection closes at once');
    assert.deepEqual(Object.values(await s.documents()).map(d => d.digest), Object.values(before).map(d => d.digest));
  } finally { await s.close(); }
});
test('a save writes exactly the text, keeps each other document and leaves no extra file', async () => {
  const s = await open();
  try {
    const before = await s.documents(), text = '﻿Tabs\t, spaces  \ncafé   🧭   {"a":"<b>"}\n\n';
    const saved = await s.put('design', { base: before.design.digest, text }); assert.equal(saved.status, 200);
    assert.equal(await readFile(s.file('design'), 'utf8'), text); assert.equal(saved.json().digest, digest(Buffer.from(text)));
    const after = await s.documents(); for (const id of Object.keys(before)) if (id !== 'design') assert.equal(after[id].digest, before[id].digest, id);
    assert.equal((await readdir(s.folder, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).length, DOCUMENTS.length); assert.deepEqual(await readdir(join(s.run, 'edit')), []);
    const same = await s.put('design', { base: saved.json().digest, text }); assert.equal(same.json().unchanged, true);
    for (const bad of ['a\u0000b', 'a\rb', 'a\ud800b']) assert.equal((await s.put('design', { base: saved.json().digest, text: bad })).status, 422);
  } finally { await s.close(); }
});
test('line endings stay, and text that the editor cannot keep is read only', async () => {
  const s = await open();
  try {
    await writeFile(s.file('tasks'), 'a\r\nb\r\n'); let d = await s.documents(); assert.equal(d.tasks.text, 'a\nb\n'); assert.equal((await s.put('tasks', { base: d.tasks.digest, text: 'a\nb\nc\n' })).status, 200); assert.equal(await readFile(s.file('tasks'), 'utf8'), 'a\r\nb\r\nc\r\n');
    for (const bytes of [Buffer.from('a\r\nb\n'), Buffer.from('a\rb'), Buffer.from([0x61, 0xff, 0x62])]) { await writeFile(s.file('tasks'), bytes); d = await s.documents(); assert.ok(d.tasks.readOnly); assert.equal((await s.put('tasks', { base: d.tasks.digest, text: 'x' })).status, 409); assert.ok((await readFile(s.file('tasks'))).equals(bytes)); }
  } finally { await s.close(); }
});
test('an outside edit is never overwritten', async () => {
  const s = await open();
  try {
    const before = await s.documents(); await writeFile(s.file('contract'), 'outside\n');
    const r = await s.put('contract', { base: before.contract.digest, text: 'mine\n' }); assert.equal(r.status, 409); assert.equal(r.json().conflict, true); assert.equal(r.json().text, 'outside\n'); assert.equal(await readFile(s.file('contract'), 'utf8'), 'outside\n');
    assert.equal((await s.put('contract', { base: r.json().digest, text: 'mine\n' })).status, 200); assert.equal(await readFile(s.file('contract'), 'utf8'), 'mine\n');
  } finally { await s.close(); }
});
test('links and special files are refused', async () => {
  const s = await open();
  try {
    const d = await s.documents(), outside = join(s.run, 'outside.md'); await writeFile(outside, 'private\n');
    for (const make of [() => symlink(outside, s.file('tasks')), () => link(outside, s.file('tasks')), () => mkdir(s.file('tasks'))]) { await rm(s.file('tasks'), { recursive: true, force: true }); await make(); const r = await s.put('tasks', { base: d.tasks.digest, text: 'x' }); assert.equal(r.status, 409); assert.ok(!r.text.includes('private')); assert.equal(await readFile(outside, 'utf8'), 'private\n'); }
  } finally { await s.close(); }
});
test('a save is refused while another command runs and after the run leaves the review', async () => {
  const s = await open();
  try {
    const d = await s.documents(); await mkdir(join(s.run, 'executing')); assert.equal((await s.put('design', { base: d.design.digest, text: 'x' })).status, 423);
    await rm(join(s.run, 'executing'), { recursive: true }); assert.equal((await s.put('design', { base: d.design.digest, text: 'x\n' })).status, 200);
    // Another command: it holds its marker, approves, and then removes the marker.
    await mkdir(join(s.run, 'executing')); await writeFile(join(s.run, 'state'), 'spec-approved\n'); await rm(join(s.run, 'executing'), { recursive: true });
    const now = await s.documents(), r = await s.put('design', { base: now.design.digest, text: 'late\n' }); assert.equal(r.status, 423); assert.match(r.json().error, /spec-approved/); assert.equal(await readFile(s.file('design'), 'utf8'), 'x\n');
    assert.equal((await s.post('/api/finish', { digests: {} }, s.auth)).status, 423);
  } finally { await s.close(); }
});
test('a process that stops during a save leaves the complete old or the complete new text', async () => {
  for (const [at, expected] of [['before-rename', 'old'], ['after-rename', 'new']]) {
    const sample = await sampleRun();
    try {
      const path = join(sample.folder, 'design.md'); await writeFile(path, 'old');
      const script = `import { DocumentStore, digest } from ${JSON.stringify(new URL('../documents.mjs', import.meta.url).href)}; await new DocumentStore(${JSON.stringify(sample.folder)}, ${JSON.stringify(sample.run)}).save('design', digest(Buffer.from('old')), 'new');`;
      const signal = await new Promise(resolve => execFile(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, SPIKE_STOP: at } }, error => resolve(error?.signal))); assert.equal(signal, 'SIGKILL');
      assert.equal(await readFile(path, 'utf8'), expected); assert.equal((await readdir(sample.folder, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).length, DOCUMENTS.length);
      // The next session can save, and the rest of the stopped save is outside the specification folder.
      await new DocumentStore(sample.folder, sample.run).save('design', digest(Buffer.from(expected)), 'next'); assert.equal(await readFile(path, 'utf8'), 'next');
    } finally { await sample.remove(); }
  }
});
test('finish needs saved text and no fault; no listener remains after it', async () => {
  const s = await open();
  try {
    let d = await s.documents(); const digests = () => Object.fromEntries(Object.values(d).map(x => [x.id, x.digest]));
    const broken = d.contract.text.replace('### Requirement: Reject', '## Requirement: Reject');
    const saved = await s.put('contract', { base: d.contract.digest, text: broken }); assert.equal(saved.json().checks.faults[0].line, 10);
    assert.equal((await s.post('/api/finish', { digests: digests() }, s.auth)).status, 409); d = await s.documents(); assert.equal((await s.post('/api/finish', { digests: digests() }, s.auth)).status, 409);
    await s.put('contract', { base: d.contract.digest, text: `${d.contract.text.replace('## Requirement: Reject', '### Requirement: Reject')}\n` }); d = await s.documents();
    assert.equal((await s.post('/api/finish', { digests: digests() }, s.auth)).status, 200);
    const result = await s.session.done; assert.equal(result.outcome, 'finished'); assert.deepEqual(result.changed, ['specs/contract/spec.md']); assert.equal(result.counts.saves, 2);
    await assert.rejects(s.raw('GET', '/')); assert.ok(!JSON.stringify(result).includes(SECRET));
  } finally { await s.close(); }
});
test('the checks find each late fault and accept a complete draft', async () => {
  const s = await open();
  try {
    const texts = Object.fromEntries(Object.values(await s.documents()).map(d => [d.id, d.text])), faults = async change => (await check({ ...texts, ...change })).faults.map(f => f.stage);
    assert.deepEqual(await faults({}), []);
    assert.deepEqual(await faults({ contract: texts.contract.replace('## ADDED Requirements\n', '') }), ['archive', 'archive']);
    assert.ok((await faults({ contract: texts.contract.replaceAll('### Requirement', '## Requirement') })).includes('test stage'));
    // A mixed level gives no OpenSpec error. The test stage would omit the requirement without a message.
    assert.deepEqual(await faults({ contract: texts.contract.replace('### Requirement: Reject', '## Requirement: Reject') }), ['test stage']);
    // A second run that adds a requirement with a present name: OpenSpec validate accepts it, and the archive would refuse it after the merge.
    const present = { contract: '# contract\n\n## Purpose\nA synthetic purpose that is long enough for the validator.\n\n## Requirements\n\n### Requirement: Read actions\nThe command MUST read actions.\n\n#### Scenario: Empty input\n- **WHEN** it runs\n- **THEN** it reads\n' };
    const second = await check(texts, 12_000, present); assert.deepEqual(second.faults.map(f => f.stage), ['archive']); assert.match(second.faults[0].message, /Read actions.*already exists/s);
    assert.deepEqual((await check({ ...texts, contract: texts.contract.replace('## ADDED Requirements\n\n### Requirement: Read actions', '## MODIFIED Requirements\n\n### Requirement: Read actions').replace('### Requirement: Reject', '## ADDED Requirements\n\n### Requirement: Reject') }, 12_000, present)).faults, []);
    const bad = await check({ ...texts, 'allowed-paths': 'src/\n../x\n' }); assert.deepEqual(bad.faults.map(f => [f.stage, f.line]), [['verifier', 2]]);
    assert.ok((await faults({ design: 'x'.repeat(60_000) })).includes('first Builder call')); assert.ok((await faults({ contract: texts.contract + 'x'.repeat(60_000) })).includes('test Auditor call'));
    const hidden = await check({ ...texts, design: 'a\nb​c‮d\n' }); assert.deepEqual(hidden.warnings.filter(w => w.document === 'design').map(w => [w.message, w.line]), [['Hidden character U+200B', 2], ['Hidden character U+202E', 2]]);
  } finally { await s.close(); }
});
test('an answer file has at most five one-line answers, and no answer changes the request', async () => {
  const s = await open();
  try {
    assert.equal((await s.post('/api/request', { text: '# Goal\nx\n' }, s.auth)).status, 200); const one = { question: 'q?', answer: 'a' };
    for (const answers of [null, 'x', Array(6).fill(one), [{ question: 'q?' }], [{ question: 'q?', answer: ' ' }], [{ question: 'q?', answer: 'a\n# Goal' }], [{ question: 'q?', answer: 'x'.repeat(401) }]]) assert.equal((await s.post('/api/answers', { answers }, s.auth)).status, 400);
    assert.equal((await s.post('/api/answers', { answers: [one] })).status, 401); assert.equal((await s.post('/api/answers', { answers: [one] }, s.auth)).status, 200);
    assert.equal(await readFile(join(s.run, 'request.md'), 'utf8'), '# Goal\nx\n'); assert.equal(await readFile(join(s.run, 'clarifications.md'), 'utf8'), '# Clarifications\n\n- q? a\n'); assert.equal((await stat(join(s.run, 'clarifications.md'))).mode & 0o077, 0);
  } finally { await s.close(); }
});
test('questions are refused unless they have the agreed form, and live calls are off', async () => {
  const good = { question: 'q', why: 'w', options: ['a', 'b'], recommended: 0 };
  assert.equal(parseQuestions({ questions: [] }).length, 0); assert.equal(parseQuestions({ questions: [good] }).length, 1);
  for (const value of [null, {}, { questions: Array(6).fill(good) }, { questions: [{ ...good, options: ['a'] }] }, { questions: [{ ...good, recommended: 2 }] }, { questions: [{ ...good, question: '' }] }, { questions: [{ ...good, options: ['a', 7] }] }, { questions: [{ ...good, why: 'x'.repeat(500) }] }]) assert.throws(() => parseQuestions(value));
  for (const provider of ['claude', 'codex']) await assert.rejects(ask({ provider, request: 'x' }), /Live calls are off/);
  // The same request goes to each provider with the restrictions of the present roles. No call is made here.
  const seen = []; const invoke = async (file, args, options) => { seen.push({ file, args, env: options.env, input: options.input }); return { stdout: JSON.stringify({ structured_output: { questions: [good] } }) }; };
  assert.equal((await ask({ provider: 'claude', request: 'Goal', live: true, invoke })).questions.length, 1);
  const [call] = seen; assert.equal(call.args[call.args.indexOf('--tools') + 1], ''); for (const flag of ['--restricted', '--safe-mode', '--no-session-persistence', '--json-schema']) assert.ok(call.args.includes(flag), flag); assert.ok(call.input.includes('REQUEST:\nGoal')); assert.ok(!Object.keys(call.env).some(k => /API_KEY|TOKEN/.test(k)));
  const codex = async (file, args) => { seen.push({ file, args }); await writeFile(args[args.indexOf('-o') + 1], JSON.stringify({ questions: [good] })); return { stdout: '{"type":"item.completed","item":{"type":"error","message":"notice"}}\n{"type":"item.completed","item":{"type":"agent_message"}}\n' }; };
  assert.equal((await ask({ provider: 'codex', request: 'Goal', live: true, invoke: codex })).questions.length, 1);
  for (const setting of ['features.shell_tool=false', 'web_search="disabled"', 'agents.enabled=false', 'approval_policy="never"']) assert.ok(seen[1].args.includes(setting), setting); assert.ok(!seen[1].args.some(a => /mcp_servers/.test(a)));
  for (const event of ['{"type":"item.completed","item":{"type":"command_execution"}}', '{"type":"item.started","item":{"type":"mcp_tool_call"}}', '{"type":"item.completed","item":{"type":"new_kind"}}', '{"type":"item.completed"}'])
    await assert.rejects(ask({ provider: 'codex', request: 'Goal', live: true, invoke: async (file, args) => { await codex(file, args); return { stdout: `${event}\n` }; } }), /used a tool/, event);
});
