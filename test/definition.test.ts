import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, link, lstat, mkdir, readFile, readdir, rename, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { command } from '../src/adapters/process.js';
import { digest } from '../src/domain/digest.js';
import { POLICY } from '../src/domain/workflow-policy.js';
import { contextFragment } from '../src/domain/context.js';
import { scoutPrefix } from '../src/domain/scout.js';
import { PROJECT_POLICY_BYTES } from '../src/adapters/project-policy.js';
import { approvedRequest } from '../src/application/prepare.js';
import { privateDirectory } from '../src/adapters/files.js';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import {
  AnswersSchema, BriefSchema, DEFINITION_LIMITS, OperatorText, QuestionsSchema, assertAnswersMatch, callAdmission, displaySafe, nextStage, plainText, questionsPrompt, renderBrief,
} from '../src/domain/definition.js';
import { fixture } from './helpers/coordinator.js';

type Fixture = Awaited<ReturnType<typeof fixture>>;
const brief = { title: 'Print ok', goal: 'The CLI prints ok.', limits: ['Change only app.cjs.'], tests: ['Empty stdin prints ok and exits 0.'], outOfScope: [] };
const questions = [{ question: 'Which output?', recommendation: 'ok', reason: 'The verifier compares stdout.' }];

test('definition fields are one display-safe line; schemas refuse extra fields and too many entries', () => {
  for (const unsafe of ['a\nb', 'a\rb', 'a\u0007b', 'a\u0085b', 'a\u2028b', 'a\u202eb', 'a\u2066b']) assert.equal(displaySafe(unsafe), false, JSON.stringify(unsafe));
  assert.equal(displaySafe('Print “ok” — café'), true);
  assert.equal(QuestionsSchema.safeParse({ questions: Array(DEFINITION_LIMITS.maxQuestions + 1).fill(questions[0]) }).success, false);
  assert.equal(QuestionsSchema.safeParse({ questions: [] }).success, true);
  assert.equal(QuestionsSchema.safeParse({ questions, extra: 1 }).success, false);
  assert.equal(QuestionsSchema.safeParse({ questions: [{ ...questions[0], question: 'two\nlines' }] }).success, false);
  // A model field is checked before the trim; operator text is trimmed first, because a file can end with a line break.
  for (const edge of ['Which?\n', '\tWhich?', '\u202eWhich?']) assert.equal(QuestionsSchema.safeParse({ questions: [{ ...questions[0], question: edge }] }).success, false, JSON.stringify(edge));
  assert.equal(BriefSchema.safeParse({ ...brief, limits: ['Change only app.cjs.\n'] }).success, false);
  assert.equal(OperatorText.parse('Print ok.\n'), 'Print ok.'); assert.equal(OperatorText.safeParse('Print\nok.').success, false);
  assert.equal(BriefSchema.safeParse({ ...brief, limits: [] }).success, false);
  assert.equal(BriefSchema.safeParse({ ...brief, tests: Array(9).fill('t') }).success, false);
  assert.equal(BriefSchema.safeParse({ ...brief, title: '  ' }).success, false);
  assert.equal(AnswersSchema.safeParse({ schemaVersion: 1, answers: [{ answer: 'ok', recommended: true, note: 'x' }] }).success, false);
  assert.throws(() => assertAnswersMatch(questions, []), /exactly one answer/);
  assert.throws(() => assertAnswersMatch(questions, [{ answer: 'other', recommended: true }]), /marked as the recommendation/);
  assertAnswersMatch(questions, [{ answer: 'other', recommended: false }]);
});

test('a field shows as plain text at the start of a Markdown line', () => {
  assert.equal(plainText('# heading'), '\\# heading');
  assert.equal(plainText('- item'), '\\- item');
  assert.equal(plainText('> quote'), '\\> quote');
  assert.equal(plainText('1. first'), '1\\. first');
  assert.equal(plainText('12) twelfth'), '12\\) twelfth');
  assert.equal(plainText('2026 was a year'), '2026 was a year');
  assert.equal(plainText('Print ok'), 'Print ok');
  const text = renderBrief({ ...brief, title: '# Injected', limits: ['## Not a heading'] }, questions, [{ answer: 'ok', recommended: true }], 'Use stdout only.');
  assert.deepEqual(text.split('\n').filter(line => line.startsWith('#')), ['# \\# Injected', '## Goal', '## Limits', '## Tests of success', '## Out of scope', '## Decisions']);
  assert.match(text, /^- Question: Which output\? Answer: ok \(the recommendation\)$/m);
  assert.match(text, /^- Correction, which takes precedence over the answers above: Use stdout only\.$/m);
  assert.match(text, /## Out of scope\n\nNone\./);
});

test('an approved request keeps its exact bytes, also a byte order mark', () => {
  const text = 'Print ok.\n', marked = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]);
  assert.equal(approvedRequest(Buffer.from(text), digest(text)), text);
  const decoded = approvedRequest(marked, digest(marked));
  assert.equal(decoded, '\ufeff' + text); assert.equal(digest(decoded), digest(marked));
  assert.throws(() => approvedRequest(marked, digest(text)), /the request file changed after review/);
  const invalid = Buffer.from([0xff, 0xfe]); assert.throws(() => approvedRequest(invalid, digest(invalid)), /not valid UTF-8/);
});

