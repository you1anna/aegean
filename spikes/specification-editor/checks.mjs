// The checks use the present source functions, so the prototype holds no second copy of a rule that the source owns.
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { DOCUMENTS } from './documents.mjs';

const dist = new URL('../../dist/src/domain/', import.meta.url);
if (!existsSync(dist)) throw new Error('Build the source first: npm ci && npm run build');
const { publicRequirements } = await import(new URL('feedback.js', dist));
const { parseAllowedPaths } = await import(new URL('allowed-paths.js', dist));
const { parseReviewNotes } = await import(new URL('scout.js', dist));
const { builderPrefix, testAuditorPrompt } = await import(new URL('prompts.js', dist));
const OPENSPEC = process.env.OPENSPEC ?? join(homedir(), '.local/share/aegean/current/tools/node_modules/.bin/openspec');
const ROLE_LIMIT = 60_000, COMMAND = ['node', 'app.cjs'], CHECKS = [['node', '--check', 'app.cjs']];
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** The pinned OpenSpec CLI archives a private copy. `specs` holds the present specifications of the project. A refusal is a fault of the archive stage. */
export async function openspecReport(texts, specs = {}) {
  const root = await mkdtemp(join(tmpdir(), 'spec-check-'));
  try {
    const change = join(root, 'openspec/changes/run');
    await mkdir(join(root, 'openspec/specs'), { recursive: true }); await writeFile(join(root, 'openspec/config.yaml'), 'schema: spec-driven\n');
    for (const { id, file } of DOCUMENTS) { await mkdir(dirname(join(change, file)), { recursive: true }); await writeFile(join(change, file), texts[id] ?? ''); }
    for (const [name, text] of Object.entries(specs)) { await mkdir(join(root, 'openspec/specs', name), { recursive: true }); await writeFile(join(root, 'openspec/specs', name, 'spec.md'), text); }
    const run = async (...args) => JSON.parse((await promisify(execFile)(process.execPath, [OPENSPEC, ...args, '--json'], { cwd: root, timeout: 20_000, env: { PATH: process.env.PATH, HOME: process.env.HOME, OPENSPEC_TELEMETRY: '0', DO_NOT_TRACK: '1' } }).catch(error => { if (error.stdout) return error; throw error; })).stdout);
    // The archive refuses before it writes, so the validation after a refusal reads the same change and gives the detail.
    const archived = await run('archive', 'run', '--yes'); if (archived.archive) return { errors: [] };
    const issues = (await run('validate', 'run', '--no-interactive')).items?.[0]?.issues ?? [], detail = issues.filter(i => i.level === 'ERROR' || /Archive would refuse/.test(i.message)).map(i => i.message);
    const refusal = (archived.status ?? []).map(s => s.message); if (!refusal.length) throw new Error('no result');
    return { errors: detail.length ? detail : refusal };
  } finally { await rm(root, { recursive: true, force: true }); }
}

export async function check(texts, requiredSourceBytes = 12_000, specs = {}) {
  const faults = [], warnings = [], contract = texts.contract ?? '';
  const fault = (document, stage, message, line) => faults.push({ document, stage, message, ...(line ? { line } : {}) });
  const requirements = [];
  for (const match of contract.matchAll(/^(#{1,6})\s+Requirement:\s*(.+)$/gm)) {
    if (match[1].length !== 3) fault('contract', 'test stage', `"${match[2].slice(0, 60)}" is at heading level ${match[1].length}. Use level 3 (###).`, lineOf(contract, match.index));
    else requirements.push({ name: match[2].trim(), line: lineOf(contract, match.index), scenarios: 0 });
  }
  for (const match of contract.matchAll(/^#{4}\s+Scenario:/gm)) { const line = lineOf(contract, match.index), owner = requirements.findLast(item => item.line < line); if (owner) owner.scenarios++; }
  let ids = {};
  try { ids = publicRequirements(contract); Object.keys(ids).forEach((id, n) => { if (requirements[n]) requirements[n].id = id; }); }
  catch (error) { if (!faults.length) fault('contract', 'test stage', error.message); }
  try { for (const message of (await openspecReport(texts, specs)).errors) fault('contract', 'archive', message); }
  catch { fault('contract', 'archive', 'The OpenSpec check could not run, so the approval would refuse.'); }
  const paths = texts['allowed-paths'] ?? ''; let allowed = [];
  try { allowed = parseAllowedPaths(paths); }
  catch (error) {
    const seen = new Set(); let found;
    paths.split('\n').forEach((line, n) => { const entry = line.trim(); if (!entry || entry.startsWith('#') || found) return; try { parseAllowedPaths(entry); if (seen.has(entry)) throw new Error(); seen.add(entry); } catch { found = n + 1; } });
    fault('allowed-paths', 'verifier', error.message, found);
  }
  const files = ['proposal', 'design', 'tasks', 'contract', 'allowed-paths'].map(id => ({ path: DOCUMENTS.find(d => d.id === id).file, text: texts[id] ?? '' }));
  const builder = Buffer.byteLength(builderPrefix('run', CHECKS, COMMAND, files)) + requiredSourceBytes + 256;
  const tester = Buffer.byteLength(testAuditorPrompt('a'.repeat(64), ids, contract, COMMAND));
  if (builder > ROLE_LIMIT) fault('contract', 'first Builder call', `The Builder input is ${builder} bytes. The limit is ${ROLE_LIMIT}.`);
  if (tester > ROLE_LIMIT) fault('contract', 'test Auditor call', `The test writer input is ${tester} bytes. The limit is ${ROLE_LIMIT}.`);
  const notes = parseReviewNotes(texts['review-notes'] ?? '');
  const noteLine = text => { const n = (texts['review-notes'] ?? '').split('\n').findIndex(line => line.includes(text.slice(0, 60))); return n < 0 ? undefined : n + 1; };
  for (const item of notes.openQuestions) warnings.push({ document: 'review-notes', message: `Open question: ${item}`, line: noteLine(item) });
  for (const item of notes.notCovered) warnings.push({ document: 'review-notes', message: `Not covered: ${item}`, line: noteLine(item) });
  for (const { id } of DOCUMENTS) for (const match of (texts[id] ?? '').matchAll(/[­​-‏‪-‮⁠-⁩﻿]/g))
    warnings.push({ document: id, message: `Hidden character U+${match[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`, line: lineOf(texts[id], match.index) });
  return { faults, warnings, views: { contract: { requirements }, 'allowed-paths': { allowed }, 'review-notes': { openQuestions: notes.openQuestions, notCovered: notes.notCovered } }, sizes: { builder, tester, limit: ROLE_LIMIT } };
}
