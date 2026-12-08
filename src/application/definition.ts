import { basename, join, resolve } from 'node:path';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readFile, realpath, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { Readable, Writable } from 'node:stream';
import { z } from 'zod';
import toolchain from '../../toolchain.json' with { type: 'json' };
import { identityShape, readBoundedEvidenceFile } from '../adapters/acceptance-evidence.js';
import { acceptedPrerequisites } from '../adapters/acceptance.js';
import { atomicJson, privateDirectory, syncDirectory } from '../adapters/files.js';
import { executionLock } from '../adapters/run-lock.js';
import { candidateGit, candidateGitChecked } from '../adapters/candidate-git.js';
import { claudeRole, claudeText, parseJsonAnswer } from '../adapters/agents.js';
import { confirmHumanDecision, assertDecision, type HumanDecision } from '../adapters/human-decision.js';
import { authenticatedApprover } from '../adapters/github.js';
import type { Result } from '../adapters/process.js';
import { ProjectSchema, type Approver, type Project } from '../domain/config.js';
import { digest, identity } from '../domain/digest.js';
import { POLICY } from '../domain/workflow-policy.js';
import {
  AnswersSchema, CALL_KEYS, DEFINITION_ID, DEFINITION_LIMITS, FAULTS, OperatorText, STAGES,
  answerFault, assertAnswersMatch, briefPrompt, callAdmission, inProgress, nextStage, parseBrief, parseQuestions, questionsPrompt, renderBrief, revisionOf,
  type Answers, type CallCommand, type Fault, type Questions,
} from '../domain/definition.js';
import { DecisionSchema } from './decisions.js';
import { checkProject } from './project-check.js';
import { binaries, hostConfig, requireSubscriptions, stateRoot } from './runtime.js';
import { budgetedRole, initializeBudget } from './usage-budget.js';
import { recordContext } from './run-session.js';
import { scoutContext, sourceContext } from './model-context.js';

// Slice 1 of the guided specification: the `aegean define` command. openspec/changes/guided-specification/slice-1-plan.md owns the behaviour.

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const commit = z.string().regex(/^[a-f0-9]{40}$/);
const time = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const AuthorityArtifact = z.object({
  schemaVersion: z.literal(1), kind: z.literal('definition'), host: z.string().uuid(), definition: z.string().regex(DEFINITION_ID), repository: z.string(),
  base: commit, projectPolicy: hash, idea: hash, release: z.object(identityShape).strict(), maxModelCalls: z.literal(DEFINITION_LIMITS.maxModelCalls), expiresAt: time,
}).strict();
type AuthorityArtifact = z.infer<typeof AuthorityArtifact>;
const AuthorityRecord = z.object({ artifact: AuthorityArtifact, decision: DecisionSchema }).strict();
/** The saved model results. The record keeps the digest of each file, so that a later step reads only what the call wrote. */
const OUTPUTS = ['questions.json', 'brief-1.md', 'brief-2.md'] as const;
type Output = typeof OUTPUTS[number];
const DefinitionRecord = z.object({
  schemaVersion: z.literal(1), id: z.string().regex(DEFINITION_ID), host: z.string().uuid(), repository: z.string(), repo: z.string().startsWith('/'),
  base: commit, projectPolicy: hash, idea: hash, createdAt: time, stage: z.enum(STAGES), fault: z.enum(FAULTS).optional(),
  inputs: z.object({ answers: hash.optional(), correction: hash.optional() }).strict(),
  outputs: z.object({ 'questions.json': hash.optional(), 'brief-1.md': hash.optional(), 'brief-2.md': hash.optional() }).strict(),
  accepted: z.object({ revision: z.union([z.literal(1), z.literal(2)]), digest: hash, file: z.string() }).strict().optional(),
}).strict();
type DefinitionRecord = z.infer<typeof DefinitionRecord>;

const definitionsRoot = () => join(stateRoot(), 'definitions');
const requestsRoot = () => join(stateRoot(), 'requests');
const PROFILE = POLICY.models.roles.scout.baseline;
const INPUT_BYTES = 16_384;

/** A call outcome that ends the definition with a known fault. */
class CallFault extends Error { constructor(readonly fault: Fault, message: string) { super(message); } }