test('a private folder is never made through a linked parent', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'aegean-private-')));
  try {
    const real = join(dir, 'real'), linked = join(dir, 'linked'); await mkdir(real, { mode: 0o700 }); await symlink(real, linked);
    await assert.rejects(privateDirectory(join(linked, 'requests'), true), /never a link/);
    assert.deepEqual(await readdir(real), []);
    await privateDirectory(join(real, 'requests'), true); assert.equal((await stat(join(real, 'requests'))).mode & 0o777, 0o700);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('definition stages allow only the documented steps', () => {
  assert.equal(callAdmission('questions', 'authorised'), 'start');
  assert.equal(callAdmission('questions', 'questions'), 'saved');
  assert.equal(callAdmission('questions', 'brief-2'), 'saved');
  assert.equal(callAdmission('brief', 'authorised'), 'refuse');
  assert.equal(callAdmission('brief', 'brief-1'), 'saved');
  assert.equal(callAdmission('revise', 'brief-1'), 'start');
  for (const stage of ['asking', 'drafting', 'redrafting'] as const) assert.equal(callAdmission('revise', stage), 'abandoned');
  for (const command of ['questions', 'brief', 'revise'] as const) for (const stage of ['accepted', 'ended'] as const) assert.equal(callAdmission(command, stage), 'refuse');
  assert.equal(nextStage('authorised', { kind: 'start', command: 'questions' }), 'asking');
  assert.equal(nextStage('asking', { kind: 'valid', command: 'questions' }), 'questions');
  assert.equal(nextStage('drafting', { kind: 'fault' }), 'ended');
  assert.equal(nextStage('brief-2', { kind: 'accept' }), 'accepted');
  assert.throws(() => nextStage('ended', { kind: 'fault' }));
  assert.throws(() => nextStage('accepted', { kind: 'accept' }));
  assert.throws(() => nextStage('questions', { kind: 'accept' }));
  assert.throws(() => nextStage('questions', { kind: 'start', command: 'revise' }));
});

const url = (path: string) => JSON.stringify(pathToFileURL(path).href);
/** `define start` with a scripted confirmation: an agent never answers the real prompt. */
async function start(f: Fixture, idea: string, refuse = false, expectedContext?: string) {
  const file = join(f.dir, `idea-${randomUUID()}.md`); await writeFile(file, idea, { mode: 0o600 });
  const script = `import {startDefinition} from ${url(join(f.root, 'dist/src/application/definition.js'))};
import {digest} from ${url(join(f.root, 'dist/src/domain/digest.js'))};
import {randomUUID} from 'node:crypto'; import {PassThrough} from 'node:stream';
const tty = () => Object.assign(new PassThrough(), { isTTY: true });
const confirm = async (action, id, summary, artifact, actor, authenticate) => {
  await authenticate(); if (!summary.includes('DEFINE') || !summary.includes(${JSON.stringify(idea)})) throw new Error('the summary lacks the idea');
  ${refuse ? "throw new Error('Human decision cancelled; no authorization recorded');" : ''}
  return { schemaVersion: 1, id: randomUUID(), action, run: id, actor, binding: digest(JSON.stringify(artifact)), decidedAt: Date.now() };
};
console.log(JSON.stringify(await startDefinition(${JSON.stringify(f.root)}, process.cwd(), ${JSON.stringify(file)}, new AbortController().signal, { confirm, authenticate: async actor => actor, terminal: { input: tty(), output: tty() } }, ${JSON.stringify(expectedContext)})));`;
  return command(process.execPath, ['--input-type=module', '-e', script], { cwd: f.repo, env: f.env, timeoutMs: 120000 });
}
const ok = (result: { code: number; stderr: string }) => assert.equal(result.code, 0, result.stderr);
/** The installed CLI, run in another folder than the project. */
const cliIn = (f: Fixture, cwd: string, args: string[]) => command(process.execPath, [join(f.root, 'dist/src/cli.js'), ...args], { cwd, env: f.env, timeoutMs: 120000 });
async function until<T>(probe: () => Promise<T | undefined>): Promise<T> {
  for (let n = 0; n < 300; n++) { const value = await probe(); if (value !== undefined) return value; await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error('the condition did not occur in 30 s');
}
/** `define accept` with replaced file operations, to show a race or a failed flush. */
async function acceptWith(f: Fixture, id: string, digestText: string, io: string) {
  const script = `import {acceptBrief} from ${url(join(f.root, 'dist/src/application/definition.js'))};
import {syncDirectory} from ${url(join(f.root, 'dist/src/adapters/files.js'))};
import {link, readFile, writeFile} from 'node:fs/promises';
const io = ${io};
console.log(JSON.stringify(await acceptBrief(process.cwd(), ${JSON.stringify(id)}, 1, ${JSON.stringify(digestText)}, io)));`;
  return command(process.execPath, ['--input-type=module', '-e', script], { cwd: f.repo, env: f.env, timeoutMs: 120000 });
}
const json = (result: { code: number; stdout: string; stderr: string }) => { ok(result); return JSON.parse(result.stdout); };
const record = async (f: Fixture, id: string) => JSON.parse(await readFile(join(f.state, 'definitions', id, 'definition.json'), 'utf8'));
const defineCalls = async (f: Fixture) => (await f.events()).filter(event => String(event.role).startsWith('define-'));
async function input(f: Fixture, text: string) { const file = join(f.dir, `input-${randomUUID()}`); await writeFile(file, text, { mode: 0o600 }); return file; }
const answers = (f: Fixture, list = [{ answer: 'ok', recommended: true }]) => input(f, JSON.stringify({ schemaVersion: 1, answers: list }));
/** A definition at brief revision 1. */
async function drafted(f: Fixture) {
  const { id } = json(await start(f, 'Make the CLI print ok.'));
  json(await f.cli(['define', 'questions', '--definition', id]));
  const draft = json(await f.cli(['define', 'brief', '--definition', id, '--answers', await answers(f)]));
  return { id, draft };
}

test('an idea becomes an approved request in at most three calls, and prepare checks the approved bytes and base', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    // The redraft contains U+FFFD. An invalid UTF-8 byte decodes to the same character, so only a check of the bytes sees the change.
    await f.scenario({ defineRedraft: { ...brief, title: 'Print ok, corrected', goal: 'Print ok \ufffd on stdout.' } });
    const started = json(await start(f, 'Make the CLI print ok.'));
    const dir = join(f.state, 'definitions', started.id);
    assert.match(started.id, /^def-[0-9a-f-]{36}$/); assert.equal(started.maxModelCalls, 3);
    assert.equal((await stat(dir)).mode & 0o777, 0o700); assert.equal((await stat(join(f.state, 'definitions'))).mode & 0o777, 0o700);
    assert.equal((await stat(join(dir, 'idea.md'))).mode & 0o777, 0o600);
    assert.equal((await record(f, started.id)).stage, 'authorised');
    assert.deepEqual((await readdir(join(f.state, 'definitions'))).filter(name => name.startsWith('.')), []);

    const asked = json(await f.cli(['define', 'questions', '--definition', started.id]));
    assert.deepEqual(asked.questions, questions);
    // The same command again returns the saved questions without a call.
    assert.deepEqual(json(await f.cli(['define', 'questions', '--definition', started.id])).questions, questions);
    const first = await defineCalls(f);
    assert.equal(first.length, 1); assert.equal(first[0]!.model, POLICY.models.roles.scout.baseline.model);
    assert.match(String(first[0]!.prompt), /IDEA:\nMake the CLI print ok\./); assert.match(String(first[0]!.prompt), /CONTEXT:\n/);
    const context = JSON.parse(await readFile(join(dir, 'contexts', 'define-questions-source.json'), 'utf8'));
    assert.equal(context.text, undefined); assert.equal(context.promptDigest, digest(String(first[0]!.prompt))); assert.ok(Array.isArray(context.omitted));

    const file = await answers(f);
    const draft = json(await f.cli(['define', 'brief', '--definition', started.id, '--answers', file]));
    assert.equal(draft.revision, 1); assert.equal(draft.digest, digest(draft.brief)); assert.equal(draft.base, started.base);
    assert.match(draft.brief, /^# Print ok\n\n## Goal\n/); assert.match(draft.brief, /- Question: Which output\? Answer: ok \(the recommendation\)/);
    assert.match(String((await defineCalls(f))[1]!.prompt), /ANSWERS:\n\[\{"question":"Which output\?","answer":"ok"\}\]/);
    const other = await f.cli(['define', 'brief', '--definition', started.id, '--answers', await answers(f, [{ answer: 'fine', recommended: false }])]);
    assert.notEqual(other.code, 0); assert.match(other.stderr, /already has a brief from other answers/);
    assert.equal(json(await f.cli(['define', 'brief', '--definition', started.id, '--answers', file])).brief, draft.brief);

    const correction = await input(f, 'Use stdout only.');
    const revised = json(await f.cli(['define', 'revise', '--definition', started.id, '--correction', correction]));
    assert.equal(revised.revision, 2); assert.match(revised.brief, /^# Print ok, corrected/);
    assert.match(revised.brief, /- Correction, which takes precedence over the answers above: Use stdout only\./);
    assert.match(String((await defineCalls(f))[2]!.prompt), /PREVIOUS BRIEF:\n# Print ok\n[\s\S]*CORRECTION:\nUse stdout only\./);
    assert.equal(json(await f.cli(['define', 'revise', '--definition', started.id, '--correction', correction])).brief, revised.brief);
    assert.equal((await defineCalls(f)).length, 3);

    for (const [revision, digestText, pattern] of [['1', digest(draft.brief), /revision 1 cannot be accepted/], ['2', 'a'.repeat(64), /differs from the brief that was shown/]] as const) {
      const refused = await f.cli(['define', 'accept', '--definition', started.id, '--revision', revision, '--digest', digestText]);
      assert.notEqual(refused.code, 0); assert.match(refused.stderr, pattern);
    }
    const accept = ['define', 'accept', '--definition', started.id, '--revision', '2', '--digest', revised.digest];
    const swap = (bytes: Buffer) => Buffer.from(bytes.toString('hex').replace('efbfbd', 'ff'), 'hex');
    const saved = join(dir, 'brief-2.md'), savedBytes = await readFile(saved);
    assert.equal(swap(savedBytes).toString('utf8'), savedBytes.toString('utf8'));
    await writeFile(saved, swap(savedBytes));
    const changedBrief = await f.cli(accept); assert.notEqual(changedBrief.code, 0); assert.match(changedBrief.stderr, /brief-2\.md differs from the definition record/);
    await writeFile(saved, savedBytes);
    const accepted = json(await f.cli(accept));
    assert.equal(accepted.request, join(f.state, 'requests', `idea-${started.id}-r2.md`));
    const info = await lstat(accepted.request);
    assert.equal(info.mode & 0o777, 0o600); assert.equal(info.nlink, 1);
    assert.equal(await readFile(accepted.request, 'utf8'), revised.brief);
    assert.deepEqual(await readdir(join(f.state, 'requests')), [`idea-${started.id}-r2.md`]);
    assert.equal((await record(f, started.id)).stage, 'accepted');
    assert.deepEqual(json(await f.cli(accept)), accepted);
    const folder = join(f.state, 'requests');
    await chmod(folder, 0o755);
    const shared = await f.cli(accept);
    assert.notEqual(shared.code, 0); assert.match(shared.stderr, /private directory/);
    await chmod(folder, 0o700);
    await chmod(accepted.request, 0o640);
    const wrongMode = await f.cli(accept);
    assert.notEqual(wrongMode.code, 0); assert.match(wrongMode.stderr, /missing or changed/);
    await chmod(accepted.request, 0o600);
    const partial = join(folder, `.idea-${started.id}-r2.partial`);
    await link(accepted.request, partial);
    const extraName = await f.cli(accept);
    assert.notEqual(extraName.code, 0); assert.match(extraName.stderr, /missing or changed/);
    assert.equal((await stat(partial)).ino, info.ino);
    await unlink(partial);
    // A repeat reports success only while the request still exists with the approved bytes.
    await rename(accepted.request, `${accepted.request}.aside`);
    const missing = await f.cli(accept); assert.notEqual(missing.code, 0); assert.match(missing.stderr, /missing or changed/);
    await rename(`${accepted.request}.aside`, accepted.request);
    const late = await f.cli(['define', 'revise', '--definition', started.id, '--correction', correction]);
    assert.notEqual(late.code, 0); assert.match(late.stderr, /stage accepted/);

    const prepare = (digestText: string, base: string) => f.cli(['prepare', '--request', accepted.request, '--expect-digest', digestText, '--expect-base', base]);
    for (const [result, pattern] of [[await prepare('b'.repeat(64), started.base), /the request file changed after review/], [await prepare(revised.digest, 'c'.repeat(40)), /the project base changed after review/]] as const) {
      assert.notEqual(result.code, 0); assert.match(result.stderr, pattern);
    }
    // The raw bytes count: a byte order mark, which a decoder removes, is a different request.
    const marked = join(f.dir, 'marked.md'); await writeFile(marked, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(revised.brief)]));
    const bom = await f.cli(['prepare', '--request', marked, '--expect-digest', revised.digest, '--expect-base', started.base]);
    assert.notEqual(bom.code, 0); assert.match(bom.stderr, /the request file changed after review/);
    await assert.rejects(f.runDirs(), /ENOENT/);
    const half = await f.cli(['prepare', '--request', accepted.request, '--expect-digest', revised.digest]);
    assert.notEqual(half.code, 0); assert.match(half.stderr, /go together/);
    const prepared = json(await prepare(revised.digest, started.base));
    // A changed run copy is refused when the run is reused.
    const copy = (await f.local()).sourceRequest as string, original = await readFile(copy);
    await writeFile(copy, swap(original));
    const changedCopy = await prepare(revised.digest, started.base); assert.notEqual(changedCopy.code, 0); assert.match(changedCopy.stderr, /the stored request for the existing run differs from the reviewed request/);
    await writeFile(copy, original);
    assert.equal(json(await prepare(revised.digest, started.base)).id, prepared.id);
    assert.equal(json(await prepare(revised.digest, started.base)).reused, true);
    assert.equal((await defineCalls(f)).length, 3); assert.equal((await f.events()).filter(event => event.role === 'scout').length, 0);
  } finally { await f.cleanup(); }
});

test('a refused or unattended confirmation writes nothing, and a later change ends or refuses a definition', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    // No definition call on a release without passing prerequisite evidence for this host.
    const evidence = join(f.state, 'acceptance-evidence');
    await rename(evidence, `${evidence}.aside`);
    const unqualified = await start(f, 'Print ok.'); assert.notEqual(unqualified.code, 0); assert.match(unqualified.stderr, /prerequisite evidence/);
    await rename(`${evidence}.aside`, evidence);
    const piped = await f.cli(['define', 'start', '--idea', await input(f, 'Print ok.')]);
    assert.notEqual(piped.code, 0); assert.match(piped.stderr, /interactive terminal/);
    const refused = await start(f, 'Print ok.', true);
    assert.notEqual(refused.code, 0); assert.match(refused.stderr, /cancelled/);
    await assert.rejects(readdir(join(f.state, 'definitions')), /ENOENT/);
    for (const bad of ['two\nlines', 'x'.repeat(DEFINITION_LIMITS.operatorChars + 1), '\u202eevil']) {
      const result = await start(f, bad); assert.notEqual(result.code, 0); assert.match(result.stderr, /one line of 1 to/);
    }

    // An unusable answer ends the definition. The error names the field, never the model text.
    await f.scenario({ defineQuestions: { questions: [{ question: 'SECRET TEXT\n', recommendation: 'ok', reason: 'r' }] } });
    const invalid = json(await start(f, 'Print ok.')).id;
    const bad = await f.cli(['define', 'questions', '--definition', invalid]);
    assert.notEqual(bad.code, 0); assert.match(bad.stderr, /not usable \(fields: questions\)/); assert.doesNotMatch(bad.stderr, /SECRET/);
    assert.deepEqual([(await record(f, invalid)).stage, (await record(f, invalid)).fault], ['ended', 'invalid-response']);
    const again = await f.cli(['define', 'questions', '--definition', invalid]);
    assert.notEqual(again.code, 0); assert.match(again.stderr, /stage ended \(invalid-response\)/);
    assert.equal((await defineCalls(f)).length, 1);
    await f.scenario({});

    // A stage that a stopped process left in progress ends the definition; no call is made.
    const stopped = json(await start(f, 'Print ok.')).id;
    await writeFile(join(f.state, 'definitions', stopped, 'definition.json'), JSON.stringify({ ...await record(f, stopped), stage: 'asking' }));
    const abandoned = await f.cli(['define', 'questions', '--definition', stopped]);
    assert.notEqual(abandoned.code, 0); assert.match(abandoned.stderr, /stopped during a call/);
    assert.equal((await record(f, stopped)).fault, 'abandoned');

    // A record in a folder with another name is refused: the confirmation, the lock and the budget belong to one folder.
    const original = json(await start(f, 'Print ok.')).id, moved = `def-${randomUUID()}`;
    await rename(join(f.state, 'definitions', original), join(f.state, 'definitions', moved));
    const misplaced = await f.cli(['define', 'questions', '--definition', moved]);
    assert.notEqual(misplaced.code, 0); assert.match(misplaced.stderr, /does not belong to this folder/);

    // Another project gets neither the saved questions nor a change to an unfinished record.
    const asked = json(await start(f, 'Print ok.')).id; json(await f.cli(['define', 'questions', '--definition', asked]));
    const elsewhere = await cliIn(f, f.verifier, ['define', 'questions', '--definition', asked]);
    assert.notEqual(elsewhere.code, 0); assert.match(elsewhere.stderr, /project folder of the idea/); assert.doesNotMatch(elsewhere.stdout, /Which output/);
    const unfinished = json(await start(f, 'Print ok.')).id;
    await writeFile(join(f.state, 'definitions', unfinished, 'definition.json'), JSON.stringify({ ...await record(f, unfinished), stage: 'asking' }));
    assert.notEqual((await cliIn(f, f.verifier, ['define', 'questions', '--definition', unfinished])).code, 0);
    assert.equal((await record(f, unfinished)).stage, 'asking');

    // An input that cannot be written ends the definition; it never stays callable with a half-written step.
    const blocked = json(await start(f, 'Print ok.')).id; json(await f.cli(['define', 'questions', '--definition', blocked]));
    await writeFile(join(f.state, 'definitions', blocked, 'answers.json'), 'stale', { mode: 0o600 });
    const halfWritten = await f.cli(['define', 'brief', '--definition', blocked, '--answers', await answers(f)]);
    assert.notEqual(halfWritten.code, 0); assert.deepEqual([(await record(f, blocked)).stage, (await record(f, blocked)).fault], ['ended', 'failed']);

    // A changed fixed field of the record is refused: the confirmed base is the one that goes to prepare.
    const rebased = json(await start(f, 'Print ok.')).id;
    await writeFile(join(f.state, 'definitions', rebased, 'definition.json'), JSON.stringify({ ...await record(f, rebased), base: 'd'.repeat(40) }));
    const moved2 = await f.cli(['define', 'questions', '--definition', rebased]);
    assert.notEqual(moved2.code, 0); assert.match(moved2.stderr, /differs from its authority/);

    // An input file that others can read is refused.
    const shared = join(f.dir, 'shared-answers.json'); await writeFile(shared, JSON.stringify({ schemaVersion: 1, answers: [] }), { mode: 0o644 });
    const open = await f.cli(['define', 'brief', '--definition', asked, '--answers', shared]);
    assert.notEqual(open.code, 0); assert.match(open.stderr, /shared-answers\.json.*must be private/);

    // A result that cannot be saved after a completed call ends the definition; it is not left in progress.
    const unsaved = json(await start(f, 'Print ok.')).id; json(await f.cli(['define', 'questions', '--definition', unsaved]));
    await writeFile(join(f.state, 'definitions', unsaved, 'brief-1.md'), 'stale', { mode: 0o600 });
    const lost = await f.cli(['define', 'brief', '--definition', unsaved, '--answers', await answers(f)]);
    assert.notEqual(lost.code, 0); assert.deepEqual([(await record(f, unsaved)).stage, (await record(f, unsaved)).fault], ['ended', 'failed']);

    // A reported model that differs from the profile ends the definition.
    await f.scenario({ otherModelRole: 'define-questions' });
    const otherModel = json(await start(f, 'Print ok.')).id;
    assert.notEqual((await f.cli(['define', 'questions', '--definition', otherModel])).code, 0);
    assert.deepEqual([(await record(f, otherModel)).stage, (await record(f, otherModel)).fault], ['ended', 'failed']);
    await f.scenario({});

    // Accept checks the project folder, and it ends an idea that a stopped process left in progress.
    const elsewhereAccept = await drafted(f);
    const otherProject = await cliIn(f, f.verifier, ['define', 'accept', '--definition', elsewhereAccept.id, '--revision', '1', '--digest', elsewhereAccept.draft.digest]);
    assert.notEqual(otherProject.code, 0); assert.match(otherProject.stderr, /project folder of the idea/); assert.equal((await record(f, elsewhereAccept.id)).stage, 'brief-1');
    await writeFile(join(f.state, 'definitions', elsewhereAccept.id, 'definition.json'), JSON.stringify({ ...await record(f, elsewhereAccept.id), stage: 'redrafting' }));
    const unfinishedAccept = await f.cli(['define', 'accept', '--definition', elsewhereAccept.id, '--revision', '1', '--digest', elsewhereAccept.draft.digest]);
    assert.notEqual(unfinishedAccept.code, 0); assert.equal((await record(f, elsewhereAccept.id)).fault, 'abandoned');

    // A changed saved answer is refused before the redraft call.
    const tampered = await drafted(f);
    await writeFile(join(f.state, 'definitions', tampered.id, 'answers.json'), JSON.stringify({ schemaVersion: 1, answers: [{ answer: 'other', recommended: false }] }));
    const redraft = await f.cli(['define', 'revise', '--definition', tampered.id, '--correction', await input(f, 'Use stdout.')]);
    assert.notEqual(redraft.code, 0); assert.match(redraft.stderr, /saved answers\.json differs/); assert.equal((await record(f, tampered.id)).stage, 'brief-1');

    // A provider failure ends the definition. The call has a receipt, and its reservation stays charged.
    await f.scenario({ quotaRole: 'define-questions' });
    const quota = json(await start(f, 'Print ok.')).id;
    const exhausted = await f.cli(['define', 'questions', '--definition', quota]);
    assert.notEqual(exhausted.code, 0); assert.deepEqual([(await record(f, quota)).stage, (await record(f, quota)).fault], ['ended', 'failed']);
    const budget = JSON.parse(await readFile(join(f.state, 'definitions', quota, 'model-budget.json'), 'utf8'));
    assert.ok(budget.reservations['define-questions'].allowance > 0);
    await stat(join(f.state, 'definitions', quota, 'effects', 'define-questions.json'));
    await f.scenario({});
    const callsBefore = (await defineCalls(f)).length;

    // An expired authority, or a changed committed policy, refuses before a write or a call.
    const expired = json(await start(f, 'Print ok.')).id;
    const authority = join(f.state, 'definitions', expired, 'authority.json'), saved = JSON.parse(await readFile(authority, 'utf8'));
    await writeFile(authority, JSON.stringify({ ...saved, artifact: { ...saved.artifact, expiresAt: Date.now() - 1 } }));
    const late = await f.cli(['define', 'questions', '--definition', expired]);
    assert.notEqual(late.code, 0); assert.match(late.stderr, /expired/); assert.equal((await record(f, expired)).stage, 'authorised');
    const changed = json(await start(f, 'Print ok.')).id;
    const project = JSON.parse(await readFile(join(f.repo, 'aegean.json'), 'utf8'));
    await writeFile(join(f.repo, 'aegean.json'), JSON.stringify({ ...project, checks: [...project.checks, ['node', '--version']] }));
    await f.realGit(['commit', '-am', 'policy']); await f.realGit(['push', 'origin', 'main']);
    const stale = await f.cli(['define', 'questions', '--definition', changed]);
    assert.notEqual(stale.code, 0); assert.match(stale.stderr, /stale/); assert.equal((await record(f, changed)).stage, 'authorised');
    assert.equal((await defineCalls(f)).length, callsBefore);
    const wrong = await f.cli(['define', 'questions', '--definition', 'def-../../runs']);
    assert.notEqual(wrong.code, 0); assert.match(wrong.stderr, /invalid definition identifier/);
    const unknown = await f.cli(['define', 'questions', '--definition', `def-${randomUUID()}`]);
    assert.notEqual(unknown.code, 0); assert.match(unknown.stderr, /unknown definition/);
  } finally { await f.cleanup(); }
});