/** The facts that an authority binds, read now. The committed policy at the base owns the project settings. */
async function currentFacts(root: string, repo: string, signal: AbortSignal) {
  const host = (await hostConfig()).host;
  // As for a pilot run: no model call on a release that this host has not qualified. The check also gives the release identity.
  const gate = await acceptedPrerequisites(root, stateRoot(), host).catch((error: Error) => { throw new Error(`prerequisite evidence for this host and release is missing or not passing: ${error.message.slice(0, 200)}`); });
  const release = z.object(identityShape).parse(gate);
  // The project check comes last, so that the base is as recent as possible at the launch.
  const checked = await checkProject(repo, signal);
  const entry = await candidateGitChecked(['ls-tree', checked.base, '--', 'aegean.json'], { cwd: checked.repo, signal });
  if (!/^100(644|755) blob [a-f0-9]{40}\taegean\.json$/.test(entry)) throw new Error('the committed aegean.json must be a regular file');
  const shown = await candidateGit(['show', `${checked.base}:aegean.json`], { cwd: checked.repo, signal });
  if (shown.code !== 0 || shown.interrupted) throw new Error('cannot read the committed project policy');
  if (digest(shown.stdout) !== checked.projectPolicy) throw new Error('the committed project policy changed during the check');
  const project = ProjectSchema.parse(JSON.parse(shown.stdout));
  if (!project.modelExecution || project.modelExecution.budget.enforcement !== 'monitored') throw new Error('modelExecution requires an explicit monitored token budget');
  return { repo: checked.repo, base: checked.base, projectPolicy: checked.projectPolicy, project: project as Project & { modelExecution: NonNullable<Project['modelExecution']> }, host, release };
}
type Facts = Awaited<ReturnType<typeof currentFacts>>;

/** One builder for the artifact, so that the key order and the binding are the same at start and at each call. */
function authorityArtifact(facts: Facts, id: string, idea: string, expiresAt: number): AuthorityArtifact {
  return AuthorityArtifact.parse({ schemaVersion: 1, kind: 'definition', host: facts.host, definition: id, repository: facts.project.repository, base: facts.base, projectPolicy: facts.projectPolicy, idea, release: facts.release, maxModelCalls: DEFINITION_LIMITS.maxModelCalls, expiresAt });
}

/** Reads one private operator file. The text never appears in an error. */
async function operatorFile(path: string): Promise<string> {
  if (((await lstat(path)).mode & 0o077) !== 0) throw new Error('the input file must be private (mode 0600)');
  const bytes = await readBoundedEvidenceFile(path, INPUT_BYTES);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('the input file is not valid UTF-8'); }
}
/** Operator text is trimmed, then checked: a file can end with a line break. */
function operatorText(text: string): string {
  const parsed = OperatorText.safeParse(text);
  if (!parsed.success) throw new Error(`the text must be one line of 1 to ${DEFINITION_LIMITS.operatorChars} characters, without control or bidirectional formatting characters`);
  return parsed.data;
}

async function openDefinition(id: string): Promise<string> {
  if (!DEFINITION_ID.test(id)) throw new Error('invalid definition identifier');
  const dir = join(definitionsRoot(), id);
  try { await privateDirectory(definitionsRoot()); await privateDirectory(dir); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`unknown definition ${id}; describe the idea again`); throw error; }
  return dir;
}
/** The record of the folder that the command names. A record in another folder is refused: its authority and budget belong to it. */
async function readRecord(dir: string, id: string): Promise<DefinitionRecord> {
  const record = DefinitionRecord.parse(JSON.parse((await readBoundedEvidenceFile(join(dir, 'definition.json'), 65_536)).toString('utf8')));
  if (record.id !== id || basename(dir) !== id) throw new Error('the definition record does not belong to this folder');
  return record;
}
/**
 * The record and its authority, for a command under the lock. The command must run in the project folder of the idea,
 * and the fixed record fields must be those of the confirmed artifact. Both checks come before a saved result or a change.
 */
async function loadDefinition(dir: string, id: string, cwd: string) {
  const record = await readRecord(dir, id);
  if (await realpath(cwd) !== record.repo) throw new Error('run this command in the project folder of the idea');
  const authority = AuthorityRecord.parse(JSON.parse((await readBoundedEvidenceFile(join(dir, 'authority.json'), 65_536)).toString('utf8')));
  const artifact = authority.artifact;
  if (artifact.definition !== id || artifact.host !== record.host || artifact.repository !== record.repository || artifact.base !== record.base
    || artifact.projectPolicy !== record.projectPolicy || artifact.idea !== record.idea) throw new Error('the definition record differs from its authority');
  return { record, authority };
}
type Authority = z.infer<typeof AuthorityRecord>;
const writeRecord = (dir: string, record: DefinitionRecord) => atomicJson(join(dir, 'definition.json'), DefinitionRecord.parse(record));
async function writeOnce(path: string, text: string | Buffer): Promise<void> {
  const file = await open(path, 'wx', 0o600);
  try { await file.writeFile(text); await file.sync(); } finally { await file.close(); }
}
const strictText = (bytes: Buffer) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
/** A saved file, only if its bytes have the digest that the record keeps. The digest is of the bytes, before they are decoded. */
async function readBound(path: string, expected: string | undefined, name: string, maximum = 200_000): Promise<{ bytes: Buffer; text: string }> {
  const bytes = await readBoundedEvidenceFile(path, maximum);
  if (!expected || digest(bytes) !== expected) throw new Error(`the saved ${name} differs from the definition record`);
  return { bytes, text: strictText(bytes) };
}
const readOutput = async (dir: string, record: DefinitionRecord, name: Output) => (await readBound(join(dir, name), record.outputs[name], name)).text;

async function withLock<T>(dir: string, body: () => Promise<T>): Promise<T> {
  const release = await executionLock(dir).catch(() => { throw new Error('this idea is in use by another process, or a process stopped during a call. Start a new idea'); });
  try { return await body(); } finally { await release(); }
}
async function end(dir: string, record: DefinitionRecord, fault: Fault): Promise<void> {
  await writeRecord(dir, { ...record, stage: nextStage(record.stage, { kind: 'fault' }), fault });
}

export interface DefineEdges {
  confirm: typeof confirmHumanDecision;
  authenticate: (expected: Approver, signal?: AbortSignal) => Promise<Approver>;
  terminal: { input: Readable & { isTTY?: boolean }; output: Writable & { isTTY?: boolean } };
}
const productionEdges = (): DefineEdges => ({ confirm: confirmHumanDecision, authenticate: authenticatedApprover, terminal: { input: process.stdin, output: process.stdout } });