test('a brief that does not fit the Scout context ends the definition before it is saved', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    // A required README that fits the definition prompts, and a large brief that the Scout prompt cannot add.
    await writeFile(join(f.repo, 'README.md'), 'r'.repeat(POLICY.models.roles.scout.inputBytes - 6000));
    await f.realGit(['add', 'README.md']); await f.realGit(['commit', '-m', 'readme']); await f.realGit(['push', 'origin', 'main']);
    const long = (n: number) => Array.from({ length: 8 }, (_, i) => `${n}${i} ${'w'.repeat(280)}`);
    await f.scenario({ defineBrief: { title: 'Large', goal: 'g'.repeat(600), limits: long(1), tests: long(2), outOfScope: long(3) } });
    const { id } = json(await start(f, 'Print ok.'));
    json(await f.cli(['define', 'questions', '--definition', id]));
    const result = await f.cli(['define', 'brief', '--definition', id, '--answers', await answers(f)]);
    assert.notEqual(result.code, 0); assert.match(result.stderr, /does not fit the Scout context/);
    assert.deepEqual([(await record(f, id)).stage, (await record(f, id)).fault], ['ended', 'capacity']);
    await assert.rejects(stat(join(f.state, 'definitions', id, 'brief-1.md')), /ENOENT/);
  } finally { await f.cleanup(); }
});