/** `define start`: the typed confirmation of up to three calls for one idea. Nothing is written before the confirmation. */
export async function startDefinition(root: string, cwd: string, ideaPath: string, signal: AbortSignal, edges: DefineEdges = productionEdges()) {
  if (!edges.terminal.input.isTTY || !edges.terminal.output.isTTY) throw new Error('define start requires the operator at an interactive terminal; piped or unattended confirmation is refused');
  const idea = operatorText(await operatorFile(ideaPath));
  const facts = await currentFacts(root, cwd, signal);
  const id = `def-${randomUUID()}`, expiresAt = Date.now() + DEFINITION_LIMITS.expiryMinutes * 60_000;
  const artifact = authorityArtifact(facts, id, digest(idea), expiresAt);
  const summary = [
    'DEFINE',
    `This allows up to ${DEFINITION_LIMITS.maxModelCalls} Claude calls on your subscription for one idea, until ${new Date(expiresAt).toISOString()}:`,
    `one for at most ${DEFINITION_LIMITS.maxQuestions} questions, one for the brief and one for a correction. Model: ${PROFILE.model}, effort ${PROFILE.effort}.`,
    'The calls read the idea, your answers and the committed project files that the Scout reads. They make no change to the project.',
    `\nIdea:\n${idea}`,
    `\nExact artifact:\n${JSON.stringify(artifact, null, 2)}`,
    '\nThis decision does not authorise a run, a build or publication.',
  ].join('\n');
  const decision = await edges.confirm('define', id, summary, artifact, facts.project.approver, () => edges.authenticate(facts.project.approver, signal), signal, edges.terminal);
  assertDecision(decision, 'define', id, artifact, facts.project.approver);
  await privateDirectory(definitionsRoot(), true);
  const final = join(definitionsRoot(), id), staging = join(definitionsRoot(), `.staging-${id}`);
  await mkdir(staging, { mode: 0o700 });
  try {
    await writeOnce(join(staging, 'idea.md'), idea);
    await writeOnce(join(staging, 'authority.json'), JSON.stringify(AuthorityRecord.parse({ artifact, decision }), null, 2) + '\n');
    await initializeBudget(staging, facts.project.modelExecution.budget);
    await writeRecord(staging, { schemaVersion: 1, id, host: facts.host, repository: facts.project.repository, repo: facts.repo, base: facts.base, projectPolicy: facts.projectPolicy, idea: digest(idea), createdAt: Date.now(), stage: 'authorised', inputs: {}, outputs: {} });
    await lstat(final).then(() => { throw new Error('definition path already exists'); }, (error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
    await rename(staging, final);
    await syncDirectory(definitionsRoot());
  } catch (error) { await rm(staging, { recursive: true, force: true }); throw error; }
  return { id, base: facts.base, expiresAt: new Date(expiresAt).toISOString(), maxModelCalls: DEFINITION_LIMITS.maxModelCalls };
}

/** Admission: the saved authority still matches the facts now, and has not expired after the last check. */
async function admit(root: string, dir: string, record: DefinitionRecord, saved: Authority, signal: AbortSignal) {
  const idea = (await readBound(join(dir, 'idea.md'), record.idea, 'idea.md', INPUT_BYTES)).text;
  const expiresAt = saved.artifact.expiresAt;
  const expired = () => { if (expiresAt <= Date.now()) throw new Error('the authority for this idea expired. Start a new idea'); };
  expired();
  const facts = await currentFacts(root, record.repo, signal);
  assertDecision(saved.decision as HumanDecision, 'define', record.id, authorityArtifact(facts, record.id, record.idea, expiresAt), facts.project.approver);
  expired();
  return { facts, idea, expiresAt };
}

/** A complete prompt: the instructions, then the Scout's committed context at the bound base. */
async function withContext(facts: Facts, instructions: string): Promise<Built> {
  const limit = POLICY.models.roles.scout.inputBytes;
  const source = await sourceContext(facts.repo, facts.project.modelExecution.task, limit - Buffer.byteLength(instructions) - 256, true, facts.base);
  const prompt = instructions + source.text + `\nContext limit: ${limit} bytes; omitted ${source.omitted.length} files.\n`;
  if (Buffer.byteLength(prompt) > limit) throw new Error(`the definition prompt exceeds ${limit} bytes`);
  // The record of the files that the call read, as for the Scout. It has no prompt text.
  return { prompt, context: { ...source, text: undefined, promptBytes: Buffer.byteLength(prompt), promptDigest: digest(prompt) } };
}
interface Built { prompt: string; context: unknown }

/** True if the brief fits the request limit and the complete Scout prompt at the bound base. */
async function fitsScout(facts: Facts, text: string): Promise<boolean> {
  if (Buffer.byteLength(text) > 60_000) return false;
  try { const { prompt, limit } = await scoutContext(facts.repo, facts.project, text, facts.base); return Buffer.byteLength(prompt) <= limit; }
  catch (error) { if (/exceeds|capacity/.test((error as Error).message)) return false; throw error; }
}

type PromptBuilder = (facts: Facts, idea: string) => Promise<Built>;
interface CallPlan<T> {
  command: CallCommand;
  /** The operator input of brief and revise: its file and its digest field. */
  input?: { file: 'answers.json' | 'correction.md'; text: string; field: 'answers' | 'correction' };
  /** Reads and checks the saved files that the call needs, under the lock and before any write. */
  prepare: (dir: string, record: DefinitionRecord) => Promise<PromptBuilder>;
  /** Parses the answer; throws for an unusable answer. */
  accept: (text: string) => { value: T; file: Output; text: string };
  /** Checks the result before it is saved; false ends the definition with a capacity fault. */
  fits?: (facts: Facts, value: T) => Promise<boolean>;
  saved: (dir: string, record: DefinitionRecord) => Promise<T>;
}

/** One model call of a definition, in the order of the plan's "Admission" section. */
async function definitionCall<T>(root: string, cwd: string, id: string, plan: CallPlan<T>, signal: AbortSignal): Promise<T> {
  const dir = await openDefinition(id);
  return withLock(dir, async () => {
    const { record, authority } = await loadDefinition(dir, id, cwd);
    const admission = callAdmission(plan.command, record.stage);
    if (admission === 'abandoned') { await end(dir, record, 'abandoned'); throw new Error('a previous process stopped during a call, so this idea has ended. Start a new idea'); }
    if (admission === 'refuse') throw new Error(`this idea is at stage ${record.stage}${record.fault ? ` (${record.fault})` : ''}; define ${plan.command} is not possible. Start a new idea`);
    if (admission === 'saved') {
      if (plan.input && record.inputs[plan.input.field] !== digest(plan.input.text)) throw new Error(`this idea already has a ${plan.command === 'brief' ? 'brief from other answers' : 'redraft from another correction'}`);
      return plan.saved(dir, record);
    }
    const build = await plan.prepare(dir, record);
    const { facts, idea, expiresAt } = await admit(root, dir, record, authority, signal);
    await requireSubscriptions(root);
    // The stage moves first: after this write, every outcome other than a saved valid answer ends the definition.
    const running: DefinitionRecord = { ...record, stage: nextStage(record.stage, { kind: 'start', command: plan.command }), inputs: { ...record.inputs, ...(plan.input ? { [plan.input.field]: digest(plan.input.text) } : {}) } };
    await writeRecord(dir, running);
    const key = CALL_KEYS[plan.command];
    let launched = false, launch: Result | undefined;
    try {
      if (plan.input) await writeOnce(join(dir, plan.input.file), plan.input.text);
      let built: Built;
      try { built = await build(facts, idea); }
      catch (error) { const message = (error as Error).message; throw new CallFault(/exceeds|capacity/.test(message) ? 'capacity' : 'failed', `the prompt cannot be built: ${message.slice(0, 200)}`); }
      await recordContext(join(dir, 'contexts', `${key}-source.json`), built.context);
      const result = await budgetedRole(dir, key, DEFINITION_LIMITS.callTimeoutMs, DEFINITION_LIMITS.maxModelCalls, async () => {
        launched = true;
        // The call cannot outlive the authority. An authority that expired at this point gets no process.
        const left = Math.min(DEFINITION_LIMITS.callTimeoutMs, expiresAt - Date.now());
        launch = left > 0
          ? await claudeRole(binaries(root).claude, built.prompt, dir, left, AbortSignal.any([signal, AbortSignal.timeout(left)]), PROFILE)
          : { code: 1, stdout: '', stderr: 'the authority expired before the launch', durationMs: 0, interrupted: true, termination: 'timeout' };
        return launch;
      }, {
        role: 'define', profile: PROFILE, budgetIdentity: identity(facts.project.modelExecution.budget), cliVersion: toolchain.claude, contextDigest: digest(built.prompt), generation: 0, requireReportedModel: true,
        // The authority must hold until the launch, as its last check. After the launch, the budget must always record the call.
        assertOwned: async () => { if (!launched) await admit(root, dir, running, authority, signal); },
      });
      if (result.code !== 0 || result.interrupted) throw new CallFault(signal.aborted || result.interrupted ? 'interrupted' : 'failed', `the call stopped with ${result.termination ?? `exit code ${result.code}`}`);
      let accepted: ReturnType<CallPlan<T>['accept']>;
      try { accepted = plan.accept(claudeText(result)); }
      catch (error) { throw new CallFault('invalid-response', `the answer was not usable (${answerFault(error)})`); }
      if (plan.fits && !await plan.fits(facts, accepted.value)) throw new CallFault('capacity', 'the brief does not fit the Scout context with the required project files; start a new idea with a smaller scope');
      await writeOnce(join(dir, accepted.file), accepted.text);
      await writeRecord(dir, { ...running, stage: nextStage(running.stage, { kind: 'valid', command: plan.command }), outputs: { ...running.outputs, [accepted.file]: digest(accepted.text) } });
      return accepted.value;
    } catch (error) {
      // A timeout can surface as a usage error from the settlement; the process result keeps the reason. The charge stays recorded.
      const timedOut = (launch as Result | undefined)?.termination === 'timeout' && !signal.aborted;
      const fault: Fault = error instanceof CallFault ? error.fault : signal.aborted || timedOut ? 'interrupted' : 'failed';
      const reason = error instanceof CallFault ? error.message : `${timedOut ? 'the call reached its time limit; ' : ''}${(error as Error).message.slice(0, 300)}`;
      // Read the record again: a failed atomic write can still have replaced it.
      const current = await readRecord(dir, id).catch(() => running);
      if (current.stage === running.stage) await end(dir, current, fault);
      throw new Error(`the ${plan.command} step did not finish (${fault}: ${reason}), so this idea has ended. Start a new idea`);
    }
  });
}

const savedQuestions = async (dir: string, record: DefinitionRecord): Promise<Questions> => parseQuestions(JSON.parse(await readOutput(dir, record, 'questions.json')));
/** A saved brief and the confirmed base, which the guide gives to `prepare`. */
async function savedBrief(dir: string, revision: 1 | 2) {
  const record = await readRecord(dir, basename(dir)), text = await readOutput(dir, record, `brief-${revision}.md`);
  const authority = AuthorityRecord.parse(JSON.parse((await readBoundedEvidenceFile(join(dir, 'authority.json'), 65_536)).toString('utf8')));
  return { id: record.id, revision, brief: text, digest: digest(text), base: authority.artifact.base };
}

/** `define questions`: at most five questions, each with a recommendation and a reason. */
export async function askQuestions(root: string, cwd: string, id: string, signal: AbortSignal) {
  const questions = await definitionCall<Questions>(root, cwd, id, {
    command: 'questions',
    prepare: async () => (facts, idea) => withContext(facts, questionsPrompt(idea, facts.project)),
    accept: text => { const value = parseQuestions(parseJsonAnswer(text)); return { value, file: 'questions.json', text: JSON.stringify({ questions: value }, null, 2) + '\n' }; },
    saved: savedQuestions,
  }, signal);
  return { id, questions };
}

/** `define brief`: the answers, then brief revision 1. */
export async function draftBrief(root: string, cwd: string, id: string, answersPath: string, signal: AbortSignal) {
  await openDefinition(id);
  const text = await operatorFile(answersPath);
  let answers: Answers;
  try { answers = AnswersSchema.parse(JSON.parse(text)).answers; } catch { throw new Error('the answers file is not valid'); }
  let questions: Questions = [];
  const brief = await definitionCall<string>(root, cwd, id, {
    command: 'brief', input: { file: 'answers.json', text, field: 'answers' },
    prepare: async (dir, record) => {
      questions = await savedQuestions(dir, record); assertAnswersMatch(questions, answers);
      return (facts, idea) => withContext(facts, briefPrompt(idea, questions, answers, facts.project));
    },
    accept: answer => { const value = renderBrief(parseBrief(parseJsonAnswer(answer)), questions, answers); return { value, file: 'brief-1.md', text: value }; },
    fits: fitsScout,
    saved: async dir => (await savedBrief(dir, 1)).brief,
  }, signal);
  return { ...await savedBrief(await openDefinition(id), 1), brief };
}

/** `define revise`: the one correction, then brief revision 2. */
export async function reviseBrief(root: string, cwd: string, id: string, correctionPath: string, signal: AbortSignal) {
  await openDefinition(id);
  const correction = operatorText(await operatorFile(correctionPath));
  let questions: Questions = [], answers: Answers = [];
  const brief = await definitionCall<string>(root, cwd, id, {
    command: 'revise', input: { file: 'correction.md', text: correction, field: 'correction' },
    prepare: async (dir, record) => {
      questions = await savedQuestions(dir, record);
      answers = AnswersSchema.parse(JSON.parse((await readBound(join(dir, 'answers.json'), record.inputs.answers, 'answers.json', INPUT_BYTES)).text)).answers;
      assertAnswersMatch(questions, answers);
      const previous = await readOutput(dir, record, 'brief-1.md');
      return (facts, idea) => withContext(facts, briefPrompt(idea, questions, answers, facts.project, { previous, correction }));
    },
    accept: answer => { const value = renderBrief(parseBrief(parseJsonAnswer(answer)), questions, answers, correction); return { value, file: 'brief-2.md', text: value }; },
    fits: fitsScout,
    saved: async dir => (await savedBrief(dir, 2)).brief,
  }, signal);
  return { ...await savedBrief(await openDefinition(id), 2), brief };
}

/** The file operations of publication. Tests replace them to show a race or a failed flush. */
export interface PublishIo { link: typeof link; syncDirectory: typeof syncDirectory }

/**
 * Verifies a published request: a regular private file with one link and the approved digest. After a stop between the link
 * and the unlink, both names are the same file; the temporary name is removed only if that file is the approved request.
 */
async function verifyRequest(final: string, temporary: string, expected: string): Promise<void> {
  let info = await lstat(final);
  if (info.isFile() && info.nlink === 2 && (info.mode & 0o777) === 0o600 && info.size <= 60_000) {
    const staged = await lstat(temporary).catch(() => undefined);
    if (staged && staged.dev === info.dev && staged.ino === info.ino && digest(await readFile(final, { flag: constants.O_RDONLY | constants.O_NOFOLLOW })) === expected) {
      await unlink(temporary); info = await lstat(final);
    }
  }
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || (info.mode & 0o777) !== 0o600) throw new Error(`${final} exists and is not this request; it is left unchanged`);
  if (digest(await readBoundedEvidenceFile(final, 60_000)) !== expected) throw new Error(`${final} exists with other text; it is left unchanged`);
}

/** `define accept`: publishes the exact approved brief as a request, in the order of the plan's "Acceptance" section. */
export async function acceptBrief(cwd: string, id: string, revision: number, expected: string, io: PublishIo = { link, syncDirectory }) {
  if (revision !== 1 && revision !== 2) throw new Error('--revision must be 1 or 2');
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error('--digest must be a SHA-256 digest');
  const dir = await openDefinition(id);
  return withLock(dir, async () => {
    const { record, authority } = await loadDefinition(dir, id, cwd);
    const requests = requestsRoot();
    const final = join(requests, `idea-${id}-r${revision}.md`), temporary = join(requests, `.idea-${id}-r${revision}.partial`);
    const done = { id, revision, request: final, digest: expected, base: authority.artifact.base };
    if (inProgress(record.stage)) { await end(dir, record, 'abandoned'); throw new Error('a previous process stopped during a call, so this idea has ended. Start a new idea'); }
    if (record.stage === 'accepted') {
      if (record.accepted?.revision !== revision || record.accepted.digest !== expected) throw new Error('this idea is already accepted at another revision');
      await verifyRequest(final, temporary, expected).catch(() => { throw new Error(`the accepted request ${final} is missing or changed`); });
      return done;
    }
    if (revisionOf(record.stage) !== revision) throw new Error(`this idea is at stage ${record.stage}; revision ${revision} cannot be accepted`);
    const brief = await readBound(join(dir, `brief-${revision}.md`), record.outputs[`brief-${revision}.md`], `brief-${revision}.md`);
    if (digest(brief.bytes) !== expected) throw new Error('the saved brief differs from the brief that was shown');
    await privateDirectory(requests, true);
    // A new requests/ folder is durable only after its parent is flushed.
    await io.syncDirectory(stateRoot());
    const exists = async (path: string) => lstat(path).then(() => true, (error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return false; throw error; });
    if (!await exists(final)) {
      const stale = await lstat(temporary).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return undefined; throw error; });
      if (stale) {
        if (!stale.isFile() || stale.isSymbolicLink() || stale.nlink !== 1) throw new Error(`${temporary} is not a file that this command wrote; it is left unchanged`);
        await unlink(temporary);
      }
      await writeOnce(temporary, brief.bytes);
      try { await io.link(temporary, final); }
      catch (error) {
        await unlink(temporary).catch(() => undefined);
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`another program created ${final} during this command; it is left unchanged`);
        throw error;
      }
      await unlink(temporary);
    }
    await verifyRequest(final, temporary, expected);
    await io.syncDirectory(requests);
    await writeRecord(dir, { ...record, stage: nextStage(record.stage, { kind: 'accept' }), accepted: { revision, digest: expected, file: basename(final) } });
    return done;
  });
}

/** Writes one input file for a `define` command in the guide's private `ideas/` folder. The guide deletes it after the command. */
export async function inputFile(state: string, name: string, text: string): Promise<string> {
  const folder = join(state, 'ideas');
  await privateDirectory(folder, true);
  const path = resolve(folder, `${name}-${randomUUID()}`);
  await writeFile(path, text, { mode: 0o600, flag: 'wx' });
  return path;
}