test('acceptance never replaces or truncates another file, and finishes an interrupted publication', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    const requests = join(f.state, 'requests'); await mkdir(requests, { mode: 0o700 });
    const accept = (id: string, draft: { digest: string }) => f.cli(['define', 'accept', '--definition', id, '--revision', '1', '--digest', draft.digest]);

    // A file at the final name with other bytes survives, and the stage is unchanged.
    const taken = await drafted(f);
    const final = join(requests, `idea-${taken.id}-r1.md`); await writeFile(final, 'other request', { mode: 0o600 });
    const collision = await accept(taken.id, taken.draft);
    assert.notEqual(collision.code, 0); assert.match(collision.stderr, /left unchanged/);
    assert.equal(await readFile(final, 'utf8'), 'other request'); assert.equal((await record(f, taken.id)).stage, 'brief-1');

    // A stale temporary name that is a link, or that has a second hard link, is refused; the other file keeps its bytes and mode.
    const victim = join(f.dir, 'victim.txt'); await writeFile(victim, 'keep me', { mode: 0o640 });
    for (const make of [(path: string) => symlink(victim, path), (path: string) => link(victim, path)]) {
      const { id, draft } = await drafted(f);
      await make(join(requests, `.idea-${id}-r1.partial`));
      const result = await accept(id, draft);
      assert.notEqual(result.code, 0); assert.match(result.stderr, /not a file that this command wrote/);
      assert.equal(await readFile(victim, 'utf8'), 'keep me'); assert.equal((await stat(victim)).mode & 0o777, 0o640);
      assert.equal((await record(f, id)).stage, 'brief-1');
    }

    // Both names on one file with other bytes: the command refuses and removes neither name.
    const changedLink = await drafted(f);
    const changedTemporary = join(requests, `.idea-${changedLink.id}-r1.partial`), changedFinal = join(requests, `idea-${changedLink.id}-r1.md`);
    await writeFile(changedTemporary, 'other bytes', { mode: 0o600 }); await link(changedTemporary, changedFinal);
    const kept = await accept(changedLink.id, changedLink.draft);
    assert.notEqual(kept.code, 0); assert.equal((await lstat(changedFinal)).nlink, 2); assert.equal(await readFile(changedTemporary, 'utf8'), 'other bytes');

    // A stale private temporary file is replaced by a new file.
    const stale = await drafted(f);
    await writeFile(join(requests, `.idea-${stale.id}-r1.partial`), 'partial', { mode: 0o600 });
    const replaced = json(await accept(stale.id, stale.draft));
    assert.equal(await readFile(replaced.request, 'utf8'), stale.draft.brief);
    await assert.rejects(lstat(join(requests, `.idea-${stale.id}-r1.partial`)), /ENOENT/);

    // A stop after the link and before the unlink: the same inode under both names. A repeat removes the temporary name.
    const linked = await drafted(f);
    const temporary = join(requests, `.idea-${linked.id}-r1.partial`), target = join(requests, `idea-${linked.id}-r1.md`);
    await writeFile(temporary, linked.draft.brief, { mode: 0o600 }); await link(temporary, target);
    const finished = json(await accept(linked.id, linked.draft));
    assert.equal(finished.request, target); assert.equal((await lstat(target)).nlink, 1);
    await assert.rejects(lstat(temporary), /ENOENT/); assert.equal((await record(f, linked.id)).stage, 'accepted');

    // Another program creates the final name between the existence check and the link, with the same bytes and mode.
    const raced = await drafted(f), racedFinal = join(requests, `idea-${raced.id}-r1.md`);
    const race = await acceptWith(f, raced.id, raced.draft.digest, "{ link: async (from, to) => { await writeFile(to, await readFile(from), { mode: 0o600, flag: 'wx' }); return link(from, to); }, syncDirectory }");
    assert.notEqual(race.code, 0); assert.match(race.stderr, /another program created/);
    assert.equal(await readFile(racedFinal, 'utf8'), raced.draft.brief); assert.equal((await lstat(racedFinal)).nlink, 1);
    await assert.rejects(lstat(join(requests, `.idea-${raced.id}-r1.partial`)), /ENOENT/);
    assert.equal((await record(f, raced.id)).stage, 'brief-1');

    // A failed flush of requests/ leaves acceptance unrecorded. A repeat flushes again, then records it.
    const unflushed = await drafted(f);
    const failed = await acceptWith(f, unflushed.id, unflushed.draft.digest, `{ link, syncDirectory: async path => {
      if (path === ${JSON.stringify(requests)}) throw new Error('synthetic flush failure');
      await syncDirectory(path);
    } }`);
    assert.notEqual(failed.code, 0); assert.match(failed.stderr, /synthetic flush failure/); assert.equal((await record(f, unflushed.id)).stage, 'brief-1');
    const published = join(requests, `idea-${unflushed.id}-r1.md`);
    const inode = (await lstat(published)).ino;
    assert.equal(await readFile(published, 'utf8'), unflushed.draft.brief);
    await assert.rejects(lstat(join(requests, `.idea-${unflushed.id}-r1.partial`)), /ENOENT/);
    const retry = `{ link: async () => { throw new Error('unexpected second link'); }, syncDirectory: async path => {
      await syncDirectory(path);
      if (path === ${JSON.stringify(requests)}) await writeFile(${JSON.stringify(join(f.dir, 'flushed'))}, 'ok');
    } }`;
    const flushed = json(await acceptWith(f, unflushed.id, unflushed.draft.digest, retry));
    assert.equal(await readFile(join(f.dir, 'flushed'), 'utf8'), 'ok');
    assert.equal((await lstat(published)).ino, inode);
    assert.equal(await readFile(flushed.request, 'utf8'), unflushed.draft.brief); assert.equal((await record(f, unflushed.id)).stage, 'accepted');
    assert.equal((await defineCalls(f)).length, 16);
  } finally { await f.cleanup(); }
});

test('a definition requires private folders for each model record before it calls Claude', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    const id = json(await start(f, 'Print ok.')).id;
    for (const name of ['contexts', 'effects', 'usage']) {
      const folder = join(f.state, 'definitions', id, name);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await chmod(folder, 0o755);
      const result = await f.cli(['define', 'questions', '--definition', id]);
      assert.notEqual(result.code, 0);
      assert.match(result.stderr, /private directory/);
      assert.equal((await record(f, id)).stage, 'authorised');
      assert.deepEqual(await defineCalls(f), []);
      await chmod(folder, 0o700);
    }
    assert.deepEqual(json(await f.cli(['define', 'questions', '--definition', id])).questions, questions);
  } finally { await f.cleanup(); }
});

/** Run a call with faults confined to this fixture process. */
async function callWith(f: Fixture, id: string, body: string) {
  const script = `import {askQuestions, draftBrief} from ${url(join(f.root, 'dist/src/application/definition.js'))};
import {DEFINITION_LIMITS} from ${url(join(f.root, 'dist/src/domain/definition.js'))};
import fs from 'node:fs/promises'; import cp from 'node:child_process'; import {existsSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
const root = ${JSON.stringify(f.root)}, id = ${JSON.stringify(id)}, dir = ${JSON.stringify(join(f.state, 'definitions', id))};
const controller = new AbortController();
const ask = () => askQuestions(root, process.cwd(), id, controller.signal);
${body}`;
  return command(process.execPath, ['--input-type=module', '-e', script], { cwd: f.repo, env: f.env, timeoutMs: 120000 });
}

test('a definition reconciles visible stage writes and records a terminal fault when the flush still fails', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    const pending = json(await start(f, 'Print ok.')).id;
    const refused = await callWith(f, pending, `
const rename = fs.rename;
fs.rename = async (from, to) => {
  if (to === dir + '/definition.json') throw new Error('synthetic rename failure');
  return rename(from, to);
};
syncBuiltinESMExports();
await ask();`);
    assert.notEqual(refused.code, 0); assert.match(refused.stderr, /did not start.*remains at stage authorised/);
    assert.equal((await record(f, pending)).stage, 'authorised');
    assert.equal((await defineCalls(f)).length, 0);
    assert.deepEqual(json(await f.cli(['define', 'questions', '--definition', pending])).questions, questions);
    for (const outcome of ['saved', 'ended', 'locked']) {
      const id = json(await start(f, 'Print ok.')).id;
      const result = await callWith(f, id, `
const counts = { asking: 0, questions: 0, ended: 0 };
const open = fs.open;
fs.open = async (...args) => {
  const file = await open(...args);
  if (args[0] === dir && args[1] === 'r') {
    const {stage} = JSON.parse(await fs.readFile(dir + '/definition.json', 'utf8'));
    if (Object.hasOwn(counts, stage) && counts[stage] < 2) {
      counts[stage]++;
      if (counts[stage] === 1 || (stage === 'questions' && ${outcome !== 'saved'}) || (stage === 'ended' && ${outcome === 'locked'})) {
        file.sync = async () => { throw new Error('synthetic flush failure'); };
      }
    }
  }
  return file;
};
syncBuiltinESMExports();
try { console.log(JSON.stringify(await ask())); } finally { console.error(JSON.stringify(counts)); }`);
      assert.match(result.stderr, /"asking":2,"questions":2/);
      const current = await record(f, id);
      if (outcome !== 'saved') {
        assert.notEqual(result.code, 0); assert.match(result.stderr, outcome === 'ended' ? /idea has ended/ : /idea stays locked/);
        assert.deepEqual([current.stage, current.fault], ['ended', 'failed']);
        const next = await f.cli(['define', 'brief', '--definition', id, '--answers', await answers(f)]);
        assert.notEqual(next.code, 0); assert.match(next.stderr, outcome === 'ended' ? /stage ended/ : /in use by another process/);
      } else {
        assert.deepEqual(json(result).questions, questions); assert.equal(current.stage, 'questions');
        assert.deepEqual(json(await f.cli(['define', 'questions', '--definition', id])).questions, questions);
      }
      const budget = JSON.parse(await readFile(join(f.state, 'definitions', id, 'model-budget.json'), 'utf8'));
      assert.deepEqual(Object.keys(budget.reservations), ['define-questions']);
      assert.ok(budget.reservations['define-questions'].consumed > 0);
    }
    assert.equal((await defineCalls(f)).length, 4);
  } finally { await f.cleanup(); }
});

test('interruption and read errors after a durable save preserve the result for retry', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    for (const fault of ['interrupt', 'read']) {
      const id = json(await start(f, 'Print ok.')).id;
      const result = await callWith(f, id, `
const open = fs.open;
let flushes = 0, durable = false;
fs.open = async (...args) => {
  if (durable && args[0] === dir + '/questions.json') throw new Error('synthetic read error after save');
  const file = await open(...args);
  if (args[0] === dir && args[1] === 'r' && JSON.parse(await fs.readFile(dir + '/definition.json', 'utf8')).stage === 'questions') {
    const sync = file.sync.bind(file);
    file.sync = async () => {
      if (${fault === 'read'} && ++flushes === 1) throw new Error('synthetic flush error');
      await sync();
      durable = true;
      if (${fault === 'interrupt'}) controller.abort();
    };
  }
  return file;
};
syncBuiltinESMExports();
await ask();`);
      assert.notEqual(result.code, 0);
      const current = await record(f, id);
      const output = await readFile(join(f.state, 'definitions', id, 'questions.json'));
      assert.equal(current.stage, 'questions');
      assert.equal(current.outputs['questions.json'], digest(output));
      assert.match(result.stderr, fault === 'interrupt' ? /AbortError/ : /synthetic read error after save/);
      assert.deepEqual(json(await f.cli(['define', 'questions', '--definition', id])).questions, questions);
    }
    assert.equal((await defineCalls(f)).length, 2);
  } finally { await f.cleanup(); }
});

test('a definition distinguishes a provider timeout from cancellation after usage settlement', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    await f.scenario({ hangRole: 'define-questions' });
    const slow = json(await start(f, 'Print ok.')).id;
    const timeout = await callWith(f, slow, 'DEFINITION_LIMITS.callTimeoutMs = 1000; await ask();');
    assert.notEqual(timeout.code, 0); assert.match(timeout.stderr, /call reached its time limit/);
    const slowDir = join(f.state, 'definitions', slow);
    const receipt = JSON.parse(await readFile(join(slowDir, 'effects/define-questions.json'), 'utf8'));
    assert.equal(receipt.result.termination, 'timeout');
    const charged = JSON.parse(await readFile(join(slowDir, 'model-budget.json'), 'utf8'));
    assert.deepEqual(Object.keys(charged.reservations), ['define-questions']);
    assert.ok(charged.reservations['define-questions'].allowance > 0);
    assert.deepEqual(await readdir(join(slowDir, 'usage')), ['define-questions.json']);
    const usage = JSON.parse(await readFile(join(slowDir, 'usage/define-questions.json'), 'utf8'));
    assert.equal(usage.interrupted, true); assert.equal(usage.tokens.total, null);
    assert.deepEqual([(await record(f, slow)).stage, (await record(f, slow)).fault], ['ended', 'interrupted']);

    await f.scenario({});
    const stopped = json(await start(f, 'Print ok.')).id;
    json(await f.cli(['define', 'questions', '--definition', stopped]));
    const answer = await answers(f);
    const cancel = await callWith(f, stopped, `
const spawn = cp.spawn;
cp.spawn = (...args) => {
  const child = spawn(...args);
  if (args[0] === 'git' && args[1].includes('ls-tree') && existsSync(dir + '/usage/define-brief.json')) controller.abort();
  return child;
};
syncBuiltinESMExports();
await draftBrief(root, process.cwd(), id, ${JSON.stringify(answer)}, controller.signal);`);
    assert.notEqual(cancel.code, 0); assert.match(cancel.stderr, /call was cancelled/);
    const stoppedDir = join(f.state, 'definitions', stopped);
    const settled = JSON.parse(await readFile(join(stoppedDir, 'model-budget.json'), 'utf8'));
    assert.deepEqual(Object.keys(settled.reservations), ['define-questions', 'define-brief']);
    assert.ok(settled.reservations['define-brief'].consumed > 0);
    assert.deepEqual([(await record(f, stopped)).stage, (await record(f, stopped)).fault], ['ended', 'interrupted']);
    await assert.rejects(stat(join(stoppedDir, 'brief-1.md')), /ENOENT/);
    assert.equal((await defineCalls(f)).length, 3);
  } finally { await f.cleanup(); }
});

test('brief and revise end an unfinished call before they read an input file', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    for (const [step, flag] of [['brief', '--answers'], ['revise', '--correction']] as const) {
      const id = json(await start(f, 'Print ok.')).id, dir = join(f.state, 'definitions', id);
      await writeFile(join(dir, 'definition.json'), JSON.stringify({ ...await record(f, id), stage: 'asking' }));
      const result = await f.cli(['define', step, '--definition', id, flag, join(f.dir, 'missing')]);
      assert.notEqual(result.code, 0); assert.match(result.stderr, /stopped during a call/);
      assert.deepEqual([(await record(f, id)).stage, (await record(f, id)).fault], ['ended', 'abandoned']);
    }
    assert.equal((await defineCalls(f)).length, 0);
  } finally { await f.cleanup(); }
});

test('a killed process keeps the lock and the charge; Ctrl-C ends the idea and releases the lock', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  const pids: number[] = [];
  try {
    await f.scenario({ hangRole: 'define-questions' });
    const killed = json(await start(f, 'Print ok.')).id;
    const first = f.interactive(['define', 'questions', '--definition', killed]);
    pids.push(Number((await until(async () => (await defineCalls(f)).find(event => event.pid)))!.pid));
    first.child.kill('SIGKILL'); await first.done;
    await stat(join(f.state, 'definitions', killed, 'executing'));
    const next = await f.cli(['define', 'questions', '--definition', killed]);
    assert.notEqual(next.code, 0); assert.match(next.stderr, /in use by another process/);
    assert.equal((await record(f, killed)).stage, 'asking');

    const stopped = json(await start(f, 'Print ok.')).id;
    const second = f.interactive(['define', 'questions', '--definition', stopped]);
    pids.push(Number((await until(async () => (await defineCalls(f)).filter(event => event.pid).at(1)))!.pid));
    second.child.kill('SIGINT'); assert.notEqual((await second.done).code, 0);
    assert.deepEqual([(await record(f, stopped)).stage, (await record(f, stopped)).fault], ['ended', 'interrupted']);
    await assert.rejects(stat(join(f.state, 'definitions', stopped, 'executing')), /ENOENT/);
    assert.equal((await defineCalls(f)).length, 2);
  } finally {
    // Stop the CLIs first, then every synthetic provider that a CLI started, including one not yet recorded above.
    await f.stop();
    for (const event of await defineCalls(f)) if (event.pid) pids.push(Number(event.pid));
    for (const pid of new Set(pids)) { try { process.kill(pid, 'SIGKILL'); } catch { /* already stopped */ } }
    await f.cleanup();
  }
});

test('the confirmed preview limits the question call and expires when the project advances', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    const idea = 'Print ok.';
    const project = JSON.parse(await readFile(join(f.repo, 'aegean.json'), 'utf8'));
    const app = await readFile(join(f.repo, 'app.cjs'), 'utf8');
    const overhead = 256 + Buffer.byteLength(contextFragment('app.cjs', app) + contextFragment('z.ts', ''));
    const fileBytes = POLICY.models.roles.scout.inputBytes - Buffer.byteLength(scoutPrefix('', project)) - overhead + 1;
    assert.ok(fileBytes > 0 && fileBytes + overhead + Buffer.byteLength(questionsPrompt(idea, project)) <= POLICY.models.roles.scout.inputBytes);
    await writeFile(join(f.repo, 'z.ts'), 'z'.repeat(fileBytes));
    await f.realGit(['add', 'z.ts']); await f.realGit(['commit', '-m', 'optional source']); await f.realGit(['push', 'origin', 'main']);
    const { agentContext } = json(await f.cli(['project', 'check']));
    assert.deepEqual(agentContext.omitted, ['z.ts']);
    const { id } = json(await start(f, idea, false, agentContext.digest));
    json(await f.cli(['define', 'questions', '--definition', id]));
    const prompt = String((await defineCalls(f))[0]?.prompt);
    assert.match(prompt, /FILE "app\.cjs"/); assert.doesNotMatch(prompt, /FILE "z\.ts"/);
    const source = JSON.parse(await readFile(join(f.state, 'definitions', id, 'contexts', 'define-questions-source.json'), 'utf8'));
    assert.deepEqual(source.omitted, ['z.ts']);
    // Older records retain their saved results. Their confirmation has no file-list identity for a new call.
    const authorityPath = join(f.state, 'definitions', id, 'authority.json');
    const legacy = JSON.parse(await readFile(authorityPath, 'utf8'));
    delete legacy.artifact.context;
    legacy.decision.binding = digest(JSON.stringify(legacy.artifact));
    await writeFile(authorityPath, JSON.stringify(legacy));
    assert.deepEqual(json(await f.cli(['define', 'questions', '--definition', id])).questions, questions);
    const unconfirmed = await f.cli(['define', 'brief', '--definition', id, '--answers', await answers(f)]);
    assert.notEqual(unconfirmed.code, 0); assert.match(unconfirmed.stderr, /no confirmed file list/);
    assert.equal((await record(f, id)).stage, 'questions');
    assert.equal((await defineCalls(f)).length, 1);
    await f.realGit(['commit', '--allow-empty', '-m', 'next revision']); await f.realGit(['push', 'origin', 'main']);
    const stale = await start(f, idea, false, agentContext.digest);
    assert.notEqual(stale.code, 0); assert.match(stale.stderr, /changed since the preview/);
    assert.deepEqual(await readdir(join(f.state, 'definitions')), [id]);
  } finally { await f.cleanup(); }
});

test('a local commit during the final remote check stops the definition before launch', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    const { id, base } = json(await start(f, 'Print ok.'));
    const shim = join(f.home, 'bin', 'git');
    await rename(shim, shim + '-previous');
    await writeFile(shim, [
      '#!/bin/sh',
      'case "$*" in',
      '  *"ls-remote origin refs/heads/main")',
      '    "$0-previous" "$@" || exit $?',
      `    if test -f "$HOME/.local/state/aegean/definitions/${id}/effects/define-questions.json"; then`,
      '      "$0-previous" commit --quiet --allow-empty -m "next local revision" || exit $?',
      '    fi',
      '    exit 0 ;;',
      'esac',
      'exec "$0-previous" "$@"',
    ].join('\n') + '\n', { mode: 0o755 });
    const stopped = await f.cli(['define', 'questions', '--definition', id]);
    assert.notEqual(stopped.code, 0); assert.match(stopped.stderr, /project base changed during the check/);
    assert.notEqual(await f.realGit(['rev-parse', 'HEAD']), base);
    assert.equal((await defineCalls(f)).length, 0);
  } finally { await f.cleanup(); }
});

test('the committed policy has a byte-exact identity and a 65536-byte limit before confirmation', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    const path = join(f.repo, 'aegean.json');
    const project = JSON.parse(await readFile(path, 'utf8'));
    project.checks.push(['node', 'café']);
    const jsonBytes = Buffer.from(JSON.stringify(project));
    const exact = Buffer.concat([jsonBytes, Buffer.alloc(PROJECT_POLICY_BYTES - jsonBytes.length, ' ')]);
    async function commitPolicy(bytes: Buffer) {
      await writeFile(path, bytes);
      await f.realGit(['commit', '-am', 'policy']); await f.realGit(['push', 'origin', 'main']);
    }
    await commitPolicy(exact);
    const checked = json(await f.cli(['project', 'check']));
    assert.equal(checked.projectPolicy, digest(exact));
    const { id } = json(await start(f, 'Print ok.', false, checked.agentContext.digest));
    assert.equal((await record(f, id)).projectPolicy, digest(exact));
    await commitPolicy(Buffer.concat([exact, Buffer.from(' ')]));
    const tooLarge = await start(f, 'Print ok.', true);
    assert.notEqual(tooLarge.code, 0); assert.match(tooLarge.stderr, /policy exceeds 65536 bytes/);
    const invalid = Buffer.from(jsonBytes); invalid[invalid.indexOf(Buffer.from('é'))] = 0xff;
    await commitPolicy(invalid);
    const invalidText = await start(f, 'Print ok.', true);
    assert.notEqual(invalidText.code, 0); assert.match(invalidText.stderr, /policy is not valid UTF-8/);
    assert.deepEqual(await readdir(join(f.state, 'definitions')), [id]);
    assert.equal((await defineCalls(f)).length, 0);
  } finally { await f.cleanup(); }
});

test('a prompt that does not fit the call ends the definition before the call', async () => {
  const f = await fixture({ prerequisitesOnly: true });
  try {
    // The README fits the confirmed preview and the questions; five long answers then cannot fit the brief.
    const project = JSON.parse(await readFile(join(f.repo, 'aegean.json'), 'utf8'));
    const room = POLICY.models.roles.scout.inputBytes - Buffer.byteLength(scoutPrefix('', project)) - 256 - Buffer.byteLength(contextFragment('README.md', '')) - 16;
    await writeFile(join(f.repo, 'README.md'), 'r'.repeat(room));
    await f.realGit(['add', 'README.md']); await f.realGit(['commit', '-m', 'readme']); await f.realGit(['push', 'origin', 'main']);
    const five = Array.from({ length: 5 }, (_, n) => ({ question: `Question ${n}?`, recommendation: 'ok', reason: 'r' }));
    await f.scenario({ defineQuestions: { questions: five } });
    const { id } = json(await start(f, 'Print ok.'));
    assert.equal(json(await f.cli(['define', 'questions', '--definition', id])).questions.length, 5);
    const long = await answers(f, five.map(() => ({ answer: 'a'.repeat(DEFINITION_LIMITS.operatorChars), recommended: false })));
    const result = await f.cli(['define', 'brief', '--definition', id, '--answers', long]);
    assert.notEqual(result.code, 0); assert.match(result.stderr, /capacity/);
    assert.deepEqual([(await record(f, id)).stage, (await record(f, id)).fault], ['ended', 'capacity']);
    const again = await f.cli(['define', 'brief', '--definition', id, '--answers', long]);
    assert.notEqual(again.code, 0); assert.match(again.stderr, /stage ended \(capacity\)/);
    assert.equal((await defineCalls(f)).length, 1);
  } finally { await f.cleanup(); }
});
